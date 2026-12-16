# Grocery follow-up revision

Base: the previous `bazariyaa_grocery_staging.zip`, not a new project. Credentials remain excluded. No live database writes or connection were made.

## Changes
- Group identical uncertain pack display labels within a variant and across pack chips. Preserve distinct retailer offer IDs; a display bucket does not certify quantity. Other variants/origins for a selected pack are listed separately and selectable. No unit-price/lowest-price claim for uncertain quantities.
- Cart and smart-list comparison now retrieve both source types from `grocery_grouped_offer_catalog`. Refresh and candidate matching use the same offer identity rules. Same-brand default; optional verified brand substitutes; fresh produce can vary origin only when explicit variety, form and conservative title evidence agree. Stale/unknown stock is not treated as confirmed. Grouping alone is not proof of equivalence. Both existing splitting and pack preferences remain.
- Smart-list cards use the exact offer's image, listing title, brand, retailer and pack count. Price on hover and keyboard focus, visible on touch. Explicit quantities require exact fulfillment; no implicit overbuy. Options remain capped at 12 among 40 returned search groups. No alternative image fallback.
- Plan cards compare recorded subtotal against the original; report unmatched items, preserve them, and show candidate diagnostics in cart. No guaranteed global optimality or live retailer checkout claim.
- `db/03_merge_evidence.sql` is a new read-only single-result JSON export. No schema migrations are required for these follow-up fixes if the supplied grouped view exists. Previous migration files are retained; do not re-run them blindly. Physical table consolidation and taxonomy expansion are deliberately not included.

## Verification
70 TypeScript/TSX files transpiled with zero syntax diagnostics. Existing and new regression assertions passed using locally compiled pure modules and synthetic fixtures: uncertainty grouping, supplemental candidates, same-brand default, optional brand alternatives, origin/variety restrictions, stale stock exclusion, split vs single-retailer, and partial basket preservation. No full Next.js build, live database, browser UI or production search tests were performed. Dependencies are not installed in the sandbox.

## Install
Extract separately, restore your own `.env` locally, and run `npm ci`, `npx tsc --noEmit`, `npm run build`, and `npm run dev`. Compare against a staging database. If using your previous working copy with new changes, merge files carefully rather than overwriting it. Clear/re-add an old basket item if its recorded identity/pack has changed.

## Remaining information
- Actual result from `db/03_merge_evidence.sql` (one SELECT, one JSON result). The previously supplied output was storage statistics, not overlap or product samples.
- Current synchronization/writer script that inserts/upserts `grocery_listings`, `grocery_browse_offers`, price observations and refreshes materialized metadata. The uploaded Python ingestion file is read-only staging; it does not write the main offer tables.
- Example normalized observation/reconciliation records for apple and a branded supermarket product if available. No keys or database connection strings.

## Optional upstream staging fix
`ingestion/grocery_ingest.py` is a copy of the supplied Python staging script with a tested quantity parsing correction. Original `qparse('1,500 g')` returned 500 g and `qparse('1,000 g')` returned None. The revision handles valid thousands separators and rejects ambiguous comma quantities. The Mongo projection also now retains several fields the existing extraction functions already consume (e.g. `availability`, `weight_unit`, `product_name`). This does not update any database records or replace the missing synchronization writer. Review generated staging outputs before using them to sync.
