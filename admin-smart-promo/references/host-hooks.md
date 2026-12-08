# The 4 host hooks

| Hook | Call it when | Returns |
|---|---|---|
| `onVisit({ ip, userAgent, path, referer? })` | every public page view (or use the beacon `POST /v`) | `boolean` (never throws) |
| `onCouponApply({ code, customerId, orderId, cart, sessionKey? })` | the shopper submits a code at checkout | `{ ok, discount:{shipping,items,total}, holdUntil }` or `{ ok:false, reason, detail? }` |
| `onOrder({ type:'paid'\|'failed'\|'cancelled', orderId, ... })` | payment gateway result / cancellation | `void` |
| `onCartChanged({ customerId, cartId })` | a logged-in customer's cart changed | `void` |

`cart` = `{ subtotal, shipping, isFirstOrder?, hasOtherCoupon? }`, integers in the shop's smallest unit.
Reasons: `invalid_format, not_found, already_used, expired, not_yours, not_started, outside_hours, on_hold, min_order, first_order_only, not_stackable, nothing_to_discount, rate_limited`. `outside_hours` carries `detail.nextOpening` (epoch ms) so the UI can say when the code starts working.
Rules: subtract `discount.total` server-side; pass the same `orderId` for re-applies (idempotent); on `paid` pass `code`, `total`, `discountTotal` (they feed the ROI report).
`HostAdapter` (implemented once in `promo/host.ts`): `findAudience(filter)`, `getCustomer(id)`, optional `ordersBetween(from,to)` (paid orders; needed for the orders overlay, uplift and reports), optional `customersWithBirthday(month,day)`.
