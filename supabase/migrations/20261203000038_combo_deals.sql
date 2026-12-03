-- Oyoo Food: combo deals replace deals on a whole menu.
--
-- A combo deal is a named bundle of a restaurant's items at one price ("Burger Combo: 1 burger,
-- 1 fries, 1 cold drink for Rs 999"). It is a product of the restaurant marked is_combo, so the
-- cart, checkout, order, restaurant and rider flows treat it like any other item; its contents are
-- listed in product_combo_items. The restaurant's owner or manager, or an Oyoo admin, makes them.
-- Discounts on single items (migration 036) stay. Deals on a whole menu (store_deals) no longer
-- apply to orders and cannot be started again.

-- 1. Deals on a whole menu are off.
update public.store_deals set is_active = false where is_active;

create or replace function private.apply_deal(p_quote jsonb, p_store_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select p_quote;
$$;

create or replace function public.merchant_save_deal(p_store_id uuid, p_percent_bps integer, p_min_subtotal bigint default 0,
                                                     p_max_discount bigint default null, p_ends_at timestamptz default null,
                                                     p_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Deals on the whole menu are no longer offered. Make a combo deal or put a discount on single items.'
    using errcode = '22023';
end;
$$;

-- 2. Combo deals.
alter table public.products add column is_combo boolean not null default false;

create table public.product_combo_items (
  combo_id uuid not null references public.products (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 20),
  sort_order integer not null default 0,
  primary key (combo_id, product_id),
  check (combo_id <> product_id)
);
create index product_combo_items_product_idx on public.product_combo_items (product_id);

-- What is in a combo is visible to whoever can see the combo itself (products RLS).
alter table public.product_combo_items enable row level security;
grant select on public.product_combo_items to anon, authenticated;
create policy product_combo_items_select on public.product_combo_items for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = combo_id));

-- Creates or updates a combo deal. p_combo:
--   { "id": uuid|null, "name": text, "description": text|null, "image_url": text|null,
--     "price": bigint, "is_available": bool, "items": [{ "product_id": uuid, "quantity": int }] }
-- Items must be the restaurant's own plain items (no sizes, no required extras, not combos), and
-- the combo must cost less than its items bought separately.
create function public.save_combo(p_store_id uuid, p_combo jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.try_uuid(p_combo ->> 'id');
  v_name text := nullif(trim(p_combo ->> 'name'), '');
  v_price bigint;
  v_item jsonb;
  v_product public.products;
  v_qty integer;
  v_count integer := 0;
  v_units integer := 0;
  v_list bigint := 0;
  v_seen uuid[] := '{}';
begin
  if not (private.is_store_member(p_store_id, array['owner', 'manager']::public.store_member_role[]) or private.is_admin()) then
    raise exception 'Only the owner or a manager can change deals' using errcode = '42501';
  end if;
  perform private.check_rate_limit('combo:' || auth.uid()::text, 60, interval '10 minutes');
  if v_name is null or char_length(v_name) > 120 then
    raise exception 'Give the deal a name' using errcode = '22023';
  end if;
  begin
    v_price := (p_combo ->> 'price')::bigint;
  exception when others then
    v_price := null;
  end;
  if v_price is null or v_price <= 0 then
    raise exception 'Enter a price for the deal' using errcode = '22023';
  end if;
  if jsonb_typeof(p_combo -> 'items') is distinct from 'array' then
    raise exception 'Choose the items in the deal' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_combo -> 'items') loop
    v_qty := case when jsonb_typeof(v_item -> 'quantity') = 'number' then (v_item ->> 'quantity')::numeric::integer end;
    if v_qty is null or v_qty < 1 or v_qty > 20 then
      raise exception 'Each item in a deal needs a quantity from 1 to 20' using errcode = '22023';
    end if;
    select * into v_product from public.products
     where id = private.try_uuid(v_item ->> 'product_id') and store_id = p_store_id and not is_archived;
    if not found or v_product.is_combo then
      raise exception 'A deal can only contain this restaurant''s own menu items' using errcode = '22023';
    end if;
    if v_product.id = any (v_seen) then
      raise exception 'Each item can be in a deal once; change its quantity instead' using errcode = '22023';
    end if;
    if exists (select 1 from public.product_variants where product_id = v_product.id and is_available)
       or exists (select 1 from public.product_addon_groups where product_id = v_product.id and min_select > 0) then
      raise exception '% has sizes or required extras and cannot be in a deal', v_product.name using errcode = '22023';
    end if;
    v_seen := v_seen || v_product.id;
    v_count := v_count + 1;
    v_units := v_units + v_qty;
    v_list := v_list + v_product.price * v_qty;
  end loop;
  if v_count < 1 or v_units < 2 or v_count > 10 then
    raise exception 'A deal needs at least two items (and at most ten different ones)' using errcode = '22023';
  end if;
  if v_price >= v_list then
    raise exception 'The deal must cost less than its items bought separately' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.products (store_id, name, description, image_url, price, is_available, is_combo, sort_order)
    values (p_store_id, v_name, left(nullif(trim(p_combo ->> 'description'), ''), 1000),
            nullif(p_combo ->> 'image_url', ''), v_price, coalesce((p_combo ->> 'is_available')::boolean, true), true,
            coalesce((select min(sort_order) - 1 from public.products where store_id = p_store_id), 0))
    returning id into v_id;
  else
    update public.products
       set name = v_name, description = left(nullif(trim(p_combo ->> 'description'), ''), 1000),
           image_url = nullif(p_combo ->> 'image_url', ''), price = v_price,
           is_available = coalesce((p_combo ->> 'is_available')::boolean, is_available)
     where id = v_id and store_id = p_store_id and is_combo and not is_archived;
    if not found then
      raise exception 'Deal not found' using errcode = 'P0002';
    end if;
    delete from public.product_combo_items where combo_id = v_id;
  end if;

  insert into public.product_combo_items (combo_id, product_id, quantity, sort_order)
  select v_id, private.try_uuid(x.value ->> 'product_id'), (x.value ->> 'quantity')::numeric::integer, x.ordinality::integer
    from jsonb_array_elements(p_combo -> 'items') with ordinality x;

  perform private.write_audit('combo.saved', 'product', v_id::text,
    jsonb_build_object('store_id', p_store_id, 'price', v_price, 'list_price', v_list));
  return v_id;
end;
$$;
revoke execute on function public.save_combo(uuid, jsonb) from public, anon;
grant execute on function public.save_combo(uuid, jsonb) to authenticated;

-- Takes a combo deal off the menu for good (past orders keep their copy).
create function public.delete_combo(p_combo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid;
begin
  select store_id into v_store from public.products where id = p_combo_id and is_combo and not is_archived;
  if not found then
    raise exception 'Deal not found' using errcode = 'P0002';
  end if;
  if not (private.is_store_member(v_store, array['owner', 'manager']::public.store_member_role[]) or private.is_admin()) then
    raise exception 'Only the owner or a manager can change deals' using errcode = '42501';
  end if;
  update public.products set is_archived = true, is_available = false where id = p_combo_id;
  perform private.write_audit('combo.deleted', 'product', p_combo_id::text, jsonb_build_object('store_id', v_store));
end;
$$;
revoke execute on function public.delete_combo(uuid) from public, anon;
grant execute on function public.delete_combo(uuid) to authenticated;

-- 3. A combo already has its own price: no item discount on top (copied from migration 036; adds
-- the is_combo check).
create or replace function public.merchant_set_item_deal(p_product_id uuid, p_percent_bps integer,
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
  if v_product.is_combo and p_percent_bps is not null then
    raise exception 'A combo deal already has its own price' using errcode = '22023';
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
