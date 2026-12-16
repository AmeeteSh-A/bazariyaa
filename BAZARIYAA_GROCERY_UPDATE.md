# Grocery update — staging candidate

Based on the provided project ZIP and DB metadata dated Dec 15, 2026. Not deployed. The original ZIP is unchanged. No live database connection was made.

## Setup

1. Keep the current project and database backup. Extract this archive into a separate folder.
2. Review `db/01_search_update.sql` against the current database schema. Run it first in staging. It changes `grocery_search_grouped` and adds a retailer-name RPC, and is necessary for quantity ranges and retailer language. `db/01_search_rollback.sql` restores the function from the supplied snapshot (do not use if there have been subsequent unrelated DB edits).
3. Configure a local `.env` from your own environment. The supplied archive contained secrets; rotate them if active. No real keys are included here. Run `npm ci`, `npx tsc --noEmit`, `npm run build`, and `npm run dev` in the extracted folder. Dependencies were not installed in the audit runtime, so a complete build/browser validation has not been performed.
4. Verify search queries such as `app`, `apple`, `cheapest organic apples under AED 15`, `apple 500g-1kg`, `apple 1,000g`, and `apple from <actual retailer name>`. Test dropdowns, cart and list plans, history and selected vendor image. Check SQL execution plans before production.
5. `db/02_security_review.sql` is separate, **not** part of the search migration. It revokes public client write privileges and enables RLS on grocery base tables. Review dependencies, existing clients and RPCs before applying. It is not a complete permissions audit.

## Changes

- More brands/variants dropdown shows all variants and selects the existing offer/pack without changing image provenance. Comparison action labelled on product cards and cart link resolves the saved display group when available.
- Price history chart uses the first and last observation of each consecutive equal-price run; all raw observations remain available in the details panel. Dates between observations are not claimed as verified.
- Search: deterministic cheapest intent, thousands-separated quantity, quantity ranges and real retailer suffixes. Staged SQL updates prioritize known family matches for broad search, retain prefix suggestions and align price sorting more closely with availability/pack selection. Existing discovery relations are preserved; grouped results provide product suggestions. No fabricated variants or search terms based on unknown inventory.
- Basket and reviewed smart list: one-retailer-only, optional cross-retailer splitting of a requirement, flexible packs, extra quantity, optional manual delivery estimate. Incomplete single-retailer plans are excluded. Additional offers can retain themselves in a plan if identity, exact quantity, link and recent stock are verified, but are not assumed equivalent to other products. Plans are explicitly bounded, not guaranteed globally optimal. The list only applies an explicit reviewed plan. Existing choices remain unchanged on error.
- Quantity and availability trust handling made more consistent between catalogue and cart. Stale out-of-stock observations no longer automatically hide smart-list choices.

## Pending database work — not destructive

The existing `grocery_offer_catalog` already combines the two tables for browsing. A physical merge cannot safely be performed from schema metadata alone. Run `db/00_catalog_audit.sql` and provide results, plus the actual ingestion/sync scripts. Review stable ID aliases, latest trustworthy observations, history migration, uniqueness, matching evidence, cache refresh, and actual source categories before switching writers. Keep both tables and both history stores intact until migration reconciliation and regression tests pass. No automatic cross-brand substitution. No invented delivery or location-specific inventory. Existing discovery facts still depend in part on the legacy discovery RPC, and exact product matching remains conservative. No legacy files removed in this candidate.

## Local regression test

From the project root, with TypeScript installed:

```
npx tsc lib/grocery/query.ts lib/grocery/history.ts lib/grocery/basket.ts --target es2020 --module commonjs --strict --skipLibCheck --outDir .grocery-test-build
node tests/grocery-regression.cjs "$(pwd)/.grocery-test-build"
```

Windows PowerShell: use `node tests/grocery-regression.cjs "$PWD/.grocery-test-build"` for the second command. The isolated tests passed in the audit environment. The TypeScript/TSX syntax scan passed; this is not a complete project type check, SQL execution test, or live application test.
