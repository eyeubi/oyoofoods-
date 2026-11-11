-- Oyoo Foods: tips for riders (Phase 17).
-- The customer can add a tip at checkout (whole rupees, up to Rs 1,000). It is part of the order total,
-- so cash orders collect it with the rest and online payments include it; on delivery the whole tip
-- is posted to the rider's ledger (no commission) and the rider is told.

alter table public.orders add column tip_amount bigint not null default 0
  check (tip_amount >= 0 and tip_amount <= 100000);

-- The total now includes the tip: replace the unnamed total check from migration 004.
do $$
declare
  c record;
begin
  for c in
    select con.conname from pg_constraint con
    where con.conrelid = 'public.orders'::regclass and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%subtotal%' and pg_get_constraintdef(con.oid) like '%tax_total%'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.orders add constraint orders_total_matches_parts
  check (total = subtotal - discount_total + delivery_fee + service_fee + tax_total + tip_amount);

-- Adds a tip to a quote. Tips are whole rupees (PKR minor units are paisa), from 0 to Rs 1,000.
create function private.apply_tip(p_quote jsonb, p_tip bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_tip bigint := coalesce(p_tip, 0);
begin
  if v_tip < 0 or v_tip > 100000 or v_tip % 100 <> 0 then
    raise exception 'A tip must be whole rupees, up to Rs 1,000' using errcode = '22023';
  end if;
  return p_quote || jsonb_build_object('tip', v_tip, 'total', (p_quote ->> 'total')::bigint + v_tip);
end;
$$;

-- quote_order gains p_tip (copied from migration 021).
drop function public.quote_order(uuid, uuid, jsonb, text, timestamptz);
create function public.quote_order(p_store_id uuid, p_address_id uuid, p_items jsonb,
                                   p_promo_code text default null, p_scheduled_for timestamptz default null,
                                   p_tip bigint default 0)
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
  v_quote := private.apply_tip(private.apply_schedule(
    private.build_quote(auth.uid(), p_store_id, p_address_id, p_items, p_promo_code), p_store_id, p_scheduled_for),
    p_tip);
  -- Internal fields stay server-side.
  return v_quote - 'commission_bps' - 'promo_code_id';
end;
$$;

-- place_order gains p_tip (copied from migration 021; changes: apply_tip, tip_amount column).
drop function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text, timestamptz);
create function public.place_order(
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_idempotency_key uuid,
  p_promo_code text default null,
  p_delivery_instructions text default null,
  p_scheduled_for timestamptz default null,
  p_tip bigint default 0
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

  v_quote := private.apply_tip(private.apply_schedule(
    private.build_quote(v_uid, p_store_id, p_address_id, p_items, p_promo_code), p_store_id, p_scheduled_for),
    p_tip);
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
    subtotal, discount_total, delivery_fee, service_fee, tax_total, tip_amount, total, tax_bps, commission_bps,
    promo_code_id, delivery_address_line, delivery_city, delivery_latitude, delivery_longitude,
    delivery_instructions, distance_meters, contact_name, contact_phone, placed_at, scheduled_for
  ) values (
    v_uid, p_store_id, p_idempotency_key,
    (case when v_online then 'pending_payment' else 'placed' end)::public.order_status,
    p_payment_method, 'pending', v_quote ->> 'currency',
    (v_quote ->> 'subtotal')::bigint, (v_quote ->> 'discount')::bigint, (v_quote ->> 'delivery_fee')::bigint,
    (v_quote ->> 'service_fee')::bigint, (v_quote ->> 'tax')::bigint, (v_quote ->> 'tip')::bigint,
    (v_quote ->> 'total')::bigint,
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

-- Rider work shows the tip on offers and on the active delivery (copied from migration 012).
create or replace function public.rider_get_work()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
  v_settings public.platform_settings;
  v_profile public.rider_profiles;
  v_offer jsonb;
  v_active jsonb;
begin
  perform private.dispatch_tick();
  select * into v_settings from public.platform_settings;
  select * into v_profile from public.rider_profiles where user_id = v_rider;

  select jsonb_build_object(
    'id', d.id, 'order_id', o.id, 'order_number', o.order_number, 'expires_at', d.expires_at,
    'rider_fee', d.rider_fee, 'tip', o.tip_amount, 'currency', o.currency, 'payment_method', o.payment_method,
    'cash_to_collect', case when o.payment_method = 'cash' then o.total else 0 end,
    'distance_meters', o.distance_meters, 'dropoff_city', o.delivery_city,
    'pickup_distance_meters', (select public.haversine_meters(l.latitude, l.longitude, s.latitude, s.longitude)
                               from public.rider_locations l where l.rider_id = v_rider),
    'item_count', (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id),
    'store', jsonb_build_object('name', s.name, 'address_line', s.address_line, 'city', s.city,
                                'latitude', s.latitude, 'longitude', s.longitude)
  ) into v_offer
  from public.delivery_assignments d
  join public.orders o on o.id = d.order_id
  join public.stores s on s.id = o.store_id
  where d.rider_id = v_rider and d.status = 'offered' and d.expires_at > now()
  limit 1;

  select jsonb_build_object(
    'id', d.id, 'status', d.status, 'rider_fee', d.rider_fee, 'tip', o.tip_amount, 'accepted_at', d.responded_at,
    'order', jsonb_build_object(
      'id', o.id, 'order_number', o.order_number, 'status', o.status, 'currency', o.currency,
      'payment_method', o.payment_method, 'total', o.total,
      'cash_to_collect', case when o.payment_method = 'cash' then o.total else 0 end,
      'delivery_address_line', o.delivery_address_line, 'delivery_city', o.delivery_city,
      'delivery_latitude', o.delivery_latitude, 'delivery_longitude', o.delivery_longitude,
      'delivery_instructions', o.delivery_instructions, 'distance_meters', o.distance_meters,
      'contact_name', o.contact_name, 'contact_phone', o.contact_phone,
      'estimated_ready_at', o.estimated_ready_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', oi.product_name, 'variant', oi.variant_name, 'quantity', oi.quantity,
          'addons', coalesce((select jsonb_agg(a.addon_name order by a.addon_name)
                              from public.order_item_addons a where a.order_item_id = oi.id), '[]'::jsonb)
        ) order by oi.product_name)
        from public.order_items oi where oi.order_id = o.id), '[]'::jsonb)
    ),
    'store', jsonb_build_object('name', s.name, 'phone', s.phone, 'address_line', s.address_line,
                                'city', s.city, 'latitude', s.latitude, 'longitude', s.longitude)
  ) into v_active
  from public.delivery_assignments d
  join public.orders o on o.id = d.order_id
  join public.stores s on s.id = o.store_id
  where d.rider_id = v_rider and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
  limit 1;

  return jsonb_build_object(
    'is_online', v_profile.is_online,
    'vehicle_type', v_profile.vehicle_type,
    'location_update_interval_seconds', v_settings.location_update_interval_seconds,
    'offer', v_offer,
    'active', v_active
  );
end;
$$;

-- Settlement posts the tip to the rider and tells them (copied from migration 012).
create or replace function private.settle_delivered_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_rider uuid;
  v_rider_fee bigint := 0;
  v_base bigint;
  v_commission bigint;
  v_reimbursed bigint := 0;
  v_cash boolean;
  v_tip bigint;
begin
  select * into v_order from public.orders where id = p_order_id;
  if exists (select 1 from public.commission_records where order_id = p_order_id) then
    return; -- already settled
  end if;
  select d.rider_id, d.rider_fee into v_rider, v_rider_fee
  from public.delivery_assignments d
  where d.order_id = p_order_id and d.status = 'delivered'
  order by d.created_at desc
  limit 1;
  v_rider_fee := coalesce(v_rider_fee, 0);
  v_base := v_order.subtotal - v_order.discount_total;
  v_commission := public.apply_bps(v_base, v_order.commission_bps);
  if exists (select 1 from public.promo_codes pc where pc.id = v_order.promo_code_id and pc.funded_by = 'platform') then
    v_reimbursed := v_order.discount_total;
  end if;
  v_cash := v_order.payment_method = 'cash';
  -- The whole tip goes to the rider who delivered; without one (an admin closed the order) it stays
  -- with the platform, which can refund it.
  v_tip := case when v_rider is null then 0 else v_order.tip_amount end;

  insert into public.commission_records (order_id, store_id, base_amount, commission_bps, commission_amount, merchant_net)
  values (p_order_id, v_order.store_id, v_base, v_order.commission_bps, v_commission, v_base - v_commission);

  perform private.post_ledger_transaction(p_order_id, v_order.currency, jsonb_build_array(
    jsonb_build_object('account_type', case when v_cash then 'cash_clearing' else 'payment_clearing' end,
                       'account_id', case when v_cash then v_rider end,
                       'amount', -v_order.total, 'entry_type', 'order_payment',
                       'description', case when v_cash then 'Cash collected by rider' else 'Online payment' end),
    jsonb_build_object('account_type', 'merchant', 'account_id', v_order.store_id,
                       'amount', v_base - v_commission, 'entry_type', 'order_sale',
                       'description', 'Order ' || v_order.order_number),
    jsonb_build_object('account_type', 'merchant', 'account_id', v_order.store_id,
                       'amount', v_reimbursed, 'entry_type', 'promo_reimbursement',
                       'description', 'Platform-funded discount'),
    jsonb_build_object('account_type', 'rider', 'account_id', v_rider,
                       'amount', case when v_rider is null then 0 else v_rider_fee end,
                       'entry_type', 'delivery_fee', 'description', 'Delivery ' || v_order.order_number),
    jsonb_build_object('account_type', 'rider', 'account_id', v_rider, 'amount', v_tip,
                       'entry_type', 'tip', 'description', 'Tip ' || v_order.order_number),
    jsonb_build_object('account_type', 'platform', 'account_id', null,
                       'amount', v_order.total - (v_base - v_commission) - v_reimbursed
                                 - case when v_rider is null then 0 else v_rider_fee end - v_tip,
                       'entry_type', 'order_revenue', 'description', 'Order ' || v_order.order_number)
  ));

  if v_tip > 0 then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_rider, 'rider.tip', 'You got a tip · ' || v_order.order_number,
            'The customer tipped you for this delivery. It is added to your earnings.',
            jsonb_build_object('order_id', p_order_id));
  end if;

  if v_cash then
    update public.payments set status = 'succeeded'
     where order_id = p_order_id and provider = 'cash' and status = 'pending';
    update public.orders set payment_status = 'succeeded' where id = p_order_id;
  end if;
end;
$$;

-- Rider earnings report tips separately (copied from migration 012).
create or replace function public.rider_earnings_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
begin
  return jsonb_build_object(
    'currency', (select currency from public.platform_settings),
    'deliveries', (select count(*) from public.delivery_assignments d
                   where d.rider_id = v_rider and d.status = 'delivered'
                     and d.delivered_at >= p_from and d.delivered_at < p_to),
    'earnings', coalesce((select sum(l.amount) from public.financial_ledger_entries l
                          where l.account_type = 'rider' and l.account_id = v_rider
                            and l.created_at >= p_from and l.created_at < p_to), 0),
    'tips', coalesce((select sum(l.amount) from public.financial_ledger_entries l
                      where l.account_type = 'rider' and l.account_id = v_rider and l.entry_type = 'tip'
                        and l.created_at >= p_from and l.created_at < p_to), 0),
    'cash_collected', coalesce((select -sum(l.amount) from public.financial_ledger_entries l
                                where l.account_type = 'cash_clearing' and l.account_id = v_rider
                                  and l.entry_type = 'order_payment'
                                  and l.created_at >= p_from and l.created_at < p_to), 0),
    'cash_in_hand', coalesce((select -sum(l.amount) from public.financial_ledger_entries l
                              where l.account_type = 'cash_clearing' and l.account_id = v_rider), 0),
    'unpaid_earnings', coalesce((select sum(l.amount) from public.financial_ledger_entries l
                                 where l.account_type = 'rider' and l.account_id = v_rider), 0)
                       - coalesce((select sum(p.net_amount) from public.rider_payouts p
                                   where p.rider_id = v_rider and p.status = 'paid'), 0)
  );
end;
$$;

-- Rider payouts split delivery earnings and tips (copied from migration 013).
create or replace function public.admin_create_rider_payout(p_rider_id uuid, p_period_start date, p_period_end date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_period_start::timestamptz;
  v_to timestamptz := (p_period_end + 1)::timestamptz;
  v_earnings bigint;
  v_tips bigint;
  v_id uuid;
begin
  perform private.require_admin();
  if p_period_end < p_period_start or p_period_end >= current_date then
    raise exception 'Choose a finished period (the end date must be before today)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.rider_profiles where user_id = p_rider_id) then
    raise exception 'Rider not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('oyoo.payout.rider.' || p_rider_id::text));
  if exists (select 1 from public.rider_payouts p where p.rider_id = p_rider_id and p.status <> 'cancelled'
             and p.period_start <= p_period_end and p.period_end >= p_period_start) then
    raise exception 'A payout already covers part of this period' using errcode = '23505';
  end if;
  select coalesce(sum(l.amount), 0) into v_earnings from public.financial_ledger_entries l
   where l.account_type = 'rider' and l.account_id = p_rider_id
     and l.created_at >= v_from and l.created_at < v_to;
  select coalesce(sum(l.amount), 0) into v_tips from public.financial_ledger_entries l
   where l.account_type = 'rider' and l.account_id = p_rider_id and l.entry_type = 'tip'
     and l.created_at >= v_from and l.created_at < v_to;
  if v_earnings <= 0 then
    raise exception 'No earnings in this period' using errcode = '22023';
  end if;
  insert into public.rider_payouts (rider_id, period_start, period_end, delivery_earnings, tips, net_amount,
                                    currency, created_by)
  values (p_rider_id, p_period_start, p_period_end, v_earnings - v_tips, v_tips, v_earnings,
          (select currency from public.platform_settings), auth.uid())
  returning id into v_id;
  perform private.write_audit('payout.created', 'rider_payout', v_id::text,
    jsonb_build_object('rider_id', p_rider_id, 'period_start', p_period_start, 'period_end', p_period_end));
  return v_id;
end;
$$;

insert into private.notification_texts_ur (en, ur) values
  ('You got a tip', 'آپ کو ٹپ ملی'),
  ('The customer tipped you for this delivery. It is added to your earnings.',
   'کسٹمر نے اس ڈیلیوری پر آپ کو ٹپ دی ہے۔ یہ آپ کی کمائی میں شامل کر دی گئی ہے۔');

revoke execute on function public.quote_order(uuid, uuid, jsonb, text, timestamptz, bigint) from public, anon;
revoke execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text, timestamptz, bigint)
  from public, anon;
grant execute on function public.quote_order(uuid, uuid, jsonb, text, timestamptz, bigint) to authenticated;
grant execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text, timestamptz, bigint)
  to authenticated;
