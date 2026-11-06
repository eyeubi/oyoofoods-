-- Phase 15: delivery time estimate and late-order alerts.
--
-- orders.estimated_delivery_at is the single estimate the customer app, alerts and admin use:
--   * placed:     now + store prep time + travel + 5 min (the same formula as quote_order), or the scheduled time;
--   * accepted:   restaurant's ready time + travel + 5 min (never before a scheduled time);
--   * picked up:  now + travel.
-- Travel is 4 minutes per km of store-to-customer distance (mirrors travelMinutes in @oyoo/domain).
-- A pg_cron job (every minute) sends one "running late" alert to the restaurant when an order is 10 minutes past
-- its ready time, and one apology to the customer when it is 10 minutes past the delivery estimate.
--
-- The Urdu notification texts move from the function body to a table, so later phases only add rows.

alter table public.orders
  add column estimated_delivery_at timestamptz,
  add column kitchen_late_notified_at timestamptz,
  add column customer_late_notified_at timestamptz;

create index orders_late_watch_idx on public.orders (estimated_delivery_at)
  where status in ('placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way');

create function private.travel_minutes(p_distance_meters integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce((p_distance_meters * 4) / 1000, 10);
$$;

create function private.set_delivery_estimate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_travel interval := make_interval(mins => private.travel_minutes(new.distance_meters));
  v_prep integer;
begin
  if tg_op = 'INSERT' then
    select s.prep_time_minutes into v_prep from public.stores s where s.id = new.store_id;
    new.estimated_delivery_at := greatest(
      now() + make_interval(mins => coalesce(v_prep, 20) + 5) + v_travel,
      coalesce(new.scheduled_for, '-infinity'::timestamptz));
    return new;
  end if;
  if new.status in ('picked_up', 'on_the_way') and old.status not in ('picked_up', 'on_the_way') then
    new.estimated_delivery_at := now() + v_travel;
  elsif new.estimated_ready_at is distinct from old.estimated_ready_at and new.estimated_ready_at is not null
        and new.status not in ('picked_up', 'on_the_way') then
    new.estimated_delivery_at := greatest(new.estimated_ready_at + v_travel + interval '5 minutes',
                                          coalesce(new.scheduled_for, '-infinity'::timestamptz));
  end if;
  return new;
end;
$$;

create trigger orders_delivery_estimate before insert or update of status, estimated_ready_at on public.orders
  for each row execute function private.set_delivery_estimate();

-- Existing open orders get an estimate from what is known now.
update public.orders o
set estimated_delivery_at = greatest(
  coalesce(o.estimated_ready_at, o.placed_at + make_interval(mins => s.prep_time_minutes), now())
    + make_interval(mins => private.travel_minutes(o.distance_meters)) + interval '5 minutes',
  coalesce(o.scheduled_for, '-infinity'::timestamptz))
from public.stores s
where s.id = o.store_id and o.estimated_delivery_at is null;

-- One alert per order and side; returns how many were sent.
create function private.notify_late_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  -- Kitchen: 10 minutes past the ready time (for scheduled orders, the time it has to leave to arrive on time).
  for r in
    select o.id, o.order_number, o.store_id, s.timezone,
           greatest(o.estimated_ready_at,
                    coalesce(o.scheduled_for - make_interval(mins => private.travel_minutes(o.distance_meters) + 5),
                             '-infinity'::timestamptz)) as ready_at
    from public.orders o join public.stores s on s.id = o.store_id
    where o.status in ('accepted', 'preparing') and o.estimated_ready_at is not null
      and o.kitchen_late_notified_at is null
    for update of o skip locked
  loop
    continue when r.ready_at > now() - interval '10 minutes';
    insert into public.notifications (user_id, type, title, body, data)
    select m.user_id, 'store.order_late', 'Order running late · ' || r.order_number,
           'It was due to be ready at ' || to_char(r.ready_at at time zone r.timezone, 'HH24:MI') || '.',
           jsonb_build_object('order_id', r.id)
    from public.store_members m where m.store_id = r.store_id;
    update public.orders set kitchen_late_notified_at = now() where id = r.id;
    n := n + 1;
  end loop;

  -- Customer: 10 minutes past the delivery estimate.
  for r in
    select o.id, o.order_number, o.customer_id
    from public.orders o
    where o.status in ('placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')
      and o.estimated_delivery_at < now() - interval '10 minutes'
      and o.customer_late_notified_at is null
    for update of o skip locked
  loop
    insert into public.notifications (user_id, type, title, body, data)
    values (r.customer_id, 'order.late', 'Running late · ' || r.order_number,
            'Sorry, your order is taking longer than expected. We are keeping an eye on it.',
            jsonb_build_object('order_id', r.id));
    update public.orders set customer_late_notified_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function private.travel_minutes(integer) from public, anon, authenticated;
revoke execute on function private.set_delivery_estimate() from public, anon, authenticated;
revoke execute on function private.notify_late_orders() from public, anon, authenticated;

do $jobs$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('oyoo-late-orders', '* * * * *', 'select private.notify_late_orders()');
    exception when others then
      raise notice 'cron scheduling skipped: %', sqlerrm;
    end;
  end if;
end;
$jobs$;

-- ---------------------------------------------------------------------------
-- Urdu notification texts: exact English text (a whole title, the label before " · <order number>", or a whole
-- body without its " Reason: …" suffix) → Urdu. Templates with values stay in the function below.
-- ---------------------------------------------------------------------------
create table private.notification_texts_ur (
  en text primary key,
  ur text not null
);
revoke all on private.notification_texts_ur from public, anon, authenticated;

insert into private.notification_texts_ur (en, ur) values
  ('New delivery offer', 'ڈیلیوری کی نئی پیشکش'),
  ('Delivery reassigned', 'ڈیلیوری کسی اور کو دے دی گئی'),
  ('Cash deposit recorded', 'کیش جمع ہونا درج ہو گیا'),
  ('Reply from Oyoo support', 'Oyoo سپورٹ کا جواب'),
  ('New team member', 'ٹیم کا نیا رکن'),
  ('Order accepted', 'آرڈر قبول ہو گیا'),
  ('Being prepared', 'تیار ہو رہا ہے'),
  ('Ready for pickup', 'پک اپ کے لیے تیار'),
  ('Picked up', 'رائیڈر نے اٹھا لیا'),
  ('On the way', 'راستے میں ہے'),
  ('Delivered', 'پہنچا دیا گیا'),
  ('Order not accepted', 'آرڈر قبول نہیں ہوا'),
  ('Order cancelled', 'آرڈر منسوخ'),
  ('Delivery problem', 'ڈیلیوری میں مسئلہ'),
  ('Delivery cancelled', 'ڈیلیوری منسوخ'),
  ('Refund issued', 'رقم واپس کر دی گئی'),
  ('Message from the customer', 'کسٹمر کا پیغام'),
  ('Message from your rider', 'رائیڈر کا پیغام'),
  ('A new order is waiting for your confirmation.', 'ایک نیا آرڈر آپ کی تصدیق کا منتظر ہے۔'),
  ('The restaurant has accepted your order.', 'ریسٹورنٹ نے آپ کا آرڈر قبول کر لیا ہے۔'),
  ('Your food is being prepared.', 'آپ کا کھانا تیار ہو رہا ہے۔'),
  ('Your order is ready and waiting for a rider.', 'آپ کا آرڈر تیار ہے اور رائیڈر کا انتظار ہے۔'),
  ('A rider has picked up your order.', 'رائیڈر نے آپ کا آرڈر اٹھا لیا ہے۔'),
  ('Your order is on its way.', 'آپ کا آرڈر راستے میں ہے۔'),
  ('Enjoy your meal!', 'کھانے کا لطف اٹھائیں!'),
  ('The restaurant could not accept your order.', 'ریسٹورنٹ آپ کا آرڈر قبول نہیں کر سکا۔'),
  ('Your order has been cancelled.', 'آپ کا آرڈر منسوخ کر دیا گیا ہے۔'),
  ('We could not complete your delivery. Support will contact you.', 'ہم آپ کی ڈیلیوری مکمل نہیں کر سکے۔ سپورٹ ٹیم آپ سے رابطہ کرے گی۔'),
  ('This delivery is no longer needed.', 'اس ڈیلیوری کی اب ضرورت نہیں۔'),
  ('This delivery was reassigned by Oyoo support.', 'Oyoo سپورٹ نے یہ ڈیلیوری کسی اور رائیڈر کو دے دی ہے۔'),
  ('Your refund has been processed. It can take a few days to appear on your statement.', 'آپ کی رقم واپس کر دی گئی ہے۔ اکاؤنٹ میں ظاہر ہونے میں چند دن لگ سکتے ہیں۔'),
  ('A customer rated their order.', 'ایک کسٹمر نے اپنے آرڈر کی ریٹنگ دی ہے۔'),
  ('Order running late', 'آرڈر میں تاخیر'),
  ('Running late', 'آرڈر میں تاخیر'),
  ('Sorry, your order is taking longer than expected. We are keeping an eye on it.',
   'معذرت، آپ کے آرڈر میں توقع سے زیادہ وقت لگ رہا ہے۔ ہم اس پر نظر رکھے ہوئے ہیں۔');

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
    body := v_main_ur || coalesce(' وجہ: ' || v_reason, '');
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
