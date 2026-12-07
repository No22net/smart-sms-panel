# admin-smart-promo

**An AI skill that adds data-driven SMS promotions to any website's admin panel.**
Give it to your AI coding assistant and it will check what your site already has, then build what is missing:

1. **Visit-hour analytics** - when visitors arrive (hour / 15 min / weekday), with peak and quiet windows.
2. **SMS marketing section** - provider settings, consent list, delivery log.
3. **Unique one-time coupons** - one code per customer, usable only in time windows *you* choose.
   Types: free shipping, shipping % (capped), % off items (capped), fixed amount, minimum order...
4. **Campaign builder** - audience -> offer -> usable hours (suggested from your analytics) -> preview -> test -> send -> report.

Works with any stack (Next.js, Laravel, Django, Express, Rails, WordPress/WooCommerce...). It follows your project's conventions and never duplicates an existing system.

## Install

**Claude.ai / Claude app:** Settings -> Capabilities -> Skills -> upload `admin-smart-promo.zip` (the skill folder zipped).
**Claude Code:** copy the `admin-smart-promo/` folder to `~/.claude/skills/` (all projects) or `<project>/.claude/skills/` (one project).
**Other AI tools:** point the agent at `admin-smart-promo/SKILL.md` (e.g. reference it from `AGENTS.md`); it links to the other files itself.

## Use
Open your project and say, for example:

> Add an SMS promo system to my admin panel. Analyze visit hours and let me send each customer a one-time discount code that only works in hours I choose.

## What's inside
```
LICENSE, LICENSE.fa.md        use-only license (not open source)
admin-smart-promo/
  SKILL.md                    workflow, rules, checklist
  references/                 analytics, coupon engine, SMS module, campaign builder, compliance
  scripts/                    detect_stack.py, peak_hours.py, coupon_codes.py, sms_segments.py (Python 3.9+, no dependencies)
  assets/                     SMS templates (fa/en), sample visit data
tests/test-prompts.md         manual test prompts
```

## Safety by design
Server-side coupon validation, atomic one-time redemption, consent + opt-out, quiet hours, no raw IPs, API keys only in env, a `log` provider by default (nothing real is sent until you configure one), mandatory test-send and confirm step. See `references/compliance.md`. This is a practical checklist, **not legal advice** - verify SMS rules with your provider and local law.

## License
**Source-available, not open source.** You may use this skill in any project, personal or commercial, including paid client work, and the code it generates for your project is yours.
You may **not** republish, sell or redistribute it or any modified/renamed/rewritten version of it. See `LICENSE` (English, authoritative) and `LICENSE.fa.md` (Persian).

## Contributing
Provider adapters (Kavenegar, Melipayamak, Ghasedak, SMS.ir, Twilio...), framework recipes and translations are welcome as pull requests to this repository (see license section 6).

---

<div dir="rtl">

# admin-smart-promo (فارسی)

**یک اسکیل هوش مصنوعی برای افزودن پیامک تبلیغاتی و کد تخفیف هوشمند به پنل ادمین هر سایت.**
این اسکیل را به دستیار هوش مصنوعی‌تان بدهید؛ اول بررسی می‌کند سایت شما چه چیزهایی دارد و بعد فقط بخش‌های ناقص را می‌سازد:

1. **آنالیز ساعات بازدید** - ساعت، ربع‌ساعت و روز هفته‌ای که بازدیدکننده‌ها می‌آیند + پیشنهاد ساعات شلوغ و خلوت.
2. **بخش پیامک** - تنظیمات سرویس‌دهنده، لیست رضایت مشتری (اپت‌این)، گزارش ارسال.
3. **کد تخفیف یکتا و یک‌بارمصرف** - برای هر مشتری یک کد، فقط در ساعاتی که **شما** تعیین می‌کنید قابل استفاده است.
   انواع: ارسال رایگان، درصدی روی هزینه پست (با سقف)، درصدی روی خرید (با سقف)، مبلغ ثابت، حداقل خرید و...
4. **سازنده کمپین** - مخاطب -> نوع تخفیف -> ساعات مجاز (پیشنهاد از روی آنالیز) -> پیش‌نمایش -> ارسال آزمایشی -> ارسال -> گزارش.

با هر تکنولوژی‌ای کار می‌کند (Next.js، Laravel، Django، Express، وردپرس و...) و از ساختار پروژه خودتان پیروی می‌کند.

## نصب
- **Claude.ai:** تنظیمات -> Capabilities -> Skills -> آپلود زیپ اسکیل.
- **Claude Code:** پوشه `admin-smart-promo` را در `~/.claude/skills/` یا `.claude/skills/` پروژه کپی کنید.
- **سایر ابزارها:** فایل `admin-smart-promo/SKILL.md` را به عامل معرفی کنید.

## استفاده
داخل پروژه بنویسید: «پنل ادمین سایتم رو آنالیز کن، بخش آنالیز ساعات ورود و پیامک تبلیغاتی با کد تخفیف یک‌بارمصرف رو اضافه کن.»

## مجوز
**سورس‌در‌دسترس، نه متن‌باز.** استفاده در هر پروژه (شخصی، تجاری و کار پولی برای مشتری) آزاد است و کدی که برای پروژه‌ی شما تولید می‌شود مال خودتان است. **بازنشر، فروش یا توزیع** اسکیل یا هر نسخه‌ی تغییریافته، بازنویسی‌شده یا با نام دیگر ممنوع است. فایل‌های `LICENSE` (انگلیسی، معتبر) و `LICENSE.fa.md` را ببینید.

## ایمنی
اعتبارسنجی کد تخفیف سمت سرور، مصرف اتمیک و یک‌بار، رضایت و لغو عضویت، ساعات سکوت، ذخیره نکردن IP خام، کلید API فقط در env، و به‌صورت پیش‌فرض ارسال واقعی انجام نمی‌شود تا شما سرویس‌دهنده را تنظیم کنید.
**این یک چک‌لیست عملی است و مشاوره حقوقی نیست**؛ قوانین پیامک تبلیغاتی (خط تبلیغاتی، متن لغو، ساعات مجاز) را با سرویس‌دهنده و قوانین محلی تطبیق دهید.

</div>
