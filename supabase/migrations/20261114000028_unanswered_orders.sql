-- Oyoo Foods: orders nobody answers (Phase 19).
-- A restaurant that does not answer a new order is reminded after 3 minutes; after
-- platform_settings.merchant_accept_minutes (default 10) the order is cancelled by the system, so the
-- customer is not left waiting (stock and promo use are released and paid orders refunded by the
-- existing triggers). Scheduled orders count from when the kitchen should start (as the scheduled
-- reminder does). Admins get a "needs attention" list: orders waiting for the restaurant, ready
-- orders without a rider, and late orders.

alter table public.platform_settings add column merchant_accept_minutes integer not null default 10
  check (merchant_accept_minutes between 3 and 60);
alter table public.orders add column accept_reminded_at timestamptz;

-- When the restaurant's time to answer starts: when the order was placed, or for a scheduled order
-- when the kitchen should start (prep time + 15 minutes before the scheduled time), whichever is later.
create function private.answer_clock_start(p_order public.orders, p_prep_minutes integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when p_order.scheduled_for is null then p_order.placed_at
    else greatest(p_order.placed_at, p_order.scheduled_for - make_interval(mins => p_prep_minutes + 15))
  end;
$$;

-- Every minute: remind restaurants about unanswered orders, then cancel the ones left too long.
create function private.handle_unanswered_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := (select merchant_accept_minutes from public.platform_settings);
  r record;
  n integer := 0;
begin
  for r in
    select o.id, o.order_number, o.store_id, o.accept_reminded_at,
           private.answer_clock_start(o, s.prep_time_minutes) as started
    from public.orders o join public.stores s on s.id = o.store_id
    where o.status = 'placed' and o.placed_at is not null
    for update of o skip locked
  loop
    continue when r.started > now() - interval '3 minutes';
    if r.started <= now() - make_interval(mins => v_limit) then
      perform private.apply_order_transition(r.id, 'cancelled', 'system',
                                             'The restaurant did not respond in time.');
      insert into public.notifications (user_id, type, title, body, data)
      select m.user_id, 'store.order_missed', 'Order missed · ' || r.order_number,
             'It was cancelled because nobody accepted it in ' || v_limit || ' minutes.',
             jsonb_build_object('order_id', r.id)
      from public.store_members m where m.store_id = r.store_id;
      n := n + 1;
    elsif r.accept_reminded_at is null then
      insert into public.notifications (user_id, type, title, body, data)
      select m.user_id, 'store.order_waiting', 'Order waiting · ' || r.order_number,
             'A customer is waiting. Accept or reject the order now.',
             jsonb_build_object('order_id', r.id)
      from public.store_members m where m.store_id = r.store_id;
      update public.orders set accept_reminded_at = now() where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Orders an admin should look at now, oldest problem first.
create function public.admin_attention_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return coalesce((
    select jsonb_agg(x order by x.since)
    from (
      -- Waiting for the restaurant to answer.
      select o.id, o.order_number, o.status, s.name as store_name, 'waiting_restaurant' as kind,
             private.answer_clock_start(o, s.prep_time_minutes) as since
      from public.orders o join public.stores s on s.id = o.store_id
      where o.status = 'placed' and o.placed_at is not null
        and private.answer_clock_start(o, s.prep_time_minutes) <= now() - interval '3 minutes'
      union all
      -- Accepted for 10 minutes (or due to leave soon, if scheduled) with no rider on it.
      select o.id, o.order_number, o.status, s.name, 'no_rider',
             coalesce((select max(h.created_at) from public.order_status_history h
                       where h.order_id = o.id and h.to_status = 'accepted'), o.placed_at)
      from public.orders o join public.stores s on s.id = o.store_id
      where o.status in ('accepted', 'preparing', 'ready_for_pickup')
        and (o.scheduled_for is null or o.scheduled_for <= now() + interval '30 minutes')
        and not exists (select 1 from public.delivery_assignments d where d.order_id = o.id
                        and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'))
        and coalesce((select max(h.created_at) from public.order_status_history h
                      where h.order_id = o.id and h.to_status = 'accepted'), o.placed_at)
            <= now() - interval '10 minutes'
      union all
      -- More than 10 minutes past the delivery estimate.
      select o.id, o.order_number, o.status, s.name, 'late', o.estimated_delivery_at
      from public.orders o join public.stores s on s.id = o.store_id
      where o.status in ('accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')
        and o.estimated_delivery_at <= now() - interval '10 minutes'
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Urdu: the new notification texts, and fixed reasons translated (copied from migration 025).
create or replace function private.notification_text_ur(p_title text, p_body text, out title text, out body text)
language plpgsql
stable
set search_path = ''
as $$
declare
  m text[];
  v_main text := p_body;
  v_reason text;
  v_main_ur text;
begin
  -- Titles: a known text, then "<label> · <order number>", then templates with a value.
  select t.ur into title from private.notification_texts_ur t where t.en = p_title;
  if title is null then
    m := regexp_match(p_title, '^(.+) · (\S+)$');
    if m is not null then
      select t.ur || ' · ' || m[2] into title from private.notification_texts_ur t where t.en = m[1];
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^New order (\S+)$');
    if m is not null then
      title := 'نیا آرڈر ' || m[1];
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^Start scheduled order (\S+)$');
    if m is not null then
      title := 'شیڈول آرڈر ' || m[1] || ' کی تیاری شروع کریں';
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^New ([1-5])★ review$');
    if m is not null then
      title := 'نیا ' || m[1] || '★ ریویو';
    end if;
  end if;
  title := coalesce(title, p_title);

  -- Bodies: an optional " Reason: …" suffix is kept as written after an Urdu label.
  m := regexp_match(p_body, '^(.*?) Reason: (.*)$');
  if m is not null then
    v_main := m[1];
    v_reason := m[2];
  end if;
  select t.ur into v_main_ur from private.notification_texts_ur t where t.en = v_main;
  if v_main_ur is not null then
    -- Fixed reasons written by the system are translated too; reasons typed by people stay as written.
    body := v_main_ur || coalesce(' وجہ: ' || coalesce((select t.ur from private.notification_texts_ur t
                                                       where t.en = v_reason), v_reason), '');
    return;
  end if;

  -- Templates with values; these never carry a reason suffix, so match the whole body.
  m := regexp_match(p_body, '^Pickup at (.+)\. Respond within (\d+) seconds\.$');
  if m is not null then
    body := m[1] || ' سے پک اپ۔ ' || m[2] || ' سیکنڈ میں جواب دیں۔';
    return;
  end if;
  m := regexp_match(p_body, '^Due at (\d\d:\d\d)\. Time to start preparing\.$');
  if m is not null then
    body := 'ڈیلیوری کا وقت ' || m[1] || ' ہے۔ تیاری شروع کر دیں۔';
    return;
  end if;
  m := regexp_match(p_body, '^It was cancelled because nobody accepted it in (\d+) minutes\.$');
  if m is not null then
    body := 'یہ منسوخ ہو گیا کیونکہ ' || m[1] || ' منٹ میں کسی نے اسے قبول نہیں کیا۔';
    return;
  end if;
  m := regexp_match(p_body, '^It was due to be ready at (\d\d:\d\d)\.$');
  if m is not null then
    body := 'اسے ' || m[1] || ' تک تیار ہونا تھا۔';
    return;
  end if;
  m := regexp_match(p_body, '^Oyoo Foods recorded a cash deposit from you\. Reference: (.*)$');
  if m is not null then
    body := 'Oyoo Foods نے آپ کا جمع کروایا ہوا کیش درج کر لیا ہے۔ حوالہ: ' || m[1];
    return;
  end if;
  m := regexp_match(p_body, '^(.+) joined as (owner|manager|staff)\.$');
  if m is not null then
    body := m[1] || ' بطور '
      || case m[2] when 'owner' then 'مالک' when 'manager' then 'مینیجر' else 'اسٹاف' end
      || ' ٹیم میں شامل ہو گئے ہیں۔';
    return;
  end if;

  -- Free text (support replies, review comments, chat) or an unknown template.
  body := p_body;
end;
$$;

insert into private.notification_texts_ur (en, ur) values
  ('Order waiting', 'آرڈر انتظار میں ہے'),
  ('A customer is waiting. Accept or reject the order now.',
   'کسٹمر انتظار کر رہا ہے۔ ابھی آرڈر قبول یا مسترد کریں۔'),
  ('Order missed', 'آرڈر رہ گیا'),
  ('The restaurant did not respond in time.', 'ریسٹورنٹ نے وقت پر جواب نہیں دیا۔');

revoke execute on function private.handle_unanswered_orders() from public, anon, authenticated;
revoke execute on function public.admin_attention_orders() from public, anon;
grant execute on function public.admin_attention_orders() to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('oyoo-unanswered-orders', '* * * * *', 'select private.handle_unanswered_orders()');
  end if;
end;
$$;
