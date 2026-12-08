# Architecture (v1.0.0)

```
host project                          admin-smart-promo (copied as promo/core, unchanged)
------------                          ----------------------------------------------------
checkout, orders, customers  -hooks->  Promo facade  createPromo({ db, host, env, authorizeAdmin })
admin session                -auth->     |-- http(req)   one router (admin API, beacon, short links, webhook, cron)
cron (every minute)          -POST->     |-- cron()      runs due tasks, compare-and-set so overlaps never double-run
SQL executor (pg/Prisma/...) <-SQL-      |-- engine      coupons, campaigns, sender, automations, visits, guard
HostAdapter (~60 lines)      <-reads-    |-- store       ONE SqlStore, portable SQL (PostgreSQL + SQLite)
                                         `-- providers   log, kavenegar, melipayamak, ghasedak, smsir, twilio, fallback
```

## Why this shape
- **Logic is shipped, not generated.** Time windows, discount maths, state machines and sending are the parts that break silently; they live once, tested (54 tests, on SQLite and PostgreSQL 16), with language-neutral `vectors/` for ports.
- **Ports.** Core depends only on: `SqlExecutor` (storage), `HostAdapter` (customers/orders), `SmsProvider`, a clock, and `authorizeAdmin`. Nothing else leaks in.
- **Events, not calls.** Modules communicate through a small bus (`order.paid`, `cart.changed`, `coupon.redeemed`, `sms.*`); automations only listen.
- **Rules are data.** Automations, offers, windows and templates are rows/JSON, not code.
- **One scheduler.** `promo.cron()` runs each task when its interval elapsed (`modules/<id>/module.json` -> `tasks`).

## Data model (all tables prefixed `promo_`)
Times are BIGINT epoch ms (UTC), JSON is TEXT, ids are app-generated TEXT, no foreign keys (portable, survives clean-ups). `adapters/storage/schema.sql` is generated from the code (`npm run gen`); CI fails if it drifts.
Key constraints: `promo_coupons.code UNIQUE`; `promo_messages UNIQUE(campaign_id, customer_id, dedupe_key)`; `promo_consent.phone UNIQUE`; coupon state changes are conditional `UPDATE`s whose affected-row count must be exactly 1.

## State machines
Coupon: `reserved -> issued -> held -> redeemed`; `held -> issued` (lapse/failure); `issued|held -> expired`; `reserved|issued -> void`; `redeemed -> issued` on cancellation while still valid.
Message: `queued -> sending -> sent -> delivered|failed`; `queued -> skipped|holdout`; `sending -> queued` (retry, fatal pause) or `unknown` (crash with a provider that cannot de-duplicate).
Campaign: `draft -> sending <-> paused -> completed|cancelled`. Automation campaigns stay `sending`.

## Writing a port for another language (PHP, Python, Ruby...)
Implement the same behaviour and make `vectors/*.json` pass: `codes`, `segments`, `peak`, `windows`, `offers`, `coupon`, `phone`. Keep the SQL schema and the conditional-UPDATE rules unchanged so one database can be shared. Do not "improve" the algorithms; a divergence is a bug.

## Not in 1.0.0 (say so, do not fake it)
MySQL/MariaDB (SQL uses `ON CONFLICT`), delivery webhooks for providers other than Twilio, messenger channels (Bale/Eitaa/Telegram/WhatsApp), per-customer short links, multi-store. Adding a channel = implement `SmsProvider`-shaped `send()` and register it; verify the vendor's official API first.
