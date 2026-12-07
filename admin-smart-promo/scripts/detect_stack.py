#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""admin-smart-promo: detect the web stack and which features already exist (stdlib only).

Usage: detect_stack.py [project_root]
Prints JSON: stack hints + for each feature (admin, analytics, sms, coupon, consent, scheduler)
the files that look related, so the AI can read them and write a Gap Report.
Heuristic only - always open the files before concluding.
"""
import json, os, re, sys
from pathlib import Path

SKIP_DIRS = {".git", "node_modules", "vendor", "dist", "build", ".next", ".nuxt", ".svelte-kit", "__pycache__",
             ".venv", "venv", "env", "storage", "coverage", ".turbo", "target", ".cache", "public", "static"}
TEXT_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".php", ".py", ".rb", ".vue", ".svelte", ".twig",
            ".erb", ".prisma", ".sql", ".html", ".blade", ".java", ".kt", ".go", ".cs", ".json", ".yml", ".yaml"}
MAX_FILES, MAX_BYTES = 6000, 300_000

FEATURES = {
    "admin": re.compile(r"(^|/)(admin|dashboard|backoffice|panel|cms|filament|nova)(/|\.|-|_|$)", re.I),
    "analytics": re.compile(r"analytic|pageview|page_view|visit(or|s|_event|_log)|traffic|session_hash|plausible|matomo|umami", re.I),
    "sms": re.compile(r"\bsms\b|kavenegar|melipayamak|ghasedak|farapayamak|sms\.ir|twilio|vonage|nexmo|msg91|پیامک", re.I),
    "coupon": re.compile(r"coupon|voucher|promo_?code|discount_?code|کد تخفیف|\bdiscounts?\b", re.I),
    "consent": re.compile(r"opt[_-]?(in|out)|sms_?consent|unsubscribe|marketing_?consent|لغو ?۱۱|لغو 11", re.I),
    "scheduler": re.compile(r"crontab|node-cron|\bbull(mq)?\b|agenda|celery|sidekiq|schedule:run|vercel\.json|apscheduler|kernel->schedule", re.I),
}

MANIFESTS = {
    "package.json": "node", "composer.json": "php", "requirements.txt": "python", "pyproject.toml": "python",
    "Gemfile": "ruby", "go.mod": "go", "pom.xml": "java", "build.gradle": "java",
}
DEP_HINTS = {
    "next": "Next.js", "nuxt": "Nuxt", "@remix-run/react": "Remix", "express": "Express", "@nestjs/core": "NestJS",
    "fastify": "Fastify", "react": "React", "vue": "Vue", "svelte": "Svelte", "astro": "Astro",
    "prisma": "Prisma", "@prisma/client": "Prisma", "drizzle-orm": "Drizzle", "typeorm": "TypeORM",
    "sequelize": "Sequelize", "mongoose": "MongoDB/Mongoose", "pg": "PostgreSQL", "mysql2": "MySQL", "better-sqlite3": "SQLite",
    "laravel/framework": "Laravel", "filament/filament": "Filament admin", "woocommerce": "WooCommerce",
    "django": "Django", "flask": "Flask", "fastapi": "FastAPI", "rails": "Rails", "sqlalchemy": "SQLAlchemy",
}


def walk(root: Path):
    count = 0
    for dp, dns, fns in os.walk(root):
        dns[:] = [d for d in dns if d not in SKIP_DIRS]
        for fn in fns:
            count += 1
            if count > MAX_FILES:
                return
            yield Path(dp) / fn


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    if not root.is_dir():
        sys.exit(f"Not a directory: {root}")
    report = {"root": str(root), "manifests": [], "stack_hints": set(), "wordpress": False, "env_example": None,
              "features": {k: {"path_matches": [], "content_matches": []} for k in FEATURES}, "truncated": False}
    n = 0
    for f in walk(root):
        n += 1
        rel = f.relative_to(root).as_posix()
        if f.name in MANIFESTS:
            report["manifests"].append(rel)
            try:
                txt = f.read_text(encoding="utf-8", errors="ignore").lower()
                for key, label in DEP_HINTS.items():
                    if re.search(r'["\'\s>=~^/]' + re.escape(key) + r'["\'\s=<>~^]', txt):
                        report["stack_hints"].add(label)
            except OSError:
                pass
        if f.name in (".env.example", ".env.sample"):
            report["env_example"] = rel
        if "wp-content" in rel or f.name == "wp-config.php":
            report["wordpress"] = True
        for name, rx in FEATURES.items():
            if rx.search(rel) and len(report["features"][name]["path_matches"]) < 8:
                report["features"][name]["path_matches"].append(rel)
        if f.suffix.lower() in TEXT_EXT:
            try:
                if f.stat().st_size > MAX_BYTES:
                    continue
                txt = f.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for name, rx in FEATURES.items():
                if name == "admin":
                    continue
                bucket = report["features"][name]["content_matches"]
                if len(bucket) < 8 and rx.search(txt) and rel not in bucket:
                    bucket.append(rel)
    report["files_scanned"] = n
    report["truncated"] = n >= MAX_FILES
    report["stack_hints"] = sorted(report["stack_hints"])
    if report["wordpress"]:
        report["stack_hints"].append("WordPress")
    report["note"] = ("Heuristic scan. Open the listed files before concluding a feature exists; "
                      "empty lists do not prove absence (check the DB schema and routes too).")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
