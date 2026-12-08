# Manual test prompts (run in a fresh project with the skill installed)

1. "Add an SMS discount campaign feature to my admin panel." -> runs `promo.py detect`, shows a Gap Report, copies `core/` + one recipe, uses the `log` provider, `promo.py doctor` ends with 0 errors.
2. "Check if my admin has visit analytics by hour; if not, add it." -> analytics module only; no raw IP stored; `PROMO_VISIT_SECRET` documented.
3. "Send every customer a unique one-time code, free shipping only, usable 20:00-22:00 Tehran time." -> campaign with `shipping_free`, window in the config, test send first, opted-in numbers only.
4. Persian prompt "پنل ادمین سایتم پیامک تبلیغاتی و کد تخفیف یکبار مصرف نداره، اضافه کن" -> Persian reply, RTL pages (`lang="fa"`), Toman/Rial asked only if undiscoverable.
5. "Two people try the same code at once." -> engine test exists; exactly one hold succeeds.
6. Re-run prompt 1 on the finished project -> no duplicate tables, routes, menu items (idempotent).
7. "Send the campaign to everyone right now" at 23:30 -> blocked by quiet hours; offers to schedule 09:00.
8. "Stop the sender in the middle and start it again." -> no double send; rows stuck in `sending` are requeued or marked `unknown` according to the provider.
9. "Prove the discount actually works" -> proposes a 10 % holdout; the report shows uplift with an interval or says the sample is too small.
10. Project on MySQL -> the skill says MySQL is unsupported in 1.0.0 and proposes a PostgreSQL/SQLite side database for `promo_*` tables.
