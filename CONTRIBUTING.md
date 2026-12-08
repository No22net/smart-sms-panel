# Contributing

By opening a pull request you accept section 6 of the licence (contributions are licensed to the licensor).

## Where help is welcome
Provider adapters, framework recipes, translations (`i18n/`), and test vectors for edge cases.

## Rules
1. **Logic lives in `core/ts` and nowhere else.** A recipe is glue only. Never copy engine logic into a recipe.
2. **Vectors first.** A behaviour change starts with a new/changed case in `admin-smart-promo/vectors/*.json`; the TypeScript and Python tests must both pass.
3. **Providers are verified, not guessed.** Cite the vendor's official documentation or SDK in the file header, add fixture tests with a mock `fetch`, and never put an API key in an error message.
4. **Modules are manifests.** Edit `core/ts/src/modules.ts`, then `npm run gen` (regenerates `modules/*/module.json` and `adapters/storage/schema.sql`). `npm run gen:check` and `python admin-smart-promo/scripts/promo.py lint` must pass.
5. **Tests on both databases:** `cd admin-smart-promo/core/ts && npm test` (SQLite) and `PROMO_TEST_PG_URL=postgres://... npm test` (PostgreSQL).
6. Keep money as integers, times as UTC epoch ms, and every schema change additive and `IF NOT EXISTS`.

## Checks before a PR
```
cd admin-smart-promo/core/ts && npm install && npm run typecheck && npm test && npm run gen:check
python3 -m unittest tests/test_vectors.py        # from the repo root
admin-smart-promo/scripts/check_recipes.sh
```
