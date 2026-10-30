-- Oyoo Foods: admin operations — dashboard metrics, rider cash deposits, merchant and rider payouts,
-- support replies. Plain configuration (settings, service areas, promos, categories, reviews,
-- tickets) is edited directly through admin RLS policies and audited by triggers.

-- Cash handed over by riders is held by the platform until banked.
alter table public.financial_ledger_entries drop constraint financial_ledger_entries_account_type_check;
alter table public.financial_ledger_entries add constraint financial_ledger_entries_account_type_check
  check (account_type in ('platform', 'merchant', 'rider', 'customer', 'cash_clearing', 'payment_clearing', 'platform_cash'));

-- A payout covers a period once: no overlapping live payouts for the same payee.
create index merchant_payouts_store_period_idx on public.merchant_payouts (store_id, period_start, period_end);
create index rider_payouts_rider_period_idx on public.rider_payouts (rider_id, period_start, period_end);

-- ---------------------------------------------------------------------------
-- Dashboard metrics for a period. Money figures count delivered orders created in the period.
-- ---------------------------------------------------------------------------
create function public.admin_dashboard_metrics(p_from timestamptz, p_to timestamptz, p_tz text default 'UTC')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_admin();
  if p_to <= p_from or p_to - p_from > interval '366 days' then
    raise exception 'Choose a period of up to one year' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then
    p_tz := 'UTC';
  end if;

  with period as (
    select o.* from public.orders o where o.created_at >= p_from and o.created_at < p_to
  ), delivered as (
    select * from period where status = 'delivered'
  )
  select jsonb_build_object(
    'currency', (select currency from public.platform_settings),
    'orders', (select count(*) from period),
    'delivered', (select count(*) from delivered),
    'cancelled', (select count(*) from period where status in ('cancelled', 'rejected', 'delivery_failed', 'payment_failed')),
    'gov', (select coalesce(sum(total), 0) from delivered),
    'item_sales', (select coalesce(sum(subtotal - discount_total), 0) from delivered),
    'discounts', (select coalesce(sum(discount_total), 0) from delivered),
    'delivery_fees', (select coalesce(sum(delivery_fee), 0) from delivered),
    'service_fees', (select coalesce(sum(service_fee), 0) from delivered),
    'tax', (select coalesce(sum(tax_total), 0) from delivered),
    'commission', (select coalesce(sum(c.commission_amount), 0) from public.commission_records c
                   join delivered d on d.id = c.order_id),
    'rider_pay', (select coalesce(sum(l.amount), 0) from public.financial_ledger_entries l
                  join delivered d on d.id = l.order_id where l.account_type = 'rider'),
    'platform_net', (select coalesce(sum(l.amount), 0) from public.financial_ledger_entries l
                     join delivered d on d.id = l.order_id where l.account_type = 'platform'),
    'refunds', (select coalesce(sum(r.amount), 0) from public.refunds r
                where r.status = 'succeeded' and r.created_at >= p_from and r.created_at < p_to),
    'new_customers', (select count(*) from public.user_roles ur
                      where ur.role = 'customer' and ur.created_at >= p_from and ur.created_at < p_to),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'orders', orders, 'delivered', delivered, 'gov', gov) order by day)
      from (
        select (p.created_at at time zone p_tz)::date as day, count(*) as orders,
               count(*) filter (where p.status = 'delivered') as delivered,
               coalesce(sum(p.total) filter (where p.status = 'delivered'), 0) as gov
        from period p group by 1
      ) d), '[]'::jsonb),
    'top_stores', coalesce((
      select jsonb_agg(jsonb_build_object('store_id', store_id, 'name', name, 'orders', orders, 'gov', gov) order by gov desc)
      from (
        select d.store_id, s.name, count(*) as orders, sum(d.total) as gov
        from delivered d join public.stores s on s.id = d.store_id
        group by d.store_id, s.name order by gov desc limit 5
      ) t), '[]'::jsonb),
    -- Live queues (not limited to the period).
    'live', jsonb_build_object(
      'in_progress', (select count(*) from public.orders
                      where status in ('placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')),
      'awaiting_merchant', (select count(*) from public.orders where status = 'placed'),
      'awaiting_rider', (select count(*) from public.orders o
                         where o.status in ('accepted', 'preparing', 'ready_for_pickup')
                           and not exists (select 1 from public.delivery_assignments d where d.order_id = o.id
                                           and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'))),
      'riders_online', (select count(*) from public.rider_profiles where is_online),
      'pending_stores', (select count(*) from public.stores where status = 'pending'),
      'pending_riders', (select count(*) from public.rider_profiles where approval_status = 'pending'),
      'pending_documents', (select count(*) from public.verification_documents where status = 'pending'),
      'open_tickets', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
      'rider_cash_outstanding', (select coalesce(-sum(amount), 0) from public.financial_ledger_entries
                                 where account_type = 'cash_clearing' and account_id is not null)
    )
  ) into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rider cash: balances and deposits.
-- ---------------------------------------------------------------------------
create function public.admin_rider_balances(p_rider_ids uuid[])
returns table (rider_id uuid, cash_in_hand bigint, unpaid_earnings bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select r.id,
         coalesce((select -sum(l.amount) from public.financial_ledger_entries l
                   where l.account_type = 'cash_clearing' and l.account_id = r.id), 0)::bigint,
         (coalesce((select sum(l.amount) from public.financial_ledger_entries l
                    where l.account_type = 'rider' and l.account_id = r.id), 0)
          - coalesce((select sum(p.net_amount) from public.rider_payouts p
                      where p.rider_id = r.id and p.status = 'paid'), 0))::bigint
  from unnest(p_rider_ids) as r(id);
end;
$$;

create function public.admin_record_cash_deposit(p_rider_id uuid, p_amount bigint, p_reference text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outstanding bigint;
  v_tx uuid;
begin
  perform private.require_admin();
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than zero' using errcode = '22023';
  end if;
  if nullif(trim(p_reference), '') is null then
    raise exception 'A receipt or reference is required' using errcode = '22023';
  end if;
  -- Serialize deposits per rider so two admins cannot record the same cash twice.
  perform pg_advisory_xact_lock(hashtext('oyoo.cash.' || p_rider_id::text));
  select coalesce(-sum(amount), 0) into v_outstanding from public.financial_ledger_entries
   where account_type = 'cash_clearing' and account_id = p_rider_id;
  if p_amount > v_outstanding then
    raise exception 'The rider only holds % in cash', v_outstanding using errcode = '22023';
  end if;
  v_tx := private.post_ledger_transaction(null, (select currency from public.platform_settings), jsonb_build_array(
    jsonb_build_object('account_type', 'cash_clearing', 'account_id', p_rider_id, 'amount', p_amount,
                       'entry_type', 'cash_deposit', 'description', trim(p_reference)),
    jsonb_build_object('account_type', 'platform_cash', 'account_id', null, 'amount', -p_amount,
                       'entry_type', 'cash_deposit', 'description', trim(p_reference))
  ));
  perform private.write_audit('rider.cash_deposit', 'rider', p_rider_id::text,
    jsonb_build_object('amount', p_amount, 'reference', trim(p_reference), 'transaction_id', v_tx));
  insert into public.notifications (user_id, type, title, body, data)
  values (p_rider_id, 'rider.cash_deposit', 'Cash deposit recorded',
          'Oyoo Foods recorded a cash deposit from you. Reference: ' || trim(p_reference),
          jsonb_build_object('amount', p_amount, 'transaction_id', v_tx));
  return v_tx;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payouts. A payout is a settlement record; balances shown to merchants and riders subtract
-- paid payouts from their ledger credits.
-- ---------------------------------------------------------------------------
create function public.admin_create_merchant_payout(p_store_id uuid, p_period_start date, p_period_end date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_tz text;
  v_gross bigint;
  v_commission bigint;
  v_refunds bigint;
  v_adjustment bigint;
  v_id uuid;
begin
  perform private.require_admin();
  if p_period_end < p_period_start or p_period_end >= current_date then
    raise exception 'Choose a finished period (the end date must be before today)' using errcode = '22023';
  end if;
  select timezone into v_tz from public.stores where id = p_store_id;
  if not found then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('oyoo.payout.store.' || p_store_id::text));
  if exists (select 1 from public.merchant_payouts p where p.store_id = p_store_id and p.status <> 'cancelled'
             and p.period_start <= p_period_end and p.period_end >= p_period_start) then
    raise exception 'A payout already covers part of this period' using errcode = '23505';
  end if;
  v_from := p_period_start::timestamp at time zone v_tz;
  v_to := (p_period_end + 1)::timestamp at time zone v_tz;

  select coalesce(sum(c.base_amount), 0), coalesce(sum(c.commission_amount), 0) into v_gross, v_commission
  from public.commission_records c where c.store_id = p_store_id and c.created_at >= v_from and c.created_at < v_to;
  select coalesce(sum(l.amount), 0) into v_adjustment from public.financial_ledger_entries l
   where l.account_type = 'merchant' and l.account_id = p_store_id and l.entry_type <> 'order_sale'
     and l.created_at >= v_from and l.created_at < v_to;
  select coalesce(sum(r.amount), 0) into v_refunds from public.refunds r join public.orders o on o.id = r.order_id
   where o.store_id = p_store_id and r.status = 'succeeded' and r.created_at >= v_from and r.created_at < v_to;
  if v_gross = 0 and v_adjustment = 0 and v_refunds = 0 then
    raise exception 'No delivered orders in this period' using errcode = '22023';
  end if;

  insert into public.merchant_payouts (store_id, period_start, period_end, gross_amount, commission_amount,
                                       refund_amount, adjustment_amount, net_amount, currency, created_by)
  values (p_store_id, p_period_start, p_period_end, v_gross, v_commission, v_refunds, v_adjustment,
          v_gross - v_commission - v_refunds + v_adjustment, (select currency from public.platform_settings), auth.uid())
  returning id into v_id;
  perform private.write_audit('payout.created', 'merchant_payout', v_id::text,
    jsonb_build_object('store_id', p_store_id, 'period_start', p_period_start, 'period_end', p_period_end));
  return v_id;
end;
$$;

create function public.admin_create_rider_payout(p_rider_id uuid, p_period_start date, p_period_end date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_period_start::timestamptz;
  v_to timestamptz := (p_period_end + 1)::timestamptz;
  v_earnings bigint;
  v_id uuid;
begin
  perform private.require_admin();
  if p_period_end < p_period_start or p_period_end >= current_date then
    raise exception 'Choose a finished period (the end date must be before today)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.rider_profiles where user_id = p_rider_id) then
    raise exception 'Rider not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('oyoo.payout.rider.' || p_rider_id::text));
  if exists (select 1 from public.rider_payouts p where p.rider_id = p_rider_id and p.status <> 'cancelled'
             and p.period_start <= p_period_end and p.period_end >= p_period_start) then
    raise exception 'A payout already covers part of this period' using errcode = '23505';
  end if;
  select coalesce(sum(l.amount), 0) into v_earnings from public.financial_ledger_entries l
   where l.account_type = 'rider' and l.account_id = p_rider_id
     and l.created_at >= v_from and l.created_at < v_to;
  if v_earnings <= 0 then
    raise exception 'No earnings in this period' using errcode = '22023';
  end if;
  insert into public.rider_payouts (rider_id, period_start, period_end, delivery_earnings, net_amount, currency, created_by)
  values (p_rider_id, p_period_start, p_period_end, v_earnings, v_earnings,
          (select currency from public.platform_settings), auth.uid())
  returning id into v_id;
  perform private.write_audit('payout.created', 'rider_payout', v_id::text,
    jsonb_build_object('rider_id', p_rider_id, 'period_start', p_period_start, 'period_end', p_period_end));
  return v_id;
end;
$$;

-- pending -> processing | paid | cancelled; processing -> paid | failed; failed -> pending | cancelled.
create function public.admin_update_payout(p_kind text, p_payout_id uuid, p_status public.payout_status,
                                           p_reference text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current public.payout_status;
  v_reference text := nullif(trim(p_reference), '');
begin
  perform private.require_admin();
  if p_kind = 'merchant' then
    select status into v_current from public.merchant_payouts where id = p_payout_id for update;
  elsif p_kind = 'rider' then
    select status into v_current from public.rider_payouts where id = p_payout_id for update;
  else
    raise exception 'Unknown payout kind' using errcode = '22023';
  end if;
  if v_current is null then
    raise exception 'Payout not found' using errcode = 'P0002';
  end if;
  if not ((v_current = 'pending' and p_status in ('processing', 'paid', 'cancelled'))
          or (v_current = 'processing' and p_status in ('paid', 'failed'))
          or (v_current = 'failed' and p_status in ('pending', 'cancelled'))) then
    raise exception 'A % payout cannot become %', v_current, p_status using errcode = '22023';
  end if;
  if p_status = 'paid' and v_reference is null then
    raise exception 'Enter the bank or transfer reference' using errcode = '22023';
  end if;

  if p_kind = 'merchant' then
    update public.merchant_payouts
       set status = p_status, external_reference = coalesce(v_reference, external_reference),
           paid_at = case when p_status = 'paid' then now() else paid_at end
     where id = p_payout_id;
  else
    update public.rider_payouts
       set status = p_status, external_reference = coalesce(v_reference, external_reference),
           paid_at = case when p_status = 'paid' then now() else paid_at end
     where id = p_payout_id;
  end if;
  perform private.write_audit('payout.status_changed', p_kind || '_payout', p_payout_id::text,
    jsonb_build_object('from', v_current, 'to', p_status, 'reference', v_reference));
end;
$$;

-- ---------------------------------------------------------------------------
-- Support: tell the customer when an admin replies (internal notes stay silent).
-- ---------------------------------------------------------------------------
create function private.notify_ticket_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets where id = new.ticket_id;
  if not new.is_internal and new.author_id is distinct from v_ticket.user_id then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_ticket.user_id, 'support.reply', 'Reply from Oyoo support', left(new.body, 200),
            jsonb_build_object('ticket_id', v_ticket.id));
    if v_ticket.status = 'open' then
      update public.support_tickets set status = 'in_progress' where id = v_ticket.id;
    end if;
  end if;
  return null;
end;
$$;
create trigger support_ticket_messages_notify after insert on public.support_ticket_messages
  for each row execute function private.notify_ticket_reply();

-- Review moderation and ticket handling are audited like other configuration changes.
create trigger reviews_audit after update of is_hidden on public.reviews
  for each row execute function private.audit_config_change();
create trigger support_tickets_audit after update on public.support_tickets
  for each row execute function private.audit_config_change();

-- ---------------------------------------------------------------------------
-- Re-attach every store to its nearest active area whenever areas change (the store trigger
-- only runs when a store moves).
-- ---------------------------------------------------------------------------
create function private.reassign_store_areas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stores set latitude = latitude;
  return null;
end;
$$;
create trigger service_areas_reassign_stores
  after insert or update or delete on public.service_areas
  for each statement execute function private.reassign_store_areas();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function private.notify_ticket_reply() from public, anon, authenticated;
revoke execute on function private.reassign_store_areas() from public, anon, authenticated;
revoke execute on function public.admin_dashboard_metrics(timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.admin_rider_balances(uuid[]) from public, anon;
revoke execute on function public.admin_record_cash_deposit(uuid, bigint, text) from public, anon;
revoke execute on function public.admin_create_merchant_payout(uuid, date, date) from public, anon;
revoke execute on function public.admin_create_rider_payout(uuid, date, date) from public, anon;
revoke execute on function public.admin_update_payout(text, uuid, public.payout_status, text) from public, anon;
grant execute on function public.admin_dashboard_metrics(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.admin_rider_balances(uuid[]) to authenticated;
grant execute on function public.admin_record_cash_deposit(uuid, bigint, text) to authenticated;
grant execute on function public.admin_create_merchant_payout(uuid, date, date) to authenticated;
grant execute on function public.admin_create_rider_payout(uuid, date, date) to authenticated;
grant execute on function public.admin_update_payout(text, uuid, public.payout_status, text) to authenticated;
