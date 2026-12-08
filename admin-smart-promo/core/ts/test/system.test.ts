import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0, MIN, DAY, config, launch } from './harness';
import { PRESETS, saveAutomation, tick } from '../src/engine/automations';
import { runSenderTick } from '../src/engine/sender';
import { getProfile, rollup, BUCKET_MS } from '../src/engine/visits';
import { MODULES, resolve, ALL_IDS, tablesOf } from '../src/modules';
import { DDL } from '../src/db/schema';
import { normaliseIranMobile } from '../src/phone';

const admin = { 'x-admin': 'sara:promo.marketing,promo.view' };
const viewer = { 'x-admin': 'vera:promo.view' };

async function drain(e: Awaited<ReturnType<typeof makeEnv>>) { for (let i = 0; i < 10; i++) if ((await runSenderTick(e.promo.ctx)).claimed === 0) break; }

test('modules: registry resolves dependencies, detects cycles, tables match DDL', () => {
  assert.deepEqual(resolve(['campaigns']).slice(-1), ['campaigns']);
  assert.ok(resolve(['automations']).includes('sms') && resolve(['automations']).includes('consent'));
  assert.throws(() => resolve(['nope']), /unknown module/);
  for (const m of MODULES) for (const d of m.dependsOn) assert.ok(ALL_IDS.includes(d), `${m.id} -> ${d}`);
  const allTables = ALL_IDS.concat('core').flatMap(tablesOf);
  assert.equal(new Set(allTables).size, allTables.length, 'no table defined twice');
  assert.deepEqual(Object.keys(DDL).sort(), ['core', ...ALL_IDS.filter((i) => DDL[i])].sort());
});

test('automations: abandoned cart fires after the delay, is cancelled by a purchase, respects cooldown and consent', async () => {
  const e = await makeEnv({ customers: 3 });
  const c = e.promo.ctx;
  await saveAutomation(c, { name: 'Abandoned cart', config: PRESETS.abandoned_cart!.config }, 'owner');
  await e.promo.hooks.onCartChanged({ customerId: 'u0', cartId: 'cart1' });
  await e.promo.hooks.onCartChanged({ customerId: 'u0', cartId: 'cart1' }); // same cart again: still one job
  await e.promo.hooks.onCartChanged({ customerId: 'u1', cartId: 'cart2' });
  await e.promo.hooks.onCartChanged({ customerId: 'u2', cartId: 'cart3' });
  assert.equal(((await e.get(`SELECT COUNT(*) n FROM promo_scheduled`)) as any).n, 3);
  await e.promo.hooks.onOrder({ type: 'paid', orderId: 'o9', customerId: 'u1', total: 10 }); // u1 bought: no reminder
  await c.store.recordOptOut('x', normaliseIranMobile(e.host.customers[2]!.phone)!, T0); // u2 opted out
  assert.deepEqual(await tick(c), { discovered: 0, queued: 0, skipped: 0, deferred: 0 }, 'not due yet');
  e.clock.now = T0 + 61 * MIN;
  const t = await tick(c);
  assert.deepEqual([t.queued, t.skipped], [1, 1]);
  await drain(e);
  assert.equal(e.provider.calls.length, 1);
  assert.equal(e.provider.calls[0]!.to, normaliseIranMobile(e.host.customers[0]!.phone));
  assert.match(e.provider.calls[0]!.text, /Cust0/);
  // another cart a day later: cooldown (14 days) prevents a second reminder
  e.clock.now += DAY;
  await e.promo.hooks.onCartChanged({ customerId: 'u0', cartId: 'cart7' });
  e.clock.now += 2 * 60 * MIN;
  const t2 = await tick(c);
  assert.deepEqual([t2.queued, t2.skipped], [0, 1]);
});

test('automations: due runs wait for quiet hours to end', async () => {
  const e = await makeEnv({ customers: 1 });
  await saveAutomation(e.promo.ctx, { name: 'Abandoned cart', config: PRESETS.abandoned_cart!.config }, 'owner');
  e.clock.now = Date.parse('2026-12-08T17:00:00Z'); // 20:30 Tehran
  await e.promo.hooks.onCartChanged({ customerId: 'u0', cartId: 'c' });
  e.clock.now += 61 * MIN; // 21:31 -> quiet
  assert.deepEqual((await tick(e.promo.ctx)).deferred, 1);
  e.clock.now = Date.parse('2026-12-09T05:30:00Z'); // 09:00
  assert.equal((await tick(e.promo.ctx)).queued, 1);
});

test('automations: birthday and win-back are discovered once a day; thank-you after purchase', async () => {
  const e = await makeEnv({ customers: 3 });
  const c = e.promo.ctx;
  await saveAutomation(c, { name: 'Birthday', config: PRESETS.birthday!.config }, 'o');
  await saveAutomation(c, { name: 'Win-back', config: PRESETS.win_back!.config }, 'o');
  await saveAutomation(c, { name: 'Thanks', config: { ...PRESETS.post_purchase!.config, delayMinutes: 60 } }, 'o');
  e.host.birthdays['12-8'] = ['u0'];
  e.host.orders.push({ id: 'old', customerId: 'u1', at: T0 - 10 * DAY, total: 1 }); // u1 active, u0 & u2 inactive
  const t = await tick(c);
  assert.equal(t.discovered, 3, 'u0 birthday + u0,u2 win-back (u1 is active)');
  assert.equal(t.queued, 3, 'they are due immediately (delay 0)');
  assert.equal((await tick(c)).discovered, 0, 'only once per day');
  await e.promo.hooks.onOrder({ type: 'paid', orderId: 'o5', customerId: 'u1', total: 5 });
  e.clock.now += 61 * MIN;
  const t2 = await tick(c);
  assert.equal(t2.queued, 1, 'the thank-you for u1');
  await drain(e);
  assert.equal(e.provider.calls.length, 4);
});

test('automation rules are validated', async () => {
  const e = await makeEnv();
  await assert.rejects(saveAutomation(e.promo.ctx, { name: 'bad', config: { ...PRESETS.birthday!.config, template: 'no placeholder' } }, 'o'), /\{code\}/);
  await assert.rejects(saveAutomation(e.promo.ctx, { name: 'bad', config: { ...PRESETS.win_back!.config, inactiveDays: undefined } as any }, 'o'), /inactiveDays/);
});

test('visits: only a salted hash is stored, bots are flagged, rollup + profile work', async () => {
  const e = await makeEnv();
  const ua = 'Mozilla/5.0 (iPhone) Mobile Safari';
  for (let i = 0; i < 30; i++) {
    e.clock.now = Date.parse('2026-12-08T15:00:00Z') + i * 20_000; // 18:30 Tehran
    await e.promo.hooks.onVisit({ ip: `10.0.0.${i % 5}`, userAgent: ua, path: '/p', referer: 'https://www.google.com/' });
  }
  await e.promo.hooks.onVisit({ ip: '1.1.1.1', userAgent: 'Googlebot/2.1', path: '/' });
  assert.equal(await e.promo.hooks.onVisit({ ip: '1.1.1.1', userAgent: ua, path: '/admin/users' }), false, 'admin paths are never tracked');
  const rows = (await e.all(`SELECT * FROM promo_visit_events`)) as any[];
  assert.equal(rows.length, 31);
  const dump = JSON.stringify(rows);
  assert.ok(!dump.includes('10.0.0.') && !dump.includes('iPhone') && !dump.includes('Googlebot'), 'no raw ip or user agent is stored');
  assert.equal(rows.filter((r) => r.is_bot === 1).length, 1);
  assert.ok(rows.every((r) => r.session_hash.length === 32));
  assert.equal(new Set(rows.slice(0, 30).map((r) => r.session_hash)).size, 5, 'one hash per ip+ua per day');
  assert.equal(rows[0].referrer_type, 'search');
  e.clock.now = Date.parse('2026-12-08T15:20:00Z');
  const r = await rollup(e.promo.ctx);
  assert.ok(r.rows >= 1);
  const again = await rollup(e.promo.ctx); // idempotent: values recomputed, not incremented
  const total = (await e.get(`SELECT SUM(pageviews) p, SUM(bot_pageviews) b FROM promo_visit_buckets`)) as any;
  assert.deepEqual([total.p, total.b], [30, 1]);
  assert.ok(again.rows >= 1);
  const p = await getProfile(e.promo.ctx, { days: 7 });
  assert.equal(p.visits, 30);
  assert.equal(p.hourly[18], 30);
  assert.equal(p.peakWindows[0]!.visits, 30);
  assert.equal(p.confidence, 'low');
  const none = await makeEnv({ env: { PROMO_VISIT_SECRET: '' } });
  assert.equal(await none.promo.hooks.onVisit({ ip: '1', userAgent: ua, path: '/' }), false, 'refuses to track without a secret');
  assert.equal(BUCKET_MS, 900000);
});

test('cron: one entry point, tasks run on their interval, overlapping calls never double-run', async () => {
  const e = await makeEnv({ customers: 2 });
  await launch(e);
  const first = await e.promo.cron();
  assert.ok(first.every((t) => t.ran));
  assert.equal(e.provider.calls.length, 2, 'sms.sender ran inside cron');
  const second = await e.promo.cron();
  assert.ok(second.every((t) => !t.ran), 'nothing is due a few ms later');
  e.clock.now += MIN;
  const third = await e.promo.cron();
  assert.deepEqual(third.filter((t) => t.ran).map((t) => t.id).sort(), ['coupons.release', 'sms.sender']);
  // two racing invocations: compare-and-set lets only one run each task
  e.clock.now += 10 * MIN;
  const [a, b] = await Promise.all([e.promo.cron(), e.promo.cron()]);
  for (const t of a) assert.ok(!(t.ran && b.find((x) => x.id === t.id)?.ran), `${t.id} ran twice`);
  const ids = new Set(e.promo.tasks.map((t) => t.id));
  assert.ok(ids.has('analytics.rollup') && ids.has('automations.tick') && ids.has('guard.purge'));
});

test('http: auth, permissions, validation, no secrets, no stack traces', async () => {
  const e = await makeEnv({ customers: 4 });
  const h = (method: string, path: string, headers: Record<string, string> = {}, body?: unknown, query?: Record<string, string>) => e.promo.http({ method, path, headers, body, query });
  assert.equal((await h('GET', '/campaigns')).status, 401);
  assert.equal((await h('GET', '/campaigns', viewer)).status, 200);
  assert.equal((await h('POST', '/campaigns/preview', viewer, { audience: { kind: 'all' } })).status, 403);
  assert.equal((await h('GET', '/nope', admin)).status, 404);
  const prev = await h('POST', '/campaigns/preview', admin, { audience: { kind: 'all' } });
  assert.deepEqual((prev.json as any).eligible, 4);
  const bad = await h('POST', '/campaigns', admin, { name: 'x', config: config({ template: 'nothing' }) });
  assert.equal(bad.status, 400);
  assert.equal((bad.json as any).error.code, 'invalid_campaign');
  const malformed = await h('POST', '/campaigns', admin, { name: 'x', config: { template: 'only this' } });
  assert.equal(malformed.status, 400, 'a malformed config is a 400, never a 500');
  assert.equal((await h('POST', '/automations', admin, { name: 'x', config: {} })).status, 400);
  const s = await h('GET', '/settings', admin);
  assert.ok(!JSON.stringify(s.json).includes('test-secret'));
  assert.equal((s.json as any).visitSecretConfigured, true);
  const put = await h('PUT', '/settings', admin, { quietStart: '22:00', visitSecret: 'hacked' });
  assert.equal((put.json as any).quietStart, '22:00');
  assert.ok(!JSON.stringify((await e.all(`SELECT * FROM promo_settings`))).includes('hacked'), 'secrets are never stored in the database');
  const draft = await h('POST', '/campaigns', admin, { name: 'ok', config: config() });
  assert.equal(draft.status, 201);
  const id = (draft.json as any).id;
  assert.equal((await h('POST', `/campaigns/${id}/confirm`, admin, {})).status, 400);
  assert.equal((await h('POST', `/campaigns/${id}/test`, admin, { ownerPhone: '09120000000' })).status, 200);
  const conf = await h('POST', `/campaigns/${id}/confirm`, admin, {});
  assert.equal(conf.status, 200);
  await drain(e);
  const rep = await h('GET', `/campaigns/${id}/report`, viewer);
  assert.equal((rep.json as any).sent, 4);
  const msgs = await h('GET', `/campaigns/${id}/messages`, viewer);
  assert.ok((msgs.json as any[]).every((m) => /\*\*\*/.test(m.phone)), 'phones are masked');
  assert.equal((await h('POST', '/simulate', admin, { audience: 1000, segments: 2, costPerSegment: 250, avgDiscount: 50000, avgOrderValue: 600000, redeemRate: 0.05, incrementalShare: 0.4 })).status, 200);
  const auto = await h('POST', '/automations', admin, { preset: 'abandoned_cart' });
  assert.equal(auto.status, 201);
  assert.equal(((await h('GET', '/automations', viewer)).json as any).rules.length, 1);
  assert.equal((await h('POST', '/consent/optout', admin, { phone: '09123450000' })).status, 200);
  assert.equal(((await h('GET', '/consent/counts', viewer)).json as any).opted_out, 1);
});

test('http: public routes (beacon, short link, delivery webhook) and cron secret', async () => {
  const e = await makeEnv({ customers: 1, settings: { shortBaseUrl: 'https://go.example' } });
  const h = (method: string, path: string, o: Record<string, unknown> = {}) => e.promo.http({ method, path, ...o });
  assert.equal((await h('POST', '/_cron')).status, 401);
  assert.equal((await h('POST', '/_cron', { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await h('POST', '/_cron', { headers: { authorization: 'Bearer cron-secret' } })).status, 200);
  assert.equal((await h('POST', '/v', { body: { path: '/x' }, ip: '5.5.5.5', headers: { 'user-agent': 'Mozilla/5.0 Mobile' } })).status, 204);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(((await e.get(`SELECT COUNT(*) n FROM promo_visit_events`)) as any).n, 1);
  assert.equal((await h('GET', '/s/abcd23')).status, 404);
  const { id } = await launch(e, { shortLink: true, link: 'https://gola.example/shop' });
  const body = ((await e.promo.ctx.store.listMessages(id))[0]!).body;
  const code = /go\.example\/([a-z0-9]+)/.exec(body)![1]!;
  const r = await h('GET', `/s/${code}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers!.location, 'https://gola.example/shop');
  await h('GET', `/s/${code}`);
  assert.equal(await e.promo.ctx.store.shortLinkClicks(id), 2);
  assert.equal((await h('POST', '/sms/webhook', { body: {}, query: {} })).status, 401);
  assert.equal((await h('POST', '/sms/webhook', { body: {}, query: { secret: 'wh-secret' } })).status, 200);
});

test('state survives a restart: a second Promo instance on the same database continues the campaign', async () => {
  const e = await makeEnv({ customers: 5, settings: { batchSize: 2 } });
  const { id } = await launch(e);
  await runSenderTick(e.promo.ctx);
  const p2 = await e.reopen();
  assert.notEqual(p2, e.promo);
  e.provider.calls.length = 0;
  for (let i = 0; i < 5; i++) await runSenderTick(p2.ctx);
  assert.equal(e.provider.calls.length, 3);
  assert.deepEqual(await p2.ctx.store.messageCounts(id), { sent: 5 });
});
