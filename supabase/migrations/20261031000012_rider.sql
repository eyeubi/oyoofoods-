-- Oyoo Foods: rider workflow — online/offline, location, dispatch offers with expiry, delivery steps
-- with proof-of-delivery code, settlement (commission record + ledger) and rider earnings.
--
-- Dispatch model: an order is offered to one rider at a time (the partial unique index on
-- delivery_assignments guarantees a single live assignment per order). Offers expire after
-- platform_settings.rider_offer_timeout_seconds. Expiry and re-offering run in
-- private.dispatch_tick(), which is called by rider RPCs (location updates and polling) and,
-- where pg_cron is available, on a schedule. No client ever writes delivery_assignments directly.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column rider_per_km_fee bigint not null default 0 check (rider_per_km_fee >= 0),
  add column dispatch_radius_meters integer not null default 7000
    check (dispatch_radius_meters between 500 and 50000);

-- A rider holds at most one pending offer at a time.
create unique index delivery_assignments_one_offer_per_rider on public.delivery_assignments (rider_id)
  where status = 'offered';
create index delivery_assignments_offer_expiry_idx on public.delivery_assignments (expires_at)
  where status = 'offered';

-- Riders see an order's customer details only once they have accepted it (offers show a summary).
create or replace function private.is_assigned_rider(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_approved_rider() and exists (
    select 1 from public.delivery_assignments d
    where d.order_id = p_order_id and d.rider_id = auth.uid()
      and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer', 'delivered', 'failed')
  );
$$;

-- Rider pay per delivery: base fee + per-km fee on the store-to-customer distance (half-up).
-- Mirrors calculateRiderFee in @oyoo/domain.
create function private.rider_fee(p_distance_meters integer)
returns bigint
language sql
stable
set search_path = ''
as $$
  select s.rider_base_fee + (s.rider_per_km_fee * greatest(p_distance_meters, 0) + 500) / 1000
  from public.platform_settings s;
$$;

create function private.require_rider()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_user() or not private.is_approved_rider() then
    raise exception 'Only approved riders can do this' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Dispatch
-- ---------------------------------------------------------------------------

-- Offers an order to a rider: the given one (admin assignment) or the nearest eligible online
-- rider who has not been offered this order before. Returns the assignment id, or null when the
-- order does not need a rider or nobody is available. Callers hold the dispatch lock.
create function private.offer_order(p_order_id uuid, p_rider_id uuid default null,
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

-- Expires overdue offers and offers waiting orders to riders. Safe to call often: concurrent
-- calls skip instead of queueing behind each other.
create function private.dispatch_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if not pg_try_advisory_xact_lock(hashtext('oyoo.dispatch')) then
    return;
  end if;
  update public.delivery_assignments
     set status = 'expired', responded_at = now()
   where status = 'offered' and expires_at <= now();
  for r in
    select o.id from public.orders o
    where o.status in ('accepted', 'preparing', 'ready_for_pickup')
      and not exists (
        select 1 from public.delivery_assignments d
        where d.order_id = o.id
          and d.status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'))
    order by o.placed_at
    limit 25
  loop
    perform private.offer_order(r.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Settlement: commission record and balanced ledger postings when an order is delivered.
--   source (cash held by the rider, or the payment provider)  -total
--   merchant  +(item base - commission) [+ discount reimbursed when the platform funded the promo]
--   rider     +rider fee
--   platform  +remainder (commission + fees + tax - rider fee - reimbursement)
-- ---------------------------------------------------------------------------
create function private.settle_delivered_order(p_order_id uuid)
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
    jsonb_build_object('account_type', 'platform', 'account_id', null,
                       'amount', v_order.total - (v_base - v_commission) - v_reimbursed
                                 - case when v_rider is null then 0 else v_rider_fee end,
                       'entry_type', 'order_revenue', 'description', 'Order ' || v_order.order_number)
  ));

  if v_cash then
    update public.payments set status = 'succeeded'
     where order_id = p_order_id and provider = 'cash' and status = 'pending';
    update public.orders set payment_status = 'succeeded' where id = p_order_id;
  end if;
end;
$$;

-- Keeps delivery assignments in step with the order, whichever actor (rider, admin, merchant)
-- changed its status: dispatch on acceptance, settle on delivery, release riders on cancellation.
create function private.sync_delivery_with_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return null;
  end if;
  if new.status = 'accepted' then
    perform pg_advisory_xact_lock(hashtext('oyoo.dispatch'));
    perform private.offer_order(new.id);
  elsif new.status = 'picked_up' then
    update public.delivery_assignments set status = 'picked_up', picked_up_at = now()
     where order_id = new.id and status in ('accepted', 'arrived_at_store');
  elsif new.status = 'delivered' then
    update public.delivery_assignments set status = 'delivered', delivered_at = now()
     where order_id = new.id and status in ('picked_up', 'arrived_at_customer');
    perform private.settle_delivered_order(new.id);
  elsif new.status in ('cancelled', 'rejected', 'delivery_failed') then
    with released as (
      update public.delivery_assignments
         set status = case when new.status = 'delivery_failed' and status in ('picked_up', 'arrived_at_customer')
                           then 'failed'::public.delivery_assignment_status
                           else 'cancelled'::public.delivery_assignment_status end,
             responded_at = coalesce(responded_at, now()),
             failure_reason = coalesce(failure_reason, new.cancellation_reason)
       where order_id = new.id
         and status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
      returning rider_id, id
    )
    insert into public.notifications (user_id, type, title, body, data)
    select rider_id, 'delivery.cancelled', 'Delivery cancelled · ' || new.order_number,
           'This delivery is no longer needed.' || coalesce(' Reason: ' || new.cancellation_reason, ''),
           jsonb_build_object('assignment_id', id, 'order_id', new.id)
    from released;
  end if;
  return null;
end;
$$;
create trigger orders_sync_delivery after update of status on public.orders
  for each row execute function private.sync_delivery_with_order();

-- ---------------------------------------------------------------------------
-- Rider RPCs
-- ---------------------------------------------------------------------------

create function private.save_rider_location(p_rider uuid, p_latitude double precision, p_longitude double precision,
                                            p_heading real, p_speed real, p_accuracy real)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid location' using errcode = '22023';
  end if;
  insert into public.rider_locations (rider_id, latitude, longitude, heading, speed_mps, accuracy_meters, recorded_at)
  values (p_rider, p_latitude, p_longitude, p_heading, p_speed, p_accuracy, now())
  on conflict (rider_id) do update
    set latitude = excluded.latitude, longitude = excluded.longitude, heading = excluded.heading,
        speed_mps = excluded.speed_mps, accuracy_meters = excluded.accuracy_meters,
        recorded_at = excluded.recorded_at, updated_at = now();
end;
$$;

-- Everything the rider app's home screen needs: status, the pending offer (summary only, no
-- customer contact details) and the active delivery (full details). Runs a dispatch tick first.
create function public.rider_get_work()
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
    'rider_fee', d.rider_fee, 'currency', o.currency, 'payment_method', o.payment_method,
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
    'id', d.id, 'status', d.status, 'rider_fee', d.rider_fee, 'accepted_at', d.responded_at,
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

create function public.rider_set_online(p_online boolean, p_latitude double precision default null,
                                        p_longitude double precision default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
begin
  if p_online then
    if p_latitude is null or p_longitude is null then
      raise exception 'Your location is needed to go online' using errcode = '22023';
    end if;
    if not exists (select 1 from public.rider_profiles where user_id = v_rider and vehicle_type is not null) then
      raise exception 'Add your vehicle details before going online' using errcode = '22023';
    end if;
  end if;
  if p_latitude is not null or p_longitude is not null then
    perform private.save_rider_location(v_rider, p_latitude, p_longitude, null, null, null);
  end if;
  update public.rider_profiles
     set is_online = p_online, last_online_at = case when p_online then now() else last_online_at end
   where user_id = v_rider;
  if not p_online then
    -- A pending offer goes back to dispatch; an accepted delivery must still be completed.
    update public.delivery_assignments
       set status = 'cancelled', responded_at = now(), failure_reason = 'Rider went offline'
     where rider_id = v_rider and status = 'offered';
  end if;
  return public.rider_get_work();
end;
$$;

create function public.rider_update_location(p_latitude double precision, p_longitude double precision,
                                             p_heading real default null, p_speed real default null,
                                             p_accuracy real default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
begin
  if not exists (select 1 from public.rider_profiles where user_id = v_rider and is_online)
     and not exists (select 1 from public.delivery_assignments
                     where rider_id = v_rider and status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')) then
    raise exception 'Location is only shared while you are online or delivering' using errcode = '22023';
  end if;
  perform private.save_rider_location(v_rider, p_latitude, p_longitude, p_heading, p_speed, p_accuracy);
  perform private.dispatch_tick();
end;
$$;

create function public.rider_respond_to_offer(p_assignment_id uuid, p_accept boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
  v_assignment public.delivery_assignments;
begin
  select * into v_assignment from public.delivery_assignments
   where id = p_assignment_id and rider_id = v_rider
   for update;
  if not found then
    raise exception 'Offer not found' using errcode = 'P0002';
  end if;
  if v_assignment.status <> 'offered' then
    raise exception 'This offer is no longer available' using errcode = '22023';
  end if;
  if p_accept and v_assignment.expires_at <= now() then
    raise exception 'This offer has expired' using errcode = '22023';
  end if;

  if p_accept then
    begin
      update public.delivery_assignments set status = 'accepted', responded_at = now() where id = p_assignment_id;
    exception when unique_violation then
      raise exception 'Finish your current delivery first' using errcode = '22023';
    end;
  else
    update public.delivery_assignments
       set status = 'rejected', responded_at = now(), failure_reason = nullif(trim(p_reason), '')
     where id = p_assignment_id;
    perform pg_advisory_xact_lock(hashtext('oyoo.dispatch'));
    perform private.offer_order(v_assignment.order_id);
  end if;
  return public.rider_get_work();
end;
$$;

-- Moves an accepted delivery forward one step. Order status changes go through the state
-- machine; the orders trigger keeps the assignment in step.
--   arrived_at_store    rider is at the restaurant (informational)
--   picked_up           order must be ready_for_pickup
--   on_the_way          order must be picked_up
--   arrived_at_customer rider is at the drop-off (informational)
--   release             give the delivery back before pickup; it is offered to another rider
--   failed              delivery could not be completed after pickup (reason required)
create function public.rider_delivery_step(p_assignment_id uuid, p_step text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
  v_assignment public.delivery_assignments;
  v_order public.orders;
  v_reason text := nullif(trim(p_reason), '');
begin
  select * into v_assignment from public.delivery_assignments
   where id = p_assignment_id and rider_id = v_rider
     and status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
   for update;
  if not found then
    raise exception 'Delivery not found' using errcode = 'P0002';
  end if;
  select * into v_order from public.orders where id = v_assignment.order_id;

  if p_step = 'arrived_at_store' then
    if v_assignment.status <> 'accepted' then
      raise exception 'You have already arrived at the restaurant' using errcode = '22023';
    end if;
    update public.delivery_assignments set status = 'arrived_at_store' where id = p_assignment_id;
  elsif p_step = 'picked_up' then
    if v_order.status <> 'ready_for_pickup' then
      raise exception 'The restaurant has not marked this order ready yet' using errcode = '22023';
    end if;
    perform private.apply_order_transition(v_order.id, 'picked_up', 'rider');
  elsif p_step = 'on_the_way' then
    perform private.apply_order_transition(v_order.id, 'on_the_way', 'rider');
  elsif p_step = 'arrived_at_customer' then
    if v_order.status <> 'on_the_way' or v_assignment.status <> 'picked_up' then
      raise exception 'Start the trip before marking arrival' using errcode = '22023';
    end if;
    update public.delivery_assignments set status = 'arrived_at_customer' where id = p_assignment_id;
  elsif p_step = 'release' then
    if v_assignment.status not in ('accepted', 'arrived_at_store') then
      raise exception 'A picked-up order cannot be released; report a problem instead' using errcode = '22023';
    end if;
    if v_reason is null then
      raise exception 'A reason is required' using errcode = '22023';
    end if;
    update public.delivery_assignments
       set status = 'cancelled', failure_reason = 'Released by rider: ' || v_reason
     where id = p_assignment_id;
    perform pg_advisory_xact_lock(hashtext('oyoo.dispatch'));
    perform private.offer_order(v_order.id);
  elsif p_step = 'failed' then
    if v_reason is null then
      raise exception 'A reason is required' using errcode = '22023';
    end if;
    if v_order.status not in ('picked_up', 'on_the_way') then
      raise exception 'Only a picked-up delivery can be reported as failed' using errcode = '22023';
    end if;
    update public.delivery_assignments set status = 'failed', failure_reason = v_reason where id = p_assignment_id;
    perform private.apply_order_transition(v_order.id, 'delivery_failed', 'rider', v_reason);
  else
    raise exception 'Unknown delivery step %', p_step using errcode = '22023';
  end if;
  return public.rider_get_work();
end;
$$;

-- Completes a delivery with the customer's 4-digit code. Wrong codes are counted (not raised, so
-- the count persists); after 5 wrong attempts the code is locked and support must complete it.
create function public.rider_complete_delivery(p_assignment_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid := private.require_rider();
  v_assignment public.delivery_assignments;
  v_order public.orders;
  v_code public.order_delivery_codes;
  c_max_attempts constant integer := 5;
begin
  select * into v_assignment from public.delivery_assignments
   where id = p_assignment_id and rider_id = v_rider and status in ('picked_up', 'arrived_at_customer')
   for update;
  if not found then
    raise exception 'Delivery not found' using errcode = 'P0002';
  end if;
  select * into v_order from public.orders where id = v_assignment.order_id;
  if v_order.status <> 'on_the_way' then
    raise exception 'Start the trip before completing the delivery' using errcode = '22023';
  end if;
  select * into v_code from public.order_delivery_codes where order_id = v_order.id for update;
  if not found then
    raise exception 'This order has no delivery code; contact support' using errcode = 'P0002';
  end if;
  if v_code.failed_attempts >= c_max_attempts then
    return jsonb_build_object('ok', false, 'attempts_left', 0,
      'error', 'Too many wrong codes. Contact support to complete this delivery.');
  end if;
  if v_code.code is distinct from trim(coalesce(p_code, '')) then
    update public.order_delivery_codes set failed_attempts = failed_attempts + 1 where order_id = v_order.id;
    return jsonb_build_object('ok', false, 'attempts_left', c_max_attempts - v_code.failed_attempts - 1,
      'error', 'That code is not correct. Ask the customer for the code shown in their app.');
  end if;
  perform private.apply_order_transition(v_order.id, 'delivered', 'rider');
  return jsonb_build_object('ok', true, 'attempts_left', c_max_attempts - v_code.failed_attempts);
end;
$$;

-- Earnings for a period plus running balances. Cash in hand is the COD cash the rider has
-- collected and not yet handed over (settled by admins in Phase 5).
create function public.rider_earnings_summary(p_from timestamptz, p_to timestamptz)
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

-- ---------------------------------------------------------------------------
-- Admin: (re)assign a delivery before pickup, to a chosen rider or back to automatic dispatch.
-- ---------------------------------------------------------------------------
create function public.admin_assign_rider(p_order_id uuid, p_rider_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin();
  if nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('oyoo.dispatch'));
  if not exists (select 1 from public.orders where id = p_order_id
                 and status in ('accepted', 'preparing', 'ready_for_pickup')) then
    raise exception 'Only orders awaiting pickup can be assigned' using errcode = '22023';
  end if;
  if p_rider_id is not null and not exists (
    select 1 from public.rider_profiles rp join public.profiles p on p.id = rp.user_id
    where rp.user_id = p_rider_id and rp.approval_status = 'approved' and p.status = 'active'
      and not exists (select 1 from public.delivery_assignments d where d.rider_id = rp.user_id
                      and d.status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'))
  ) then
    raise exception 'That rider is not available' using errcode = '22023';
  end if;

  with released as (
    update public.delivery_assignments
       set status = 'cancelled', responded_at = coalesce(responded_at, now()),
           failure_reason = 'Reassigned by admin: ' || p_reason
     where order_id = p_order_id and status in ('offered', 'accepted', 'arrived_at_store')
    returning rider_id, id
  )
  insert into public.notifications (user_id, type, title, body, data)
  select rider_id, 'delivery.cancelled', 'Delivery reassigned', 'This delivery was reassigned by Oyoo support.',
         jsonb_build_object('assignment_id', id, 'order_id', p_order_id)
  from released;

  v_id := private.offer_order(p_order_id, p_rider_id, case when p_rider_id is null then 'system' else 'admin' end::public.actor_type);
  perform private.write_audit('delivery.assigned', 'order', p_order_id::text,
    jsonb_build_object('rider_id', p_rider_id, 'assignment_id', v_id, 'reason', p_reason));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function private.rider_fee(integer) from public, anon, authenticated;
revoke execute on function private.require_rider() from public, anon, authenticated;
revoke execute on function private.offer_order(uuid, uuid, public.actor_type) from public, anon, authenticated;
revoke execute on function private.dispatch_tick() from public, anon, authenticated;
revoke execute on function private.settle_delivered_order(uuid) from public, anon, authenticated;
revoke execute on function private.sync_delivery_with_order() from public, anon, authenticated;
revoke execute on function private.save_rider_location(uuid, double precision, double precision, real, real, real) from public, anon, authenticated;

revoke execute on function public.rider_get_work() from public, anon;
revoke execute on function public.rider_set_online(boolean, double precision, double precision) from public, anon;
revoke execute on function public.rider_update_location(double precision, double precision, real, real, real) from public, anon;
revoke execute on function public.rider_respond_to_offer(uuid, boolean, text) from public, anon;
revoke execute on function public.rider_delivery_step(uuid, text, text) from public, anon;
revoke execute on function public.rider_complete_delivery(uuid, text) from public, anon;
revoke execute on function public.rider_earnings_summary(timestamptz, timestamptz) from public, anon;
revoke execute on function public.admin_assign_rider(uuid, uuid, text) from public, anon;
grant execute on function public.rider_get_work() to authenticated;
grant execute on function public.rider_set_online(boolean, double precision, double precision) to authenticated;
grant execute on function public.rider_update_location(double precision, double precision, real, real, real) to authenticated;
grant execute on function public.rider_respond_to_offer(uuid, boolean, text) to authenticated;
grant execute on function public.rider_delivery_step(uuid, text, text) to authenticated;
grant execute on function public.rider_complete_delivery(uuid, text) to authenticated;
grant execute on function public.rider_earnings_summary(timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_assign_rider(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled dispatch where pg_cron is available (hosted Supabase). Without it, dispatch still
-- runs on every rider poll and location update.
-- ---------------------------------------------------------------------------
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('oyoo-dispatch-tick', '30 seconds', 'select private.dispatch_tick()');
    exception when others then
      raise notice 'pg_cron scheduling skipped: %', sqlerrm;
    end;
  end if;
end;
$cron$;
