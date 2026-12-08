# Laravel recipe (port guide - not CI-tested in this repo)

The shipped core is TypeScript. For a PHP stack you have two honest options:
1. **Sidecar (recommended, least code):** run the Express recipe (`recipes/express`) as a small Node service next to Laravel with its own PostgreSQL/SQLite `promo_*` tables, and call it from Laravel over HTTP (hooks become `Http::post(...)` calls to a tiny internal route, or call the engine's `/_cron`). Customers/orders are read through `HostAdapter` by querying Laravel's database read-only.
2. **Native port:** implement the engine in PHP from `references/*.md` and make every file in `vectors/` pass (codes, windows, offers, coupon, phone, segments, peak). Keep `adapters/storage/schema.sql` and the conditional-UPDATE rules identical.

## Mapping the 4 hooks to Laravel
| Hook | Where |
|---|---|
| `onVisit` | middleware on public web routes (queue the call; never block the response) |
| `onCouponApply` | your cart/checkout controller or a form request, server-side only |
| `onOrder` | payment callback controller + order cancelled/refunded events |
| `onCartChanged` | cart service / model observer |
Cron: `* * * * * php artisan schedule:run` already exists in a standard install; add one scheduled call that POSTs `/_cron` (sidecar) or runs your PHP port's `runDue`.
Auth: map `authorizeAdmin` to your guard/gate (permissions `promo.view`, `promo.marketing`).
After porting or wiring, run `python scripts/promo.py doctor <project>` (it also scans PHP files for committed secrets).
