# SMS providers (v1.0.0)

Choose with `SMS_PROVIDER`; credentials only in env. Every adapter is a small descriptor (`build` request + `parse` reply) driven by one `HttpSmsProvider`; the API key never appears in error text. Chain with `new FallbackProvider([a, b])` (permanent errors are not retried elsewhere).
**Verify before go-live:** request shapes below come from each vendor's official SDK/docs read at build time; error-class tables follow their published codes; unknown codes are `retryable` (capped by `maxAttempts`). Re-check against the vendor's current documentation and send a first campaign to your own phone.

| id | Endpoint / auth | Fields | Idempotent retry (`clientRef`) | Delivery webhook |
|---|---|---|---|---|
| `log` | none (sends nothing) | - | yes | - |
| `kavenegar` | `POST api.kavenegar.com/v1/{apikey}/sms/send.json` | receptor, message, sender, localid | yes (`localid`) | no |
| `melipayamak` | `POST rest.payamak-panel.com/api/SendSMS/SendSMS` (username + password) | to, from, text, isFlash | no | no |
| `ghasedak` | `POST gateway.ghasedak.me/Rest/api/v1/WebService/SendSingleSMS`, header `ApiKey` | LineNumber, Receptor, Message, Udh (ClientReferenceId optional: `clientRef=true`) | no | no |
| `smsir` | `POST api.sms.ir/v1/send/bulk`, header `X-API-KEY` | lineNumber, MessageText, Mobiles[] | no | no |
| `twilio` | `POST api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json`, Basic auth | To, From or MessagingServiceSid, Body, StatusCallback | no | yes (StatusCallback) |

Providers without `clientRef` de-duplication: a worker crash mid-send leaves the row `unknown` (never auto-resent) - check the vendor panel and resend manually if needed.
Phone format: Iranian vendors get `09xxxxxxxxx`; override with `SMS_PHONE_FORMAT` (`e164`, `local-ir`, `ir-no-zero`) if your line expects another form.
Error classes: `retryable` (timeout, 5xx, rate limit) -> backoff 1,2,4... min up to `maxAttempts`; `permanent` (bad number, blocked content) -> that message fails, code voided; `fatal` (bad key, no credit, blocked account, IP not allowed) -> campaign pauses, nothing lost.
Adding a provider: copy `core/ts/src/providers/kavenegar.ts`, read the vendor's official docs, write `build`/`parse`, add fixture tests with a mock fetch, register in `providers/index.ts`.
