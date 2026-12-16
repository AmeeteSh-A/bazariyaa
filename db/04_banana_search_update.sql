-- Run in a staging database / SQL editor after confirming the supplied schema is still current.
BEGIN;
CREATE OR REPLACE FUNCTION public.grocery_retailer_names() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public','pg_temp' AS $$
 SELECT coalesce(jsonb_agg(retailer ORDER BY retailer),'[]'::jsonb) FROM (SELECT DISTINCT retailer FROM public.grocery_offer_catalog WHERE nullif(trim(retailer),'') IS NOT NULL) x;
$$;
REVOKE ALL ON FUNCTION public.grocery_retailer_names() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grocery_retailer_names() TO service_role;
CREATE OR REPLACE FUNCTION public.grocery_search_grouped(q text, filters jsonb, exact_mode boolean, page_offset integer, page_size integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
WITH args AS (SELECT public.grocery_search_text_v2(left(q,200)) query,coalesce(filters,'{}'::jsonb) f, (coalesce(filters->>'_autocomplete','false')='true' OR coalesce(filters->>'_prefix','false')='true') AND NOT exact_mode AS autocomplete,coalesce(filters->>'_autocomplete','false')='true' AS lightweight),
 query_words AS MATERIALIZED (SELECT w.word,w.ord,public.grocery_query_word_forms(w.word,false) forms FROM args a CROSS JOIN LATERAL unnest(regexp_split_to_array(a.query,' +')) WITH ORDINALITY w(word,ord) WHERE w.word<>''),
 rank_args AS (SELECT a.*,CASE WHEN (SELECT count(*) FROM query_words)=1 THEN (SELECT forms FROM query_words LIMIT 1) ELSE ARRAY[a.query] END phrase_forms FROM args a),
 catalog AS MATERIALIZED (SELECT * FROM public.grocery_grouped_offer_catalog),
 resolved_type AS (SELECT coalesce((SELECT display_group FROM catalog WHERE offer_id=(SELECT f->>'type' FROM args)),(SELECT min(display_group) FROM catalog WHERE (group_key=(SELECT f->>'type' FROM args) OR coalesce(concept_id,product_id)||':'||original_variant=(SELECT f->>'type' FROM args) OR 'group:'||md5(identity_signature)=(SELECT f->>'type' FROM args)) HAVING count(DISTINCT display_group)=1),(SELECT f->>'type' FROM args)) group_id),
 candidate_matches AS MATERIALIZED (
 SELECT c.*,NOT match_flags.direct_match AND NOT match_flags.alias_match AS prefix_only,public.grocery_grouped_rank(a.query,a.phrase_forms,c.clean_text,c.variant_text,c.group_text,c.listing_text,c.brand_text,c.search_aliases,match_flags.name_match,NOT match_flags.direct_match AND NOT match_flags.alias_match) relevance,
 (c.source_stock IS TRUE AND c.observed_date BETWEEN (now() at time zone 'UTC')::date-3 AND (now() at time zone 'UTC')::date AND NOT(c.flags ? 'preorder')) recent_stock,
 (c.exact_pack AND c.quantity_min=nullif(a.f->>'preferred_quantity','')::numeric AND c.quantity_unit=a.f->>'preferred_unit' AND (coalesce(a.f->>'preferred_pack_pattern','')='' OR strpos(regexp_replace(replace(lower(c.title),'×','x'),'[[:space:]]+','','g'),a.f->>'preferred_pack_pattern')>0)) preferred_pack
 FROM catalog c CROSS JOIN rank_args a
 CROSS JOIN LATERAL (SELECT
  NOT EXISTS(SELECT 1 FROM query_words t WHERE NOT(c.name_words && t.forms)) name_match,
  NOT EXISTS(SELECT 1 FROM query_words t WHERE NOT(c.product_words && t.forms OR c.single_aliases && t.forms OR EXISTS(SELECT 1 FROM unnest(c.search_aliases) al WHERE strpos(' '||a.query||' ',' '||al||' ')>0 AND t.word=ANY(regexp_split_to_array(al,' +'))))) direct_match,
  a.query=ANY(c.search_aliases) alias_match,
  a.autocomplete AND NOT EXISTS(SELECT 1 FROM query_words t WHERE NOT(c.product_words && t.forms OR c.single_aliases && t.forms OR (t.ord=(SELECT max(ord) FROM query_words) AND length(t.word)>=2 AND EXISTS(SELECT 1 FROM unnest(c.product_words||c.single_aliases) w WHERE starts_with(w,t.word))))) prefix_match
 ) match_flags
 WHERE c.price IS NOT NULL AND c.price>0
 AND (a.query NOT IN ('banana','bananas') OR NOT (lower(concat_ws(' ',c.title,c.display_title,c.display_variant)) ~ '\m((green|unripe|cooking|raw|dried) bananas?|bananas? (green|unripe|cooking|raw|dried|chips?|juice|powder|flour|puree|purée|flavou?r(ed)?)|plantains?)\M' OR lower(trim(coalesce(c.display_variety,''))) IN ('green','unripe','cooking','plantain') OR lower(trim(coalesce(c.display_form,''))) IN ('dried','juice','powder','processed')))
 AND (coalesce(a.f->>'type','')='' OR c.display_group=(SELECT group_id FROM resolved_type) OR c.concept_id=a.f->>'type' OR starts_with(c.display_group,(a.f->>'type')||':'))
 AND (coalesce(a.f->>'brand','')='' OR lower(c.display_brand)=lower(a.f->>'brand'))
 AND (coalesce(a.f->>'retailer','')='' OR lower(c.retailer)=lower(a.f->>'retailer'))
 AND (coalesce(a.f->>'category','')='' OR lower(c.category_filter)=lower(a.f->>'category') OR lower(c.category)=lower(a.f->>'category'))
 AND (coalesce(a.f->>'form','')='' OR c.display_form=lower(a.f->>'form'))
 AND (coalesce(a.f->>'origin','')='' OR lower(trim(c.display_origin))=lower(a.f->>'origin'))
 AND (coalesce(a.f->>'variety','')='' OR lower(trim(c.display_variety))=lower(a.f->>'variety'))
 AND (coalesce(a.f->>'unit','')='' OR (c.exact_pack AND c.quantity_unit=a.f->>'unit'))
 AND (a.f->>'quantity_min' IS NULL OR (c.exact_pack AND c.quantity_unit=a.f->>'quantity_unit' AND c.quantity_min >= (a.f->>'quantity_min')::numeric AND c.quantity_min <= (a.f->>'quantity_max')::numeric))
 AND (a.f->>'min_price' IS NULL OR c.price>=(a.f->>'min_price')::numeric)
 AND (a.f->>'max_price' IS NULL OR c.price<=(a.f->>'max_price')::numeric)
 AND (coalesce(a.f->>'organic','false')<>'true' OR c.organic_evidence)
 AND (coalesce(a.f->>'organic_required','false')<>'true' OR c.organic_evidence)
 AND (coalesce(a.f->>'in_stock','false')<>'true' OR (c.source_stock IS TRUE AND c.observed_date BETWEEN (now() at time zone 'UTC')::date-3 AND (now() at time zone 'UTC')::date AND NOT(c.flags ? 'preorder')))
 AND (coalesce(a.f->>'required_form','')='' OR strpos(' '||c.search_doc||' ',' '||lower(a.f->>'required_form')||' ')>0)
 AND (coalesce(a.f->>'required_phrase','')='' OR strpos(' '||c.search_doc||' ',' '||lower(a.f->>'required_phrase')||' ')>0)
 AND (coalesce(a.f->>'nav','')='' OR (c.department=split_part(a.f->>'nav','|',1) AND (split_part(a.f->>'nav','|',2)='' OR c.family=split_part(a.f->>'nav','|',2) OR strpos(' '||c.search_doc||' ',' '||replace(split_part(a.f->>'nav','|',2),'-',' ')||' ')>0) AND (split_part(a.f->>'nav','|',3)='' OR c.nav_variant=split_part(a.f->>'nav','|',3) OR strpos(' '||c.search_doc||' ',' '||replace(split_part(a.f->>'nav','|',3),'-',' ')||' ')>0)))
 AND (match_flags.direct_match OR match_flags.alias_match OR match_flags.prefix_match)
), matched AS MATERIALIZED (
 SELECT * FROM candidate_matches c WHERE NOT c.prefix_only OR (SELECT autocomplete FROM args) OR NOT EXISTS(SELECT 1 FROM candidate_matches d WHERE NOT d.prefix_only)
), focus_family AS MATERIALIZED (SELECT DISTINCT family FROM matched CROSS JOIN rank_args a WHERE a.query<>'' AND a.query=ANY(public.grocery_query_word_forms(replace(family,'-',' '),false))), groups AS MATERIALIZED (
 SELECT display_group,initcap(min(display_title)) title,min(relevance + CASE WHEN (SELECT query FROM args) IN ('banana','bananas') AND lower(display_title) IN ('banana','bananas') THEN -20 ELSE 0 END + CASE WHEN matched.family IN (SELECT family FROM focus_family) THEN 0 WHEN EXISTS (SELECT 1 FROM focus_family) THEN 10 ELSE 0 END) relevance,bool_or(coalesce(preferred_pack,false)) preferred,
 (array_agg(price ORDER BY CASE WHEN recent_stock AND preferred_pack THEN 0 WHEN recent_stock THEN 1 WHEN preferred_pack THEN 2 ELSE 3 END,price,offer_id))[1] low_price, (array_agg(price/nullif(quantity_min,0) ORDER BY CASE WHEN recent_stock AND preferred_pack THEN 0 WHEN recent_stock THEN 1 WHEN preferred_pack THEN 2 ELSE 3 END,price/nullif(quantity_min,0),offer_id) FILTER(WHERE exact_pack AND quantity_unit=(SELECT f->>'unit' FROM args)))[1] low_unit
 FROM matched GROUP BY display_group
), paged AS (
 SELECT g.* FROM groups g CROSS JOIN args a ORDER BY CASE WHEN a.f->>'sort'='price' THEN low_price END NULLS LAST,CASE WHEN a.f->>'sort'='unit' THEN low_unit END NULLS LAST,relevance,preferred DESC,length(title),title,display_group
 OFFSET greatest(0,least(coalesce(page_offset,0),100000)) LIMIT greatest(1,least(coalesce(page_size,50),100))
), page_groups AS (
 SELECT p.*,j.offers FROM paged p JOIN (
 SELECT m.display_group,jsonb_agg(to_jsonb(m)-ARRAY['search_doc','search_aliases','identity_signature','clean_text','variant_text','group_text','listing_text','brand_text','name_words','product_words','single_aliases','prefix_only'] ORDER BY m.relevance,m.recent_stock DESC NULLS LAST,m.price,m.offer_id) offers
 FROM matched m JOIN paged pp ON pp.display_group=m.display_group GROUP BY m.display_group
 ) j USING(display_group)
), facet_rows AS (
 SELECT kind,val,count(DISTINCT m.display_group) n FROM matched m CROSS JOIN LATERAL (VALUES ('brand',m.display_brand),('retailer',m.retailer),('form',m.display_form),('type',m.display_group),('origin',m.display_origin),('variety',m.display_variety),('category',m.category_filter),('unit',CASE WHEN m.exact_pack THEN m.quantity_unit END)) f(kind,val) WHERE NOT (SELECT lightweight FROM args) AND nullif(trim(val),'') IS NOT NULL GROUP BY kind,val
), bounded_facets AS (SELECT * FROM (SELECT f.*,row_number() OVER(PARTITION BY kind ORDER BY n DESC,val) rn FROM facet_rows f) r WHERE kind<>'type' OR rn<=100), facets AS (SELECT kind,jsonb_agg(jsonb_build_object('value',val,'label',CASE WHEN kind='type' THEN coalesce((SELECT title FROM groups WHERE display_group=val),val) ELSE val END,'count',n) ORDER BY n DESC,val) items FROM bounded_facets GROUP BY kind)
SELECT jsonb_build_object('total',(SELECT count(*) FROM groups),'offer_total',(SELECT count(*) FROM matched),'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('key',p.display_group,'title',p.title,'offers',p.offers) ORDER BY CASE WHEN a.f->>'sort'='price' THEN p.low_price END NULLS LAST,CASE WHEN a.f->>'sort'='unit' THEN p.low_unit END NULLS LAST,p.relevance,p.preferred DESC,length(p.title),p.title,p.display_group) FROM page_groups p CROSS JOIN args a),'[]'::jsonb),'facets',coalesce((SELECT jsonb_object_agg(kind,items) FROM facets),'{}'::jsonb));
$function$;

COMMIT;
