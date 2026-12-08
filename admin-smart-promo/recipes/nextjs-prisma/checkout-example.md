# Checkout integration (server side) - the 4 hooks

```ts
import { promo } from '@/promo';

// 1) every page view (or use <PromoBeacon /> and skip this)
//    await (await promo()).hooks.onVisit({ ip, userAgent, path, referer })

// 2) the shopper types a code (server action / route handler)
export async function applyCode(code: string, orderId: string, userId: string, cart: { subtotal: number; shipping: number }, sessionId: string) {
  const r = await (await promo()).hooks.onCouponApply({ code, customerId: userId, orderId, cart, sessionKey: sessionId });
  if (!r.ok) return { error: r.reason, detail: r.detail };     // show a message per reason; never decide validity in the browser
  return { discount: r.discount, holdUntil: r.holdUntil };      // subtract r.discount.total from the server-side order total
}

// 3) payment result (gateway callback)
await (await promo()).hooks.onOrder({ type: 'paid', orderId, customerId: userId, total, code, discountTotal });
await (await promo()).hooks.onOrder({ type: 'failed', orderId });       // releases the code immediately
await (await promo()).hooks.onOrder({ type: 'cancelled', orderId });    // restores it only while still valid

// 4) logged-in customer's cart changed (abandoned-cart automation)
await (await promo()).hooks.onCartChanged({ customerId: userId, cartId });
```

Cron (one line, every minute):
`curl -fsS -X POST -H "Authorization: Bearer $PROMO_CRON_SECRET" https://your-site/api/promo/_cron`
(Vercel Cron sends `Authorization: Bearer $CRON_SECRET` on GET: set `PROMO_CRON_SECRET` to the same value; check your plan's cron frequency limit.)
