# Changelog

## 1.0.0
First complete release: a **tested, modular engine** plus the AI skill that installs it with a minimal footprint in the host project.

### Architecture
- `core/ts`: dependency-free TypeScript core (time windows, offers, coupon validation, codes, SMS segments, phone, analytics, experiments, simulator) + engine (coupons, campaigns, idempotent sender, automations, cron, HTTP router) + one portable SQL store (PostgreSQL + SQLite).
- Ports & adapters: the host provides only a SQL executor (`fromPg`, `fromPrisma`, `fromSqlite`), a `HostAdapter`, `authorizeAdmin` and env vars.
- 10 modules with manifests, guides and bilingual `ui.json` page specs: analytics, consent, coupons, sms, campaigns, automations, experiments, simulator, guard, shortlinks. Manifests and `schema.sql` are generated from the code (`npm run gen`).
- One entry point (`createPromo`): `http()` on one catch-all route, `cron()` on one cron line, 4 host hooks.

### Features
- Visit-hour analytics (cookie-less, daily-rotating hash, bot flag), 7x24 heatmap data, peak/quiet windows with confidence.
- SMS providers: `log` (default), Kavenegar, Melipayamak, Ghasedak, SMS.ir, Twilio (+ delivery webhook), failover chain. Error classes: retryable / permanent / fatal (fatal pauses the campaign).
- Coupons: unique per customer, 5 offer types, shop-timezone windows (overnight/DST-safe), atomic hold/redeem/release, restore-on-cancel while valid.
- Campaigns: preview, draft, mandatory test send, typed confirmation above 500 recipients, daily cap, quiet hours re-checked at send time, pause/resume/cancel, report with ROI.
- Holdout and A/B with deterministic assignment and a 95 % interval on uplift; campaign simulator.
- Automations as data: abandoned cart, birthday, win-back, thank-you after purchase.
- Abuse protection (store-backed rate limits), tracked short links.
- `scripts/promo.py`: detect, plan, schema, lint, doctor, vectors, peak, code, segments.
- Recipes: Next.js + Prisma (type-checked, UI tests), Express (real-server smoke test), Laravel and WooCommerce (port guides).
- Tests: 54 engine/core tests run on SQLite **and** PostgreSQL 16; shared vectors consumed by TypeScript and Python; CI workflow included.

### Known limits
MySQL is not supported; delivery webhooks exist for Twilio only; no messenger channels yet; Laravel/WooCommerce recipes are guides, not CI-tested code; provider error tables must be re-checked against current vendor docs before go-live.

### Licence
Admin Smart Promo Use License v1.0 (use allowed, republishing not allowed). Copying the runtime files into your own project is explicitly allowed (section 4). The governing-law placeholder in section 10 must be filled in by the licensor.

## 0.x
Pre-release scaffolding: stack detection, reference documents and helper scripts (`detect_stack.py`, `peak_hours.py`, `coupon_codes.py`, `sms_segments.py`).
