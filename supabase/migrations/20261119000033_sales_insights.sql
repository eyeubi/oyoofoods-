-- Oyoo Foods: sales insights for restaurants (Phase 25).
-- For a period, owners and managers (and admins) see their best-selling dishes, the busiest hours of
-- the day (restaurant-local time), how long the kitchen takes from accepting to ready, their rating
-- and the problems customers reported. Only delivered orders count towards dishes and hours.

create function public.merchant_sales_insights(p_store_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not (private.is_store_member(p_store_id, '{owner,manager}') or private.is_admin()) then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  select timezone into v_tz from public.stores where id = p_store_id;

  return jsonb_build_object(
    -- Up to 5 dishes by quantity sold (options are counted with their dish).
    'top_items', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'quantity', t.quantity, 'revenue', t.revenue)
                       order by t.quantity desc, t.revenue desc, t.name)
      from (
        select oi.product_name as name, sum(oi.quantity)::integer as quantity, sum(oi.line_total)::bigint as revenue
        from public.order_items oi join public.orders o on o.id = oi.order_id
        where o.store_id = p_store_id and o.status = 'delivered'
          and o.placed_at >= p_from and o.placed_at < p_to
        group by oi.product_name
        order by 2 desc, 3 desc, 1
        limit 5
      ) t
    ), '[]'::jsonb),
    -- Delivered orders by hour of the day the order was placed, restaurant-local, busiest hours only.
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h.hour, 'orders', h.orders) order by h.hour)
      from (
        select extract(hour from o.placed_at at time zone v_tz)::integer as hour, count(*)::integer as orders
        from public.orders o
        where o.store_id = p_store_id and o.status = 'delivered'
          and o.placed_at >= p_from and o.placed_at < p_to
        group by 1
      ) h
    ), '[]'::jsonb),
    -- Average minutes from accepting to ready for pickup.
    'avg_ready_minutes', (
      select round(avg(extract(epoch from r.created_at - a.created_at) / 60))::integer
      from public.orders o
      join lateral (select min(h.created_at) as created_at from public.order_status_history h
                    where h.order_id = o.id and h.to_status = 'accepted') a on true
      join lateral (select min(h.created_at) as created_at from public.order_status_history h
                    where h.order_id = o.id and h.to_status = 'ready_for_pickup') r on true
      where o.store_id = p_store_id and o.placed_at >= p_from and o.placed_at < p_to
        and a.created_at is not null and r.created_at > a.created_at
    ),
    'rating', (
      select jsonb_build_object('average', round(avg(v.rating)::numeric, 1), 'count', count(*))
      from public.reviews v
      where v.store_id = p_store_id and not v.is_hidden and v.created_at >= p_from and v.created_at < p_to
    ),
    'issues', coalesce((
      select jsonb_agg(jsonb_build_object('kind', i.kind, 'count', i.n) order by i.n desc, i.kind)
      from (
        select x.kind, count(*)::integer as n
        from public.order_issues x join public.orders o on o.id = x.order_id
        where o.store_id = p_store_id and x.created_at >= p_from and x.created_at < p_to
        group by x.kind
      ) i
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.merchant_sales_insights(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.merchant_sales_insights(uuid, timestamptz, timestamptz) to authenticated;
