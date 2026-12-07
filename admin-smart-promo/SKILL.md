---
name: admin-smart-promo
description: Adds a data-driven promotional SMS + discount-code system to a website's admin panel (any stack - Next.js, Laravel, Django, Express, Rails, WordPress/WooCommerce). Builds or completes (1) visit-time analytics by hour/minute/weekday with peak and quiet windows, (2) an SMS marketing section with provider settings, consent and delivery log, (3) unique one-time coupon codes per customer (free shipping, percentage with cap, fixed amount) that are only usable inside owner-chosen time windows, and (4) a campaign builder that uses the analytics to choose when to send and when the code works. Use this skill whenever the user mentions admin panel analytics of visit hours, peak hours, SMS campaigns, promotional/marketing SMS, one-time or unique discount codes, time-limited coupons, or sending coupons to customers - even if they describe only one part of it. Also triggers on Persian requests such as "پنل ادمین", "پیامک تبلیغاتی", "کد تخفیف یکبار مصرف", "ساعات شلوغ سایت".
license: Admin Smart Promo Use License v1.0 - see LICENSE (use allowed, republishing not allowed)
---

# Admin Smart Promo

Build (or complete) a growth module inside a website's admin panel:

1. **Visit-time analytics** - when visitors arrive (hour / 15-minute / weekday) -> peak and quiet windows.
2. **SMS marketing section** - provider settings, consent list, campaigns, delivery log.
3. **Smart coupons** - one unique, one-time code per customer, usable only inside time windows the owner chooses, in several discount types.
4. **Campaign builder** - ties 1-3 together: audience -> offer -> usable window (suggested from analytics) -> preview -> test send -> send -> report.

This skill is **stack-agnostic**. Never assume a framework: detect what exists, build only what is missing, and follow the project's own conventions (folder layout, ORM, UI kit, i18n, auth, naming).

## Ground rules (read before touching code)

1. **Discover before building.** Never create a second analytics/SMS/coupon system next to an existing one - extend it.
2. **Additive and idempotent.** Migrations only add. Running this skill twice must not duplicate tables, routes or menu items. Put a header comment `admin-smart-promo vX.Y.Z` in generated files so re-runs can find them.
3. **The server decides coupon validity.** Time windows, expiry, ownership and one-time use are enforced server-side, atomically. The UI only displays.
4. **Consent first.** Marketing SMS go only to numbers with recorded opt-in; every message carries an opt-out instruction. See `references/compliance.md`.
5. **No secrets in code or DB.** API keys live in environment variables; add them to `.env.example`.
6. **Never send real SMS while developing or testing.** Ship a `log` provider (writes to DB/log) as the default; real providers are opt-in via env.
7. **Idempotent, resumable sending.** One message row per (campaign, customer); a crash or retry must never double-send or double-issue a code.
8. **Ask little.** Discover first, then ask only what cannot be discovered, in one batched message, each question with a stated default. Do not block on answers that have safe defaults.
9. **Match the site's language and direction.** If the admin panel is Persian: RTL layout, Jalali dates in UI (store UTC/Gregorian), Persian digits where the site uses them.

## Workflow

### Phase 0 - Discover
Run (stdlib Python, no installs):

```
python <skill_dir>/scripts/detect_stack.py <project_root>
```

It reports framework/ORM/DB hints and where admin, analytics, SMS, coupon, consent and scheduler code already lives. Then read the actual files it points to. Produce a short **Gap Report** (table) with status `exists | partial | missing` for:

| Area | What to check |
|---|---|
| Admin panel + auth/roles | route guard, menu/nav file |
| Analytics section | any page under admin showing visits |
| Hourly visit data | raw events or buckets with timestamps (not just daily totals) |
| SMS section | provider adapter, settings page, send log |
| Coupon engine | coupon table, checkout integration, per-customer binding |
| Consent/opt-out | per-phone consent record |
| Scheduler/queue | cron, queue worker, serverless cron |

Show the Gap Report to the user in 5-10 lines and continue unless something is destructive or ambiguous.

### Phase 0b - Ask only what is missing (one message)
- Which SMS provider/gateway? *(default: build the adapter interface + `log` provider; add an adapter for the provider they name)*
- Site timezone and currency unit - Toman or Rial? *(default: read from site config; never guess a currency unit)*
- Confirm marketing-consent policy: campaigns reach opted-in numbers only. *(default: yes; add an opt-in checkbox at signup/checkout and an import-with-proof path for existing customers)*

### Phase 1 - Analytics: visit hours
Read `references/analytics-hours.md`. Add (or extend) an **Analytics -> Visit hours** page: 7x24 heatmap, hourly curve, 15-minute drill-down, top/quiet windows, optional orders overlay, and a **"Use in campaign"** action that carries a window to the campaign builder. Collection must be first-party, privacy-preserving (no raw IP stored) and bot-filtered.

### Phase 2 - Coupon engine
Read `references/coupon-engine.md`. Implement offer types, unique code generation (`scripts/coupon_codes.py` documents the algorithm), customer binding, time-window validation (overnight windows, site timezone), two-phase redemption (reserve -> commit/release) and checkout integration. Extend an existing coupon system rather than replace it.

### Phase 3 - SMS module
Read `references/sms-module.md` and `references/compliance.md`. Provider adapter interface, settings page, consent store with opt-out handling, message log with delivery status, cost/segment estimator (`scripts/sms_segments.py` - Persian text uses UCS-2: 70 chars per segment).

### Phase 4 - Campaign builder
Read `references/campaign-builder.md`. Wizard: audience -> offer -> usable window -> message -> preview -> test send to the owner -> confirm -> schedule/send -> report. Suggest times from analytics with `scripts/peak_hours.py` logic, but **the owner always makes the final choice** of send time and usable window.

### Phase 5 - Verify
Do not declare done until each item passes (write automated tests where the project has a test runner):

- [ ] Re-running discovery shows no duplicated tables/routes/menu items.
- [ ] A code works inside its window and is rejected 1 minute outside it (both sides of an overnight window too).
- [ ] Two simultaneous redemptions of the same code: exactly one wins.
- [ ] A code issued to customer A is rejected for customer B.
- [ ] Reserved-but-unpaid codes return to `issued` after the hold expires; paid ones become `redeemed`.
- [ ] Discount never exceeds its cap or the base it applies to (shipping vs items vs total); never negative.
- [ ] Opted-out / non-consented numbers are skipped, with a visible "skipped" reason.
- [ ] Killing the sender mid-campaign and resuming does not double-send.
- [ ] Test send goes only to the owner's number; the `log` provider sends nothing real.
- [ ] No API key, raw IP or full phone list appears in logs or client bundles.
- [ ] Admin pages are protected by the existing admin auth/role check.

### Phase 6 - Hand-off report
Finish with: what was created/changed (files, migrations, routes, menu entries), env vars to set, how to run the scheduler/worker, how to do a safe first test, and known limits. Keep it short and concrete.

## Defaults (state them when used)
- Analytics window: last 28 days; minimum 200 visits and 14 distinct days for "confident" suggestions, otherwise label suggestions **low confidence**.
- Raw visit events kept 90 days; 15-minute buckets kept indefinitely.
- Coupon code: 8 random chars from a 32-char unambiguous alphabet + 1 check char, shown as `XXXX-XXXX-X`.
- Coupon hold during checkout: 15 minutes.
- Quiet hours for sending: no sends 21:00-09:00 site time (owner-editable).
- Not stackable with other coupons unless the owner enables it.
- Default send time suggestion: 30-60 minutes before the chosen window.

## Out of scope for v1 (offer as follow-ups)
A/B testing of messages, abandoned-cart and birthday automations, WhatsApp/Telegram channels, per-segment discounts by customer lifetime value, multi-store setups.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
