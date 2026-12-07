#!/usr/bin/env python3
# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""admin-smart-promo: unique coupon code generator + checksum verifier (stdlib only).

Usage:
  coupon_codes.py generate --count 5 [--prefix GOL] [--length 8]
  coupon_codes.py verify GOL-ABCD-EFGH-X

Algorithm (port this to the project's language):
  * CSPRNG random body from a 32-char unambiguous alphabet
  * 1 Luhn-mod-32 check char appended (typo detection ONLY, not security)
  * Display grouped by 4 with hyphens; normalise (upper, strip space/hyphen) before lookup
Security comes from binding the code to a customer + rate limiting, not from secrecy.
"""
import argparse, math, secrets, sys

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # 32 chars, no 0/O/1/I
N = len(ALPHABET)


def check_char(body: str) -> str:
    factor, total = 2, 0
    for ch in reversed(body):
        add = factor * ALPHABET.index(ch)
        factor = 1 if factor == 2 else 2
        total += add // N + add % N
    return ALPHABET[(N - total % N) % N]


def normalise(code: str, prefix: str = "") -> str:
    c = "".join(code.upper().split()).replace("-", "")
    return c[len(prefix):] if prefix and c.startswith(prefix.upper()) else c


def generate_one(length: int = 8) -> str:
    body = "".join(secrets.choice(ALPHABET) for _ in range(length))
    return body + check_char(body)


def fmt(raw: str, prefix: str = "") -> str:
    groups = [raw[i:i + 4] for i in range(0, len(raw), 4)]
    return "-".join(([prefix.upper()] if prefix else []) + groups)


def verify(code: str, prefix: str = "") -> bool:
    raw = normalise(code, prefix)
    return len(raw) >= 2 and all(c in ALPHABET for c in raw) and check_char(raw[:-1]) == raw[-1]


def generate(count: int, length: int = 8, prefix: str = "") -> list:
    seen, out = set(), []
    while len(out) < count:
        raw = generate_one(length)
        if raw in seen:  # in production: DB unique index + retry
            continue
        seen.add(raw)
        out.append(fmt(raw, prefix))
    return out


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("generate")
    g.add_argument("--count", type=int, default=5)
    g.add_argument("--length", type=int, default=8)
    g.add_argument("--prefix", default="")
    v = sub.add_parser("verify")
    v.add_argument("code")
    v.add_argument("--prefix", default="")
    a = p.parse_args(argv)
    if a.cmd == "generate":
        if a.length < 6:
            sys.exit("length must be >= 6")
        print(f"# entropy: {a.length * math.log2(N):.0f} bits per code", file=sys.stderr)
        print("\n".join(generate(a.count, a.length, a.prefix)))
    else:
        ok = verify(a.code, a.prefix)
        print("valid" if ok else "invalid")
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
