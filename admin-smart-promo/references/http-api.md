# HTTP API (mounted once; paths relative to the mount point)

Auth levels: **public** (beacon, short link, webhook), **admin** (`authorizeAdmin` -> permissions `promo.view` read / `promo.marketing` write; marketing implies view), **cron** (`Authorization: Bearer $PROMO_CRON_SECRET`, constant-time compare, GET or POST `/_cron`).
Errors: `{ error: { code, message, detail? } }` with 400 (validation), 401, 403, 404, 500 (generic message only, no stack).

| Method Path | Auth | Purpose |
|---|---|---|
| POST /v | public | visit beacon -> 204 |
| GET /s/:code | public | short link -> 302 (http/https targets only) |
| POST /sms/webhook?secret= | public | delivery report (needs `PROMO_WEBHOOK_SECRET`) |
| GET /analytics/profile?days=&window= | view | heatmap, hourly, peak/quiet windows |
| GET /consent/counts, POST /consent/optin, POST /consent/optout | view / marketing | consent |
| GET,PUT /settings | view / marketing | owner settings (secrets never returned or stored) |
| POST /campaigns/preview, GET,POST /campaigns, GET /campaigns/:id | mixed | audience preview, drafts |
| POST /campaigns/:id/test, /confirm, /pause, /resume, /cancel | marketing | lifecycle (test send mandatory) |
| GET /campaigns/:id/report, /messages | view | report (ROI, uplift, variants), masked message list |
| GET,POST /automations, POST /automations/:id/toggle | mixed | rules + presets |
| POST /simulate | marketing | pre-send estimate |
The authoritative list per module is `modules/<id>/module.json` -> `routes`.
