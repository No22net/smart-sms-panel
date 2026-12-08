// Runnable end-to-end demo with the log provider and an in-memory SQLite database (nothing is sent anywhere).
//   cd core/ts && npm install && npx tsx ../../examples/demo.mts
import { DatabaseSync } from 'node:sqlite';
import { createPromo, fromSqlite, LogProvider, normaliseIranMobile, codes } from '../core/ts/src/index';

const T0 = Date.parse('2026-12-08T09:00:00Z'); // 12:30 in Tehran
let now = T0;
const customers = Array.from({ length: 5 }, (_, i) => ({ id: `u${i}`, name: `Sara${i}`, phone: `0912345000${i}` }));
const sent: string[] = [];
const promo = await createPromo({
  db: fromSqlite(new DatabaseSync(':memory:')),
  host: { findAudience: async () => customers, getCustomer: async (id) => customers.find((c) => c.id === id) ?? null },
  provider: new LogProvider((m) => sent.push(`${m.to}: ${m.text}`)),
  settings: { shopName: 'Gola', currency: 'Toman', costPerSegment: 250 },
  env: { PROMO_CRON_SECRET: 'x'.repeat(32) },
  now: () => now,
  authorizeAdmin: () => ({ actor: 'owner', permissions: ['promo.marketing', 'promo.view'] }),
});
await promo.migrate();
for (const c of customers) await promo.ctx.store.recordOptIn(`c${c.id}`, { phone: normaliseIranMobile(c.phone)!, customerId: c.id, source: 'signup', textVersion: 'v1', now });

const api = async (method: string, path: string, body?: unknown) => (await promo.http({ method, path, body, headers: {} })).json as any;
const draft = await api('POST', '/campaigns', {
  name: 'Tonight only',
  config: {
    audience: { kind: 'all' }, offer: { kind: 'shipping_free' }, holdoutPercent: 0,
    schedule: { tz: 'Asia/Tehran', windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: '18:00', end: '22:00' }] },
    template: '{name} عزیز، {offer} با کد {code} فقط {window} تا {expiry} {optout}', validUntil: T0 + 3 * 86_400_000,
  },
});
console.log('draft:', draft.id, draft.status);
await api('POST', `/campaigns/${draft.id}/test`, { ownerPhone: '09120000000' });
console.log('confirm:', await api('POST', `/campaigns/${draft.id}/confirm`, {}));
console.log('cron:', (await promo.cron()).filter((t) => t.ran).map((t) => t.id).join(', '));
console.log(`\n${sent.length - 1} campaign messages + 1 test (log only):\n` + sent.slice(0, 2).join('\n'));

const code = /([2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z])/.exec(sent[1]!)![1]!;
console.log('\n--- shopper applies the code at 17:59 and 18:30 (Tehran) ---');
now = Date.parse('2026-12-08T14:29:00Z');
const cart = { subtotal: 900_000, shipping: 90_000 };
console.log('17:59 ->', await promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o1', cart }));
now = Date.parse('2026-12-08T15:00:00Z');
console.log('18:30 ->', await promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o1', cart }));
await promo.hooks.onOrder({ type: 'paid', orderId: 'o1', customerId: 'u0', total: 900_000, code, discountTotal: 90_000 });
console.log('second use ->', await promo.hooks.onCouponApply({ code, customerId: 'u0', orderId: 'o2', cart }));
console.log('\nreport:', JSON.stringify(await api('GET', `/campaigns/${draft.id}/report`), null, 1));
console.log('example code check:', codes.verify(code));
