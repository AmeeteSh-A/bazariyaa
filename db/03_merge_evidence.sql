-- READ ONLY: one query, one JSON result. No credentials, user records or writes.
-- In Supabase SQL Editor, run this entire statement and export the result as JSON.
WITH l AS MATERIALIZED (
 SELECT lower(trim(retailer)) retailer, lower(trim(sku)) sku_key, count(*) n,max(source_observed_date) observed_date
 FROM public.grocery_listings WHERE nullif(trim(sku),'') IS NOT NULL GROUP BY 1,2
), b AS MATERIALIZED (
 SELECT retailer,sku_key,count(*) n,max(observed_date) observed_date FROM public.grocery_browse_offers GROUP BY 1,2
), g AS MATERIALIZED (
 SELECT offer_id,retailer,sku_key,title,brand,image_url,category,department,family,display_group,display_title,display_brand,display_form,display_origin,display_variety,price,observed_date,source_stock,quantity_kind,quantity_min,quantity_max,quantity_unit,exact_pack,flags,catalog_kind
 FROM public.grocery_grouped_offer_catalog
), categories AS (
 SELECT catalog_kind,retailer,category,department,family,count(*) offers,count(DISTINCT display_group) groups,(array_agg(DISTINCT title ORDER BY title))[1:4] examples FROM g GROUP BY 1,2,3,4,5
), coverage AS (
 SELECT catalog_kind,retailer,count(*) offers,count(*) FILTER(WHERE observed_date IS NULL) undated,count(*) FILTER(WHERE observed_date >= current_date-3 AND observed_date <= current_date AND source_stock IS TRUE) recent_in_stock,count(*) FILTER(WHERE exact_pack) exact_packs,count(*) FILTER(WHERE source_stock IS NULL) unknown_stock,min(observed_date) earliest,max(observed_date) latest FROM g GROUP BY 1,2
), sample AS (
 SELECT g.*,row_number() OVER(PARTITION BY catalog_kind,retailer ORDER BY md5(offer_id)) rn FROM g
), overlap_rows AS (
 SELECT x.id,x.retailer,x.sku,x.title legacy_title,y.title supplemental_title,x.brand legacy_brand,y.brand supplemental_brand,x.price legacy_price,y.price supplemental_price,x.source_observed_date legacy_date,y.observed_date supplemental_date,x.base_qty,x.base_unit,y.quantity_kind,y.quantity_min,y.quantity_max,y.quantity_unit,y.flags
 FROM public.grocery_listings x JOIN public.grocery_browse_offers y ON lower(trim(x.retailer))=y.retailer AND lower(trim(x.sku))=y.sku_key
 ORDER BY (y.observed_date>x.source_observed_date OR x.source_observed_date IS NULL) DESC,x.retailer,x.sku LIMIT 150
), image_coverage AS (
 SELECT catalog_kind,retailer,count(*) offers,
 count(*) FILTER(WHERE nullif(trim(image_url),'') IS NULL) missing_image,
 count(*) FILTER(WHERE nullif(trim(image_url),'') IS NOT NULL AND image_url !~* '^https?://[^[:space:]/]+') invalid_or_unsupported_image,
 count(*) FILTER(WHERE image_url ~* '^http://') insecure_http,
 count(*) FILTER(WHERE image_url ~* '^https://') https_images
 FROM g GROUP BY 1,2
), banana AS (
 SELECT * FROM g WHERE lower(display_title) LIKE '%banana%' OR lower(family)='banana' ORDER BY display_title,retailer,offer_id LIMIT 150
), apple AS (
 SELECT * FROM g WHERE lower(display_title) LIKE '%apple%' OR lower(family)='apple' ORDER BY display_title,retailer,offer_id LIMIT 200
)
SELECT jsonb_build_object(
 'counts',jsonb_build_object('legacy',(SELECT count(*) FROM public.grocery_listings),'supplemental',(SELECT count(*) FROM public.grocery_browse_offers),'visible',(SELECT count(*) FROM g),'overlapping_keys',(SELECT count(*) FROM l JOIN b USING(retailer,sku_key)),'newer_supplemental',(SELECT count(*) FROM l JOIN b USING(retailer,sku_key) WHERE b.observed_date>l.observed_date OR l.observed_date IS NULL),'duplicate_legacy_keys',(SELECT count(*) FROM l WHERE n>1),'missing_legacy_keys',(SELECT count(*) FROM public.grocery_listings WHERE nullif(trim(sku),'') IS NULL OR nullif(trim(retailer),'') IS NULL),'orphan_products',(SELECT count(*) FROM public.grocery_products p WHERE NOT EXISTS(SELECT 1 FROM public.grocery_listings x WHERE x.product_id=p.id))),
 'coverage',(SELECT coalesce(jsonb_agg(to_jsonb(coverage)),'[]'::jsonb) FROM coverage),
 'categories',(SELECT coalesce(jsonb_agg(to_jsonb(categories)),'[]'::jsonb) FROM categories),
 'overlap_examples',(SELECT coalesce(jsonb_agg(to_jsonb(overlap_rows)),'[]'::jsonb) FROM overlap_rows),
 'offer_samples',(SELECT coalesce(jsonb_agg(to_jsonb(sample)-'rn'),'[]'::jsonb) FROM sample WHERE rn<=8),
 'image_coverage',(SELECT coalesce(jsonb_agg(to_jsonb(image_coverage)),'[]'::jsonb) FROM image_coverage),
 'banana_examples',(SELECT coalesce(jsonb_agg(to_jsonb(banana)),'[]'::jsonb) FROM banana),
 'apple_examples',(SELECT coalesce(jsonb_agg(to_jsonb(apple)),'[]'::jsonb) FROM apple)
) AS grocery_merge_evidence;
