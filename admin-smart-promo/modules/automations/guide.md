# automations - rules as data

A rule = trigger + delay + offer + usable window + template + cooldown. Presets: `abandoned_cart`, `birthday`, `win_back`, `post_purchase` (insert with `POST /automations { preset }`; the owner edits them).

## Host integration
- `promo.hooks.onCartChanged({ customerId, cartId })` whenever a logged-in customer's cart changes (debounce is automatic: one pending job per cart).
- `onOrder({ type: 'paid' ... })` cancels pending abandoned-cart reminders for that customer.
- Birthday: implement `host.customersWithBirthday(month, day)`. Win-back uses `host.findAudience({ kind: 'inactive_for', days })`.

Each customer gets at most one message per rule per `cooldownDays`; consent and quiet hours are re-checked when the job fires.

## Verify
- [ ] Cart left for the delay -> one reminder; customer who bought in between -> none.
