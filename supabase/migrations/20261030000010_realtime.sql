-- Oyoo Foods: publish order-related tables to Supabase Realtime.
-- Realtime postgres_changes applies each subscriber's RLS policies, so customers, merchants and
-- riders only receive changes to rows they can already read. Push notifications remain a nudge;
-- screens always re-read state from the database.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    return; -- e.g. the PGlite test harness; Supabase projects always have this publication.
  end if;
  foreach t in array array['orders', 'order_status_history', 'delivery_assignments', 'notifications'] loop
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
