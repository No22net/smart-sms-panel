# Coupon engine

One **unique, one-time** code per customer, usable only inside **owner-defined time windows**.

## Contents
1. Offer types  2. Data model  3. Code generation  4. Validation order  5. Time windows  6. Two-phase redemption  7. Checkout integration  8. Errors shown to the shopper  9. Abuse protection  10. Refunds/cancellations

## 1. Offer types
Every offer has a **scope** (what it discounts) and a **calculation**:

| kind | scope | discount = |
|---|---|---|
| `shipping_free` | shipping | the full shipping cost |
| `shipping_percent` | shipping | `min(shipping * pct/100, cap)` |
| `shipping_fixed` | shipping | `min(value, shipping)` |
| `order_percent` | items | `min(subtotal * pct/100, cap)` |
| `order_fixed` | items | `min(value, subtotal)` |

Optional rules on any kind: `min_order_amount`, `first_order_only`, `stackable` (default false).
Rules: integers only (smallest currency unit), round **down**, never negative, never above the base it applies to, `cap` is mandatory for percent kinds (owner may set it very high, but must choose it). Evaluate `min_order_amount` on the subtotal **before** the discount.
Easy extensions later: `buy_x_get_y`, `free_gift`, `tiered`.

## 2. Data model (generic SQL)
```
coupons(
  id pk, code varchar(20) unique not null,
  customer_id fk not null,            -- binding: only this customer can use it
  campaign_id fk null,
  kind varchar(24), value int null, max_discount int null, min_order int null,
  rules_snapshot json,                -- windows, timezone, stackable, first_order_only: frozen at issue time
  valid_from timestamp null, valid_until timestamp null,   -- absolute bounds (UTC)
  status varchar(10),                 -- reserved(batch-created, not yet sent) | issued | held | redeemed | expired | void
  held_until timestamp null, held_order_id fk null,
  issued_at, redeemed_at, redeemed_order_id fk null,
  created_at)
  index(customer_id), index(campaign_id, status)

coupon_attempts(id, code_tried varchar(20), customer_id null, result varchar(24), reason varchar(40), at timestamp)   -- audit + abuse detection
```
**Snapshot rule:** editing a campaign afterwards must not change coupons already issued, so copy the rules into `rules_snapshot` when the coupon is created.
If the project already has a coupon table: add the missing columns (`customer_id`, `rules_snapshot`, `status`, `held_*`) instead of creating a parallel table.

## 3. Code generation (`scripts/coupon_codes.py`)
- Randomness from a CSPRNG (`secrets`, `crypto.randomBytes`, `random_bytes`) - never `Math.random`/`rand()`.
- Alphabet of 32 unambiguous chars `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (no 0/O/1/I confusion). 8 random chars = 40 bits; plus 1 Luhn-mod-32 check char to catch typos (check char is **not** security).
- Display as `XXXX-XXXX-X`; normalise input (uppercase, strip spaces/hyphens) before lookup.
- DB `unique(code)`; on collision regenerate (retry loop, max 5).
- Security comes from **binding to the customer + rate limiting**, not from code secrecy. A guessed code is useless to anyone but its owner.
- Optional prefix per shop (`GOL-`) for brand feel; keep total length <= 16 so SMS stay short.

## 4. Validation order (cheapest/most specific first; stop at first failure)
1. Normalise + checksum -> `invalid_format`
2. Lookup -> `not_found`
3. Status: `redeemed` -> `already_used`; `void/expired` -> `expired`; `reserved` (never sent) -> `not_found`
4. Ownership (`customer_id` matches logged-in customer; for guest checkout require OTP/phone match) -> `not_yours`
5. Absolute validity (`valid_from`/`valid_until`) -> `not_started` / `expired`
6. **Time window** (section 5) -> `outside_hours` (return the next opening time)
7. `min_order`, `first_order_only`, stackability -> specific reason codes
8. Compute discount (section 1)

## 5. Time windows
Stored in the snapshot as `{"tz":"Asia/Tehran","windows":[{"days":[1,2,3,4,5,6,7],"start":"18:00","end":"22:00"}]}`; empty `windows` = any time.
- Evaluate "now" **in the stored timezone**, never in server-local time.
- `days` = ISO weekdays 1-7. An **overnight window** (`start > end`, e.g. 22:00-02:00) belongs to the weekday on which it **starts**: split it into `22:00-24:00 on day D` and `00:00-02:00 on day D+1`.
- End is exclusive (`18:00 <= t < 22:00`). Test both edges.
- DST: compare wall-clock times after converting with a tz database; do not add fixed offsets.
- When rejecting, compute `next_window_start` so the message can say when it works.
- Check the window at **hold time** (when the shopper applies the code). Do not re-check at payment confirmation, otherwise a shopper who applied the code at 21:58 and pays at 22:03 is punished.

## 6. Two-phase redemption (prevents double use and lost coupons)
Apply at checkout -> **hold**; payment success -> **redeem**; failure/timeout -> **release**.
```sql
-- hold (affected rows must be exactly 1, otherwise reject)
UPDATE coupons SET status='held', held_until=:now + interval '15 minutes', held_order_id=:order
WHERE id=:id AND customer_id=:cust AND status='issued'
  AND (valid_from IS NULL OR valid_from<=:now) AND (valid_until IS NULL OR valid_until>:now);

-- redeem (on payment success)
UPDATE coupons SET status='redeemed', redeemed_at=:now, redeemed_order_id=:order
WHERE id=:id AND status='held' AND held_order_id=:order;

-- release (job every minute + on payment failure/cancel)
UPDATE coupons SET status='issued', held_until=NULL, held_order_id=NULL
WHERE status='held' AND held_until < :now AND (valid_until IS NULL OR valid_until>:now);
```
Atomicity comes from the conditional `UPDATE`, not from a prior `SELECT`. A shopper re-applying the same code to the same order is idempotent (same `held_order_id`).
A nightly job marks `issued` coupons past `valid_until` as `expired`.

## 7. Checkout integration
- Add a "discount code" field if absent (reuse the existing one if present).
- Recompute the discount **server-side** on every cart change and at order creation; never trust a client-sent amount.
- Persist the applied discount on the order (code, kind, amount, shipping part vs items part) so invoices and refunds are consistent.
- Shipping-only offers must not alter item prices or tax lines.

## 8. Errors shown to the shopper (specific, in the site language)
`outside_hours` -> "This code works daily 18:00-22:00 (Tehran time). Next: today 18:00." / `already_used`, `expired`, `not_yours`, `min_order` ("add X more to use this code"). Never reveal whether a code exists for someone else - use `not_found` for both unknown and not-yours when not logged in.

## 9. Abuse protection
Rate-limit the validate/apply endpoint per session and per account (e.g. 10/min, 50/day). Log failures in `coupon_attempts`; alert the owner on bursts. Codes are bound to a customer so brute force has no payoff.

## 10. Refunds/cancellations
Owner setting (default): if the order is cancelled **and** the code is still within `valid_until`, restore to `issued`; if expired, leave `redeemed`/`void`. Always log the transition.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
