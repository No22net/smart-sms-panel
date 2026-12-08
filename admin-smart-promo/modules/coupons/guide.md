# coupons - one-time, time-windowed, per-customer codes

## Host integration (2 hooks)
1. Checkout: `await promo.hooks.onCouponApply({ code, customerId, orderId, cart: { subtotal, shipping, isFirstOrder?, hasOtherCoupon? }, sessionKey? })`
   -> `{ ok: true, discount: { shipping, items, total }, holdUntil }` or `{ ok: false, reason }`. Show the reason to the shopper; **never** compute validity in the browser. Subtract `discount` server-side when you build the order total.
2. Order lifecycle: `promo.hooks.onOrder({ type: 'paid', orderId, customerId, total, code, discountTotal })`, `{ type: 'failed', orderId }`, `{ type: 'cancelled', orderId }`.

## Rules the engine enforces (do not re-implement them)
format+check char -> exists -> status -> ownership -> validity dates -> **time window (shop timezone, overnight-safe)** -> offer rules -> atomic hold. The window is checked at hold time only; a payment that completes after the window closes still redeems.
Hold = 15 min (`holdMinutes`). Failed payment releases immediately; cancellations restore the code only while it is inside `validUntil`.

## Verify
- [ ] Code works at the first minute of its window and fails 1 minute before/after (see `vectors/windows.json`).
- [ ] Two simultaneous applies of one code: exactly one succeeds.
- [ ] A code issued to customer A is rejected for B; a logged-out shopper learns nothing (`not_found`).
