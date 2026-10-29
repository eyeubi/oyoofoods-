-- Oyoo Foods: customer discovery, server-side quoting and idempotent checkout (Phase 2).
--
-- Clients send only identifiers and quantities. Every price, fee, discount, tax and total is
-- computed here from current database rows, then snapshotted onto the order.

-- ---------------------------------------------------------------------------
-- Delivery fee for a service area. Mirrors calculateDeliveryFee() in @oyoo/domain.
-- ---------------------------------------------------------------------------
create function private.delivery_fee(p_area public.service_areas, p_distance_meters integer, p_subtotal bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_area.free_delivery_threshold is not null and p_subtotal >= p_area.free_delivery_threshold then 0
    else p_area.base_fee
         + (p_area.per_km_fee * greatest(0, p_distance_meters - p_area.included_meters) + 500) / 1000
  end;
$$;

-- ---------------------------------------------------------------------------
-- Discovery: approved stores with open state, distance and an indicative delivery fee.
-- With coordinates, only stores that can deliver to that point are returned.
-- ---------------------------------------------------------------------------
create function public.list_stores(
  p_lat double precision default null,
  p_lng double precision default null,
  p_category text default null,
  p_query text default null,
  p_sort text default 'recommended',
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  id uuid,
  name text,
  slug text,
  description text,
  logo_url text,
  cover_url text,
  city text,
  rating_avg numeric,
  rating_count integer,
  prep_time_minutes integer,
  min_order_amount bigint,
  is_open boolean,
  distance_meters integer,
  delivery_fee bigint,
  eta_minutes integer,
  categories text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select s.*,
           a as area,
           case when p_lat is not null and p_lng is not null
                then public.haversine_meters(s.latitude, s.longitude, p_lat, p_lng) end as dist
    from public.stores s
    left join public.service_areas a on a.id = s.service_area_id and a.is_active
    where s.status = 'approved'
      and (p_category is null or exists (
            select 1 from public.store_category_links l
            join public.store_categories c on c.id = l.category_id
            where l.store_id = s.id and c.slug = p_category and c.is_active))
      and (nullif(trim(p_query), '') is null
           or s.name ilike '%' || trim(p_query) || '%'
           or exists (select 1 from public.products p
                      where p.store_id = s.id and not p.is_archived
                        and p.name ilike '%' || trim(p_query) || '%'))
  )
  select b.id, b.name, b.slug, b.description, b.logo_url, b.cover_url, b.city,
         b.rating_avg, b.rating_count, b.prep_time_minutes, b.min_order_amount,
         public.is_store_open(b.id) as is_open,
         b.dist as distance_meters,
         case when b.dist is not null and (b.area).id is not null
              then private.delivery_fee(b.area, b.dist, 0) end as delivery_fee,
         -- Rough ETA: preparation + ~4 min per km (20 km/h average) + 5 min handling.
         b.prep_time_minutes + coalesce((b.dist * 4) / 1000, 10) + 5 as eta_minutes,
         coalesce((select array_agg(c.slug order by c.sort_order)
                   from public.store_category_links l
                   join public.store_categories c on c.id = l.category_id
                   where l.store_id = b.id and c.is_active), '{}') as categories
  from base b
  where b.dist is null
     or ((b.area).id is not null
         and b.dist <= (b.area).max_distance_meters
         and public.haversine_meters((b.area).center_lat, (b.area).center_lng, p_lat, p_lng) <= (b.area).radius_meters)
  order by
    public.is_store_open(b.id) desc,
    case when p_sort = 'distance' then b.dist end asc nulls last,
    case when p_sort = 'rating' then b.rating_avg end desc,
    case when p_sort = 'delivery_time' then b.prep_time_minutes + coalesce(b.dist / 250, 0) end asc,
    b.rating_avg desc, b.rating_count desc, b.name
  limit least(greatest(p_limit, 1), 100)
  offset greatest(p_offset, 0);
$$;

-- ---------------------------------------------------------------------------
-- Quote builder (internal). Returns a jsonb document; never raises for business-rule
-- problems so the client can show every issue at once.
--
-- p_items: [{ "product_id": uuid, "variant_id": uuid|null, "addon_ids": [uuid], "quantity": int, "notes": text|null }]
-- ---------------------------------------------------------------------------
create function private.build_quote(p_customer_id uuid, p_store_id uuid, p_address_id uuid,
                                    p_items jsonb, p_promo_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.platform_settings;
  v_store public.stores;
  v_area public.service_areas;
  v_address public.customer_addresses;
  v_errors jsonb := '[]'::jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_item jsonb;
  v_idx integer := 0;
  v_product public.products;
  v_variant public.product_variants;
  v_qty integer;
  v_unit bigint;
  v_addon_ids uuid[];
  v_addons jsonb;
  v_addons_total bigint;
  v_group record;
  v_subtotal bigint := 0;
  v_distance integer;
  v_delivery_fee bigint := 0;
  v_promo public.promo_codes;
  v_discount bigint := 0;
  v_tax bigint;
  v_commission integer;
  v_qty_by_product jsonb := '{}'::jsonb;
begin
  select * into v_settings from public.platform_settings;

  select * into v_store from public.stores where id = p_store_id and status = 'approved';
  if not found then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array(
      jsonb_build_object('code', 'store_unavailable', 'message', 'This restaurant is not available.')));
  end if;
  if not public.is_store_open(p_store_id) then
    v_errors := v_errors || jsonb_build_object('code', 'store_closed', 'message', v_store.name || ' is closed right now.');
  end if;

  select * into v_address from public.customer_addresses where id = p_address_id and user_id = p_customer_id;
  if not found then
    v_errors := v_errors || jsonb_build_object('code', 'address_invalid', 'message', 'Choose one of your saved delivery addresses.');
  else
    select * into v_area from public.service_areas where id = v_store.service_area_id and is_active;
    v_distance := public.haversine_meters(v_store.latitude, v_store.longitude, v_address.latitude, v_address.longitude);
    if v_area.id is null
       or v_distance > v_area.max_distance_meters
       or public.haversine_meters(v_area.center_lat, v_area.center_lng, v_address.latitude, v_address.longitude) > v_area.radius_meters then
      v_errors := v_errors || jsonb_build_object('code', 'out_of_area', 'message', v_store.name || ' does not deliver to this address.');
    end if;
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    v_errors := v_errors || jsonb_build_object('code', 'cart_empty', 'message', 'Your cart is empty.');
    p_items := '[]'::jsonb;
  elsif jsonb_array_length(p_items) > 50 then
    v_errors := v_errors || jsonb_build_object('code', 'cart_too_large', 'message', 'Too many items in one order.');
    p_items := '[]'::jsonb;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    v_qty := case when jsonb_typeof(v_item -> 'quantity') = 'number' then (v_item ->> 'quantity')::numeric::integer end;
    if v_qty is null or v_qty < 1 or v_qty > 50 or (v_item ->> 'quantity')::numeric <> v_qty then
      v_errors := v_errors || jsonb_build_object('code', 'quantity_invalid', 'item', v_idx, 'message', 'Quantity must be between 1 and 50.');
      continue;
    end if;

    select * into v_product from public.products
    where id = private.try_uuid(v_item ->> 'product_id') and store_id = p_store_id and not is_archived;
    if not found then
      v_errors := v_errors || jsonb_build_object('code', 'item_unavailable', 'item', v_idx, 'message', 'An item in your cart is no longer on the menu.');
      continue;
    end if;
    if not v_product.is_available then
      v_errors := v_errors || jsonb_build_object('code', 'item_unavailable', 'item', v_idx, 'message', v_product.name || ' is currently unavailable.');
      continue;
    end if;

    -- Stock is checked against the total quantity of this product across all cart lines.
    v_qty_by_product := jsonb_set(v_qty_by_product, array[v_product.id::text],
      to_jsonb(coalesce((v_qty_by_product ->> v_product.id::text)::integer, 0) + v_qty));
    if v_product.stock_quantity is not null
       and (v_qty_by_product ->> v_product.id::text)::integer > v_product.stock_quantity then
      v_errors := v_errors || jsonb_build_object('code', 'out_of_stock', 'item', v_idx,
        'message', 'Only ' || v_product.stock_quantity || ' left of ' || v_product.name || '.');
      continue;
    end if;

    -- Variants: required when the product has any, and must belong to it.
    v_variant := null;
    if nullif(v_item ->> 'variant_id', '') is not null then
      select * into v_variant from public.product_variants
      where id = private.try_uuid(v_item ->> 'variant_id') and product_id = v_product.id;
      if not found or not v_variant.is_available then
        v_errors := v_errors || jsonb_build_object('code', 'variant_invalid', 'item', v_idx, 'message', 'Choose an available option for ' || v_product.name || '.');
        continue;
      end if;
      v_unit := v_variant.price;
    elsif exists (select 1 from public.product_variants where product_id = v_product.id and is_available) then
      v_errors := v_errors || jsonb_build_object('code', 'variant_required', 'item', v_idx, 'message', 'Choose an option for ' || v_product.name || '.');
      continue;
    else
      v_unit := v_product.price;
    end if;

    -- Add-ons: must belong to this product's groups, be available, unique, and respect min/max per group.
    begin
      select coalesce(array_agg(distinct private.try_uuid(x)), '{}') into v_addon_ids
      from jsonb_array_elements_text(coalesce(v_item -> 'addon_ids', '[]'::jsonb)) x;
    exception when others then
      v_addon_ids := array[null::uuid];
    end;
    if array_position(v_addon_ids, null) is not null
       or (select count(*) from jsonb_array_elements_text(coalesce(v_item -> 'addon_ids', '[]'::jsonb))) <> cardinality(v_addon_ids)
       or exists (
         select 1 from unnest(v_addon_ids) a(id)
         where not exists (
           select 1 from public.product_addons pa
           join public.product_addon_groups g on g.id = pa.group_id
           where pa.id = a.id and g.product_id = v_product.id and pa.is_available)) then
      v_errors := v_errors || jsonb_build_object('code', 'addon_invalid', 'item', v_idx, 'message', 'Some extras for ' || v_product.name || ' are unavailable.');
      continue;
    end if;
    for v_group in
      select g.name, g.min_select, g.max_select,
             (select count(*) from public.product_addons pa where pa.group_id = g.id and pa.id = any (v_addon_ids)) as chosen
      from public.product_addon_groups g where g.product_id = v_product.id
    loop
      if v_group.chosen < v_group.min_select or v_group.chosen > v_group.max_select then
        v_errors := v_errors || jsonb_build_object('code', 'addon_selection', 'item', v_idx,
          'message', case when v_group.min_select = v_group.max_select
                          then 'Choose ' || v_group.min_select || ' for "' || v_group.name || '" (' || v_product.name || ').'
                          else 'Choose ' || v_group.min_select || '–' || v_group.max_select || ' for "' || v_group.name || '" (' || v_product.name || ').' end);
      end if;
    end loop;

    select coalesce(jsonb_agg(jsonb_build_object('addon_id', pa.id, 'name', pa.name, 'price', pa.price) order by pa.sort_order), '[]'::jsonb),
           coalesce(sum(pa.price), 0)
      into v_addons, v_addons_total
    from public.product_addons pa where pa.id = any (v_addon_ids);

    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id,
      'variant_id', v_variant.id,
      'product_name', v_product.name,
      'variant_name', v_variant.name,
      'unit_price', v_unit,
      'addons', v_addons,
      'addons_unit_total', v_addons_total,
      'quantity', v_qty,
      'line_total', (v_unit + v_addons_total) * v_qty,
      'notes', left(nullif(trim(v_item ->> 'notes'), ''), 300)
    );
    v_subtotal := v_subtotal + (v_unit + v_addons_total) * v_qty;
  end loop;

  if v_subtotal > 0 and v_subtotal < v_store.min_order_amount then
    v_errors := v_errors || jsonb_build_object('code', 'below_minimum', 'minimum', v_store.min_order_amount,
      'message', 'This restaurant has a minimum order amount.');
  end if;

  if nullif(trim(p_promo_code), '') is not null then
    select * into v_promo from public.promo_codes where code = upper(trim(p_promo_code));
    if not found or not v_promo.is_active or v_promo.starts_at > now()
       or (v_promo.ends_at is not null and v_promo.ends_at <= now())
       or (v_promo.store_id is not null and v_promo.store_id <> p_store_id) then
      v_errors := v_errors || jsonb_build_object('code', 'promo_invalid', 'message', 'This promo code is not valid for this order.');
    elsif v_promo.usage_limit is not null and v_promo.times_redeemed >= v_promo.usage_limit then
      v_errors := v_errors || jsonb_build_object('code', 'promo_exhausted', 'message', 'This promo code has been fully redeemed.');
    elsif (select count(*) from public.promo_redemptions r
           where r.promo_code_id = v_promo.id and r.user_id = p_customer_id) >= v_promo.per_user_limit then
      v_errors := v_errors || jsonb_build_object('code', 'promo_used', 'message', 'You have already used this promo code.');
    elsif v_subtotal < v_promo.min_subtotal then
      v_errors := v_errors || jsonb_build_object('code', 'promo_minimum', 'minimum', v_promo.min_subtotal,
        'message', 'Add more items to use this promo code.');
    else
      v_discount := case v_promo.discount_type when 'percent' then public.apply_bps(v_subtotal, v_promo.value) else v_promo.value end;
      if v_promo.max_discount is not null then v_discount := least(v_discount, v_promo.max_discount); end if;
      v_discount := least(v_discount, v_subtotal);
    end if;
  end if;

  if v_area.id is not null and v_distance is not null then
    v_delivery_fee := private.delivery_fee(v_area, v_distance, v_subtotal);
  end if;
  v_tax := public.apply_bps(v_subtotal - v_discount, v_settings.tax_bps);
  select coalesce(o.commission_bps, v_settings.default_commission_bps) into v_commission
  from (select 1) d left join public.store_commission_overrides o on o.store_id = p_store_id;

  return jsonb_build_object(
    'ok', jsonb_array_length(v_errors) = 0,
    'errors', v_errors,
    'currency', v_settings.currency,
    'store_id', p_store_id,
    'store_name', v_store.name,
    'items', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_delivery_fee,
    'service_fee', v_settings.service_fee,
    'tax', v_tax,
    'tax_bps', v_settings.tax_bps,
    'total', v_subtotal - v_discount + v_delivery_fee + v_settings.service_fee + v_tax,
    'distance_meters', v_distance,
    'promo_code_id', v_promo.id,
    'commission_bps', v_commission,
    'estimated_minutes', v_store.prep_time_minutes + coalesce((v_distance * 4) / 1000, 10) + 5
  );
end;
$$;

create function private.require_customer()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in to continue' using errcode = '42501';
  end if;
  if not private.has_role('customer') then
    raise exception 'A customer account is required' using errcode = '42501';
  end if;
end;
$$;

-- Public quote for the checkout screen. The result is informational; place_order recomputes it.
create function public.quote_order(p_store_id uuid, p_address_id uuid, p_items jsonb,
                                   p_promo_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_quote jsonb;
begin
  perform private.require_customer();
  v_quote := private.build_quote(auth.uid(), p_store_id, p_address_id, p_items, p_promo_code);
  -- Internal fields stay server-side.
  return v_quote - 'commission_bps' - 'promo_code_id';
end;
$$;

-- 4-digit proof-of-delivery code from a cryptographically secure source.
create function private.new_delivery_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::int & 2147483647) % 10000)::text, 4, '0');
$$;

-- ---------------------------------------------------------------------------
-- Checkout. Idempotent per (customer, idempotency key): retries return the original order.
-- ---------------------------------------------------------------------------
create function public.place_order(
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_idempotency_key uuid,
  p_promo_code text default null,
  p_delivery_instructions text default null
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
                              'currency', v_existing.currency, 'replayed', true);
  end if;

  -- Basic abuse protection: at most 5 new orders per customer in 10 minutes.
  if (select count(*) from public.orders where customer_id = v_uid and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many orders in a short time. Please wait a few minutes.' using errcode = '54000';
  end if;

  select * into v_settings from public.platform_settings;
  if p_payment_method = 'cash' and not v_settings.cod_enabled then
    raise exception 'Cash on delivery is not available right now' using errcode = '22023';
  end if;
  if p_payment_method = 'online' then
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

  v_quote := private.build_quote(v_uid, p_store_id, p_address_id, p_items, p_promo_code);
  if not (v_quote ->> 'ok')::boolean then
    raise exception '%', v_quote -> 'errors' -> 0 ->> 'message'
      using errcode = 'P0001', detail = (v_quote -> 'errors')::text;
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
    delivery_instructions, distance_meters, contact_name, contact_phone, placed_at
  ) values (
    v_uid, p_store_id, p_idempotency_key, 'placed', p_payment_method, 'pending', v_quote ->> 'currency',
    (v_quote ->> 'subtotal')::bigint, (v_quote ->> 'discount')::bigint, (v_quote ->> 'delivery_fee')::bigint,
    (v_quote ->> 'service_fee')::bigint, (v_quote ->> 'tax')::bigint, (v_quote ->> 'total')::bigint,
    (v_quote ->> 'tax_bps')::integer, (v_quote ->> 'commission_bps')::integer,
    (v_quote ->> 'promo_code_id')::uuid,
    concat_ws(', ', v_address.line1, v_address.line2), v_address.city, v_address.latitude, v_address.longitude,
    coalesce(nullif(trim(p_delivery_instructions), ''), v_address.instructions),
    (v_quote ->> 'distance_meters')::integer, v_profile.full_name, v_profile.phone, now()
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
  values (v_order.id, null, 'placed', 'customer', v_uid);

  insert into public.payments (order_id, provider, amount, currency, status)
  values (v_order.id, 'cash', v_order.total, v_order.currency, 'pending');

  if v_order.promo_code_id is not null then
    insert into public.promo_redemptions (promo_code_id, user_id, order_id, discount_amount)
    values (v_order.promo_code_id, v_uid, v_order.id, v_order.discount_total);
    update public.promo_codes set times_redeemed = times_redeemed + 1 where id = v_order.promo_code_id;
  end if;

  insert into public.order_delivery_codes (order_id, code) values (v_order.id, private.new_delivery_code());

  -- In-app alert for every member of the store (push delivery arrives in Phase 6).
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'order.new', 'New order ' || v_order.order_number,
         'A new order is waiting for your confirmation.', jsonb_build_object('order_id', v_order.id)
  from public.store_members m where m.store_id = p_store_id;

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
                            'status', v_order.status, 'total', v_order.total,
                            'currency', v_order.currency, 'replayed', false);
end;
$$;

revoke execute on function private.build_quote(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke execute on function private.new_delivery_code() from public, anon, authenticated;
revoke execute on function public.quote_order(uuid, uuid, jsonb, text) from public, anon;
revoke execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text) from public, anon;
grant execute on function public.quote_order(uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.place_order(uuid, uuid, jsonb, public.payment_method, uuid, text, text) to authenticated;
grant execute on function public.list_stores(double precision, double precision, text, text, text, integer, integer) to anon, authenticated;
