# sms - providers, sender, delivery, settings

Providers: `log` (default, sends nothing), `kavenegar`, `melipayamak`, `ghasedak`, `smsir`, `twilio`; chain them with `FallbackProvider`. Choose with `SMS_PROVIDER`. Read `references/providers.md` for each vendor's fields and the error-class tables.

## Host integration
None beyond env vars and the cron. Mount the delivery webhook URL (`/api/promo/sms/webhook?secret=PROMO_WEBHOOK_SECRET`) in your provider panel where the vendor supports delivery callbacks (Twilio does through StatusCallback; for the others the status stays `sent`).

## Behaviour you must keep
- One message row per (campaign, customer, dedupe key). A retry can never create a second row.
- Quiet hours (21:00-09:00 shop time) are checked again at send time.
- `permanent` error -> that message fails and its code is voided. `retryable` -> backoff 1/2/4... minutes up to `maxAttempts`. `fatal` (bad key, no credit) -> the campaign **pauses** and nothing is lost.
- A row stuck in `sending` after a crash is requeued only if the provider de-duplicates on `clientRef`; otherwise it becomes `unknown` and is never resent.
- Error text never contains the API key (vendors that put it in the URL are scrubbed).

## Verify
- [ ] `SMS_PROVIDER` unset -> nothing leaves the server.
- [ ] Kill the worker mid-campaign, restart: no double send.
