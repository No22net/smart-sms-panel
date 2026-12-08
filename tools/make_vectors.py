#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""Maintainer tool: (re)generate the shared test vectors that are derived from the Python reference algorithms
(coupon codes, SMS segments, peak hours). Every core implementation (TypeScript, Python, ports) must reproduce them.
Hand-written vectors (windows, offers, coupon, phone) live next to them and are edited by hand."""
import json, random, subprocess, sys, tempfile, os
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SK = ROOT / "admin-smart-promo"
sys.path.insert(0, str(SK / "scripts"))
import coupon_codes as cc  # noqa: E402
import sms_segments as ss  # noqa: E402

OUT = SK / "vectors"
OUT.mkdir(exist_ok=True)
rnd = random.Random(20260101)

# ---- codes
bodies = ["".join(rnd.choice(cc.ALPHABET) for _ in range(8)) for _ in range(30)]
bodies += ["22222222", "ZZZZZZZZ", "23456789", "ABCDEFGH"[:8], "9999AAAA"]
cases = []
for b in bodies:
    chk = cc.check_char(b)
    cases.append({"body": b, "check": chk, "raw": b + chk, "display": cc.fmt(b + chk), "displayPrefixed": cc.fmt(b + chk, "GOL")})
invalid = []
for c in cases[:12]:
    raw = c["raw"]
    pos = rnd.randrange(0, len(raw) - 1)
    alt = next(a for a in cc.ALPHABET if a != raw[pos])
    bad = raw[:pos] + alt + raw[pos + 1:]
    if not cc.verify(bad):
        invalid.append(bad)
extra_invalid = ["", "A", "0OIL1234", "ABCD-EFGH", "22222222" + "2" if cc.check_char("22222222") != "2" else "22222222" + "3"]
json.dump({
    "alphabet": cc.ALPHABET, "cases": cases,
    "invalid": sorted(set(invalid + extra_invalid)),
    "normalise": [
        {"in": " gol-abcd-efgh-2 ", "prefix": "GOL", "out": "ABCDEFGH2"},
        {"in": "abcd efgh 2", "prefix": "", "out": "ABCDEFGH2"},
        {"in": "ABCD-EFGH-2", "prefix": "GOL", "out": "ABCDEFGH2"},
    ],
}, open(OUT / "codes.json", "w"), ensure_ascii=False, indent=1)

# ---- segments
texts = [
    "", "Hello", "a" * 160, "a" * 161, "a" * 306, "a" * 307,
    "{}" * 40, "{}" * 41, "€" * 80, "€" * 81,
    "س" * 70, "س" * 71, "س" * 134, "س" * 135, "س" * 140,
    "سلام متین عزیز، کد تخفیف شما ABCD-2345-X فقط امشب 18 تا 22 معتبر است. لغو 11",
    "Hi 😀", "😀" * 35, "😀" * 36, "mixed سلام text",
]
seg = []
for t in texts:
    r = ss.analyse(t)
    seg.append({"text": t, "encoding": r["encoding"], "units": r["units"], "segments": r["segments"],
                "singleLimit": r["single_limit"], "multipartLimit": r["multipart_limit"],
                "unitsLeft": r["units_left_in_last_segment"]})
json.dump({"cases": seg}, open(OUT / "segments.json", "w"), ensure_ascii=False, indent=1)

# ---- peak hours (synthetic but deterministic, Tehran traffic with evening peak and night valley)
weights = [1, 1, 1, 1, 1, 2, 3, 5, 7, 8, 8, 8, 7, 7, 8, 9, 10, 12, 14, 17, 19, 18, 12, 4]
end = datetime(2026, 11, 30, 20, 0, tzinfo=timezone.utc)
stamps = []
for day in range(30):
    base = (end - timedelta(days=day)).replace(hour=0, minute=0, second=0)
    n = rnd.randint(80, 130) + (25 if (base.weekday() in (3, 4)) else 0)
    for _ in range(n):
        h = rnd.choices(range(24), weights)[0]
        stamps.append(int((base + timedelta(hours=h, minutes=rnd.randrange(60), seconds=rnd.randrange(60))).timestamp() * 1000))
stamps.sort()
sparse = stamps[:57]
def run_peak(ts, tz="Asia/Tehran", **kw):
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
        f.write("\n".join(str(x) for x in ts))
        p = f.name
    args = [sys.executable, str(SK / "scripts" / "peak_hours.py"), p, "--tz", tz]
    for k, v in kw.items():
        args += [f"--{k.replace('_','-')}", str(v)]
    out = json.loads(subprocess.check_output(args))
    os.unlink(p)
    return out
def pack(o, bm=15):
    return {"visits": o["visits"], "distinctDays": o["distinct_days"], "confidence": o["confidence"],
            "matrix": o["matrix_weekday_by_hour"], "hourly": o["hourly_profile"], "fine": o[f"profile_{bm}min"],
            "peak": [{"start": w["start"], "end": w["end"], "visits": w["visits"], "share": w["share_percent"]} for w in o["peak_windows"]],
            "quiet": [{"start": w["start"], "end": w["end"], "visits": w["visits"], "share": w["share_percent"]} for w in o["quiet_windows"]],
            "bestPerWeekday": {k: (None if v is None else {"start": v["start"], "end": v["end"], "visits": v["visits"], "share": v["share_percent"]}) for k, v in o["best_window_per_weekday"].items()}}
cases = [
    {"name": "tehran-30d-default", "tz": "Asia/Tehran", "options": {}, "timestamps": stamps, "expect": pack(run_peak(stamps))},
    {"name": "tehran-window3-top2", "tz": "Asia/Tehran", "options": {"windowHours": 3, "top": 2}, "timestamps": stamps, "expect": pack(run_peak(stamps, window=3, top=2))},
    {"name": "newyork-dst", "tz": "America/New_York", "options": {}, "timestamps": stamps, "expect": pack(run_peak(stamps, tz="America/New_York"))},
    {"name": "tehran-sparse-low-confidence", "tz": "Asia/Tehran", "options": {}, "timestamps": sparse, "expect": pack(run_peak(sparse))},
    {"name": "tehran-bucket30", "tz": "Asia/Tehran", "options": {"bucketMinutes": 30}, "timestamps": stamps, "expect": pack(run_peak(stamps, bucket_minutes=30), 30)},
]
json.dump({"cases": cases}, open(OUT / "peak.json", "w"), indent=None, separators=(",", ":"))
print("vectors written:", [p.name for p in OUT.iterdir()])
