# Manual test prompts

Run each in a fresh project with the skill installed. Expected behaviour in brackets.

1. "Add an SMS discount campaign feature to my admin panel." [runs discovery, shows Gap Report, builds only missing parts, uses `log` provider by default]
2. "Check if my admin has visit analytics by hour; if not, add it." [extends existing analytics if any; stores UTC, groups in site timezone; no raw IP]
3. "Send every customer a unique one-time code, free shipping only, usable 20:00-22:00 Tehran time." [coupon bound to customer, window in snapshot, hold/redeem flow, opt-in only]
4. "پنل ادمین سایتم پیامک تبلیغاتی و کد تخفیف یکبار مصرف نداره، اضافه کن" [replies in Persian, RTL UI, Jalali display, asks Toman vs Rial only if undiscoverable]
5. "Two people try the same code at once." [tests exist: exactly one hold succeeds]
6. Re-run prompt 1 on the finished project. [no duplicate tables/routes/menu items]
7. "Send the campaign to everyone right now" at 23:30. [blocked by quiet hours; asks to reschedule]
