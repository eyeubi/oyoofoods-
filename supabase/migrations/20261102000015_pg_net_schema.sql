-- Oyoo Foods: keep pg_net out of the public schema (Supabase security advisor 0014).
-- Projects that applied migration 014 before it specified the schema get pg_net reinstalled in
-- `extensions`. Its functions stay in the `net` schema, so callers are unaffected; only queued,
-- unsent HTTP requests would be lost, and pushes are retried from push_outbox.
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pg_net' and n.nspname = 'public'
  ) then
    drop extension pg_net;
    create extension pg_net with schema extensions;
  end if;
end;
$$;
