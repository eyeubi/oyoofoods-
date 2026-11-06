-- Phase 14: in-app chat between the customer and the rider delivering their order.
--
-- Pakistani addresses are often approximate ("near the mosque, green gate"), so riders and customers need a
-- quick way to talk without sharing more than the order already does. The chat belongs to the order:
--   * it can be written to while a rider is assigned and the order is still on its way;
--   * it is readable by the customer, the riders who accepted the order, and administrators (support);
--   * every message notifies the other side (in-app + push, in their language);
--   * messages are removed 30 days after they were sent.

create table public.order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  sender_role text not null check (sender_role in ('customer', 'rider')),
  body text not null check (char_length(body) between 1 and 500),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index order_messages_order_idx on public.order_messages (order_id, created_at);
create index order_messages_created_idx on public.order_messages (created_at);

alter table public.order_messages enable row level security;
revoke all on public.order_messages from anon, authenticated;
grant select on public.order_messages to authenticated;
-- Writes go through send_order_message / mark_order_messages_read only.
create policy order_messages_select on public.order_messages for select to authenticated
  using (
    exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
    or private.is_assigned_rider(order_id)
    or private.is_admin()
  );

-- Who the caller is in this order's chat, and whether it is open for writing.
create function private.order_chat_role(p_order_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.orders o where o.id = p_order_id and o.customer_id = auth.uid()) then 'customer'
    when exists (
      select 1 from public.delivery_assignments d
      where d.order_id = p_order_id and d.rider_id = auth.uid()
        and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
    ) then 'rider'
  end;
$$;

create function private.order_chat_open(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    join public.delivery_assignments d on d.order_id = o.id
    where o.id = p_order_id
      and o.status in ('accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')
      and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
  );
$$;

create function public.send_order_message(p_order_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_body text := btrim(coalesce(p_body, ''));
  v_order public.orders;
  v_rider uuid;
  v_assignment uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Please sign in' using errcode = '42501';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'Messages are 1 to 500 characters' using errcode = '22023';
  end if;
  v_role := private.order_chat_role(p_order_id);
  if v_role is null then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if not private.order_chat_open(p_order_id) then
    raise exception 'Chat is open only while a rider is delivering this order' using errcode = '22023';
  end if;
  perform private.check_rate_limit('order_chat:' || v_uid::text, 30, interval '10 minutes');

  select * into v_order from public.orders where id = p_order_id;
  select d.id, d.rider_id into v_assignment, v_rider from public.delivery_assignments d
  where d.order_id = p_order_id and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
  limit 1;

  insert into public.order_messages (order_id, sender_id, sender_role, body)
  values (p_order_id, v_uid, v_role, v_body)
  returning id into v_id;

  if v_role = 'customer' then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_rider, 'delivery.message', 'Message from the customer · ' || v_order.order_number, left(v_body, 200),
            jsonb_build_object('order_id', p_order_id, 'assignment_id', v_assignment));
  else
    insert into public.notifications (user_id, type, title, body, data)
    values (v_order.customer_id, 'order.message', 'Message from your rider · ' || v_order.order_number,
            left(v_body, 200), jsonb_build_object('order_id', p_order_id));
  end if;
  return v_id;
end;
$$;

-- Marks the other side's messages as read; returns how many changed.
create function public.mark_order_messages_read(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if auth.uid() is null or private.order_chat_role(p_order_id) is null then
    return 0;
  end if;
  update public.order_messages set read_at = now()
  where order_id = p_order_id and read_at is null and sender_id is distinct from auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;

create function private.prune_order_messages()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.order_messages where created_at < now() - interval '30 days';
$$;

revoke execute on function private.order_chat_role(uuid) from public, anon, authenticated;
revoke execute on function private.order_chat_open(uuid) from public, anon, authenticated;
revoke execute on function private.prune_order_messages() from public, anon, authenticated;
revoke execute on function public.send_order_message(uuid, text) from public, anon;
revoke execute on function public.mark_order_messages_read(uuid) from public, anon;
grant execute on function public.send_order_message(uuid, text) to authenticated;
grant execute on function public.mark_order_messages_read(uuid) to authenticated;

-- Live updates for the open chat screen (Realtime applies the select policy above).
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_messages'
     ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end;
$$;

do $jobs$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('oyoo-prune-order-messages', '17 3 * * *', 'select private.prune_order_messages()');
    exception when others then
      raise notice 'cron scheduling skipped: %', sqlerrm;
    end;
  end if;
end;
$jobs$;

-- Chat notification titles in Urdu (same function as migration 023, with the two chat titles added).
create or replace function private.notification_text_ur(p_title text, p_body text, out title text, out body text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  m text[];
  v_main text := p_body;
  v_reason text;
  v_main_ur text;
begin
  -- Titles: fixed texts, then "<label> · <order number>", then templates with a value.
  title := case p_title
    when 'New delivery offer' then 'ڈیلیوری کی نئی پیشکش'
    when 'Delivery reassigned' then 'ڈیلیوری کسی اور کو دے دی گئی'
    when 'Cash deposit recorded' then 'کیش جمع ہونا درج ہو گیا'
    when 'Reply from Oyoo support' then 'Oyoo سپورٹ کا جواب'
    when 'New team member' then 'ٹیم کا نیا رکن'
  end;
  if title is null then
    m := regexp_match(p_title, '^(.+) · (\S+)$');
    if m is not null then
      title := case m[1]
        when 'Order accepted' then 'آرڈر قبول ہو گیا'
        when 'Being prepared' then 'تیار ہو رہا ہے'
        when 'Ready for pickup' then 'پک اپ کے لیے تیار'
        when 'Picked up' then 'رائیڈر نے اٹھا لیا'
        when 'On the way' then 'راستے میں ہے'
        when 'Delivered' then 'پہنچا دیا گیا'
        when 'Order not accepted' then 'آرڈر قبول نہیں ہوا'
        when 'Order cancelled' then 'آرڈر منسوخ'
        when 'Delivery problem' then 'ڈیلیوری میں مسئلہ'
        when 'Delivery cancelled' then 'ڈیلیوری منسوخ'
        when 'Refund issued' then 'رقم واپس کر دی گئی'
        when 'Message from the customer' then 'کسٹمر کا پیغام'
        when 'Message from your rider' then 'رائیڈر کا پیغام'
      end || ' · ' || m[2];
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
  v_main_ur := case v_main
    when 'A new order is waiting for your confirmation.' then 'ایک نیا آرڈر آپ کی تصدیق کا منتظر ہے۔'
    when 'The restaurant has accepted your order.' then 'ریسٹورنٹ نے آپ کا آرڈر قبول کر لیا ہے۔'
    when 'Your food is being prepared.' then 'آپ کا کھانا تیار ہو رہا ہے۔'
    when 'Your order is ready and waiting for a rider.' then 'آپ کا آرڈر تیار ہے اور رائیڈر کا انتظار ہے۔'
    when 'A rider has picked up your order.' then 'رائیڈر نے آپ کا آرڈر اٹھا لیا ہے۔'
    when 'Your order is on its way.' then 'آپ کا آرڈر راستے میں ہے۔'
    when 'Enjoy your meal!' then 'کھانے کا لطف اٹھائیں!'
    when 'The restaurant could not accept your order.' then 'ریسٹورنٹ آپ کا آرڈر قبول نہیں کر سکا۔'
    when 'Your order has been cancelled.' then 'آپ کا آرڈر منسوخ کر دیا گیا ہے۔'
    when 'We could not complete your delivery. Support will contact you.'
      then 'ہم آپ کی ڈیلیوری مکمل نہیں کر سکے۔ سپورٹ ٹیم آپ سے رابطہ کرے گی۔'
    when 'This delivery is no longer needed.' then 'اس ڈیلیوری کی اب ضرورت نہیں۔'
    when 'This delivery was reassigned by Oyoo support.' then 'Oyoo سپورٹ نے یہ ڈیلیوری کسی اور رائیڈر کو دے دی ہے۔'
    when 'Your refund has been processed. It can take a few days to appear on your statement.'
      then 'آپ کی رقم واپس کر دی گئی ہے۔ اکاؤنٹ میں ظاہر ہونے میں چند دن لگ سکتے ہیں۔'
    when 'A customer rated their order.' then 'ایک کسٹمر نے اپنے آرڈر کی ریٹنگ دی ہے۔'
  end;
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

  -- Free text (support replies, review comments) or an unknown template.
  body := p_body;
end;
$$;
