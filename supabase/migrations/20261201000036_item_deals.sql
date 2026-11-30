-- Oyoo Food: item deals. Besides a deal on the whole menu (store_deals), a restaurant can put a
-- discount on single items ("20% off Chicken Karahi"). The discounted price is what the quote and
-- the order charge; the customer home shows these items in their own row.
alter table public.products
  add column deal_percent_bps integer
    check (deal_percent_bps between 500 and 9000 and deal_percent_bps % 100 = 0),
  add column deal_ends_at timestamptz;

create index products_item_deal_idx on public.products (store_id)
  where deal_percent_bps is not null and not is_archived;

-- True while the item's discount is on (set and not ended).
create function public.item_deal_active(p_percent_bps integer, p_ends_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_percent_bps is not null and (p_ends_at is null or p_ends_at > now());
$$;

-- The price of one item (its own price, or the chosen size's) after its item discount, if any.
create function private.item_deal_price(p_product public.products, p_price bigint)
returns bigint
language sql
stable
set search_path = ''
as $$
  select case when public.item_deal_active(p_product.deal_percent_bps, p_product.deal_ends_at)
              then p_price - public.apply_bps(p_price, p_product.deal_percent_bps)
              else p_price end;
$$;

-- Owners and managers put a discount on one item, change it, or take it off (p_percent_bps null).
create function public.merchant_set_item_deal(p_product_id uuid, p_percent_bps integer,
                                              p_ends_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
begin
  select * into v_product from public.products where id = p_product_id and not is_archived;
  if not found then
    raise exception 'Item not found' using errcode = 'P0002';
  end if;
  if not private.is_store_member(v_product.store_id, array['owner', 'manager']::public.store_member_role[]) then
    raise exception 'Only the owner or a manager can change deals' using errcode = '42501';
  end if;
  perform private.check_rate_limit('item-deal:' || auth.uid()::text, 60, interval '10 minutes');
  if p_percent_bps is not null
     and (p_percent_bps < 500 or p_percent_bps > 9000 or p_percent_bps % 100 <> 0) then
    raise exception 'An item discount must be 5 to 90 percent off, in whole percent' using errcode = '22023';
  end if;
  if p_percent_bps is not null and p_ends_at is not null and p_ends_at <= now() + interval '5 minutes' then
    raise exception 'Choose an end time in the future' using errcode = '22023';
  end if;
  if p_percent_bps is not null
     and exists (select 1 from public.store_deals where store_id = v_product.store_id and blocked_by_admin) then
    raise exception 'Oyoo Food has turned off deals for this restaurant. Please contact support.' using errcode = '42501';
  end if;

  update public.products
     set deal_percent_bps = p_percent_bps,
         deal_ends_at = case when p_percent_bps is null then null else p_ends_at end
   where id = p_product_id;
  perform private.write_audit(case when p_percent_bps is null then 'item_deal.removed' else 'item_deal.saved' end,
    'product', p_product_id::text, jsonb_build_object('percent_bps', p_percent_bps, 'ends_at', p_ends_at));
end;
$$;
revoke execute on function public.merchant_set_item_deal(uuid, integer, timestamptz) from public, anon;
grant execute on function public.merchant_set_item_deal(uuid, integer, timestamptz) to authenticated;

-- The quote charges the discounted item price and keeps the menu price for the receipt
-- (copied from migration 009; changes: v_unit goes through private.item_deal_price and each line
-- carries list_unit_price).
create or replace function private.build_quote(p_customer_id uuid, p_store_id uuid, p_address_id uuid,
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
      v_unit := private.item_deal_price(v_product, v_variant.price);
    elsif exists (select 1 from public.product_variants where product_id = v_product.id and is_available) then
      v_errors := v_errors || jsonb_build_object('code', 'variant_required', 'item', v_idx, 'message', 'Choose an option for ' || v_product.name || '.');
      continue;
    else
      v_unit := private.item_deal_price(v_product, v_product.price);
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
      'list_unit_price', coalesce(v_variant.price, v_product.price),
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
