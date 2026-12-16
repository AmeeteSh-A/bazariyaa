-- Read-only: edit the title/retailer filters to inspect actual failing cart products.
SELECT offer_id, retailer, sku_key, title, display_title, display_group, display_brand,
       department, family, display_form, display_variety, display_origin,
       organic_evidence, quantity_kind, quantity_min, quantity_max, quantity_unit, exact_pack,
       flags, price, observed_date, source_stock, product_url, image_url
FROM public.grocery_grouped_offer_catalog
WHERE (lower(retailer) IN ('barakatfresh.ae','bigfresh') AND lower(title) ~ '\mapples?\M' )
   OR (lower(title) ~ '\m(low[- ]fat|full[- ]cream|full[- ]fat)\M' AND lower(title) ~ '\mmilk\M')
ORDER BY retailer, title, offer_id;
