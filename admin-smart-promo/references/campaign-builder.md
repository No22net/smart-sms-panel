# Campaign builder

Wizard in **Marketing -> SMS campaigns -> New**. Each step saves a draft so nothing is lost.

## Contents
1. Steps  2. Audience  3. Offer  4. Usable window & send time  5. Message  6. Safety gates  7. Sending engine  8. Report  9. Strategy presets

## 1. Steps
Audience -> Offer -> Usable window & send time -> Message -> Review -> Test send -> Confirm -> Schedule/Send -> Report.

## 2. Audience
Base: customers **with opt-in consent** and a valid mobile number. Filters (v1): all, bought in last N days, no purchase in N days (win-back), new customers (no orders yet), by order count. Show the live recipient count and how many were excluded (no consent / invalid number / opted out / already got a coupon from this campaign).
One coupon per customer per campaign (enforced by `unique(campaign_id, customer_id)`).

## 3. Offer
Pick a kind from `coupon-engine.md` section 1: free shipping, shipping percent (cap), shipping fixed, order percent (cap), order fixed; optional min order, first-order-only. Show a plain-language preview: "15% off items, up to 200,000 Toman, minimum order 500,000".

## 4. Usable window & send time
- **Usable window** (when the code works): one or more `{days, start, end}` windows + an expiry date/time. Owner chooses; the UI offers one-click suggestions from analytics (see presets) and always lets the owner type their own.
- **Send time**: now, or a scheduled time. Suggest 30-60 minutes before the first usable window; block quiet hours; show the site timezone everywhere.
- Show the analytics context next to the picker: a mini 24h curve with the chosen window shaded ("this window covers 28% of weekday traffic - confidence: high").

## 5. Message
Template with placeholders: `{name}` `{code}` `{offer}` `{window}` `{expiry}` `{link}` `{shop}` `{optout}`. Ready-made Persian/English templates are in `assets/sms-templates.md`. Live preview with a sample customer, segment count and cost estimate. Short link: prefer a direct shop URL (optionally with `?coupon=CODE` prefill that still validates server-side).
Opt-out text is appended automatically if missing.

## 6. Safety gates (cannot be skipped)
1. **Test send** to the owner's own number(s) using a real generated code flagged `test` (void after use).
2. **Confirm screen**: recipients, excluded counts, cost estimate, rendered sample, window, expiry, send time. Over the size threshold -> require typing the recipient count to confirm.
3. Hard checks: provider configured and has balance, no overlapping campaign to the same audience within 24h (warn), within quiet hours (block).

## 7. Sending engine
1. On confirm: create `sms_messages` rows (`queued`) and **pre-generate coupons** (`reserved`) in batches in one transaction per batch, with rules snapshotted.
2. Worker/cron picks queued rows in small batches, respects the provider rate limit, flips the coupon `reserved -> issued` **when the SMS is accepted**; if the send permanently fails, mark the coupon `void`.
3. Controls: pause, resume, cancel (voids unsent coupons). `fatal` provider error pauses automatically.
4. Scheduling mechanism follows the stack: framework scheduler/queue if present (Laravel scheduler, Celery beat, Sidekiq, BullMQ), otherwise a protected cron endpoint (`Authorization: Bearer $CRON_SECRET`) called by the host's cron (Vercel Cron, system cron). Document the one-line setup in the hand-off.

## 8. Report
Per campaign: recipients, sent, delivered, failed (by reason), skipped (by reason), codes redeemed, redemption rate, revenue from orders using the codes, discount given, cost of SMS, simple ROI. Time-to-redeem histogram by hour (feeds back into analytics suggestions).

## 9. Strategy presets (suggestions only - the owner decides)
| Preset | Window suggestion | When it fits |
|---|---|---|
| **Fill the valley** | usable in quiet windows | spread load, support/shipping capacity is tight at peak, you want to create demand when it is low |
| **Ride the peak** | usable in peak windows, sent ~45 min before | flash sale, stock to clear, traffic is already high so conversion lift is cheap |
| **Win-back** | owner-chosen, 3-7 days validity | customers silent for N days |
| **Free-shipping nudge** | any, `shipping_free` + min order | raise average order value |
Explain the trade-off in the UI: discounts during peak often subsidise people who would have bought anyway; discounts in quiet hours shift demand. Default selection: none - the owner must pick.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
