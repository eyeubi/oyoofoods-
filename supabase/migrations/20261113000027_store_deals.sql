-- Oyoo Foods: restaurant deals (Phase 18).
-- Owners and managers set one automatic deal for their restaurant: 5-50 % off the food, with an optional
-- minimum order, a cap and an end time. The restaurant pays for it (commission is charged on the
-- discounted food, as for restaurant-funded promo codes). A deal and a promo code never stack: the
-- bigger discount applies, so a deal never changes how platform-funded promos are reimbursed.
-- Admins can turn a restaurant's deals off.

create table public.store_deals (
  store_id uuid primary key references public.stores (id) on delete cascade,
  percent_bps integer not null check (percent_bps between 500 and 5000 and percent_bps % 100 = 0),
  min_subtotal bigint not null default 0 check (min_subtotal >= 0),
  max_discount bigint check (max_discount > 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  blocked_by_admin boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create trigger store_deals_updated_at before update on public.store_deals
  for each row execute function private.set_updated_at();

-- Live deals of approved restaurants are public (shown on the home screen); the restaurant's team
-- and admins also see deals that are off or have ended. Writes go through the functions below.
alter table public.store_deals enable row level security;
grant select on public.store_deals to anon, authenticated;
create policy store_deals_select on public.store_deals for select to anon, authenticated
  using (
    (is_active and not blocked_by_admin and starts_at <= now() and (ends_at is null or ends_at > now())
     and private.is_store_public(store_id))
    or private.is_store_member(store_id)
    or private.is_admin()
  );

alter table public.orders add column deal_discount bigint not null default 0
  check (deal_discount >= 0 and deal_discount <= discount_total);

-- Applies the restaurant's live deal to a quote when it beats the promo code (if any). The quote
-- always carries the deal, so the app can say "add Rs 200 more for 20 % off".
create function private.apply_deal(p_quote jsonb, p_store_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_deal public.store_deals;
  v_subtotal bigint := (p_quote ->> 'subtotal')::bigint;
  v_promo bigint := coalesce((p_quote ->> 'discount')::bigint, 0);
  v_amount bigint;
  v_tax bigint;
  v_info jsonb;
begin
  select * into v_deal from public.store_deals d
  where d.store_id = p_store_id and d.is_active and not d.blocked_by_admin
    and d.starts_at <= now() and (d.ends_at is null or d.ends_at > now());
  if not found or v_subtotal is null then
    return p_quote;
  end if;
  v_info := jsonb_build_object('percent_bps', v_deal.percent_bps, 'min_subtotal', v_deal.min_subtotal,
                               'max_discount', v_deal.max_discount, 'ends_at', v_deal.ends_at);
  if v_subtotal < v_deal.min_subtotal then
    return p_quote || jsonb_build_object('deal', v_info || jsonb_build_object('applied', false, 'amount', 0));
  end if;
  v_amount := least(public.apply_bps(v_subtotal, v_deal.percent_bps), coalesce(v_deal.max_discount, v_subtotal),
                    v_subtotal);
  if v_amount <= v_promo then
    return p_quote || jsonb_build_object('deal', v_info || jsonb_build_object('applied', false, 'amount', v_amount));
  end if;
  v_tax := public.apply_bps(v_subtotal - v_amount, (p_quote ->> 'tax_bps')::integer);
  return p_quote || jsonb_build_object(
    'discount', v_amount,
    'tax', v_tax,
    'total', v_subtotal - v_amount + (p_quote ->> 'delivery_fee')::bigint + (p_quote ->> 'service_fee')::bigint + v_tax,
    -- The promo code is not used (and not counted as redeemed) when the deal is bigger.
    'promo_code_id', null,
    'deal', v_info || jsonb_build_object('applied', true, 'amount', v_amount, 'promo_replaced', v_promo > 0));
end;
$$;

-- The full price of a checkout: items and fees, the restaurant deal, a scheduled time and the tip.
create function private.priced_quote(p_customer_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb,
                                     p_promo_code text, p_scheduled_for timestamptz, p_tip bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.apply_tip(
    private.apply_schedule(
      private.apply_deal(private.build_quote(p_customer_id, p_store_id, p_address_id, p_items, p_promo_code), p_store_id),
      p_store_id, p_scheduled_for),
    p_tip);
$$;

-- quote_order uses priced_quote (same signature as migration 026).
create or replace function public.quote_order(p_store_id uuid, p_address_id uuid, p_items jsonb,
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
  v_quote := private.priced_quote(auth.uid(), p_store_id, p_address_id, p_items, p_promo_code, p_scheduled_for, p_tip);
  -- Internal fields stay server-side.
  return v_quote - 'commission_bps' - 'promo_code_id';
end;
$$;

-- place_order uses priced_quote and records the deal's share of the discount (copied from migration 026).
create or replace function public.place_order(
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

  v_quote := private.priced_quote(v_uid, p_store_id, p_address_id, p_items, p_promo_code, p_scheduled_for, p_tip);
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
    subtotal, discount_total, deal_discount, delivery_fee, service_fee, tax_total, tip_amount, total, tax_bps,
    commission_bps,
    promo_code_id, delivery_address_line, delivery_city, delivery_latitude, delivery_longitude,
    delivery_instructions, distance_meters, contact_name, contact_phone, placed_at, scheduled_for
  ) values (
    v_uid, p_store_id, p_idempotency_key,
    (case when v_online then 'pending_payment' else 'placed' end)::public.order_status,
    p_payment_method, 'pending', v_quote ->> 'currency',
    (v_quote ->> 'subtotal')::bigint, (v_quote ->> 'discount')::bigint,
    case when (v_quote -> 'deal' ->> 'applied')::boolean then (v_quote ->> 'discount')::bigint else 0 end,
    (v_quote ->> 'delivery_fee')::bigint,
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

-- Owners and managers set, change or switch off their restaurant's deal.
create function public.merchant_save_deal(p_store_id uuid, p_percent_bps integer, p_min_subtotal bigint default 0,
                                          p_max_discount bigint default null, p_ends_at timestamptz default null,
                                          p_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deal public.store_deals;
begin
  if not private.is_store_member(p_store_id, array['owner', 'manager']::public.store_member_role[]) then
    raise exception 'Only the owner or a manager can change deals' using errcode = '42501';
  end if;
  perform private.check_rate_limit('deal:' || auth.uid()::text, 30, interval '10 minutes');
  if p_percent_bps is null or p_percent_bps < 500 or p_percent_bps > 5000 or p_percent_bps % 100 <> 0 then
    raise exception 'A deal must be 5 to 50 percent off, in whole percent' using errcode = '22023';
  end if;
  if coalesce(p_min_subtotal, 0) < 0 or (p_max_discount is not null and p_max_discount <= 0) then
    raise exception 'Invalid input' using errcode = '22023';
  end if;
  if p_active and p_ends_at is not null and p_ends_at <= now() + interval '5 minutes' then
    raise exception 'Choose an end time in the future' using errcode = '22023';
  end if;
  if p_active and exists (select 1 from public.store_deals where store_id = p_store_id and blocked_by_admin) then
    raise exception 'Oyoo Foods has turned off deals for this restaurant. Please contact support.' using errcode = '42501';
  end if;

  insert into public.store_deals as d (store_id, percent_bps, min_subtotal, max_discount, starts_at, ends_at,
                                       is_active, updated_by)
  values (p_store_id, p_percent_bps, coalesce(p_min_subtotal, 0), p_max_discount, now(), p_ends_at, p_active,
          auth.uid())
  on conflict (store_id) do update
    set percent_bps = excluded.percent_bps, min_subtotal = excluded.min_subtotal,
        max_discount = excluded.max_discount, starts_at = least(d.starts_at, now()),
        ends_at = excluded.ends_at, is_active = excluded.is_active, updated_by = excluded.updated_by
  returning * into v_deal;
  perform private.write_audit(case when p_active then 'deal.saved' else 'deal.turned_off' end, 'store', p_store_id::text,
    jsonb_build_object('percent_bps', p_percent_bps, 'min_subtotal', p_min_subtotal, 'max_discount', p_max_discount,
                       'ends_at', p_ends_at));
  return to_jsonb(v_deal);
end;
$$;

-- Admins block (or allow again) a restaurant's deals; the restaurant team is told why.
create function public.admin_set_deal_blocked(p_store_id uuid, p_blocked boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_blocked and nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  update public.store_deals set blocked_by_admin = p_blocked, is_active = case when p_blocked then false else is_active end
   where store_id = p_store_id;
  if not found then
    raise exception 'This restaurant has no deal' using errcode = 'P0002';
  end if;
  perform private.write_audit(case when p_blocked then 'deal.blocked' else 'deal.allowed' end, 'store',
    p_store_id::text, jsonb_build_object('reason', p_reason));
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'store.deal',
         case when p_blocked then 'Your deal was turned off' else 'You can run deals again' end,
         case when p_blocked then 'Oyoo Foods turned off your restaurant deal. Reason: ' || trim(p_reason)
              else 'Oyoo Foods allowed deals for your restaurant again.' end,
         jsonb_build_object('store_id', p_store_id)
  from public.store_members m where m.store_id = p_store_id and m.role in ('owner', 'manager');
end;
$$;

insert into private.notification_texts_ur (en, ur) values
  ('Your deal was turned off', 'آپ کی ڈیل بند کر دی گئی'),
  ('You can run deals again', 'آپ دوبارہ ڈیل لگا سکتے ہیں'),
  ('Oyoo Foods turned off your restaurant deal.', 'Oyoo Foods نے آپ کے ریسٹورنٹ کی ڈیل بند کر دی ہے۔'),
  ('Oyoo Foods allowed deals for your restaurant again.', 'Oyoo Foods نے آپ کے ریسٹورنٹ کے لیے ڈیل دوبارہ کھول دی ہے۔');

revoke execute on function private.apply_deal(jsonb, uuid) from public, anon, authenticated;
revoke execute on function private.priced_quote(uuid, uuid, uuid, jsonb, text, timestamptz, bigint) from public, anon, authenticated;
revoke execute on function public.merchant_save_deal(uuid, integer, bigint, bigint, timestamptz, boolean) from public, anon;
revoke execute on function public.admin_set_deal_blocked(uuid, boolean, text) from public, anon;
grant execute on function public.merchant_save_deal(uuid, integer, bigint, bigint, timestamptz, boolean) to authenticated;
grant execute on function public.admin_set_deal_blocked(uuid, boolean, text) to authenticated;
