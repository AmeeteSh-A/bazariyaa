-- REVIEW FIRST: this deliberately blocks direct anon/authenticated access to grocery base tables.
-- Server app uses service_role; verify ingestion/admin tools before executing.
-- Also audit old SECURITY DEFINER RPCs and view privileges separately. Not a complete security audit.
BEGIN;
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'grocery\_%' ESCAPE '\' LOOP
  EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM PUBLIC, anon, authenticated',t.tablename);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t.tablename);
 END LOOP;
END $$;
COMMIT;
