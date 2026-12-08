#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""admin-smart-promo v1.0.0 - one CLI for every helper (Python 3.9+, stdlib only).

  promo.py detect [project]            what the project already has (framework, ORM, admin, analytics, sms, coupons...)
  promo.py plan [--modules a,b]        install order, tables, cron tasks, env vars, hooks for the chosen modules
  promo.py schema                      print the portable SQL schema (PostgreSQL + SQLite)
  promo.py lint                        validate module manifests, dependencies, files, versions, schema coverage
  promo.py doctor <project>            static checks of an installed project (wiring, secrets, auth stub, hooks)
  promo.py vectors                     run the shared test vectors against the Python reference algorithms
  promo.py peak|code|segments ...      the algorithm helpers (peak_hours.py, coupon_codes.py, sms_segments.py)
"""
import json, re, runpy, sys, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SK = HERE.parent
VERSION = "1.0.0"


def load_modules():
    out = {}
    for p in sorted((SK / "modules").glob("*/module.json")):
        out[p.parent.name] = json.loads(p.read_text(encoding="utf-8"))
    return out


def resolve(mods, wanted):
    order, state = [], {}
    def visit(i, trail):
        if i not in mods:
            raise SystemExit(f"unknown module '{i}' (known: {', '.join(sorted(mods))})")
        if state.get(i) == 2: return
        if state.get(i) == 1: raise SystemExit("dependency cycle: " + " -> ".join(trail + [i]))
        state[i] = 1
        for d in mods[i]["dependsOn"]: visit(d, trail + [i])
        state[i] = 2; order.append(i)
    for w in wanted: visit(w, [])
    return order


def cmd_plan(argv):
    mods = load_modules()
    wanted = sorted(mods)
    if "--modules" in argv:
        wanted = [m for m in argv[argv.index("--modules") + 1].split(",") if m]
    order = resolve(mods, wanted)
    tables = ["promo_meta", "promo_settings", "promo_events"] + [t for m in order for t in mods[m]["tables"]]
    plan = {
        "version": VERSION, "install_order": order, "tables": tables,
        "cron_tasks": [t for m in order for t in mods[m]["tasks"]],
        "env": sorted({e for m in order for e in mods[m]["env"]} | {"PROMO_CRON_SECRET"}),
        "hooks": sorted({h for m in order for h in mods[m]["hooks"]}),
        "routes": sum(len(mods[m]["routes"]) for m in order),
        "menu": [x for m in order for x in mods[m]["menu"]],
        "host_footprint": {
            "copy": ["promo/core (unchanged)", "promo/index.ts", "promo/host.ts", "promo/auth.ts", "one catch-all route", "one admin page route"],
            "edit_existing_code": "at most the 4 hook call sites (visit, coupon apply, order result, cart changed) + the layout beacon",
            "cron": "one line, every minute",
        },
    }
    print(json.dumps(plan, indent=2, ensure_ascii=False))
    return 0


def cmd_lint(argv):
    errs, mods = [], load_modules()
    ids = set(mods)
    schema = (SK / "adapters/storage/schema.sql").read_text(encoding="utf-8")
    pkg = json.loads((SK / "core/ts/package.json").read_text())
    if pkg["version"] != VERSION: errs.append(f"core/ts/package.json version {pkg['version']} != {VERSION}")
    skill = (SK / "SKILL.md").read_text(encoding="utf-8")
    if not re.search(r'^\s+version: "?' + re.escape(VERSION) + r'"?\s*$', skill, re.M): errs.append("SKILL.md frontmatter version missing/mismatched")
    top = re.search(r"^## (\d+\.\d+\.\d+)", (SK.parent / "CHANGELOG.md").read_text(), re.M)
    if not top or top.group(1) != VERSION: errs.append(f"CHANGELOG top entry is {top and top.group(1)}, expected {VERSION}")
    seen_tables = set()
    for i, m in mods.items():
        req = ["id", "version", "title", "description", "dependsOn", "tables", "tasks", "routes", "menu", "env", "hooks", "events", "guide", "ui"]
        miss = [k for k in req if k not in m]
        if miss: errs.append(f"{i}: missing keys {miss}"); continue
        if m["id"] != i: errs.append(f"{i}: id mismatch")
        if m["version"] != VERSION: errs.append(f"{i}: version {m['version']}")
        for d in m["dependsOn"]:
            if d not in ids: errs.append(f"{i}: unknown dependency {d}")
        for t in m["tables"]:
            if not t.startswith("promo_"): errs.append(f"{i}: table {t} lacks promo_ prefix")
            if t in seen_tables: errs.append(f"table {t} defined by two modules")
            seen_tables.add(t)
            if f"CREATE TABLE IF NOT EXISTS {t} " not in schema: errs.append(f"{i}: {t} not in schema.sql")
        for f in (m["guide"], m["ui"]):
            if not (SK / "modules" / i / f).exists(): errs.append(f"{i}: missing {f}")
        for r in m["routes"]:
            if r["auth"] == "admin" and "permission" not in r: errs.append(f"{i}: admin route {r['path']} has no permission")
            if r["auth"] == "public" and r["path"] not in ("/v", "/s/:code", "/sms/webhook"): errs.append(f"{i}: unexpected public route {r['path']}")
        ui = json.loads((SK / "modules" / i / "ui.json").read_text(encoding="utf-8"))
        for pg in ui["pages"]:
            if not (pg["title"].get("en") and pg["title"].get("fa")): errs.append(f"{i}: page {pg['id']} not bilingual")
    try:
        resolve(mods, sorted(mods))
    except SystemExit as e:
        errs.append(str(e))
    for p in [SK / "SKILL.md"] + sorted((SK / "references").glob("*.md")) + sorted((SK / "modules").glob("*/guide.md")):
        for link in re.findall(r"`((?:references|modules|scripts|vectors|recipes|adapters|core)/[A-Za-z0-9_./-]+\.[a-z]+)`", p.read_text(encoding="utf-8")):
            if not (SK / link).exists(): errs.append(f"{p.relative_to(SK)}: dead reference {link}")
    for e in errs: print("ERROR", e)
    print(f"lint: {len(mods)} modules, {len(errs)} error(s)")
    return 1 if errs else 0


SECRET = re.compile(r"""(SMS_API_KEY|SMS_AUTH_TOKEN|SMS_PASSWORD|PROMO_[A-Z_]*SECRET)\s*[=:]\s*['"]?([A-Za-z0-9_\-+/=]{12,})""")
TEXT = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".php", ".py", ".rb", ".json", ".yml", ".yaml", ".env", ".md", ".txt", ".toml"}
SKIP = {".git", "node_modules", ".next", "dist", "build", "vendor", "__pycache__", ".venv", "coverage"}


def walk(root):
    for p in root.rglob("*"):
        if any(part in SKIP for part in p.parts) or not p.is_file(): continue
        if p.suffix in TEXT or p.name.startswith(".env"):
            try:
                if p.stat().st_size < 400_000: yield p
            except OSError: pass


def cmd_doctor(argv):
    if not argv: print("usage: promo.py doctor <project_root>"); return 2
    root = Path(argv[0]).resolve()
    res = []
    add = lambda level, msg: res.append((level, msg))
    files = list(walk(root))
    text = {p: p.read_text(encoding="utf-8", errors="ignore") for p in files}
    core = [p for p in files if p.as_posix().endswith("promo/core/db/schema.ts")]
    if not core: add("ERROR", "promo/core not found (copy admin-smart-promo/core/ts/src to <project>/promo/core)")
    else:
        m = re.search(r"VERSION = '([\d.]+)'", text[core[0]])
        add("OK" if m and m.group(1) == VERSION else "WARN", f"promo/core version {m.group(1) if m else '?'} (skill {VERSION})")
    wiring = [p for p in files if "createPromo(" in text[p] and "promo/core" not in p.as_posix()]
    add("OK" if wiring else "ERROR", "createPromo() wiring found" if wiring else "no file calls createPromo()")
    route = [p for p in files if re.search(r"\.http\(\s*\{", text[p]) and "promo/core" not in p.as_posix()]
    add("OK" if route else "ERROR", "catch-all route / mount calls promo.http()" if route else "no route forwards requests to promo.http()")
    for hook in ("onCouponApply", "onOrder"):
        used = [p for p in files if f"hooks.{hook}" in text[p] and "promo/core" not in p.as_posix() and not p.name.endswith(".md")]
        add("OK" if used else "ERROR", f"hook {hook} is called" if used else f"hook {hook} is never called (checkout would not use the engine)")
    for hook in ("onVisit", "onCartChanged"):
        used = any(f"hooks.{hook}" in t or "PromoBeacon" in t for p, t in text.items() if "promo/core" not in p.as_posix() and not p.name.endswith(".md"))
        add("OK" if used else "WARN", f"hook {hook} is called" if used else f"hook {hook} not used (analytics / abandoned-cart will be empty)")
    auth = [p for p in files if p.name.startswith("auth.") and "promo" in p.as_posix()]
    for p in auth:
        if re.search(r"return null;\s*//\s*deny everything", text[p]): add("ERROR", f"{p.relative_to(root)} is still the deny-all stub: admin API is unusable")
        if re.search(r"permissions:\s*\[['\"]promo\.marketing['\"]", text[p]) and "session" not in text[p].lower() and "cookie" not in text[p].lower(): add("ERROR", f"{p.relative_to(root)} grants permissions without checking a session")
    envex = [p for p in files if p.name.startswith(".env") and "example" in p.name]
    add("OK" if any("PROMO_CRON_SECRET" in text[p] for p in envex) else "WARN", ".env.example documents PROMO_CRON_SECRET" if any("PROMO_CRON_SECRET" in text[p] for p in envex) else ".env.example does not mention PROMO_CRON_SECRET")
    leaks = []
    for p in files:
        if "example" in p.name or p.suffix == ".md": continue
        for m in SECRET.finditer(text[p]):
            if not re.fullmatch(r"(x+|\*+|your[-_a-z]*|change[-_a-z]*|test[-_a-z]*|0+)", m.group(2), re.I): leaks.append(f"{p.relative_to(root)}: {m.group(1)}")
    for l in leaks: add("ERROR", f"possible committed secret -> {l}")
    gi = root / ".gitignore"
    if any(p.name == ".env" or p.name == ".env.local" for p in files) and not (gi.exists() and re.search(r"^\.env", gi.read_text(), re.M)): add("ERROR", ".env files exist but .gitignore does not ignore them")
    prov = re.findall(r"SMS_PROVIDER\s*=\s*([a-z]+)", "\n".join(t for p, t in text.items() if p.name.startswith(".env")))
    if prov and prov[-1] != "log": add("WARN", f"SMS_PROVIDER={prov[-1]}: real messages WILL be sent; run a test campaign to your own phone first")
    for lvl, msg in res: print(f"{lvl:5} {msg}")
    errors = sum(1 for l, _ in res if l == "ERROR")
    print(f"doctor: {errors} error(s), {sum(1 for l, _ in res if l == 'WARN')} warning(s)")
    return 1 if errors else 0


def cmd_vectors(argv):
    sys.path.insert(0, str(SK.parent / "tests"))
    suite = unittest.defaultTestLoader.loadTestsFromName("test_vectors")
    return 0 if unittest.TextTestRunner(verbosity=1).run(suite).wasSuccessful() else 1


def delegate(script):
    def run(argv):
        sys.argv = [script] + argv
        runpy.run_path(str(HERE / script), run_name="__main__")
        return 0
    return run


COMMANDS = {"plan": cmd_plan, "lint": cmd_lint, "doctor": cmd_doctor, "vectors": cmd_vectors,
            "detect": delegate("detect_stack.py"), "peak": delegate("peak_hours.py"), "code": delegate("coupon_codes.py"), "segments": delegate("sms_segments.py"),
            "schema": lambda a: print((SK / "adapters/storage/schema.sql").read_text(encoding="utf-8"), end="") or 0}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help") or sys.argv[1] not in COMMANDS:
        print(__doc__); sys.exit(0 if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help") else 2)
    sys.exit(COMMANDS[sys.argv[1]](sys.argv[2:]) or 0)
