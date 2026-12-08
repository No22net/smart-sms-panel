# analytics - visit-hour analytics

**What it gives the owner:** an *Analytics -> Visit hours* page: 7x24 heatmap, hourly curve, 15-minute drill-down, peak and quiet windows, orders overlay, and a "Use in campaign" action.

## Host integration (1 hook)
Call `promo.hooks.onVisit({ ip, userAgent, path, referer })` from the server for every page view (middleware, or the browser beacon `POST /v`). It never throws and never blocks. Admin, API and static paths are ignored.

## Needs
`PROMO_VISIT_SECRET` (random string, >= 32 chars). Without it nothing is tracked (by design).

## Behaviour you must keep
- Only a daily-rotating salted hash of ip+user-agent is stored; the raw IP and user agent are discarded immediately.
- Bots are flagged (`is_bot`) and excluded from buckets.
- Raw events are purged after `retentionDays` (90); 15-minute buckets are kept.
- Suggestions are labelled *low confidence* below 200 visits or 14 distinct days.

## Verify
- [ ] Open the site 3 times; after the next cron tick the heatmap shows visits in the right local hour.
- [ ] `SELECT * FROM promo_visit_events` shows no IP, no user agent.
