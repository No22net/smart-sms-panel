# Analytics: visit hours

Goal: know **when** visitors arrive (hour, 15-minute slot, weekday) so campaigns and coupon windows can use real data.

## Contents
1. What to collect  2. Collection  3. Storage  4. Roll-up job  5. Timezone rules  6. Peak/quiet algorithm  7. Admin UI  8. Existing analytics tools  9. Backfill

## 1. What to collect
Per visit (page view) only: UTC timestamp, anonymous session hash, path, referrer type (direct/search/social/other), device class, bot flag. Optional per bucket: orders and revenue (taken from the orders table, not from tracking).

Do **not** store raw IP, full user-agent strings, or anything that identifies a person.

## 2. Collection (pick what fits the stack; keep first-party)
- **Server-side**: middleware/hook that records page requests for HTML routes (skip `/admin`, `/api`, assets, health checks, prefetch requests).
- **Client beacon**: tiny script calling `navigator.sendBeacon('/<app>/_v', ...)` once per page view; works with static/CDN-cached pages where server middleware does not run.
- Session hash = `HMAC(daily_rotating_secret, ip + user_agent)` truncated. Rotating the secret daily prevents tracking people across days. Compute server-side; discard the IP immediately.
- Bot filtering: known-bot UA patterns, requests with no JS beacon on beacon setups, and a per-session rate limit. Mark rather than drop, so the owner can see the ratio.
- Respect the local consent/cookie law: this design sets no cookies and stores no personal data, which usually avoids a consent banner - say so in the hand-off but tell the owner to confirm with local rules.
- Never block the page on tracking. Fire-and-forget; failures are swallowed and counted.

## 3. Storage (generic SQL - adapt names/types to the ORM)
```
visit_events(
  id pk, occurred_at timestamp(UTC) not null, session_hash varchar(32),
  path varchar(255), referrer_type varchar(16), device varchar(12), is_bot bool default false)
  index(occurred_at)

visit_buckets(                       -- 15-minute roll-up, the table the UI reads
  bucket_start timestamp(UTC) pk,    -- aligned to :00 :15 :30 :45
  sessions int, pageviews int, bot_pageviews int, orders int, revenue bigint)
```
Hour views = sum of 4 buckets. Day-of-week/hour are derived **in the site timezone at query time** (see 5), never stored as UTC-hour columns.

## 4. Roll-up job
Every 5-15 minutes: upsert buckets from `visit_events` for the last 2 hours (idempotent `INSERT ... ON CONFLICT/ON DUPLICATE KEY UPDATE` with recomputed values). Nightly: purge raw events older than the retention window (default 90 days). Orders/revenue per bucket come from `orders.created_at` (paid orders only).

## 5. Timezone rules (most common source of bugs)
- Store UTC. Convert to the **site timezone** (e.g. `Asia/Tehran`, from site config) only when grouping.
- Postgres: `AT TIME ZONE`. MySQL: `CONVERT_TZ` only works if tz tables are loaded - otherwise group in application code. SQLite: group in application code.
- DST: zones that observe DST have a 23h and a 25h day - group by local wall-clock hour of the converted timestamp, not by adding 3600s.
- Weekday order and week start follow the locale (Saturday-first for Persian admin). Store ISO weekday 1-7 internally.

## 6. Peak / quiet window algorithm
Reference implementation: `scripts/peak_hours.py` (CSV/JSONL of timestamps -> JSON). Port the logic to the project's language.
1. Take the last N days (default 28). Count visits per (weekday, hour) and per hour overall, in site timezone. Exclude bots.
2. Slide a window of W hours (default 2) over the 24h profile (wrapping midnight); score = sum of visits.
3. Greedily pick the top K non-overlapping windows as **peak** and the bottom K as **quiet**.
4. Also compute the best window per weekday (weekday patterns differ - Thursday evening vs Monday morning).
5. Confidence = `low` if fewer than 200 visits or fewer than 14 distinct days; the UI must show the label and suggestions fall back to owner-chosen values.
6. Keep it explainable: show the numbers behind every suggestion ("19:00-21:00 had 31% of weekday traffic").

## 7. Admin UI (Analytics -> Visit hours)
- Date range filter (default 28 days) + timezone shown in the page header.
- 7x24 heatmap (rows = weekdays in locale order); click a cell -> 15-minute bars for that hour.
- Hourly curve with optional orders/conversion overlay ("traffic peaks at 21:00 but orders peak at 22:00").
- Cards: top 3 peak windows, top 3 quiet windows, confidence label, last-updated time.
- Button **"Use in campaign"** on any window -> opens the campaign builder with that window prefilled (owner can still edit).
- Empty state when there is no data yet: explain tracking started today and how long until suggestions appear.

## 8. If the site already uses GA/Plausible/Matomo
Keep the first-party buckets anyway: campaigns need the data server-side and without sampling. Do not remove the existing tool. Optionally add an import of its hourly export.

## 9. Backfill
If web-server access logs exist, offer a one-off import script that feeds `visit_events` (HTML requests only, bots flagged, IP discarded) so the owner gets useful suggestions on day one.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
