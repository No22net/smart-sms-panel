# SMS module

## Contents
1. Admin pages  2. Provider adapter  3. Settings & secrets  4. Consent store  5. Message log  6. Delivery reports  7. Segments & cost  8. Phone normalisation  9. Persian / Iran notes

## 1. Admin pages (Marketing -> SMS)
- **Settings**: provider, sender line/number, test-connection button (balance check), quiet hours, default opt-out text, cost per segment (for estimates).
- **Consent list**: search, status, source, opt-in date; import with proof; export.
- **Campaigns**: see `campaign-builder.md`.
- **Message log**: per message status, error, provider id, filter by campaign/customer.

## 2. Provider adapter (small, swappable)
```
interface SmsProvider {
  send(to: E164, text: string, opts: { sender?: string, clientRef: string }): { providerMessageId: string }
  balance?(): { amount: number, unit: string }
  parseDeliveryWebhook?(request): Array<{ providerMessageId, status, at, errorCode? }>
}
```
- Ship `LogProvider` (default; writes to the message log, sends nothing) and one real adapter for the provider the owner names.
- Map provider errors to three classes: `retryable` (timeout, 5xx, rate limit), `permanent` (invalid number, blocked, rejected content), `fatal` (bad API key, no credit) - `fatal` **pauses the whole campaign** and alerts the owner.
- Pass a `clientRef` (message row id) if the provider supports it, so a retry cannot double-send.
- **Do not guess a provider's endpoints or parameters.** Read its current official docs (or ask the owner for the docs link) before writing an adapter.

## 3. Settings & secrets
API key/secret only in env (`SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER` ...), documented in `.env.example`. The admin UI may show "key configured: yes/no" but never the key. Mask phone numbers in logs (`0912***4567`).

## 4. Consent store
```
sms_consent(id pk, customer_id fk null, phone_e164 varchar(16) unique, status varchar(10),  -- opted_in | opted_out
            source varchar(24), consent_text_version varchar(16), consented_at, opted_out_at null)
```
- Opt-in captured by an unticked checkbox with clear text at signup/checkout (store the text version) or imported with documented proof.
- Opt-out: the owner-visible keyword (e.g. reply/short code per provider) and an admin "mark opted-out" action; opt-out is **sticky** - a later import must not re-subscribe an opted-out number.
- Campaign audience queries always join this table; the log records `skipped: no_consent` instead of silently dropping.

## 5. Message log
```
sms_messages(id pk, campaign_id fk, customer_id fk, phone_e164, coupon_id fk null, body text,
             status varchar(12),   -- queued | sending | sent | delivered | failed | skipped
             error_class varchar(10) null, error_detail varchar(200) null, provider_message_id varchar(64) null,
             attempts int default 0, segments int, queued_at, sent_at null, delivered_at null)
  unique(campaign_id, customer_id)       -- the idempotency key
```
Sender loop per row: claim (`UPDATE ... SET status='sending' WHERE id=? AND status='queued'`, 1 row) -> send -> store provider id -> `sent`. Rows stuck in `sending` longer than N minutes are re-queued **only if** the provider confirms it was not accepted (or the provider supports `clientRef` de-duplication); otherwise mark `unknown` and let the owner decide.

## 6. Delivery reports
Webhook endpoint (verify signature/secret if the provider offers one) or polling job updating `delivered/failed`. Surface delivery rate on the campaign report.

## 7. Segments & cost (`scripts/sms_segments.py`)
- GSM-7 text: 160 chars/segment (153 when multipart). Anything outside GSM-7 - **all Persian/Arabic text and emoji** - uses UCS-2: **70 chars/segment (67 multipart)**; emoji count as 2 units.
- Show live "characters / segments / estimated cost" in the message editor; warn when the template crosses a segment boundary.
- Keep coupon messages <= 2 segments: short code, short link, no emoji.

## 8. Phone normalisation
Normalise to E.164 on write (`+98912...`), using a library (libphonenumber or the framework's equivalent). For Iran: `09123456789`, `9123456789`, `00989123456789` -> `+989123456789`. Convert Persian/Arabic-Indic digits to ASCII before parsing. Reject landlines for SMS campaigns. Unique-index the normalised value.

## 9. Persian / Iran notes
- Iranian gateways typically require a registered **advertising line** for promotional SMS and expect an opt-out instruction in the text (commonly "لغو 11"); promotional sends are normally restricted to daytime hours. Rules differ per operator/gateway and change - **confirm with the chosen provider** and let the owner edit the opt-out text and quiet hours.
- Use Jalali dates only for display (`1405/03/12`), never for storage or comparisons.
- Prices: say "تومان" or "ریال" consistently with the site; store integers.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
