-- Oyoo Foods: performance — split `FOR ALL` write policies into INSERT/UPDATE/DELETE on tables that
-- also have a SELECT policy, so reads evaluate one policy instead of two (Supabase performance
-- advisor "multiple_permissive_policies"). Access rules are unchanged: each new policy reuses the
-- original USING / WITH CHECK expressions.
do $split$
declare
  r record;
  v_roles text;
  v_check text;
begin
  for r in
    select p.tablename, p.policyname, p.roles, p.qual, p.with_check
    from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.cmd = 'ALL'
      and p.tablename in ('product_addon_groups', 'product_addons', 'product_categories', 'product_variants',
                          'products', 'service_areas', 'store_categories', 'store_category_links', 'store_hours')
  loop
    v_roles := array_to_string(r.roles, ', ');
    v_check := coalesce(r.with_check, r.qual);
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format('create policy %I on public.%I for insert to %s with check (%s)',
                   r.policyname || '_insert', r.tablename, v_roles, v_check);
    execute format('create policy %I on public.%I for update to %s using (%s) with check (%s)',
                   r.policyname || '_update', r.tablename, v_roles, r.qual, v_check);
    execute format('create policy %I on public.%I for delete to %s using (%s)',
                   r.policyname || '_delete', r.tablename, v_roles, r.qual);
  end loop;
end;
$split$;
