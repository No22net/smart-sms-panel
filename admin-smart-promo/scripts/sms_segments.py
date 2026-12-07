#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""admin-smart-promo: SMS encoding / segment / cost estimator (stdlib only).

Usage:
  sms_segments.py "متن پیامک" [--cost-per-segment 250] [--recipients 1000]
  echo "text" | sms_segments.py - 

GSM-7 text: 160 chars (153 per part when multipart). Anything else (all Persian/Arabic, emoji): UCS-2,
70 chars (67 per part when multipart). Emoji and other non-BMP chars count as 2 UTF-16 units.
Carrier rules vary slightly - treat the result as an estimate and confirm with the provider.
"""
import argparse, json, math, sys

GSM7_BASIC = ("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?"
              "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà")
GSM7_EXT = "^{}\\[~]|€\f"  # each costs 2 units


def analyse(text: str) -> dict:
    if all(c in GSM7_BASIC or c in GSM7_EXT for c in text):
        enc, units = "GSM-7", sum(2 if c in GSM7_EXT else 1 for c in text)
        single, multi = 160, 153
    else:
        enc = "UCS-2"
        units = len(text.encode("utf-16-le")) // 2
        single, multi = 70, 67
    segments = 0 if units == 0 else (1 if units <= single else math.ceil(units / multi))
    return {"encoding": enc, "units": units, "segments": segments,
            "single_limit": single, "multipart_limit": multi,
            "units_left_in_last_segment": 0 if segments == 0 else (single - units if segments == 1 else segments * multi - units)}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("text", help="message text, or - to read stdin")
    p.add_argument("--cost-per-segment", type=float)
    p.add_argument("--recipients", type=int, default=1)
    a = p.parse_args(argv)
    text = sys.stdin.read().rstrip("\n") if a.text == "-" else a.text
    r = analyse(text)
    if a.cost_per_segment is not None:
        r["estimated_total_cost"] = round(r["segments"] * a.cost_per_segment * a.recipients, 2)
    print(json.dumps(r, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
