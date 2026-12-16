# Grocery revision 4

Application-only update based on revision 3. No new migration is needed; retain revision 3's installed search SQL. No live database changes.

## Changes
- Cart and list compare by product intent across relevant catalogue departments, not only a single display group. Same brand and exact identity preferred; cross-brand and flexible packs enabled by default in UI. Explicitly different milk fat content requires opt-in and is tried only if a complete intent-preserving plan is unavailable. Protected dietary attributes and known out-of-stock products are not silently relaxed.
- Recorded stock with missing/stale confirmation may be included in provisional plans (default; switch off for confirmed-only). No record is marked in stock by doing this. Known out-of-stock and preorder offers remain excluded.
- Legacy single-piece fresh apple/banana/pineapple offers with no quantity conflicts can participate provisionally; boxes/tubes/bulk/mixed/cut/processed titles are not treated as individual fruit. Other unverified packages can only be retained as the same original offer; they cannot substitute for other packages. No unverified unit price is calculated. Review explicitly identifies uncertainty.
- Cart and list show before/after offer images, names, quantities, retailers, prices and substitutions. Cart adds an explicit apply action, plus review before opening shopping links. The original basket stays unchanged until the customer applies a plan.
- Matching is deliberately bounded and conservative outside explicit fresh-fruit/milk and selected same-description packaged-product intent rules; it is not a universal product ontology. Different forms of fruit (whole vs cubes) are not silently interchangeable. No delivery fee guesses.

## Evidence and limitations
Audit: 9,813 offers, 2,483 recently reported in stock, 1,270 undated, 706 orphan canonical products, no overlapping retailer/SKU keys. 651 records lack images. Database export provides actual example titles, recorded price/stock/quantity, but not buy URLs; audit-derived test fixtures use dummy example.com URLs. The Barakat single red apple AED 2.50 and Bigfresh red apple AED 4.50 produce a provisional two-unit Barakat plan at AED 5.00. Actual stock, piece count and purchase URL still need retailer confirmation.

Existing regression suite plus new fixture-based tests run against transpiled pure TypeScript modules. Syntax checking is not a full typecheck or browser test. No live Supabase calls or npm install were performed here. Candidate queries expand to relevant departments; measure runtime and database execution plans before adding caching/indexes. Actual product URL and image availability are not verified. No physical catalogue merge or taxonomy migration performed; database writer/sync pipeline still required to safely change ingestion and stable IDs.

## Installation
Extract separately, restore your own local .env (not included), install dependencies with npm ci, run `node tests/run-grocery-tests.cjs`, `npx tsc --noEmit`, `npm run build`, `npm run dev`. Existing revision 3 SQL remains in place. Try the same two apples in your cart, then Only one retailer. Review the provisional plan, then apply if acceptable. If a saved line's identity/pack changed, re-add from search. Test with confirmed-only mode as well. For a failing live scenario, capture the product names, retailers, pack labels and browser/server console errors, or export specific offers with the accompanying read-only diagnostic SQL.
