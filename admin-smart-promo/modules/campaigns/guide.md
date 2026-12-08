# campaigns - audience -> offer -> window -> message -> test -> confirm -> report

API (all admin-only): `POST /campaigns/preview`, `POST /campaigns` (draft), `POST /campaigns/:id/test`, `POST /campaigns/:id/confirm`, `.../pause|resume|cancel`, `GET /campaigns/:id/report`.

## Safety gates (built in; the UI must surface them, never bypass them)
1. Draft validation (offer caps, windows, `{code}` in the template, future expiry, send time outside quiet hours).
2. **Test send** to the owner's own number is mandatory.
3. Over `confirmThreshold` (500) recipients the owner must type the recipient count.
4. `dailyCap` is enforced; recent overlap with other campaigns is reported.
5. Audience = opted-in, valid, de-duplicated numbers only; the preview explains every exclusion.

## Strategies to suggest from analytics (owner decides)
`fill_valley` (quiet hours), `ride_peak`, `win_back`, `free_shipping_nudge`. Default send time: 30-60 min before the chosen window.

## Verify
- [ ] Confirm without test send -> `test_send_required`.
- [ ] Cancel mid-way: unsent messages are skipped and their codes voided; sent codes keep working.
