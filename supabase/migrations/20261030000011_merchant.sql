-- Oyoo Foods: merchant workflow (Phase 3) — hours, menu editing, media rules, sales summary,
-- customer status notifications and admin document review.

-- ---------------------------------------------------------------------------
-- Media URLs: stores and products may only reference images uploaded to that store's own
-- folder in the public-media bucket (no hot-linking arbitrary external URLs).
-- ---------------------------------------------------------------------------
create function private.is_store_media_url(p_url text, p_store_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_url is null
      or p_url ~ ('^https://[a-z0-9.-]+/storage/v1/object/public/public-media/stores/' || p_store_id::text || '/[A-Za-z0-9._/-]+$');
$$;

create function private.check_store_media()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_store_media_url(new.logo_url, new.id) or not private.is_store_media_url(new.cover_url, new.id) then
    raise exception 'Images must be uploaded through Oyoo Foods' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger stores_check_media before insert or update of logo_url, cover_url on public.stores
  for each row execute function private.check_store_media();

create function private.check_product_media()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_store_media_url(new.image_url, new.store_id) then
    raise exception 'Images must be uploaded through Oyoo Foods' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger products_check_media before insert or update of image_url, store_id on public.products
  for each row execute function private.check_product_media();

-- ---------------------------------------------------------------------------
-- Opening hours: replace a store's weekly schedule atomically.
-- p_hours: [{ "day_of_week": 0-6, "opens_at": "HH:MM", "closes_at": "HH:MM" }]; [] = no schedule.
-- ---------------------------------------------------------------------------
create function public.merchant_set_store_hours(p_store_id uuid, p_hours jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot jsonb;
begin
  if not (private.is_store_member(p_store_id, '{owner,manager}') or private.is_admin()) then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) > 21 then
    raise exception 'Invalid opening hours' using errcode = '22023';
  end if;
  for v_slot in select * from jsonb_array_elements(p_hours) loop
    if coalesce(v_slot ->> 'opens_at', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or coalesce(v_slot ->> 'closes_at', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or coalesce(v_slot ->> 'day_of_week', '') !~ '^[0-6]$' then
      raise exception 'Opening hours must use HH:MM times and days 0–6' using errcode = '22023';
    end if;
  end loop;

  delete from public.store_hours where store_id = p_store_id;
  insert into public.store_hours (store_id, day_of_week, opens_at, closes_at)
  select p_store_id, (s ->> 'day_of_week')::smallint, (s ->> 'opens_at')::time, (s ->> 'closes_at')::time
  from jsonb_array_elements(p_hours) s;
end;
$$;

-- ---------------------------------------------------------------------------
-- Product editor: create or update a product with its variants and add-on groups in one
-- transaction. Rows with an "id" are updated (and must belong to this product); rows without
-- one are created; existing rows missing from the payload are deleted. Order history keeps its
-- own snapshots, so deleting options never changes past orders.
-- ---------------------------------------------------------------------------
create function public.merchant_save_product(p_store_id uuid, p_product jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.try_uuid(p_product ->> 'id');
  v_category uuid := private.try_uuid(p_product ->> 'category_id');
  v_item jsonb;
  v_group jsonb;
  v_addon jsonb;
  v_keep uuid[];
  v_keep_addons uuid[];
  v_row_id uuid;
  v_group_id uuid;
  v_sort integer;
begin
  if not (private.is_store_member(p_store_id, '{owner,manager}') or private.is_admin()) then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  if nullif(trim(p_product ->> 'name'), '') is null then
    raise exception 'Enter a product name' using errcode = '22023';
  end if;
  if coalesce(p_product ->> 'price', '') !~ '^[0-9]{1,12}$' then
    raise exception 'Enter a valid price' using errcode = '22023';
  end if;
  if v_category is not null and not exists (
    select 1 from public.product_categories where id = v_category and store_id = p_store_id) then
    raise exception 'Unknown menu category' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.products (store_id, category_id, name, description, image_url, price, is_available,
                                 stock_quantity, sort_order)
    values (p_store_id, v_category, trim(p_product ->> 'name'), nullif(trim(p_product ->> 'description'), ''),
            nullif(p_product ->> 'image_url', ''), (p_product ->> 'price')::bigint,
            coalesce((p_product ->> 'is_available')::boolean, true),
            nullif(p_product ->> 'stock_quantity', '')::integer,
            coalesce(nullif(p_product ->> 'sort_order', '')::integer,
                     (select coalesce(max(sort_order), 0) + 1 from public.products where store_id = p_store_id)))
    returning id into v_id;
  else
    update public.products
       set category_id = v_category,
           name = trim(p_product ->> 'name'),
           description = nullif(trim(p_product ->> 'description'), ''),
           image_url = nullif(p_product ->> 'image_url', ''),
           price = (p_product ->> 'price')::bigint,
           is_available = coalesce((p_product ->> 'is_available')::boolean, is_available),
           stock_quantity = nullif(p_product ->> 'stock_quantity', '')::integer,
           sort_order = coalesce(nullif(p_product ->> 'sort_order', '')::integer, sort_order)
     where id = v_id and store_id = p_store_id and not is_archived;
    if not found then
      raise exception 'Product not found' using errcode = 'P0002';
    end if;
  end if;

  -- Variants
  if p_product ? 'variants' then
    v_keep := '{}';
    v_sort := 0;
    for v_item in select * from jsonb_array_elements(coalesce(p_product -> 'variants', '[]')) loop
      v_sort := v_sort + 1;
      v_row_id := private.try_uuid(v_item ->> 'id');
      if coalesce(v_item ->> 'price', '') !~ '^[0-9]{1,12}$' or nullif(trim(v_item ->> 'name'), '') is null then
        raise exception 'Each option needs a name and a valid price' using errcode = '22023';
      end if;
      if v_row_id is null then
        insert into public.product_variants (product_id, name, price, is_available, sort_order)
        values (v_id, trim(v_item ->> 'name'), (v_item ->> 'price')::bigint,
                coalesce((v_item ->> 'is_available')::boolean, true), v_sort)
        returning id into v_row_id;
      else
        update public.product_variants
           set name = trim(v_item ->> 'name'), price = (v_item ->> 'price')::bigint,
               is_available = coalesce((v_item ->> 'is_available')::boolean, true), sort_order = v_sort
         where id = v_row_id and product_id = v_id;
        if not found then
          raise exception 'Option does not belong to this product' using errcode = '22023';
        end if;
      end if;
      v_keep := v_keep || v_row_id;
    end loop;
    delete from public.product_variants where product_id = v_id and not (id = any (v_keep));
  end if;

  -- Add-on groups and add-ons
  if p_product ? 'addon_groups' then
    v_keep := '{}';
    v_sort := 0;
    for v_group in select * from jsonb_array_elements(coalesce(p_product -> 'addon_groups', '[]')) loop
      v_sort := v_sort + 1;
      v_group_id := private.try_uuid(v_group ->> 'id');
      if nullif(trim(v_group ->> 'name'), '') is null
         or coalesce(v_group ->> 'min_select', '') !~ '^[0-9]{1,2}$'
         or coalesce(v_group ->> 'max_select', '') !~ '^[0-9]{1,2}$'
         or (v_group ->> 'max_select')::integer < 1
         or (v_group ->> 'min_select')::integer > (v_group ->> 'max_select')::integer then
        raise exception 'Each extras group needs a name and valid min/max choices' using errcode = '22023';
      end if;
      if v_group_id is null then
        insert into public.product_addon_groups (product_id, name, min_select, max_select, sort_order)
        values (v_id, trim(v_group ->> 'name'), (v_group ->> 'min_select')::integer, (v_group ->> 'max_select')::integer, v_sort)
        returning id into v_group_id;
      else
        update public.product_addon_groups
           set name = trim(v_group ->> 'name'), min_select = (v_group ->> 'min_select')::integer,
               max_select = (v_group ->> 'max_select')::integer, sort_order = v_sort
         where id = v_group_id and product_id = v_id;
        if not found then
          raise exception 'Extras group does not belong to this product' using errcode = '22023';
        end if;
      end if;
      v_keep := v_keep || v_group_id;

      v_keep_addons := '{}';
      for v_addon in select * from jsonb_array_elements(coalesce(v_group -> 'addons', '[]')) loop
        v_row_id := private.try_uuid(v_addon ->> 'id');
        if nullif(trim(v_addon ->> 'name'), '') is null or coalesce(v_addon ->> 'price', '0') !~ '^[0-9]{1,12}$' then
          raise exception 'Each extra needs a name and a valid price' using errcode = '22023';
        end if;
        if v_row_id is null then
          insert into public.product_addons (group_id, name, price, is_available, sort_order)
          values (v_group_id, trim(v_addon ->> 'name'), coalesce((v_addon ->> 'price')::bigint, 0),
                  coalesce((v_addon ->> 'is_available')::boolean, true), cardinality(v_keep_addons) + 1)
          returning id into v_row_id;
        else
          update public.product_addons
             set name = trim(v_addon ->> 'name'), price = coalesce((v_addon ->> 'price')::bigint, 0),
                 is_available = coalesce((v_addon ->> 'is_available')::boolean, true),
                 sort_order = cardinality(v_keep_addons) + 1
           where id = v_row_id and group_id = v_group_id;
          if not found then
            raise exception 'Extra does not belong to this group' using errcode = '22023';
          end if;
        end if;
        v_keep_addons := v_keep_addons || v_row_id;
      end loop;
      delete from public.product_addons where group_id = v_group_id and not (id = any (v_keep_addons));
    end loop;
    delete from public.product_addon_groups where product_id = v_id and not (id = any (v_keep));
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sales summary for a period. Sales = delivered orders. Commission uses the rate snapshotted on
-- each order. "Pending settlement" is the merchant ledger balance not yet covered by paid payouts.
-- ---------------------------------------------------------------------------
create function public.merchant_sales_summary(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not (private.is_store_member(p_store_id, '{owner,manager}') or private.is_admin()) then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'currency', (select currency from public.platform_settings),
    'orders_total', count(*),
    'orders_delivered', count(*) filter (where o.status = 'delivered'),
    'orders_cancelled', count(*) filter (where o.status in ('cancelled', 'rejected', 'delivery_failed', 'payment_failed')),
    'orders_in_progress', count(*) filter (where o.status in ('placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')),
    'gross_sales', coalesce(sum(o.subtotal - o.discount_total) filter (where o.status = 'delivered'), 0),
    'commission', coalesce(sum(public.apply_bps(o.subtotal - o.discount_total, o.commission_bps)) filter (where o.status = 'delivered'), 0),
    'net_earnings', coalesce(sum((o.subtotal - o.discount_total) - public.apply_bps(o.subtotal - o.discount_total, o.commission_bps))
                             filter (where o.status = 'delivered'), 0),
    'refunds', coalesce((select sum(r.amount) from public.refunds r join public.orders ro on ro.id = r.order_id
                         where ro.store_id = p_store_id and r.status = 'succeeded'
                           and r.created_at >= p_from and r.created_at < p_to), 0),
    'pending_settlement', coalesce((select sum(l.amount) from public.financial_ledger_entries l
                                    where l.account_type = 'merchant' and l.account_id = p_store_id), 0)
                          - coalesce((select sum(p.net_amount) from public.merchant_payouts p
                                      where p.store_id = p_store_id and p.status = 'paid'), 0)
  ) into v_result
  from public.orders o
  where o.store_id = p_store_id and o.created_at >= p_from and o.created_at < p_to;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- In-app notification to the customer on each status change after placement.
-- ---------------------------------------------------------------------------
create function private.notify_customer_of_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_title text;
  v_body text;
begin
  if new.from_status is null then
    return new; -- initial placement; the customer just did that themselves
  end if;
  select * into v_order from public.orders where id = new.order_id;
  select t, b into v_title, v_body from (values
    ('accepted', 'Order accepted', 'The restaurant has accepted your order.'),
    ('preparing', 'Being prepared', 'Your food is being prepared.'),
    ('ready_for_pickup', 'Ready for pickup', 'Your order is ready and waiting for a rider.'),
    ('picked_up', 'Picked up', 'A rider has picked up your order.'),
    ('on_the_way', 'On the way', 'Your order is on its way.'),
    ('delivered', 'Delivered', 'Enjoy your meal!'),
    ('rejected', 'Order not accepted', 'The restaurant could not accept your order.'),
    ('cancelled', 'Order cancelled', 'Your order has been cancelled.'),
    ('delivery_failed', 'Delivery problem', 'We could not complete your delivery. Support will contact you.')
  ) as m(s, t, b) where m.s = new.to_status::text;
  if v_title is not null and new.actor <> 'customer' then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_order.customer_id, 'order.status', v_title || ' · ' || v_order.order_number,
            v_body || coalesce(' Reason: ' || new.reason, ''),
            jsonb_build_object('order_id', v_order.id, 'status', new.to_status));
  end if;
  return new;
end;
$$;
create trigger order_status_history_notify after insert on public.order_status_history
  for each row execute function private.notify_customer_of_status();

-- ---------------------------------------------------------------------------
-- Admin: review a KYC document.
-- ---------------------------------------------------------------------------
create function public.admin_review_document(p_document_id uuid, p_status public.approval_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_status not in ('approved', 'rejected') then
    raise exception 'Documents can only be approved or rejected' using errcode = '22023';
  end if;
  update public.verification_documents
     set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_document_id;
  if not found then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  perform private.write_audit('document.reviewed', 'verification_document', p_document_id::text,
    jsonb_build_object('status', p_status, 'note', p_note));
end;
$$;

revoke execute on function public.merchant_set_store_hours(uuid, jsonb) from public, anon;
revoke execute on function public.merchant_save_product(uuid, jsonb) from public, anon;
revoke execute on function public.merchant_sales_summary(uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.admin_review_document(uuid, public.approval_status, text) from public, anon;
grant execute on function public.merchant_set_store_hours(uuid, jsonb) to authenticated;
grant execute on function public.merchant_save_product(uuid, jsonb) to authenticated;
grant execute on function public.merchant_sales_summary(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_review_document(uuid, public.approval_status, text) to authenticated;
