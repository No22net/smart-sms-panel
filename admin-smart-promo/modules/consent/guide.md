# consent - marketing consent and opt-out

Only numbers with a recorded opt-in can receive campaigns. **Opt-out is sticky**: an import can never re-subscribe a number that opted out.

## Host integration
No hook. Record consent where the customer gives it (signup / checkout checkbox) by calling the store or `POST /consent/optin` with `{ phone, source, textVersion }`. For existing customers use an import **with proof** (`source: "import:<where the consent came from>"`).
Handle inbound opt-out (the "لغو 11" style reply, or your provider's blacklist report) by calling `POST /consent/optout` or `store.recordOptOut`.

## Verify
- [ ] A number without a consent row is never in a campaign (preview shows it under `no_consent`).
- [ ] opt-out then opt-in import: the number stays opted out.
