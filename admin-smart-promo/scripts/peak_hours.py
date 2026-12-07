#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""admin-smart-promo: peak / quiet visit-window analysis (stdlib only, Python 3.9+).

Usage:
  peak_hours.py visits.csv --column occurred_at --tz Asia/Tehran [--days 28] [--window 2] [--top 3] [--bucket-minutes 15]
Input: CSV with a header (use --column), or .jsonl (use --column as key), or a plain text file with one timestamp per line.
Timestamps: ISO-8601 or epoch seconds/milliseconds. Naive timestamps are assumed UTC.
Output: JSON with weekday x hour matrix (Mon=0), hourly profile, finest-bucket profile, top/quiet windows, confidence.

This is the reference algorithm from references/analytics-hours.md - port it to the project's language
and run it on visit_buckets instead of a CSV.
"""
import argparse, csv, json, sys
from collections import Counter
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    sys.exit("Python 3.9+ required (zoneinfo)")


def parse_ts(v: str):
    v = v.strip()
    if not v:
        return None
    try:
        x = float(v)
        if x > 1e11:  # milliseconds
            x /= 1000.0
        return datetime.fromtimestamp(x, tz=timezone.utc)
    except ValueError:
        pass
    try:
        d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def read_timestamps(path: str, column: str):
    with open(path, newline="", encoding="utf-8") as f:
        if path.endswith(".jsonl"):
            for line in f:
                line = line.strip()
                if line:
                    yield json.loads(line).get(column, "")
        elif path.endswith(".csv"):
            for row in csv.DictReader(f):
                yield row.get(column, "")
        else:
            for line in f:
                yield line


def windows(profile, w, top, pick_max=True):
    """Greedy non-overlapping windows over a circular 24h profile."""
    scored = sorted(((sum(profile[(h + i) % 24] for i in range(w)), h) for h in range(24)),
                    key=lambda t: (-t[0] if pick_max else t[0], t[1]))
    chosen, used, total = [], set(), sum(profile) or 1
    for score, h in scored:
        hrs = {(h + i) % 24 for i in range(w)}
        if hrs & used:
            continue
        used |= hrs
        chosen.append({"start": f"{h:02d}:00", "end": f"{(h + w) % 24:02d}:00", "visits": score,
                       "share_percent": round(100 * score / total, 1)})
        if len(chosen) == top:
            break
    return chosen


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("file")
    p.add_argument("--column", default="occurred_at")
    p.add_argument("--tz", default="UTC")
    p.add_argument("--days", type=int, default=28)
    p.add_argument("--window", type=int, default=2, help="window length in hours")
    p.add_argument("--top", type=int, default=3)
    p.add_argument("--bucket-minutes", type=int, default=15, choices=[5, 10, 15, 20, 30, 60])
    a = p.parse_args(argv)
    try:
        tz = ZoneInfo(a.tz)
    except Exception:
        sys.exit(f"Unknown timezone {a.tz!r} (is tzdata installed?)")

    stamps = [d for d in (parse_ts(x) for x in read_timestamps(a.file, a.column)) if d]
    if not stamps:
        sys.exit("No parsable timestamps found")
    cutoff = max(stamps) - timedelta(days=a.days)
    stamps = [d.astimezone(tz) for d in stamps if d >= cutoff]

    matrix = [[0] * 24 for _ in range(7)]
    fine = Counter()
    days_seen = set()
    for d in stamps:
        matrix[d.weekday()][d.hour] += 1
        fine[(d.hour, d.minute // a.bucket_minutes * a.bucket_minutes)] += 1
        days_seen.add(d.date())
    hourly = [sum(matrix[dow][h] for dow in range(7)) for h in range(24)]
    n = len(stamps)
    confidence = "high" if n >= 200 and len(days_seen) >= 14 else "low"

    per_weekday = {}
    for dow in range(7):
        w = windows(matrix[dow], a.window, 1)
        per_weekday[str(dow)] = w[0] if w and sum(matrix[dow]) else None

    out = {
        "timezone": a.tz, "days_considered": a.days, "visits": n, "distinct_days": len(days_seen),
        "confidence": confidence,
        "note": None if confidence == "high" else "Fewer than 200 visits or 14 distinct days - suggestions are low confidence.",
        "weekday_index": "Mon=0 ... Sun=6",
        "matrix_weekday_by_hour": matrix,
        "hourly_profile": hourly,
        f"profile_{a.bucket_minutes}min": {f"{h:02d}:{m:02d}": c for (h, m), c in sorted(fine.items())},
        "peak_windows": windows(hourly, a.window, a.top, True),
        "quiet_windows": windows(hourly, a.window, a.top, False),
        "best_window_per_weekday": per_weekday,
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
