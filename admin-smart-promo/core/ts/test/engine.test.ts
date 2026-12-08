import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, launch, config, fatal, permanent, retryable, T0, MIN, DAY, WINDOW_1822, TEMPLATE } from './harness';
import { applyCoupon, confirmPayment } from '../src/engine/coupons';
import { runSenderTick, recoverStuck, reconcile } from '../src/engine/sender';
import { campaignReport, previewAudience, createDraft, testSend, confirmCampaign, cancelCampaign, pauseCampaign, resumeCampaign } from '../src/engine/campaign';
import { format } from '../src/codes';
import { DDL } from '../src/db/schema';
import { normaliseIranMobile } from '../src/phone';
import { PromoError } from '../src/engine/context';

const IN_WINDOW = Date.parse('2026-12-08T15:00:00Z'); // 18:30 Tehran
const OUT_WINDOW = Date.parse('2026-12-08T18:30:00Z'); // 22:00 Tehran

async function sendAll(e: Awaited<ReturnType<typeof makeEnv>>) {
  for (let i = 0; i < 20; i++) if ((await runSenderTick(e.promo.ctx)).claimed === 0) break;
}
async function codeOf(e: Awaited<ReturnType<typeof makeEnv>>, customerId: string) {
  const row = (await e.get(`SELECT code FROM promo_coupons WHERE customer_id = ? AND is_test = 0`, customerId)) as { code: string };
  return format(row.code);
}

test('migrate: creates every module table once and is idempotent', async () => {
  const e = await makeEnv();
  const again = await e.promo.migrate();
  assert.deepEqual(again.slice(0, 2), ['core', 'analytics']);
  const tables = await e.tables();
  for (const stmts of Object.values(DDL)) for (const s of stmts) { const m = /CREATE TABLE IF NOT EXISTS (\w+)/.exec(s); if (m) assert.ok(tables.includes(m[1]!), m[1]); }
  const meta = (await e.get(`SELECT v FROM promo_meta WHERE k = 'module:coupons'`)) as { v: string };
  assert.equal(JSON.parse(meta.v).version, '1.0.0');
});

test('audience preview: consent is mandatory, reasons are counted', async () => {
  const e = await makeEnv({ customers: 6, optIn: false });
  const { normaliseIranMobile: n } = await import('../src/phone');
  const s = e.promo.ctx.store;
  await s.recordOptIn('a', { phone: n(e.host.customers[0]!.phone)!, source: 'signup', textVersion: 'v1', now: T0 });
  await s.recordOptIn('b', { phone: n(e.host.customers[1]!.phone)!, source: 'signup', textVersion: 'v1', now: T0 });
  await s.recordOptOut('c', n(e.host.customers[1]!.phone)!, T0); // opted in then out
  e.host.customers[2]!.phone = '021123'; // invalid
  e.host.customers[3]!.phone = e.host.customers[0]!.phone; // duplicate of #0
  const p = await previewAudience(e.promo.ctx, { kind: 'all' });
  assert.equal(p.candidates, 6);
  assert.equal(p.eligible.length, 1);
  assert.deepEqual(p.excluded, { invalid_number: 1, duplicate_phone: 1, opted_out: 1, no_consent: 2 });
});

test('opt-out is sticky: an import cannot re-subscribe', async () => {
  const e = await makeEnv({ customers: 1, optIn: false });
  const s = e.promo.ctx.store;
  const ph = normaliseIranMobile(e.host.customers[0]!.phone)!;
  assert.equal(await s.recordOptIn('1', { phone: ph, source: 'import', textVersion: 'v1', now: T0 }), 'opted_in');
  await s.recordOptOut('2', ph, T0 + 1);
  assert.equal(await s.recordOptIn('3', { phone: ph, source: 'import', textVersion: 'v1', now: T0 + 2 }), 'sticky_opted_out');
  assert.equal((await s.getConsent(ph))?.status, 'opted_out');
});

test('campaign safety gates: validation, test-send required, quiet hours, threshold, daily cap', async () => {
  const e = await makeEnv({ customers: 3, settings: { confirmThreshold: 2, dailyCap: 100 } });
  const c = e.promo.ctx;
  await assert.rejects(createDraft(c, { name: 'x', config: config({ offer: { kind: 'order_percent', value: 10 } }), actor: 'o' }), /cap/);
  await assert.rejects(createDraft(c, { name: 'x', config: config({ template: 'no code here' }), actor: 'o' }), /\{code\}/);
  await assert.rejects(createDraft(c, { name: 'x', config: config({ validUntil: T0 - 1 }), actor: 'o' }), /future/);
  await assert.rejects(createDraft(c, { name: 'x', config: config({ sendAt: Date.parse('2026-12-08T19:00:00Z') }), actor: 'o' }), /quiet hours/); // 22:30 Tehran
  const d = await createDraft(c, { name: 'x', config: config(), actor: 'o' });
  await assert.rejects(confirmCampaign(c, { campaignId: d.id, actor: 'o' }), (err: any) => err.code === 'test_send_required');
  await testSend(c, { campaignId: d.id, ownerPhone: '09120000000', actor: 'o' });
  await assert.rejects(confirmCampaign(c, { campaignId: d.id, actor: 'o' }), (err: any) => err.code === 'confirmation_required' && err.detail.recipients === 3);
  await assert.rejects(confirmCampaign(c, { campaignId: d.id, actor: 'o', confirmRecipients: 2 }), (err: any) => err.code === 'confirmation_required');
  const s = await confirmCampaign(c, { campaignId: d.id, actor: 'o', confirmRecipients: 3 });
  assert.equal(s.recipients, 3);
  await assert.rejects(confirmCampaign(c, { campaignId: d.id, actor: 'o', confirmRecipients: 3 }), (err: any) => err.code === 'bad_state');
  // a second campaign would exceed the cap
  e.promo.ctx.baseSettings.dailyCap = 4;
  const d2 = await createDraft(c, { name: 'y', config: config(), actor: 'o' });
  await testSend(c, { campaignId: d2.id, ownerPhone: '09120000000', actor: 'o' });
  await assert.rejects(confirmCampaign(c, { campaignId: d2.id, actor: 'o', confirmRecipients: 3 }), (err: any) => err.code === 'daily_cap');
});

test('test send goes only to the owner and uses a flagged coupon', async () => {
  const e = await makeEnv({ customers: 2 });
  const c = e.promo.ctx;
  const d = await createDraft(c, { name: 'x', config: config(), actor: 'o' });
  const r = await testSend(c, { campaignId: d.id, ownerPhone: '0912 000 0000', actor: 'o' });
  assert.equal(e.provider.calls.length, 1);
  assert.equal(e.provider.calls[0]!.to, '+989120000000');
  assert.match(r.body, /لغو 11/);
  const row = (await e.get(`SELECT is_test, status FROM promo_coupons`)) as { is_test: number; status: string };
  assert.deepEqual({ ...row }, { is_test: 1, status: 'issued' });
});

test('full flow: confirm queues + reserves; sender sends; coupons become issued; campaign completes; report', async () => {
  const e = await makeEnv({ customers: 7, settings: { batchSize: 3 } });
  const { id, summary } = await launch(e);
  assert.equal(summary.recipients, 7);
  assert.equal(summary.estimatedCost, 7 * summary.segmentsPerMessage * 250);
  let counts = (await e.all(`SELECT status, COUNT(*) n FROM promo_coupons WHERE is_test = 0 GROUP BY status`)) as any[];
  assert.deepEqual(counts.map((r) => [r.status, r.n]), [['reserved', 7]]);
  const t1 = await runSenderTick(e.promo.ctx);
  assert.equal(t1.sent, 3);
  await sendAll(e);
  assert.equal(e.provider.calls.length, 7);
  assert.equal(new Set(e.provider.calls.map((c) => c.ref)).size, 7, 'one provider call per message');
  counts = (await e.all(`SELECT status, COUNT(*) n FROM promo_coupons WHERE is_test = 0 GROUP BY status`)) as any[];
  assert.deepEqual(counts.map((r) => [r.status, r.n]), [['issued', 7]]);
  assert.equal((await e.promo.ctx.store.getCampaign(id))?.status, 'completed');
  const body = e.provider.calls[0]!.text;
  assert.match(body, /Cust\d/);
  assert.match(body, /18:00-22:00/);
  assert.match(body, /لغو 11$/);
  const rep = await campaignReport(e.promo.ctx, id);
  assert.equal(rep.sent, 7);
  assert.equal(rep.smsCost, 7 * summary.segmentsPerMessage * 250);
});

test('quiet hours are re-checked at send time', async () => {
  const e = await makeEnv({ customers: 2 });
  await launch(e);
  e.clock.now = Date.parse('2026-12-08T18:00:00Z'); // 21:30 Tehran
  const t = await runSenderTick(e.promo.ctx);
  assert.equal(t.quiet, true);
  assert.equal(e.provider.calls.length, 0);
  e.clock.now = Date.parse('2026-12-09T05:30:00Z'); // 09:00 Tehran next day
  assert.equal((await runSenderTick(e.promo.ctx)).sent, 2);
});

test('scheduled campaign waits for sendAt', async () => {
  const e = await makeEnv({ customers: 2 });
  await launch(e, { sendAt: T0 + 2 * 60 * MIN });
  assert.equal((await runSenderTick(e.promo.ctx)).claimed, 0);
  e.clock.now = T0 + 2 * 60 * MIN + 1;
  assert.equal((await runSenderTick(e.promo.ctx)).sent, 2);
});

test('opt-out after confirm is honoured at send time (skipped, coupon voided)', async () => {
  const e = await makeEnv({ customers: 3 });
  const { id } = await launch(e);
  await e.promo.ctx.store.recordOptOut('x', normaliseIranMobile(e.host.customers[1]!.phone)!, T0 + 1);
  await sendAll(e);
  assert.equal(e.provider.calls.length, 2);
  const m = await e.promo.ctx.store.messageCounts(id);
  assert.deepEqual(m, { sent: 2, skipped: 1 });
  await reconcile(e.promo.ctx);
  const c = (await e.all(`SELECT status, COUNT(*) n FROM promo_coupons WHERE is_test = 0 GROUP BY status ORDER BY status`)) as any[];
  assert.deepEqual(c.map((r) => [r.status, r.n]), [['issued', 2], ['void', 1]]);
});

test('provider errors: permanent fails+voids, retryable backs off then fails, fatal pauses and keeps everything queued', async () => {
  const e = await makeEnv({ customers: 3, settings: { maxAttempts: 2 } });
  const { id } = await launch(e);
  e.provider.behaviour = (n, to) => { if (to === normaliseIranMobile(e.host.customers[0]!.phone)) permanent(); if (to === normaliseIranMobile(e.host.customers[1]!.phone)) retryable(); };
  const t1 = await runSenderTick(e.promo.ctx);
  assert.deepEqual([t1.sent, t1.failed, t1.requeued], [1, 1, 1]);
  assert.equal((await runSenderTick(e.promo.ctx)).claimed, 0, 'backoff holds the retry back');
  e.clock.now += 2 * MIN;
  const t2 = await runSenderTick(e.promo.ctx);
  assert.deepEqual([t2.claimed, t2.failed], [1, 1], 'attempt 2 of 2 fails permanently');
  const m = await e.promo.ctx.store.messageCounts(id);
  assert.deepEqual(m, { sent: 1, failed: 2 });
  await e.promo.ctx.store.voidCouponsOfFailedMessages();
  const v = (await e.get(`SELECT COUNT(*) n FROM promo_coupons WHERE status = 'void'`)) as any;
  assert.equal(v.n, 2);

  const f = await makeEnv({ customers: 4 });
  const L = await launch(f);
  f.provider.behaviour = (n) => { if (n === 2) fatal(); };
  const r = await runSenderTick(f.promo.ctx);
  assert.equal(r.sent, 1);
  assert.match(r.paused ?? '', /no credit/);
  const camp = await f.promo.ctx.store.getCampaign(L.id);
  assert.equal(camp?.status, 'paused');
  assert.match(camp?.pausedReason ?? '', /provider fatal/);
  assert.deepEqual(await f.promo.ctx.store.messageCounts(L.id), { sent: 1, queued: 3 }, 'nothing was failed or lost');
  const before = f.provider.calls.length;
  assert.equal((await runSenderTick(f.promo.ctx)).claimed, 0, 'paused campaigns are not sent');
  f.provider.behaviour = () => {};
  assert.equal(await resumeCampaign(f.promo.ctx, L.id, 'owner'), true);
  await sendAll(f);
  assert.equal(f.provider.calls.length - before, 3);
  assert.deepEqual(await f.promo.ctx.store.messageCounts(L.id), { sent: 4 });
});

test('crash safety: stuck rows are requeued only when the provider de-duplicates, otherwise marked unknown (never resent)', async () => {
  for (const dedupe of [true, false]) {
    const e = await makeEnv({ customers: 3, supportsClientRef: dedupe, settings: { stuckMinutes: 10 } });
    const { id } = await launch(e);
    await e.promo.ctx.store.claimQueued(10, e.clock.now, 'dead-worker'); // worker claimed then died
    assert.equal((await runSenderTick(e.promo.ctx)).claimed, 0);
    e.clock.now += 11 * MIN;
    assert.equal(await recoverStuck(e.promo.ctx), 3);
    await sendAll(e);
    if (dedupe) assert.equal(e.provider.calls.length, 3, 'requeued and sent once');
    else {
      assert.equal(e.provider.calls.length, 0, 'never double-sent');
      assert.deepEqual(await e.promo.ctx.store.messageCounts(id), { unknown: 3 });
    }
  }
});

test('re-running confirm side effects is harmless: unique (campaign, customer) key', async () => {
  const e = await makeEnv({ customers: 3 });
  const { id } = await launch(e);
  const st = e.promo.ctx.store;
  const msg = (await st.listMessages(id))[0]!;
  const again = await st.insertMessageWithCoupon({ ...msg, id: 'dup', couponId: 'dupc' }, { id: 'dupc', code: 'ZZZZZZZZZ', customerId: msg.customerId, campaignId: id, rules: { offer: { kind: 'shipping_free' }, schedule: { tz: 'Asia/Tehran', windows: [] } }, validFrom: null, validUntil: null, status: 'reserved', heldUntil: null, heldOrderId: null, redeemedAt: null, redeemedOrderId: null, isTest: false, createdAt: T0 });
  assert.equal(again, false);
  assert.equal(await st.getCouponByCode('ZZZZZZZZZ'), null, 'no orphan coupon');
});

test('coupon lifecycle: window, ownership, hold, race, redeem, release, cancel', async () => {
  const e = await makeEnv({ customers: 2 });
  await launch(e);
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  const cart = { subtotal: 900_000, shipping: 80_000 };
  const apply = (over: any = {}) => applyCoupon(e.promo.ctx, { code, customerId: 'u0', orderId: 'o1', cart, ...over });

  e.clock.now = Date.parse('2026-12-08T14:29:00Z'); // 17:59
  assert.deepEqual(await apply().then((r) => (r.ok ? 'ok' : r.reason)), 'outside_hours');
  const r0 = (await apply()) as any;
  assert.equal(r0.detail.nextOpening, Date.parse('2026-12-08T14:30:00Z'));
  e.clock.now = IN_WINDOW;
  assert.equal((await apply({ customerId: 'u1' }) as any).reason, 'not_yours');
  assert.equal((await apply({ customerId: null }) as any).reason, 'not_found');
  assert.equal((await apply({ code: 'garbage' }) as any).reason, 'invalid_format');
  const r1 = (await apply()) as any;
  assert.equal(r1.ok, true);
  assert.equal(r1.discount.total, 80_000);
  assert.equal(((await apply()) as any).ok, true, 'same order re-applying is idempotent');
  assert.equal((await apply({ orderId: 'o2' }) as any).reason, 'on_hold');
  e.clock.now = IN_WINDOW + 16 * MIN; // hold lapsed (still inside the window)
  assert.equal(await e.promo.ctx.store.releaseExpiredHolds(e.clock.now), 1);
  assert.equal(((await apply({ orderId: 'o2' })) as any).ok, true, 'free again after the hold lapsed');
  assert.equal(await confirmPayment(e.promo.ctx, { code, orderId: 'o2', discountTotal: 80_000, orderTotal: 900_000 }), true);
  assert.equal((await apply({ orderId: 'o3' }) as any).reason, 'already_used');
  assert.equal(await confirmPayment(e.promo.ctx, { code, orderId: 'o2' }), false, 'cannot redeem twice');
  // redeem does NOT re-check the window: apply at 21:58, pay at 22:03
  const code1 = await codeOf(e, 'u1');
  e.clock.now = Date.parse('2026-12-08T18:28:00Z');
  assert.equal(((await applyCoupon(e.promo.ctx, { code: code1, customerId: 'u1', orderId: 'p1', cart })) as any).ok, true);
  e.clock.now = Date.parse('2026-12-08T18:33:00Z');
  assert.equal(await confirmPayment(e.promo.ctx, { code: code1, orderId: 'p1' }), true);
});

test('two simultaneous redemptions: exactly one wins', async () => {
  const e = await makeEnv({ customers: 1 });
  await launch(e);
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  e.clock.now = IN_WINDOW;
  const cart = { subtotal: 500_000, shipping: 50_000 };
  const results = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((o) => applyCoupon(e.promo.ctx, { code, customerId: 'u0', orderId: o, cart })));
  assert.equal(results.filter((r) => r.ok).length, 1);
  const row = (await e.get(`SELECT status FROM promo_coupons WHERE is_test = 0`)) as any;
  assert.equal(row.status, 'held');
});

test('payment failure releases immediately; cancellation restores only within validity', async () => {
  const e = await makeEnv({ customers: 1 });
  await launch(e, { validUntil: T0 + 2 * DAY });
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  const cart = { subtotal: 500_000, shipping: 50_000 };
  e.clock.now = IN_WINDOW;
  await e.promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o1', cart });
  await e.promo.hooks.onOrder({ type: 'failed', orderId: 'o1' });
  assert.equal(((await e.get(`SELECT status FROM promo_coupons WHERE is_test = 0`)) as any).status, 'issued');
  await e.promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o2', cart });
  await e.promo.hooks.onOrder({ type: 'paid', orderId: 'o2', customerId: 'u0', total: 500_000, code, discountTotal: 50_000 });
  assert.equal(((await e.get(`SELECT status FROM promo_coupons WHERE is_test = 0`)) as any).status, 'redeemed');
  await e.promo.hooks.onOrder({ type: 'cancelled', orderId: 'o2' });
  assert.equal(((await e.get(`SELECT status FROM promo_coupons WHERE is_test = 0`)) as any).status, 'issued', 'restored: still valid');
  await e.promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o3', cart });
  await e.promo.hooks.onOrder({ type: 'paid', orderId: 'o3', customerId: 'u0', total: 1, code });
  e.clock.now = T0 + 3 * DAY;
  await e.promo.hooks.onOrder({ type: 'cancelled', orderId: 'o3' });
  assert.equal(((await e.get(`SELECT status FROM promo_coupons WHERE is_test = 0`)) as any).status, 'redeemed', 'expired code stays redeemed');
});

test('expiry job marks lapsed codes expired; applying them is rejected', async () => {
  const e = await makeEnv({ customers: 1 });
  await launch(e, { validUntil: T0 + DAY });
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  e.clock.now = T0 + DAY + 1;
  assert.equal(await e.promo.ctx.store.expireCoupons(e.clock.now), 2, 'the customer code and the owner test code');
  const r = await applyCoupon(e.promo.ctx, { code, customerId: 'u0', orderId: 'o', cart: { subtotal: 1, shipping: 1 } });
  assert.deepEqual([r.ok, (r as any).reason], [false, 'expired']);
});

test('discount caps and bases are enforced end to end', async () => {
  const e = await makeEnv({ customers: 1 });
  await launch(e, { offer: { kind: 'order_percent', value: 50, maxDiscount: 100_000, minOrder: 400_000 }, schedule: { tz: 'Asia/Tehran', windows: [] } });
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  const r1 = (await applyCoupon(e.promo.ctx, { code, customerId: 'u0', orderId: 'a', cart: { subtotal: 300_000, shipping: 0 } })) as any;
  assert.equal(r1.reason, 'min_order');
  const r2 = (await applyCoupon(e.promo.ctx, { code, customerId: 'u0', orderId: 'a', cart: { subtotal: 1_000_000, shipping: 0 } })) as any;
  assert.equal(r2.discount.total, 100_000);
});

test('guard: coupon apply is rate limited per session and per account', async () => {
  const e = await makeEnv({ customers: 1, settings: { applyPerMinute: 3, applyPerDay: 50 } });
  const input = { code: 'AAAA-BBBB-C', customerId: 'u0', orderId: 'o', cart: { subtotal: 1, shipping: 1 }, sessionKey: 's1' };
  const reasons: string[] = [];
  for (let i = 0; i < 5; i++) reasons.push(String(((await applyCoupon(e.promo.ctx, input)) as any).reason));
  assert.deepEqual(reasons, ['invalid_format', 'invalid_format', 'invalid_format', 'rate_limited', 'rate_limited']);
  e.clock.now += 61_000;
  assert.equal(((await applyCoupon(e.promo.ctx, input)) as any).reason, 'invalid_format');
  const off = await makeEnv({ customers: 1, settings: { applyPerMinute: 1 }, modules: ['coupons', 'consent', 'sms', 'analytics', 'campaigns'] });
  for (let i = 0; i < 4; i++) assert.notEqual(((await applyCoupon(off.promo.ctx, input)) as any).reason, 'rate_limited');
});

test('cancel campaign: skips unsent messages and voids their coupons', async () => {
  const e = await makeEnv({ customers: 5, settings: { batchSize: 2 } });
  const { id } = await launch(e);
  await runSenderTick(e.promo.ctx);
  assert.equal(await pauseCampaign(e.promo.ctx, id, 'owner'), true);
  const r = await cancelCampaign(e.promo.ctx, id, 'owner');
  assert.deepEqual(r, { skipped: 3, voided: 3 });
  assert.equal((await e.promo.ctx.store.getCampaign(id))?.status, 'cancelled');
  await sendAll(e);
  assert.equal(e.provider.calls.length, 2);
});

test('holdout + uplift: holdout members get no SMS and no code; report compares conversion', async () => {
  const e = await makeEnv({ customers: 400 });
  const { id, summary } = await launch(e, { holdoutPercent: 20 }, { confirmRecipients: 400 });
  assert.equal(summary.holdout + summary.recipients, 400);
  assert.ok(summary.holdout > 50 && summary.holdout < 110, `holdout ${summary.holdout}`);
  assert.equal(((await e.get(`SELECT COUNT(*) n FROM promo_coupons WHERE is_test = 0`)) as any).n, summary.recipients);
  await sendAll(e);
  assert.equal(e.provider.calls.length, summary.recipients);
  const hold = (await e.promo.ctx.store.customersOfCampaign(id, ['holdout'])).map((x) => x.customerId);
  const treated = (await e.promo.ctx.store.customersOfCampaign(id, ['sent'])).map((x) => x.customerId);
  // treated buy at ~30%, holdout at ~10%
  treated.forEach((cid, i) => { if (i % 10 < 3) e.host.orders.push({ id: `t${i}`, customerId: cid, at: T0 + 1000 + i, total: 600_000 }); });
  hold.forEach((cid, i) => { if (i % 10 < 1) e.host.orders.push({ id: `h${i}`, customerId: cid, at: T0 + 1000 + i, total: 600_000 }); });
  e.clock.now = T0 + DAY;
  const rep = await campaignReport(e.promo.ctx, id);
  assert.ok(rep.uplift);
  assert.ok(rep.uplift!.liftPoints > 10 && rep.uplift!.liftPoints < 30, `lift ${rep.uplift!.liftPoints}`);
  assert.equal(rep.uplift!.significant, true);
  assert.ok(rep.uplift!.ci95[0] > 0);
});

test('A/B variants split the audience and use their own template', async () => {
  const e = await makeEnv({ customers: 60 });
  const { id } = await launch(e, { variants: [{ id: 'A', weight: 1 }, { id: 'B', weight: 1 }], templates: { A: TEMPLATE, B: 'B-VERSION {name} {code} {optout}' } }, { confirmRecipients: 60 });
  await sendAll(e);
  const a = e.provider.calls.filter((c) => !c.text.startsWith('B-VERSION')).length;
  const b = e.provider.calls.filter((c) => c.text.startsWith('B-VERSION')).length;
  assert.equal(a + b, 60);
  assert.ok(a > 15 && b > 15, `split ${a}/${b}`);
  const rep = await campaignReport(e.promo.ctx, id);
  assert.deepEqual(rep.variants.map((v) => v.variant).sort(), ['A', 'B']);
});

test('experiments / shortlinks modules can be switched off', async () => {
  const e = await makeEnv({ customers: 1, modules: ['campaigns'] });
  await assert.rejects(createDraft(e.promo.ctx, { name: 'x', config: config({ holdoutPercent: 10 }), actor: 'o' }), /experiments module/);
  await assert.rejects(createDraft(e.promo.ctx, { name: 'x', config: config({ shortLink: true }), actor: 'o' }), /shortlinks module/);
  assert.ok(!e.promo.modules.includes('experiments'));
  assert.ok(e.promo.modules.includes('sms'), 'dependencies are pulled in');
});

test('revenue, discount and ROI from redeemed codes', async () => {
  const e = await makeEnv({ customers: 2 });
  const { id } = await launch(e, { schedule: { tz: 'Asia/Tehran', windows: [] } });
  await sendAll(e);
  const code = await codeOf(e, 'u0');
  await e.promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o1', cart: { subtotal: 900_000, shipping: 90_000 } });
  await e.promo.hooks.onOrder({ type: 'paid', orderId: 'o1', customerId: 'u0', total: 900_000, code, discountTotal: 90_000 });
  const rep = await campaignReport(e.promo.ctx, id);
  assert.equal(rep.codesRedeemed, 1);
  assert.equal(rep.redemptionRate, 50);
  assert.equal(rep.revenueFromCodes, 900_000);
  assert.equal(rep.discountGiven, 90_000);
  assert.ok(rep.roi !== null && rep.roi > 5);
});
