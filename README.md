# admin-smart-promo 1.0.0

**A tested, modular promo engine for any website's admin panel, plus the AI skill that installs it with almost no code written into your project.**

Visit-hour analytics -> SMS marketing with consent -> unique one-time discount codes that only work in hours *you* choose -> campaigns with test-send, holdout uplift and ROI -> automations (abandoned cart, birthday, win-back).

```
your project                               admin-smart-promo
------------                               -----------------
checkout / orders / customers  --4 hooks-> createPromo()  -- promo.http()  one catch-all route
admin session                  --auth---->     |          -- promo.cron()  one cron line
SQL (PostgreSQL / SQLite)      <--SQL-----     |          -- 10 modules, 1 SQL store, 5 SMS providers
```

## Why it is different
- **The logic is shipped, not re-generated.** Time windows, discount maths, one-time redemption and sending are where bugs hide, so they exist once, tested: **54 tests on SQLite and on PostgreSQL 16**, plus language-neutral vectors shared by TypeScript and Python.
- **Tiny footprint.** You add `promo/core` (copied unchanged), 3 small wiring files, one API route, one admin route, one migration, one cron line and at most 4 hook calls.
- **Safe by default.** Server-side coupon validation, atomic redemption, consent with sticky opt-out, quiet hours re-checked at send time, mandatory test send, no raw IPs, secrets only in env, `log` provider (sends nothing) until you configure a real one.
- **Honest numbers.** A holdout group measures *real* uplift (with a 95 % interval) instead of crediting discounts to people who would have bought anyway.

## Modules
`analytics` · `consent` · `coupons` · `sms` · `campaigns` · `automations` · `experiments` · `simulator` · `guard` · `shortlinks` - each with a manifest, guide and bilingual (fa/en) UI page spec. Dependencies are resolved by `promo.py plan`.

## SMS providers
`log` (default), Kavenegar, Melipayamak, Ghasedak, SMS.ir, Twilio (+ delivery webhook), failover chain. Details and verification notes: `admin-smart-promo/references/providers.md`.

## Install
- **Claude.ai / Claude app:** Settings -> Capabilities -> Skills -> upload `admin-smart-promo-skill-1.0.0.zip`.
- **Claude Code:** copy `admin-smart-promo/` to `~/.claude/skills/` or `<project>/.claude/skills/`.
- **Other AI tools:** point the agent at `admin-smart-promo/SKILL.md`.

Then, in your project: *"Add an SMS promo system to my admin panel. Analyze visit hours and let me send each customer a one-time discount code that only works in hours I choose."*

## Try the engine in 30 seconds (no database, no SMS)
```
cd admin-smart-promo/core/ts && npm install && npx tsx ../../examples/demo.mts
```
It creates a campaign, "sends" it through the log provider, applies a code at 17:59 (rejected: `outside_hours`) and 18:30 (accepted), blocks the second use and prints the ROI report.

## CLI
```
python admin-smart-promo/scripts/promo.py detect <project>      # what exists already
python admin-smart-promo/scripts/promo.py plan --modules campaigns
python admin-smart-promo/scripts/promo.py doctor <project>      # wiring, secrets, auth stub, hooks
python admin-smart-promo/scripts/promo.py lint | schema | vectors
```

## Layout
```
admin-smart-promo/
  SKILL.md                workflow + rules (router)
  core/ts/                engine + tests            (copied to <project>/promo/core)
  modules/<id>/           module.json (generated) + guide.md + ui.json
  adapters/storage/       schema.sql (generated, PostgreSQL + SQLite)
  recipes/                nextjs-prisma, express, laravel (guide), woocommerce (guide)
  references/             architecture, hooks, HTTP API, providers, coupon engine, analytics, SMS, campaigns, compliance
  vectors/                shared test vectors (windows, offers, coupons, codes, segments, peak, phone)
  scripts/                promo.py (+ detect_stack, peak_hours, coupon_codes, sms_segments), check_recipes.sh
  i18n/  examples/  assets/
tests/  tools/  .github/workflows/ci.yml
```

## Known limits (1.0.0)
MySQL is not supported · delivery webhooks for Twilio only · no messenger channels yet · Laravel/WooCommerce are port guides (not CI-tested code) · re-check provider error tables against current vendor docs before go-live · not legal advice: SMS and privacy rules differ by country.

## License
**Source-available, not open source.** Use it in any project, personal or commercial (including client work); copy the runtime files into your project; the code generated for your project is yours. You may **not** republish, sell or redistribute it or any renamed/rewritten version. See `admin-smart-promo/LICENSE` (English, authoritative) and `LICENSE.fa.md`. Contributions: `CONTRIBUTING.md`.

---

<div dir="rtl">

# admin-smart-promo نسخه ۱.۰.۰

**یک موتور تست‌شده و ماژولار برای پیامک تبلیغاتی و کد تخفیف هوشمند در پنل ادمین هر سایت، به‌همراه اسکیل هوش مصنوعی‌ای که آن را با کمترین کد اضافه در پروژه‌ی شما نصب می‌کند.**

آنالیز ساعات بازدید ← پیامک با رضایت مشتری ← کد تخفیف یکتا و یک‌بارمصرف که فقط در ساعات انتخابی شما کار می‌کند ← کمپین با ارسال آزمایشی، گروه شاهد و گزارش بازگشت سرمایه ← اتوماسیون (سبد رهاشده، تولد، بازگرداندن مشتری).

## چرا متفاوت است
- **منطق از قبل نوشته و تست شده است**، نه اینکه هر بار هوش مصنوعی از صفر بنویسدش: پنجره‌های زمانی، محاسبه‌ی تخفیف، مصرف یک‌بار و ارسال. ۵۴ تست روی SQLite و PostgreSQL 16 اجرا می‌شود.
- **ردپای کوچک در پروژه:** پوشه‌ی `promo/core` (بدون تغییر)، سه فایل اتصال کوچک، یک روت API، یک روت صفحه‌ی ادمین، یک مایگریشن، یک خط کران و حداکثر ۴ نقطه‌ی اتصال (hook).
- **امن به‌صورت پیش‌فرض:** اعتبارسنجی کد سمت سرور، مصرف اتمیک، رضایت مشتری با لغو دائمی، ساعات سکوت، ارسال آزمایشی اجباری، بدون ذخیره‌ی IP خام، کلیدها فقط در env، و ارائه‌دهنده‌ی `log` (چیزی نمی‌فرستد) تا وقتی سرویس واقعی را تنظیم کنید.
- **عددهای صادقانه:** گروه شاهد اثر واقعی تخفیف را با بازه‌ی اطمینان ۹۵٪ می‌سنجد.

## ماژول‌ها
`analytics` · `consent` · `coupons` · `sms` · `campaigns` · `automations` · `experiments` · `simulator` · `guard` · `shortlinks` - هرکدام با مانیفست، راهنما و مشخصات صفحه‌ی دوزبانه.

## سرویس‌دهنده‌های پیامک
`log` (پیش‌فرض)، کاوه‌نگار، ملی‌پیامک، قاصدک، SMS.ir، Twilio (با وبهوک تحویل) و زنجیره‌ی جایگزین. جزئیات و نکات راستی‌آزمایی: `references/providers.md`.

## نصب
- **Claude.ai:** تنظیمات ← Capabilities ← Skills ← آپلود `admin-smart-promo-skill-1.0.0.zip`.
- **Claude Code:** پوشه‌ی `admin-smart-promo` را در `~/.claude/skills/` یا `.claude/skills/` پروژه کپی کنید.
- **سایر ابزارها:** فایل `admin-smart-promo/SKILL.md` را به عامل معرفی کنید.

بعد داخل پروژه بنویسید: «پنل ادمین سایتم رو آنالیز کن، بخش آنالیز ساعات ورود و پیامک تبلیغاتی با کد تخفیف یک‌بارمصرف رو اضافه کن.»

## محدودیت‌های شناخته‌شده‌ی نسخه ۱.۰.۰
MySQL پشتیبانی نمی‌شود · وبهوک تحویل فقط برای Twilio · پیام‌رسان‌ها هنوز نیستند · رسپی Laravel و WooCommerce راهنمای پورت هستند (کد تست‌شده نیستند) · جدول خطاهای سرویس‌دهنده‌ها را قبل از استفاده‌ی واقعی با مستندات فعلی‌شان تطبیق دهید · مشاوره‌ی حقوقی نیست.

## مجوز
**سورس‌اِویلبل، نه اوپن‌سورس.** استفاده در هر پروژه (شخصی، تجاری، کار مشتری) و کپی فایل‌های اجرایی داخل پروژه‌ی خودتان آزاد است و کدی که برای پروژه‌ی شما تولید می‌شود مال شماست؛ بازنشر، فروش یا توزیع آن (حتی با تغییر نام یا بازنویسی) ممنوع است. متن کامل: `LICENSE` (انگلیسی، معتبر) و `LICENSE.fa.md`.

</div>
