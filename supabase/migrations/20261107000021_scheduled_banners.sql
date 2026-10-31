-- Oyoo Foods: scheduled orders and home banners.
--
-- Scheduled orders: the customer picks a delivery time 45 minutes to 7 days ahead, within the
-- store's opening hours at that time. The order is placed (and paid) now; the restaurant sees it
-- with its due time, is reminded when it is time to start cooking, and a rider is offered the
-- order 25 minutes before it is due.

alter table public.orders
  add column scheduled_for timestamptz,
  add column schedule_reminded_at timestamptz;
create index orders_scheduled_idx on public.orders (scheduled_for)
  where scheduled_for is not null and status in ('placed', 'accepted', 'preparing');

-- Validates the requested time and adjusts a quote: a store that is closed *now* can still take a
-- scheduled order, but it must be open at the scheduled time.
create function private.apply_schedule(p_quote jsonb, p_store_id uuid, p_scheduled_for timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_errors jsonb := coalesce(p_quote -> 'errors', '[]'::jsonb);
begin
  if p_scheduled_for is null then
    return p_quote;
  end if;
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_errors
  from jsonb_array_elements(v_errors) e where e ->> 'code' <> 'store_closed';
  if p_scheduled_for < now() + interval '45 minutes' or p_scheduled_for > now() + interval '7 days' then
    v_errors := v_errors || jsonb_build_object('code', 'schedule_invalid',
      'message', 'Choose a delivery time between 45 minutes and 7 days from now.');
  elsif not public.is_store_open(p_store_id, p_scheduled_for) then
    v_errors := v_errors || jsonb_build_object('code', 'schedule_closed',
      'message', 'The restaurant is closed at that time. Choose another time.');
  end if;
  return p_quote || jsonb_build_object('errors', v_errors, 'ok', jsonb_array_length(v_errors) = 0,
                                       'scheduled_for', p_scheduled_for);
end;
$$;

-- quote_order gains p_scheduled_for (rate limits from migration 016 kept).
drop function public.quote_order(uuid, uuid, jsonb, text);
create function public.quote_order(p_store_id uuid, p_address_id uuid, p_items jsonb,
                                   p_promo_code text default null, p_scheduled_for timestamptz default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_quote jsonb;
begin
  perform private.require_customer();
  perform private.check_rate_limit('quote:' || auth.uid()::text, 120, interval '10 minutes');
  if nullif(trim(p_promo_code), '') is not null then
    perform private.check_rate_limit('promo:' || auth.uid()::text, 20, interval '10 minutes');
  end if;
  v_quote := private.apply_schedule(
    private.build_quote(auth.uid(), p_store_id, p_address_id, p_items, p_promo_code), p_store_id, p_scheduled_for);
  -- Internal fields stay server-side.
  return v_quote - 'commission_bps' - 'promo_code_id';
end;
$$;

-- place_order with p_scheduled_for (copied from migration 014; changes: schedule check, column).
drop function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text);
create function public.place_order(
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_idempotency_key uuid,
  p_promo_code text default null,
  p_delivery_instructions text default null,
  p_scheduled_for timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.orders;
  v_settings public.platform_settings;
  v_quote jsonb;
  v_line jsonb;
  v_addon jsonb;
  v_order public.orders;
  v_item_id uuid;
  v_address public.customer_addresses;
  v_profile public.profiles;
  v_online boolean := p_payment_method = 'online';
begin
  perform private.require_customer();
  if p_idempotency_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;

  -- Serialize concurrent retries of the same checkout, then return the original result if it exists.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idempotency_key::text, 0));
  select * into v_existing from public.orders where customer_id = v_uid and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'status', v_existing.status, 'total', v_existing.total,
                              'currency', v_existing.currency, 'payment_method', v_existing.payment_method,
                              'replayed', true);
  end if;

  -- Basic abuse protection: at most 5 new orders per customer in 10 minutes.
  if (select count(*) from public.orders where customer_id = v_uid and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many orders in a short time. Please wait a few minutes.' using errcode = '54000';
  end if;

  select * into v_settings from public.platform_settings;
  if p_payment_method = 'cash' and not v_settings.cod_enabled then
    raise exception 'Cash on delivery is not available right now' using errcode = '22023';
  end if;
  if v_online and not v_settings.online_payments_enabled then
    raise exception 'Online payment is not available yet. Please choose cash on delivery.' using errcode = '22023';
  end if;
  if char_length(p_delivery_instructions) > 500 then
    raise exception 'Delivery instructions are too long' using errcode = '22023';
  end if;

  -- Lock the promo row so concurrent checkouts cannot exceed its usage limits.
  if nullif(trim(p_promo_code), '') is not null then
    perform 1 from public.promo_codes where code = upper(trim(p_promo_code)) for update;
  end if;

  -- Lock stock-tracked products in the cart (in id order, to avoid deadlocks) so the quote's
  -- stock check and the decrement below see the same quantities.
  perform 1 from public.products p
  where p.stock_quantity is not null
    and p.id in (select private.try_uuid(l ->> 'product_id')
                 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]' end) l)
  order by p.id
  for update;

  v_quote := private.apply_schedule(
    private.build_quote(v_uid, p_store_id, p_address_id, p_items, p_promo_code), p_store_id, p_scheduled_for);
  if not (v_quote ->> 'ok')::boolean then
    raise exception '%', v_quote -> 'errors' -> 0 ->> 'message'
      using errcode = 'P0001', detail = (v_quote -> 'errors')::text;
  end if;
  if v_online and (v_quote ->> 'total')::bigint <= 0 then
    raise exception 'Nothing to pay online for this order; choose cash on delivery' using errcode = '22023';
  end if;

  update public.products p set stock_quantity = p.stock_quantity - w.qty
  from (select (l ->> 'product_id')::uuid as product_id, sum((l ->> 'quantity')::integer) as qty
        from jsonb_array_elements(v_quote -> 'items') l group by 1) w
  where p.id = w.product_id and p.stock_quantity is not null;

  select * into v_address from public.customer_addresses where id = p_address_id;
  select * into v_profile from public.profiles where id = v_uid;

  insert into public.orders (
    customer_id, store_id, idempotency_key, status, payment_method, payment_status, currency,
    subtotal, discount_total, delivery_fee, service_fee, tax_total, total, tax_bps, commission_bps,
    promo_code_id, delivery_address_line, delivery_city, delivery_latitude, delivery_longitude,
    delivery_instructions, distance_meters, contact_name, contact_phone, placed_at, scheduled_for
  ) values (
    v_uid, p_store_id, p_idempotency_key,
    (case when v_online then 'pending_payment' else 'placed' end)::public.order_status,
    p_payment_method, 'pending', v_quote ->> 'currency',
    (v_quote ->> 'subtotal')::bigint, (v_quote ->> 'discount')::bigint, (v_quote ->> 'delivery_fee')::bigint,
    (v_quote ->> 'service_fee')::bigint, (v_quote ->> 'tax')::bigint, (v_quote ->> 'total')::bigint,
    (v_quote ->> 'tax_bps')::integer, (v_quote ->> 'commission_bps')::integer,
    (v_quote ->> 'promo_code_id')::uuid,
    concat_ws(', ', v_address.line1, v_address.line2), v_address.city, v_address.latitude, v_address.longitude,
    coalesce(nullif(trim(p_delivery_instructions), ''), v_address.instructions),
    (v_quote ->> 'distance_meters')::integer, v_profile.full_name, v_profile.phone,
    case when v_online then null else now() end, p_scheduled_for
  ) returning * into v_order;

  for v_line in select * from jsonb_array_elements(v_quote -> 'items') loop
    insert into public.order_items (order_id, product_id, variant_id, product_name, variant_name, unit_price,
                                    addons_unit_total, quantity, line_total, notes)
    values (v_order.id, (v_line ->> 'product_id')::uuid, (v_line ->> 'variant_id')::uuid, v_line ->> 'product_name',
            v_line ->> 'variant_name', (v_line ->> 'unit_price')::bigint, (v_line ->> 'addons_unit_total')::bigint,
            (v_line ->> 'quantity')::integer, (v_line ->> 'line_total')::bigint, v_line ->> 'notes')
    returning id into v_item_id;
    for v_addon in select * from jsonb_array_elements(v_line -> 'addons') loop
      insert into public.order_item_addons (order_item_id, addon_id, addon_name, price)
      values (v_item_id, (v_addon ->> 'addon_id')::uuid, v_addon ->> 'name', (v_addon ->> 'price')::bigint);
    end loop;
  end loop;

  insert into public.order_status_history (order_id, from_status, to_status, actor, actor_id)
  values (v_order.id, null, v_order.status, 'customer', v_uid);

  insert into public.payments (order_id, provider, amount, currency, status)
  values (v_order.id, case when v_online then 'safepay' else 'cash' end, v_order.total, v_order.currency, 'pending');

  if v_order.promo_code_id is not null then
    insert into public.promo_redemptions (promo_code_id, user_id, order_id, discount_amount)
    values (v_order.promo_code_id, v_uid, v_order.id, v_order.discount_total);
    update public.promo_codes set times_redeemed = times_redeemed + 1 where id = v_order.promo_code_id;
  end if;

  insert into public.order_delivery_codes (order_id, code) values (v_order.id, private.new_delivery_code());

  -- The restaurant hears about online orders only once they are paid (see payment_confirm).
  if not v_online then
    perform private.notify_store_of_order(v_order);
  end if;

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
                            'status', v_order.status, 'total', v_order.total,
                            'currency', v_order.currency, 'payment_method', v_order.payment_method,
                            'scheduled_for', v_order.scheduled_for, 'replayed', false);
end;
$$;

-- offer_order (copied from migration 012; change: wait for scheduled orders).
create or replace function private.offer_order(p_order_id uuid, p_rider_id uuid default null,
                                    p_by public.actor_type default 'system')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.platform_settings;
  v_order public.orders;
  v_store public.stores;
  v_rider uuid := p_rider_id;
  v_id uuid;
begin
  select * into v_settings from public.platform_settings;
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.status not in ('accepted', 'preparing', 'ready_for_pickup') then
    return null;
  end if;
  -- Scheduled orders get a rider shortly before they are due, not when the restaurant accepts.
  if v_order.scheduled_for is not null and v_order.status <> 'ready_for_pickup'
     and v_order.scheduled_for - interval '25 minutes' > now() then
    return null;
  end if;
  if exists (
    select 1 from public.delivery_assignments d
    where d.order_id = p_order_id
      and d.status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
  ) then
    return null;
  end if;
  select * into v_store from public.stores where id = v_order.store_id;

  if v_rider is null then
    select rp.user_id into v_rider
    from public.rider_profiles rp
    join public.profiles p on p.id = rp.user_id
    join public.rider_locations l on l.rider_id = rp.user_id
    where rp.is_online
      and rp.approval_status = 'approved'
      and p.status = 'active'
      and exists (select 1 from public.user_roles ur where ur.user_id = rp.user_id and ur.role = 'rider')
      and l.recorded_at > now() - make_interval(secs => v_settings.location_stale_after_seconds)
      and public.haversine_meters(l.latitude, l.longitude, v_store.latitude, v_store.longitude)
          <= v_settings.dispatch_radius_meters
      and not exists (
        select 1 from public.delivery_assignments d
        where d.rider_id = rp.user_id
          and d.status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'))
      and not exists (
        select 1 from public.delivery_assignments d where d.rider_id = rp.user_id and d.order_id = p_order_id)
    order by public.haversine_meters(l.latitude, l.longitude, v_store.latitude, v_store.longitude),
             rp.last_online_at
    limit 1;
    if v_rider is null then
      return null;
    end if;
  end if;

  insert into public.delivery_assignments (order_id, rider_id, status, assigned_by, rider_fee, expires_at)
  values (p_order_id, v_rider, 'offered', p_by, private.rider_fee(v_order.distance_meters),
          now() + make_interval(secs => v_settings.rider_offer_timeout_seconds))
  returning id into v_id;

  insert into public.notifications (user_id, type, title, body, data)
  values (v_rider, 'delivery.offer', 'New delivery offer',
          'Pickup at ' || v_store.name || '. Respond within ' || v_settings.rider_offer_timeout_seconds || ' seconds.',
          jsonb_build_object('assignment_id', v_id, 'order_id', p_order_id));
  return v_id;
end;
$$;

-- Reminds the restaurant to start a scheduled order (due time minus prep time minus 15 minutes).
create function private.remind_scheduled_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select o.id, o.order_number, o.store_id, o.scheduled_for
    from public.orders o join public.stores s on s.id = o.store_id
    where o.scheduled_for is not null and o.schedule_reminded_at is null
      and o.status in ('placed', 'accepted')
      and o.scheduled_for - make_interval(mins => s.prep_time_minutes + 15) <= now()
    for update of o skip locked
  loop
    insert into public.notifications (user_id, type, title, body, data)
    select m.user_id, 'order.new', 'Start scheduled order ' || r.order_number,
           'Due at ' || to_char(r.scheduled_for at time zone s.timezone, 'HH24:MI') || '. Time to start preparing.',
           jsonb_build_object('order_id', r.id)
    from public.store_members m join public.stores s on s.id = m.store_id
    where m.store_id = r.store_id;
    update public.orders set schedule_reminded_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Home banners managed by admins; customers see active banners in their window.
-- ---------------------------------------------------------------------------
create table public.home_banners (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 60),
  subtitle text check (char_length(subtitle) <= 120),
  image_url text check (image_url ~ '^https://'),
  action text not null default 'none' check (action in ('none', 'store', 'promo')),
  store_id uuid references public.stores (id) on delete cascade,
  promo_code text check (promo_code ~ '^[A-Z0-9_-]{3,32}$'),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (action <> 'store' or store_id is not null),
  check (action <> 'promo' or promo_code is not null),
  check (ends_at is null or ends_at > starts_at)
);
create trigger home_banners_updated_at before update on public.home_banners
  for each row execute function private.set_updated_at();
create trigger home_banners_audit after insert or update or delete on public.home_banners
  for each row execute function private.audit_config_change();
alter table public.home_banners enable row level security;
grant select on public.home_banners to anon, authenticated;
grant insert, update, delete on public.home_banners to authenticated;
create policy home_banners_select on public.home_banners for select to anon, authenticated
  using ((is_active and starts_at <= now() and (ends_at is null or ends_at > now())) or private.is_admin());
create policy home_banners_admin_insert on public.home_banners for insert to authenticated
  with check (private.is_admin());
create policy home_banners_admin_update on public.home_banners for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
create policy home_banners_admin_delete on public.home_banners for delete to authenticated
  using (private.is_admin());

-- Banner images live in public-media/banners/, uploaded by admins only.
create policy public_media_banners_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'public-media' and (storage.foldername(name))[1] = 'banners' and private.is_admin());
create policy public_media_banners_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'public-media' and (storage.foldername(name))[1] = 'banners' and private.is_admin());

-- ---------------------------------------------------------------------------
-- Privileges and jobs
-- ---------------------------------------------------------------------------
revoke execute on function private.apply_schedule(jsonb, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function private.remind_scheduled_orders() from public, anon, authenticated;
revoke execute on function public.quote_order(uuid, uuid, jsonb, text, timestamptz) from public, anon;
revoke execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text, timestamptz) from public, anon;
grant execute on function public.quote_order(uuid, uuid, jsonb, text, timestamptz) to authenticated;
grant execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text, timestamptz) to authenticated;

do $jobs$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('oyoo-scheduled-order-reminders', '* * * * *', 'select private.remind_scheduled_orders()');
  end if;
exception when others then
  raise notice 'cron scheduling skipped: %', sqlerrm;
end;
$jobs$;
