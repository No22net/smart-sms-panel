#!/usr/bin/env bash
# Type-checks recipes/nextjs-prisma against real Next.js/React types, the way a project would use it:
# core is copied to promo/core and the module ui.json files to promo/ui-specs. Needs network for `npm install`.
set -euo pipefail
SK="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
cp -r "$SK/recipes/nextjs-prisma/." "$WORK/"
cp -r "$SK/core/ts/src" "$WORK/promo/core"
mkdir -p "$WORK/promo/ui-specs"
for m in analytics automations campaigns consent simulator sms; do cp "$SK/modules/$m/ui.json" "$WORK/promo/ui-specs/$m.json"; done
cd "$WORK"
npm install --silent --no-audit --no-fund >/dev/null 2>&1
npx tsc --noEmit -p tsconfig.json
npx tsx --test test/ui.test.tsx 2>&1 | grep -E "^# (pass|fail)"
echo "nextjs-prisma recipe type-checks and UI tests pass ($WORK)"

# --- express recipe: real server smoke test
WORK2="$(mktemp -d)"
cp -r "$SK/recipes/express/." "$WORK2/"
cp -r "$SK/core/ts/src" "$WORK2/core"
cd "$WORK2"
npm install --silent --no-audit --no-fund >/dev/null 2>&1
npx tsc --noEmit -p tsconfig.json
npm test 2>&1 | grep -E "^# (pass|fail)"
echo "express recipe OK ($WORK2)"
