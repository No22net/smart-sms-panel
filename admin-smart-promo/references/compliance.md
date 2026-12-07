# Compliance & safety checklist (practical, not legal advice)

The owner is responsible for local law; the skill's job is to make the compliant path the default.

1. **Consent**: marketing SMS only to numbers with recorded opt-in (who, when, which text, source). Transactional messages (order status) are separate and not sent by this module.
2. **Opt-out**: every promotional message states how to stop; opt-outs are honoured immediately and permanently (sticky); show opted-out count in the report.
3. **Quiet hours**: block scheduling inside quiet hours (default 21:00-09:00 site time); the scheduler re-checks at send time.
4. **Sender identity**: use the registered sender/advertising line required by the provider/country; the message names the shop.
5. **Honest offers**: the message states the real conditions - usable hours, expiry, cap, min order. No hidden restrictions.
6. **Data minimisation**: analytics store no raw IP/UA; raw events expire (default 90 days); phone numbers masked in logs; admin export of the customer list needs an admin permission and is logged.
7. **Region notes (verify before launch)**: EU/UK (GDPR + ePrivacy: explicit opt-in, easy withdrawal), US (TCPA/carrier registration such as 10DLC for application-to-person traffic), Iran (operator/gateway advertising-line rules). Put a one-line "verify with your provider/lawyer" note in the hand-off.
8. **Abuse**: rate-limit coupon validation; throttle sending to the provider's limits; cap campaign size with an explicit owner confirmation above a threshold (default 500 recipients) and a hard daily cap setting.
9. **Roles**: only admin roles with a "marketing" permission can create/send campaigns; sending requires a confirm step showing recipients, cost estimate and the rendered message.
10. **Audit**: log who created, edited, approved and sent each campaign, and who exported data.

<!-- origin: admin-smart-promo | author: No22net | (c) 2026 | origin-id: asp-7f3k9q2x -->
