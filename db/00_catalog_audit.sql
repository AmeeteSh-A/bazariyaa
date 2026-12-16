-- READ ONLY. Run each SELECT in Supabase SQL Editor. Export results (CSV/JSON).
-- No credentials or private user data are needed.
BEGIN READ ONLY;
-- 1. Inventory, overlap and freshness (normalize keys as existing view does).
WITH l AS (SELECT lower(trim(retailer)) retailer,lower(trim(sku)) sku_key, count(*) n,max(source_observed_date) observed_date FROM public.grocery_listings WHERE nullif(trim(sku),'') IS NOT NULL GROUP BY 1,2),
b AS (SELECT retailer,sku_key,count(*) n,max(observed_date) observed_date FROM public.grocery_browse_offers GROUP BY 1,2)
SELECT (SELECT count(*) FROM public.grocery_listings) legacy_rows,
 (SELECT count(*) FROM public.grocery_browse_offers) additional_rows,
 (SELECT count(*) FROM public.grocery_offer_catalog) visible_rows,
 (SELECT count(*) FROM l JOIN b USING(retailer,sku_key)) overlapping_keys,
 (SELECT count(*) FROM l JOIN b USING(retailer,sku_key) WHERE b.observed_date>l.observed_date OR l.observed_date IS NULL) overlaps_newer_additional,
 (SELECT count(*) FROM l WHERE n>1) duplicate_legacy_keys,
 (SELECT count(*) FROM b WHERE n>1) duplicate_additional_keys,
 (SELECT count(*) FROM public.grocery_listings WHERE nullif(trim(sku),'') IS NULL OR nullif(trim(retailer),'') IS NULL) missing_legacy_keys;
-- 2. Exact overlaps with source evidence. Limit export, not analysis.
SELECT l.id,l.retailer,l.sku,l.title legacy_title,b.title additional_title,l.brand legacy_brand,b.brand additional_brand,l.price legacy_price,b.price additional_price,l.source_observed_date legacy_date,b.observed_date additional_date,l.base_qty,l.base_unit,b.quantity_kind,b.quantity_min,b.quantity_max,b.quantity_unit,l.in_stock,b.source_stock,b.flags
FROM public.grocery_listings l JOIN public.grocery_browse_offers b ON lower(trim(l.retailer))=b.retailer AND lower(trim(l.sku))=b.sku_key ORDER BY (b.observed_date>l.source_observed_date OR l.source_observed_date IS NULL) DESC, l.retailer,l.sku LIMIT 300;
-- 3. Data-driven class discovery: all observed raw categories and classified families.
SELECT catalog_kind,retailer,category,department,family,count(*) offers,count(DISTINCT display_group) groups,(array_agg(DISTINCT title ORDER BY title))[1:5] example_titles FROM public.grocery_grouped_offer_catalog GROUP BY 1,2,3,4,5 ORDER BY offers DESC,category;
-- 4. Availability/quantity quality by source.
SELECT catalog_kind,retailer,quantity_kind,source_stock,count(*) offers,count(*) FILTER(WHERE observed_date >= current_date-3) recent_offers,count(*) FILTER(WHERE price IS NULL OR price<=0) invalid_prices FROM public.grocery_offer_catalog GROUP BY 1,2,3,4 ORDER BY 1,2,3,4;
-- 5. Representative sample (both sources, balanced across retailers).
WITH sample AS (SELECT offer_id,retailer,sku_key,title,brand,category,price,observed_date,source_stock,quantity_kind,quantity_min,quantity_max,quantity_unit,flags,catalog_kind,display_group,display_title,department,family,display_origin,display_variety,row_number() OVER(PARTITION BY catalog_kind,retailer ORDER BY md5(offer_id)) rn FROM public.grocery_grouped_offer_catalog) SELECT * FROM sample WHERE rn<=25 ORDER BY catalog_kind,retailer,rn;
-- 6. Canonical duplicates / orphaned rows.
SELECT lower(trim(brand)) brand,lower(trim(variant)) variant,lower(trim(normalized_size)) size,count(*) n,array_agg(id) ids FROM public.grocery_products GROUP BY 1,2,3 HAVING count(*)>1 ORDER BY n DESC;
SELECT count(*) orphaned_products FROM public.grocery_products p WHERE NOT EXISTS(SELECT 1 FROM public.grocery_listings l WHERE l.product_id=p.id);
-- 7. Storage and index pressure.
SELECT relname,pg_total_relation_size(relid) total_bytes,pg_relation_size(relid) table_bytes,pg_indexes_size(relid) index_bytes,n_live_tup,n_dead_tup FROM pg_stat_user_tables WHERE relname LIKE 'grocery_%' ORDER BY total_bytes DESC;
ROLLBACK;
