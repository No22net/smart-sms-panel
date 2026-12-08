---
name: admin-smart-promo
description: Adds a data-driven promotional SMS + one-time discount-code system to a website's admin panel (Next.js, Express, Laravel, Django, Rails, WordPress/WooCommerce...). Ships a tested, modular engine so almost no code is written into the project - it installs (1) visit-hour analytics with peak/quiet windows, (2) SMS marketing with consent, delivery log and provider adapters (Kavenegar, Melipayamak, Ghasedak, SMS.ir, Twilio), (3) unique per-customer coupons usable only inside owner-chosen time windows, (4) a campaign builder with test-send, holdout/A-B uplift and ROI report, plus abandoned-cart/birthday/win-back automations and a simulator. Use whenever the user mentions admin analytics of visit hours or peak hours, SMS campaigns, promotional/marketing SMS, one-time or unique discount codes, time-limited coupons, sending coupons to customers - even if they describe only one part. Also triggers on Persian requests such as "پنل ادمین", "پیامک تبلیغاتی", "کد تخفیف یکبار مصرف", "ساعات شلوغ سایت".
license: Admin Smart Promo Use License v1.0 - see LICENSE (use allowed, republishing not allowed)
metadata:
  version: "1.0.0"
  author: No22net
---

# Admin Smart Promo 1.0.0

A modular growth engine for a website's admin panel. **The logic is already written, tested and shipped in this skill** (`core/ts/`, 54 tests on SQLite and PostgreSQL, shared vectors). Your job is *integration*, not re-implementation: copy the core, write thin glue, wire 4 hooks, and verify. This keeps the host project small and consistent.

## Architecture in one minute
- `core/ts/src` -> copied **unchanged** to `<project>/promo/core`. Pure logic (time windows, offers, codes, segments, analytics, experiments, simulator) + engine (coupons, campaigns, sender, automations, cron, HTTP router) + providers + one SQL store.
- **Ports & adapters.** The host supplies only: a SQL executor (`fromPg` / `fromPrisma` / `fromSqlite`), a `HostAdapter` (~60 lines: customers + paid orders), an `authorizeAdmin` function, and env vars.
- **Modules** (`modules/<id>/module.json` + `guide.md` + `ui.json`): `analytics, consent, coupons, sms, campaigns, automations, experiments, simulator, guard, shortlinks`. Dependencies are resolved by `scripts/promo.py plan`.
- **One entry point:** `createPromo()` -> `promo.http(req)` (mount on ONE catch-all route), `promo.cron()` (one cron line, every minute), `promo.hooks.*` (4 call sites). Read `references/architecture.md`.

## Footprint budget (do not exceed)
In the host project you add: `promo/core/` (copy), `promo/index.ts`, `promo/host.ts`, `promo/auth.ts`, 1 catch-all API route, 1 admin page route (+ `ui-specs` JSON), 1 beacon component, 1 migration (`adapters/storage/schema.sql`), 1 cron line, and **at most 4 hook call sites** in existing code. Never copy engine logic into the project, never fork `core/`, never write a second coupon/SMS system. If the project already has one, extend it through the hooks and report the overlap.

## Ground rules
1. **Discover before building.** Run `python <skill_dir>/scripts/promo.py detect <project>`; open the files it points to; produce a short Gap Report. Extend what exists.
2. **Additive and idempotent.** Only `CREATE ... IF NOT EXISTS`; re-running must not duplicate tables, routes or menu items.
3. **The server decides coupon validity.** Never compute window/expiry/ownership/one-time-use in the browser.
4. **Consent first** (`references/compliance.md`): opted-in numbers only, opt-out text in every message, quiet hours.
5. **No secrets in code or DB.** Env vars only; update `.env.example`.
6. **Never send real SMS while developing.** `SMS_PROVIDER` defaults to `log`.
7. **Money is an integer** in the smallest unit the shop displays; ask Toman vs Rial only if undiscoverable.
8. **Ask little.** One batched message, each question with a default.
9. **Match language/direction.** Persian admin = RTL + Jalali display (store UTC), `lang="fa"` in `PromoPage`.

## Workflow
**0 Discover** - `promo.py detect`, Gap Report (exists / partial / missing) for: admin + roles, analytics, SMS, coupons, consent, scheduler, ORM/DB (PostgreSQL or SQLite required; MySQL is not supported in 1.0.0 - say so and offer a Postgres/SQLite side database for `promo_*` tables).
**0b Ask** (only what is missing): SMS provider (default `log`), timezone + currency unit, consent policy (default: opted-in only), which modules (default: all).
**1 Plan** - `promo.py plan --modules ...` prints order, tables, cron tasks, env, hooks.
**2 Install** - copy `core/ts/src` -> `promo/core`; copy the recipe for the stack (`recipes/nextjs-prisma`, `recipes/express`; Laravel/WooCommerce/others: `recipes/laravel/README.md`, `recipes/woocommerce/README.md` - port the core from `references/` + `vectors/`); apply `adapters/storage/schema.sql` (or `PROMO_AUTO_MIGRATE=1` for a quick start).
**3 Wire** - `promo/host.ts` (map the project's customer/order models), `promo/auth.ts` (use the project's real admin session; deny-all until wired), catch-all route, beacon, the 4 hooks (`recipes/nextjs-prisma/checkout-example.md`), cron line (`POST /api/promo/_cron` with `Bearer PROMO_CRON_SECRET`), admin menu from each module's `menu`, pages from each `ui.json` (`PromoPage`).
**4 Configure** - env (`recipes/nextjs-prisma/.env.example`), settings page (timezone, currency, opt-out text, quiet hours, caps). Consent capture at signup/checkout; import existing customers **with proof**.
**5 Verify** - `promo.py doctor <project>` must print 0 errors; run the project's tests; then the checklist below.
**6 Hand-off** - files created/changed, env to set, cron line, safe first test (campaign to your own phone), known limits. Short and concrete.

## Verification checklist (all must pass)
- [ ] `promo.py doctor` -> 0 errors. `promo.py lint` -> 0 errors (when modifying the skill itself).
- [ ] Code works at the first minute of its window and fails 1 minute before/after (overnight windows too): `vectors/windows.json`.
- [ ] Two simultaneous applies of one code: exactly one wins. Code of customer A rejected for B. Logged-out shopper gets `not_found`.
- [ ] Held-but-unpaid codes return to `issued`; paid ones become `redeemed`; a payment finishing after the window still redeems.
- [ ] Discount never exceeds its cap or base, never negative (`vectors/offers.json`).
- [ ] Campaign cannot be confirmed without a test send; >500 recipients needs the typed count; quiet hours block sending; opt-outs are skipped with a visible reason.
- [ ] Killing the worker mid-campaign and restarting does not double-send.
- [ ] No API key, raw IP/user-agent or full phone list in logs, DB or client bundle. Admin API returns 401/403 without the right permission.

## Defaults (state them when used)
Analytics 28 days, "confident" at >= 200 visits and >= 14 days; raw events kept 90 days. Code = 8 random chars + 1 check char (`XXXX-XXXX-X`). Checkout hold 15 min. Quiet hours 21:00-09:00 shop time. Not stackable unless enabled. Suggested send time: 30-60 min before the usable window. Holdout suggestion: 10 %.

## Honesty rules
- Provider error-class tables follow each vendor's published codes at build time; tell the user to re-check them (`references/providers.md`) before going live. Delivery webhooks are implemented for Twilio only; other providers stay at `sent`.
- Uplift is only claimed when a holdout exists and the report says the sample is large enough. Without a holdout, say redemption overstates the effect.
- The simulator is an estimate from stated assumptions, not a forecast.
- Not legal advice: SMS, privacy and consumer rules differ by country; the owner is responsible for compliance.

## Reference map
`references/architecture.md` (modules, ports, footprint), `host-hooks.md` (the 4 hooks), `http-api.md` (routes), `providers.md` (vendors), `coupon-engine.md`, `analytics-hours.md`, `sms-module.md`, `campaign-builder.md`, `compliance.md`.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
