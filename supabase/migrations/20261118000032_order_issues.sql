-- Oyoo Foods: "report a problem with this order" (Phase 24).
-- Up to 48 hours after delivery the customer can report one problem per order: missing or wrong items,
-- food quality, a damaged or spilled order, a very late delivery, the rider, or something else. Item
-- problems name the items and how many; the database works out a suggested refund from what was paid
-- for them (admins decide and refund through the existing refund flow). Each report opens a high
-- priority support ticket and tells the restaurant team; the admin's decision is sent to the customer.

create table public.order_issues (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('missing_items', 'wrong_items', 'quality', 'damaged', 'late', 'rider', 'other')),
  -- [{order_item_id, name, quantity, amount}] for the items concerned.
  items jsonb not null default '[]'::jsonb,
  note text check (char_length(note) <= 1000),
  suggested_refund bigint not null default 0 check (suggested_refund >= 0),
  ticket_id uuid references public.support_tickets (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  resolution_note text check (char_length(resolution_note) <= 1000),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index order_issues_open_idx on public.order_issues (created_at) where status = 'open';

alter table public.order_issues enable row level security;
grant select on public.order_issues to authenticated;
create policy order_issues_select on public.order_issues for select to authenticated
  using (
    customer_id = auth.uid()
    or private.is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and private.is_store_member(o.store_id))
  );

-- English label of each kind, used in the ticket subject and the restaurant's notification.
create function private.order_issue_label(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'missing_items' then 'Missing items'
    when 'wrong_items' then 'Wrong items'
    when 'quality' then 'Food quality'
    when 'damaged' then 'Damaged or spilled'
    when 'late' then 'Very late'
    when 'rider' then 'Rider'
    else 'Something else'
  end;
$$;

create function public.report_order_issue(p_order_id uuid, p_kind text, p_items jsonb default '[]'::jsonb,
                                          p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_items jsonb := '[]'::jsonb;
  v_refund bigint := 0;
  v_line record;
  v_note text := nullif(trim(p_note), '');
  v_ticket uuid;
  v_issue public.order_issues;
  v_body text;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.customer_id is distinct from auth.uid() then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'delivered' or v_order.delivered_at is null
     or v_order.delivered_at < now() - interval '48 hours' then
    raise exception 'Problems can be reported up to 48 hours after delivery' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('missing_items', 'wrong_items', 'quality', 'damaged', 'late', 'rider', 'other') then
    raise exception 'Choose what went wrong' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Describe the problem (up to 1000 characters)' using errcode = '22023';
  end if;
  if exists (select 1 from public.order_issues where order_id = p_order_id) then
    raise exception 'A problem has already been reported for this order' using errcode = '23505';
  end if;
  perform private.check_rate_limit('issue:' || auth.uid()::text, 10, interval '1 day');

  -- Items: each must belong to this order, at most the quantity ordered; repeats are added up.
  for v_line in
    select oi.id, oi.product_name, oi.variant_name, oi.quantity as ordered, oi.line_total,
           sum((x ->> 'quantity')::integer) as quantity
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) x
    left join public.order_items oi
      on oi.id = private.try_uuid(x ->> 'order_item_id') and oi.order_id = p_order_id
    group by oi.id, oi.product_name, oi.variant_name, oi.quantity, oi.line_total
    order by oi.product_name, oi.variant_name nulls first
  loop
    if v_line.id is null or v_line.quantity is null or v_line.quantity < 1 or v_line.quantity > v_line.ordered then
      raise exception 'Choose items from this order and how many' using errcode = '22023';
    end if;
    v_items := v_items || jsonb_build_object(
      'order_item_id', v_line.id,
      'name', v_line.product_name || coalesce(' (' || v_line.variant_name || ')', ''),
      'quantity', v_line.quantity,
      'amount', round(v_line.line_total::numeric * v_line.quantity / v_line.ordered)::bigint);
    v_refund := v_refund + round(v_line.line_total::numeric * v_line.quantity / v_line.ordered)::bigint;
  end loop;
  if p_kind in ('missing_items', 'wrong_items') and jsonb_array_length(v_items) = 0 then
    raise exception 'Choose the items that were missing or wrong' using errcode = '22023';
  end if;
  -- Refunds are suggested only for problems with the food itself.
  if p_kind in ('late', 'rider', 'other') then
    v_refund := 0;
  end if;

  v_body := private.order_issue_label(p_kind) || '.'
    || coalesce((select E'\n' || string_agg('- ' || (i ->> 'quantity') || '× ' || (i ->> 'name'), E'\n')
                 from jsonb_array_elements(v_items) i), '')
    || coalesce(E'\n\n' || v_note, '');
  v_ticket := public.create_support_ticket('order_issue',
    'Problem with order ' || v_order.order_number || ': ' || private.order_issue_label(p_kind), v_body, p_order_id);

  insert into public.order_issues (order_id, customer_id, kind, items, note, suggested_refund, ticket_id)
  values (p_order_id, auth.uid(), p_kind, v_items, v_note, v_refund, v_ticket)
  returning * into v_issue;

  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'store.order_issue', 'Problem reported · ' || v_order.order_number,
         'The customer reported: ' || lower(private.order_issue_label(p_kind)) || '.',
         jsonb_build_object('order_id', p_order_id)
  from public.store_members m where m.store_id = v_order.store_id;

  return to_jsonb(v_issue);
end;
$$;

-- Admins close a report; the customer is told the outcome with the admin's note.
create function public.admin_resolve_order_issue(p_issue_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_issue public.order_issues;
  v_number text;
begin
  perform private.require_admin();
  if p_status not in ('resolved', 'rejected') then
    raise exception 'Choose resolved or rejected' using errcode = '22023';
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'A note for the customer is required' using errcode = '22023';
  end if;
  update public.order_issues
     set status = p_status, resolution_note = trim(p_note), resolved_by = auth.uid(), resolved_at = now()
   where id = p_issue_id and status = 'open'
  returning * into v_issue;
  if not found then
    raise exception 'This report is already closed' using errcode = '22023';
  end if;
  select order_number into v_number from public.orders where id = v_issue.order_id;
  insert into public.notifications (user_id, type, title, body, data)
  values (v_issue.customer_id, 'order.issue', 'Your report was reviewed · ' || v_number,
          case when p_status = 'resolved' then 'We have sorted out the problem with your order.'
               else 'We looked into the problem you reported.' end || ' Reason: ' || trim(p_note),
          jsonb_build_object('order_id', v_issue.order_id));
  perform private.write_audit('order_issue.' || p_status, 'order', v_issue.order_id::text,
    jsonb_build_object('issue_id', p_issue_id));
end;
$$;

insert into private.notification_texts_ur (en, ur) values
  ('Problem reported', 'مسئلہ رپورٹ ہوا'),
  ('The customer reported: missing items.', 'کسٹمر نے رپورٹ کیا: آئٹمز کم تھے۔'),
  ('The customer reported: wrong items.', 'کسٹمر نے رپورٹ کیا: غلط آئٹمز ملے۔'),
  ('The customer reported: food quality.', 'کسٹمر نے رپورٹ کیا: کھانے کا معیار۔'),
  ('The customer reported: damaged or spilled.', 'کسٹمر نے رپورٹ کیا: کھانا خراب یا گرا ہوا تھا۔'),
  ('The customer reported: very late.', 'کسٹمر نے رپورٹ کیا: بہت دیر سے پہنچا۔'),
  ('The customer reported: rider.', 'کسٹمر نے رائیڈر کے بارے میں رپورٹ کیا۔'),
  ('The customer reported: something else.', 'کسٹمر نے ایک اور مسئلہ رپورٹ کیا۔'),
  ('Your report was reviewed', 'آپ کی رپورٹ دیکھ لی گئی'),
  ('We have sorted out the problem with your order.', 'ہم نے آپ کے آرڈر کا مسئلہ حل کر دیا ہے۔'),
  ('We looked into the problem you reported.', 'ہم نے آپ کے رپورٹ کیے گئے مسئلے کو دیکھ لیا ہے۔');

revoke execute on function public.report_order_issue(uuid, text, jsonb, text) from public, anon;
revoke execute on function public.admin_resolve_order_issue(uuid, text, text) from public, anon;
grant execute on function public.report_order_issue(uuid, text, jsonb, text) to authenticated;
grant execute on function public.admin_resolve_order_issue(uuid, text, text) to authenticated;
