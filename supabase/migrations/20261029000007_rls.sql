-- Oyoo Foods: privileges and Row Level Security.
--
-- Strategy:
--   1. Remove every table privilege from client roles (anon, authenticated).
--   2. Enable RLS on every public table.
--   3. Grant back the minimum table/column privileges and add policies.
--   4. Anything involving money, order state or approvals goes through SECURITY DEFINER RPCs.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

do $$
declare
  t record;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end;
$$;

-- Internal functions that mutate data must never be callable by clients directly.
revoke execute on function private.apply_order_transition(uuid, public.order_status, public.actor_type, text) from public, anon, authenticated;
revoke execute on function private.post_ledger_transaction(uuid, char, jsonb) from public, anon, authenticated;
revoke execute on function private.write_audit(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
revoke execute on function private.handle_user_email_change() from public, anon, authenticated;

-- Admin RPCs check is_admin() internally; additionally hide them from anonymous callers.
revoke execute on function public.admin_set_account_status(uuid, public.account_status, text) from public, anon;
revoke execute on function public.admin_set_rider_approval(uuid, public.approval_status, text) from public, anon;
revoke execute on function public.admin_grant_role(uuid, public.app_role) from public, anon;
revoke execute on function public.admin_revoke_role(uuid, public.app_role) from public, anon;
revoke execute on function public.admin_set_store_status(uuid, public.approval_status, text) from public, anon;
revoke execute on function public.admin_set_store_commission(uuid, integer) from public, anon;
revoke execute on function public.admin_update_order_status(uuid, public.order_status, text) from public, anon;
revoke execute on function public.register_store(text, text, text, double precision, double precision, text, text, text) from public, anon;
revoke execute on function public.merchant_update_order_status(uuid, public.order_status, text, integer) from public, anon;
revoke execute on function public.customer_cancel_order(uuid, text) from public, anon;
revoke execute on function public.ensure_customer_role() from public, anon;
revoke execute on function public.get_my_access() from public, anon;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.admin_set_rider_approval(uuid, public.approval_status, text) to authenticated;
grant execute on function public.admin_grant_role(uuid, public.app_role) to authenticated;
grant execute on function public.admin_revoke_role(uuid, public.app_role) to authenticated;
grant execute on function public.admin_set_store_status(uuid, public.approval_status, text) to authenticated;
grant execute on function public.admin_set_store_commission(uuid, integer) to authenticated;
grant execute on function public.admin_update_order_status(uuid, public.order_status, text) to authenticated;
grant execute on function public.register_store(text, text, text, double precision, double precision, text, text, text) to authenticated;
grant execute on function public.merchant_update_order_status(uuid, public.order_status, text, integer) to authenticated;
grant execute on function public.customer_cancel_order(uuid, text) to authenticated;
grant execute on function public.ensure_customer_role() to authenticated;
grant execute on function public.get_my_access() to authenticated;

-- Generic audit trigger for admin-managed configuration tables.
create function private.audit_config_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id')),
    jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new))
  );
  return null;
end;
$$;
create trigger service_areas_audit after insert or update or delete on public.service_areas
  for each row execute function private.audit_config_change();
create trigger platform_settings_audit after update on public.platform_settings
  for each row execute function private.audit_config_change();
create trigger promo_codes_audit after insert or update or delete on public.promo_codes
  for each row execute function private.audit_config_change();
create trigger store_categories_audit after insert or update or delete on public.store_categories
  for each row execute function private.audit_config_change();

-- ===========================================================================
-- Identity
-- ===========================================================================

grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_url) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()) and private.is_active_user())
  with check (id = (select auth.uid()));

grant select on public.user_roles to authenticated;
create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

grant select on public.rider_profiles to authenticated;
grant update (vehicle_type, vehicle_plate) on public.rider_profiles to authenticated;
create policy rider_profiles_select on public.rider_profiles for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());
create policy rider_profiles_update_own on public.rider_profiles for update to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user())
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.customer_addresses to authenticated;
create policy customer_addresses_select on public.customer_addresses for select to authenticated
  using (user_id = (select auth.uid()));
create policy customer_addresses_insert on public.customer_addresses for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_active_user());
create policy customer_addresses_update on public.customer_addresses for update to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user())
  with check (user_id = (select auth.uid()));
create policy customer_addresses_delete on public.customer_addresses for delete to authenticated
  using (user_id = (select auth.uid()));

grant select on public.audit_logs to authenticated;
create policy audit_logs_admin_select on public.audit_logs for select to authenticated
  using (private.is_admin());

-- ===========================================================================
-- Catalog
-- ===========================================================================

grant select on public.service_areas to anon, authenticated;
grant insert, update, delete on public.service_areas to authenticated;
create policy service_areas_select on public.service_areas for select to anon, authenticated
  using (is_active or private.is_admin());
create policy service_areas_admin_write on public.service_areas for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select on public.store_categories to anon, authenticated;
grant insert, update, delete on public.store_categories to authenticated;
create policy store_categories_select on public.store_categories for select to anon, authenticated
  using (is_active or private.is_admin());
create policy store_categories_admin_write on public.store_categories for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select on public.stores to anon, authenticated;
grant update (name, description, logo_url, cover_url, phone, email, address_line, city, latitude,
              longitude, timezone, is_open, temporarily_closed_until, prep_time_minutes,
              min_order_amount) on public.stores to authenticated;
create policy stores_select on public.stores for select to anon, authenticated
  using (status = 'approved' or private.is_store_member(id) or private.is_admin());
create policy stores_update on public.stores for update to authenticated
  using (private.is_store_member(id, '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(id, '{owner,manager}') or private.is_admin());

grant select on public.store_commission_overrides to authenticated;
create policy store_commission_overrides_admin on public.store_commission_overrides for select to authenticated
  using (private.is_admin());

grant select on public.store_category_links to anon, authenticated;
grant insert, delete on public.store_category_links to authenticated;
create policy store_category_links_select on public.store_category_links for select to anon, authenticated
  using (private.is_store_public(store_id) or private.is_store_member(store_id) or private.is_admin());
create policy store_category_links_write on public.store_category_links for all to authenticated
  using (private.is_store_member(store_id, '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(store_id, '{owner,manager}') or private.is_admin());

grant select on public.store_members to authenticated;
create policy store_members_select on public.store_members for select to authenticated
  using (user_id = (select auth.uid()) or private.is_store_member(store_id, '{owner}') or private.is_admin());

grant select on public.store_hours to anon, authenticated;
grant insert, update, delete on public.store_hours to authenticated;
create policy store_hours_select on public.store_hours for select to anon, authenticated
  using (private.is_store_public(store_id) or private.is_store_member(store_id) or private.is_admin());
create policy store_hours_write on public.store_hours for all to authenticated
  using (private.is_store_member(store_id, '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(store_id, '{owner,manager}') or private.is_admin());

grant select on public.product_categories to anon, authenticated;
grant insert, update, delete on public.product_categories to authenticated;
create policy product_categories_select on public.product_categories for select to anon, authenticated
  using ((is_active and private.is_store_public(store_id)) or private.is_store_member(store_id) or private.is_admin());
create policy product_categories_write on public.product_categories for all to authenticated
  using (private.is_store_member(store_id, '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(store_id, '{owner,manager}') or private.is_admin());

grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
create policy products_select on public.products for select to anon, authenticated
  using ((not is_archived and private.is_store_public(store_id)) or private.is_store_member(store_id) or private.is_admin());
create policy products_write on public.products for all to authenticated
  using (private.is_store_member(store_id, '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(store_id, '{owner,manager}') or private.is_admin());

create function private.product_store_id(p_product_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select store_id from public.products where id = p_product_id;
$$;

create function private.addon_group_store_id(p_group_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.store_id from public.product_addon_groups g join public.products p on p.id = g.product_id
  where g.id = p_group_id;
$$;

grant select on public.product_variants to anon, authenticated;
grant insert, update, delete on public.product_variants to authenticated;
create policy product_variants_select on public.product_variants for select to anon, authenticated
  using (private.is_store_public(private.product_store_id(product_id))
         or private.is_store_member(private.product_store_id(product_id)) or private.is_admin());
create policy product_variants_write on public.product_variants for all to authenticated
  using (private.is_store_member(private.product_store_id(product_id), '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(private.product_store_id(product_id), '{owner,manager}') or private.is_admin());

grant select on public.product_addon_groups to anon, authenticated;
grant insert, update, delete on public.product_addon_groups to authenticated;
create policy product_addon_groups_select on public.product_addon_groups for select to anon, authenticated
  using (private.is_store_public(private.product_store_id(product_id))
         or private.is_store_member(private.product_store_id(product_id)) or private.is_admin());
create policy product_addon_groups_write on public.product_addon_groups for all to authenticated
  using (private.is_store_member(private.product_store_id(product_id), '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(private.product_store_id(product_id), '{owner,manager}') or private.is_admin());

grant select on public.product_addons to anon, authenticated;
grant insert, update, delete on public.product_addons to authenticated;
create policy product_addons_select on public.product_addons for select to anon, authenticated
  using (private.is_store_public(private.addon_group_store_id(group_id))
         or private.is_store_member(private.addon_group_store_id(group_id)) or private.is_admin());
create policy product_addons_write on public.product_addons for all to authenticated
  using (private.is_store_member(private.addon_group_store_id(group_id), '{owner,manager}') or private.is_admin())
  with check (private.is_store_member(private.addon_group_store_id(group_id), '{owner,manager}') or private.is_admin());

grant select, insert on public.verification_documents to authenticated;
create policy verification_documents_select on public.verification_documents for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_admin());
create policy verification_documents_insert on public.verification_documents for insert to authenticated
  with check (
    owner_id = (select auth.uid()) and private.is_active_user() and status = 'pending'
    and reviewed_by is null
    -- Files must live in the uploader's own folder of the private documents bucket.
    and storage_path like ((select auth.uid())::text || '/%')
    and (store_id is null or private.is_store_member(store_id, '{owner}'))
  );

-- ===========================================================================
-- Orders (read-only for clients; all writes go through RPCs)
-- ===========================================================================

grant select on public.platform_settings to anon, authenticated;
grant update on public.platform_settings to authenticated;
create policy platform_settings_select on public.platform_settings for select to anon, authenticated using (true);
create policy platform_settings_admin_update on public.platform_settings for update to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select, insert, update, delete on public.promo_codes to authenticated;
create policy promo_codes_admin on public.promo_codes for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select on public.orders to authenticated;
create policy orders_select on public.orders for select to authenticated
  using (customer_id = (select auth.uid()) or private.is_store_member(store_id)
         or private.is_assigned_rider(id) or private.is_admin());

grant select on public.order_items to authenticated;
create policy order_items_select on public.order_items for select to authenticated
  using (private.can_view_order(order_id));

grant select on public.order_item_addons to authenticated;
create policy order_item_addons_select on public.order_item_addons for select to authenticated
  using (exists (select 1 from public.order_items oi where oi.id = order_item_id and private.can_view_order(oi.order_id)));

grant select on public.order_status_transitions to anon, authenticated;
create policy order_status_transitions_select on public.order_status_transitions for select to anon, authenticated using (true);

grant select on public.order_status_history to authenticated;
create policy order_status_history_select on public.order_status_history for select to authenticated
  using (private.can_view_order(order_id));

grant select on public.order_delivery_codes to authenticated;
create policy order_delivery_codes_customer on public.order_delivery_codes for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid())));

grant select on public.delivery_assignments to authenticated;
create policy delivery_assignments_select on public.delivery_assignments for select to authenticated
  using (rider_id = (select auth.uid()) or private.can_view_order(order_id));

create function private.can_view_rider_location(p_rider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_rider_id = auth.uid() or private.is_admin() or exists (
    select 1 from public.delivery_assignments d
    join public.orders o on o.id = d.order_id
    where d.rider_id = p_rider_id
      and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
      and (o.customer_id = auth.uid() or private.is_store_member(o.store_id))
  );
$$;

grant select on public.rider_locations to authenticated;
create policy rider_locations_select on public.rider_locations for select to authenticated
  using (private.can_view_rider_location(rider_id));

-- ===========================================================================
-- Finance
-- ===========================================================================

grant select on public.payments to authenticated;
create policy payments_select on public.payments for select to authenticated
  using (private.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid())));

grant select on public.payment_events to authenticated;
create policy payment_events_admin on public.payment_events for select to authenticated using (private.is_admin());

grant select on public.refunds to authenticated;
create policy refunds_select on public.refunds for select to authenticated
  using (private.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid())));

grant select on public.commission_records to authenticated;
create policy commission_records_select on public.commission_records for select to authenticated
  using (private.is_admin() or private.is_store_member(store_id, '{owner,manager}'));

grant select on public.financial_ledger_entries to authenticated;
create policy ledger_select on public.financial_ledger_entries for select to authenticated
  using (
    private.is_admin()
    or (account_type = 'merchant' and private.is_store_member(account_id, '{owner,manager}'))
    or (account_type = 'rider' and account_id = (select auth.uid()))
  );

grant select on public.merchant_payouts to authenticated;
create policy merchant_payouts_select on public.merchant_payouts for select to authenticated
  using (private.is_admin() or private.is_store_member(store_id, '{owner,manager}'));

grant select on public.rider_payouts to authenticated;
create policy rider_payouts_select on public.rider_payouts for select to authenticated
  using (private.is_admin() or rider_id = (select auth.uid()));

-- ===========================================================================
-- Engagement
-- ===========================================================================

grant select on public.promo_redemptions to authenticated;
create policy promo_redemptions_select on public.promo_redemptions for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

grant select on public.reviews to anon, authenticated;
grant update (is_hidden) on public.reviews to authenticated;
create policy reviews_select on public.reviews for select to anon, authenticated
  using (not is_hidden or customer_id = (select auth.uid()) or private.is_admin());
create policy reviews_admin_moderate on public.reviews for update to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, delete on public.device_tokens to authenticated;
create policy device_tokens_select on public.device_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy device_tokens_delete on public.device_tokens for delete to authenticated
  using (user_id = (select auth.uid()));

-- Upsert so a device that switches accounts moves its token to the new user.
create function public.register_device_token(p_token text, p_platform text, p_app text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_user() then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if char_length(p_token) not between 10 and 512 then
    raise exception 'Invalid token' using errcode = '22023';
  end if;
  insert into public.device_tokens (user_id, token, platform, app)
  values (auth.uid(), p_token, p_platform, p_app)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, app = excluded.app, last_seen_at = now();
end;
$$;
revoke execute on function public.register_device_token(text, text, text) from public, anon;
grant execute on function public.register_device_token(text, text, text) to authenticated;

grant select, insert on public.support_tickets to authenticated;
grant update (status, priority, assigned_to) on public.support_tickets to authenticated;
create policy support_tickets_select on public.support_tickets for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());
create policy support_tickets_insert on public.support_tickets for insert to authenticated
  with check (
    user_id = (select auth.uid()) and private.is_active_user() and status = 'open'
    and assigned_to is null
    and (order_id is null or private.can_view_order(order_id))
  );
create policy support_tickets_admin_update on public.support_tickets for update to authenticated
  using (private.is_admin()) with check (private.is_admin());

grant select, insert on public.support_ticket_messages to authenticated;
create policy support_ticket_messages_select on public.support_ticket_messages for select to authenticated
  using (
    private.is_admin()
    or (not is_internal and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = (select auth.uid())))
  );
create policy support_ticket_messages_insert on public.support_ticket_messages for insert to authenticated
  with check (
    author_id = (select auth.uid()) and private.is_active_user() and (
      private.is_admin()
      or (not is_internal and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = (select auth.uid())))
    )
  );
