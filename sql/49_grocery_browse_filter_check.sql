-- Read-only check after 48. The two violation counters should both be zero.
WITH r AS MATERIALIZED (
  SELECT public.grocery_search_grouped('apple',
    '{"available_only":true,"max_price":4}'::jsonb,false,0,50) AS j
), q AS MATERIALIZED (
  SELECT public.grocery_search_grouped('apple',
    '{"available_only":true,"quantity_unit":"g","quantity_min":500,"quantity_max":1000}'::jsonb,false,0,50) AS j
), price_offers AS (
 SELECT o FROM r CROSS JOIN LATERAL jsonb_array_elements(r.j->'groups') g
 CROSS JOIN LATERAL jsonb_array_elements(g->'offers') o
), range_offers AS (
 SELECT o FROM q CROSS JOIN LATERAL jsonb_array_elements(q.j->'groups') g
 CROSS JOIN LATERAL jsonb_array_elements(g->'offers') o
)
SELECT jsonb_build_object(
 'installed',strpos(pg_get_functiondef('public.grocery_search_grouped(text,jsonb,boolean,integer,integer)'::regprocedure),'available_only')>0,
 'price_cards',(SELECT j->'total' FROM r),
 'range_cards',(SELECT j->'total' FROM q),
 'price_stock_violations',(SELECT count(*) FROM price_offers WHERE o->'source_stock'='false'::jsonb OR (o->>'price')::numeric>4),
 'range_stock_violations',(SELECT count(*) FROM range_offers WHERE o->'source_stock'='false'::jsonb OR o->>'quantity_unit' IS DISTINCT FROM 'g' OR (o->>'quantity_min')::numeric<500 OR (o->>'quantity_max')::numeric>1000 OR o->>'quantity_min' IS NULL OR o->>'quantity_max' IS NULL)
);
