BEGIN;
SET LOCAL statement_timeout='5min';
SET LOCAL lock_timeout='10s';
SET LOCAL search_path=pg_catalog,public,pg_temp;
DO $patch$
DECLARE
  fn regprocedure := 'public.grocery_search_grouped(text,jsonb,boolean,integer,integer)'::regprocedure;
  olddef text;
  anchor text := $anchor$ AND (coalesce(a.f->>'required_form','')='' OR strpos(' '||c.search_doc||' ',' '||lower(a.f->>'required_form')||' ')>0)$anchor$;
  addition text := $addition$
 AND (coalesce(a.f->>'available_only','false')<>'true' OR c.source_stock IS DISTINCT FROM FALSE)
 AND (
   (a.f->>'quantity_min' IS NULL AND a.f->>'quantity_max' IS NULL)
   OR (
     c.quantity_unit=a.f->>'quantity_unit'
     AND c.quantity_min>0 AND c.quantity_max>=c.quantity_min
     AND (c.exact_pack OR (c.quantity_kind IN ('approx','range')
       AND NOT (c.flags ?| ARRAY['quantity_conflict','sku_quantity_disagreement','unknown_quantity','multiple_quantity_dimensions'])))
     AND (a.f->>'quantity_min' IS NULL OR c.quantity_min>=(a.f->>'quantity_min')::numeric)
     AND (a.f->>'quantity_max' IS NULL OR c.quantity_max<=(a.f->>'quantity_max')::numeric)
   )
 )
$addition$;
BEGIN
 SELECT pg_get_functiondef(fn) INTO olddef;
 IF strpos(olddef,'available_only')>0 THEN
   RAISE EXCEPTION 'Browse availability filter already present. Do not reapply.';
 END IF;
 IF strpos(olddef,'a.f->>''quantity_min''')>0 OR strpos(olddef,'a.f->>''quantity_max''')>0 THEN
   RAISE EXCEPTION 'Existing range logic found; export the current search function before patching.';
 END IF;
 IF length(olddef)-length(replace(olddef,anchor,''))<>length(anchor) THEN
   RAISE EXCEPTION 'Search function differs from expected SQL39 shape; export its definition before patching.';
 END IF;
 IF to_regclass('public.grocery_browse_filter_backup_v1') IS NOT NULL THEN
   RAISE EXCEPTION 'Backup already exists; stop.';
 END IF;
 CREATE TABLE public.grocery_browse_filter_backup_v1 (definition text NOT NULL);
 ALTER TABLE public.grocery_browse_filter_backup_v1 ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON public.grocery_browse_filter_backup_v1 FROM PUBLIC,anon,authenticated,service_role;
 INSERT INTO public.grocery_browse_filter_backup_v1 VALUES(olddef);
 EXECUTE replace(olddef,anchor,addition||anchor);
 IF strpos(pg_get_functiondef(fn),'available_only')=0 THEN RAISE EXCEPTION 'Filter patch failed'; END IF;
END;
$patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
