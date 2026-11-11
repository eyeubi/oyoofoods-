-- Oyoo Foods: "sold out for today" (Phase 20).
-- Any member of a restaurant's team (staff included) can mark a dish sold out or back on sale. A dish
-- sold out "for today" comes back by itself when the restaurant next opens (its first opening time on a
-- later day, or 06:00 local time when it has no opening hours); "until I switch it on" stays off.
-- Everything else about a product is still edited only by owners and managers.

alter table public.products add column available_again_at timestamptz;

-- The restaurant's first opening time on a day after p_after (store-local), as a timestamp.
create function private.next_opening(p_store_id uuid, p_after timestamptz)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_day date;
  v_open time;
begin
  select timezone into v_tz from public.stores where id = p_store_id;
  v_day := (p_after at time zone v_tz)::date;
  if exists (select 1 from public.store_hours where store_id = p_store_id) then
    for d in 1..7 loop
      select min(h.opens_at) into v_open from public.store_hours h
      where h.store_id = p_store_id and h.day_of_week = extract(dow from v_day + d)::integer;
      if v_open is not null then
        return ((v_day + d) + v_open) at time zone v_tz;
      end if;
    end loop;
  end if;
  return ((v_day + 1) + time '06:00') at time zone v_tz;
end;
$$;

-- Putting a dish back on sale, by any path, clears its automatic return time.
create function private.clear_available_again()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_available then
    new.available_again_at := null;
  end if;
  return new;
end;
$$;
create trigger products_clear_available_again before update of is_available on public.products
  for each row execute function private.clear_available_again();

create function public.merchant_set_product_availability(p_product_id uuid, p_available boolean,
                                                          p_back_next_opening boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
begin
  select * into v_product from public.products where id = p_product_id and not is_archived;
  if not found or not private.is_store_member(v_product.store_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.check_rate_limit('availability:' || auth.uid()::text, 200, interval '10 minutes');
  update public.products
     set is_available = p_available,
         available_again_at = case when not p_available and p_back_next_opening
                                   then private.next_opening(v_product.store_id, now()) end
   where id = p_product_id
  returning * into v_product;
  return jsonb_build_object('is_available', v_product.is_available,
                            'available_again_at', v_product.available_again_at);
end;
$$;

-- Every 5 minutes: dishes whose return time has come go back on sale.
create function private.restock_sold_out_products()
returns integer
language sql
security definer
set search_path = ''
as $$
  with back as (
    update public.products set is_available = true
    where not is_available and available_again_at <= now()
    returning 1
  )
  select count(*)::integer from back;
$$;

revoke execute on function private.next_opening(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function private.restock_sold_out_products() from public, anon, authenticated;
revoke execute on function public.merchant_set_product_availability(uuid, boolean, boolean) from public, anon;
grant execute on function public.merchant_set_product_availability(uuid, boolean, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('oyoo-restock-products', '*/5 * * * *', 'select private.restock_sold_out_products()');
  end if;
end;
$$;
