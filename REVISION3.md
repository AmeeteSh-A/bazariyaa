# Bazariyaa Grocery Revision 3

Base: the delivered Revision 2 ZIP. No live database changes were made. Preserve your local `.env` and merge any changes made since Revision 2.

## Database
1. Run `db/03_merge_evidence.sql` (read-only). The reserved CTE name `overlaps` is renamed to `overlap_rows`. The output includes banana examples and image URL coverage by retailer, as well as the earlier merge evidence.
2. Review and run `db/04_banana_search_update.sql` in staging to update ordinary grocery search. This contains the Revision 2 search migration plus the plain-banana intent restriction; it supersedes `01_search_update.sql`, so do not run 01 after 04. If the database search function has been edited independently, merge the changes instead of replacing it. No SQL was executed against PostgreSQL in this environment.

## Application
- Smart list: plain banana excludes explicitly green/unripe/cooking/plantain and named processed banana offers; exact product names take priority over pack and price. Explicit green banana queries remain possible. An unknown piece count is never inferred from a weight.
- Cart: checking Only one retailer immediately runs optimization with that preference. Only complete single-retailer plans are shown. A no-plan result explains best eligible coverage, missing requirements, and freshness. Basket contents remain unchanged until reviewed. Re-run after changing other preferences.
- Smart-list and cart price hover: AED/g for trusted mass, AED/ml for trusted volume, AED/pc for trusted count. No invented weights.
- Vendor images: placeholder distinguishes missing URL, invalid URL, and a browser loading error (where raw URL is available); saved/cart/list URLs may have been sanitized already. No cross-vendor image fallback. Browser errors need Network-tab evidence to determine the exact cause.

## Validation
71 TS/TSX source files passed TypeScript transpilation syntax checks. Existing regression suite and added banana, unit-price, and three-line single-retailer assertions passed. No complete Next.js dependency installation/build, browser test, PostgreSQL execution, or live data verification was performed.
