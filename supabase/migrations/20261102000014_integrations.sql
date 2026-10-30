-- Oyoo Foods: integrations — online payments (Safepay), refunds, push notifications (Expo),
-- customer-side delivery tracking.
--
-- Online payment flow:
--   1. place_order(..., 'online') creates the order in `pending_payment` with a pending Safepay
--      payment. Stock and promo usage are reserved exactly as for cash orders.
--   2. The `payments-start` Edge Function (service role) creates a Safepay tracker for the amount
--      stored here and attaches it (payment_attach_tracker). Clients never send amounts.
--   3. The signed redirect and/or the signed webhook call payment_confirm, which moves the order to
--      `placed` and alerts the restaurant. Webhooks are deduplicated in payment_events.
--   4. Unpaid orders expire after payment_timeout_minutes (payment_failed; stock and promo released).
--   5. A paid order that is cancelled or rejected gets a pending full refund for an admin to process.
-- The service-role-only RPCs below are the only way to change online payment state.

-- ---------------------------------------------------------------------------
-- Settings and schema
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column payment_timeout_minutes integer not null default 30 check (payment_timeout_minutes between 5 and 120);

alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check
  check (provider in ('cash', 'sandbox', 'stripe', 'safepay'));
create index payments_pending_idx on public.payments (created_at) where status = 'pending';

-- Who bears a refund: the platform (default) or the restaurant (deducted from its payout).
alter table public.refunds
  add column charged_to text not null default 'platform' check (charged_to in ('platform', 'merchant')),
  add column completed_at timestamptz;
create index refunds_pending_idx on public.refunds (created_at) where status = 'pending';

-- One pending/succeeded refund total can never exceed what was paid (enforced in RPCs).

-- ---------------------------------------------------------------------------
-- Checkout: online payments when enabled.
-- ---------------------------------------------------------------------------
create or replace function public.place_order(
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_idempotency_key uuid,
  p_promo_code text default null,
  p_delivery_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.orders;
  v_settings public.platform_settings;
  v_quote jsonb;
  v_line jsonb;
  v_addon jsonb;
  v_order public.orders;
  v_item_id uuid;
  v_address public.customer_addresses;
  v_profile public.profiles;
  v_online boolean := p_payment_method = 'online';
begin
  perform private.require_customer();
  if p_idempotency_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;

  -- Serialize concurrent retries of the same checkout, then return the original result if it exists.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idempotency_key::text, 0));
  select * into v_existing from public.orders where customer_id = v_uid and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'status', v_existing.status, 'total', v_existing.total,
                              'currency', v_existing.currency, 'payment_method', v_existing.payment_method,
                              'replayed', true);
  end if;

  -- Basic abuse protection: at most 5 new orders per customer in 10 minutes.
  if (select count(*) from public.orders where customer_id = v_uid and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many orders in a short time. Please wait a few minutes.' using errcode = '54000';
  end if;

  select * into v_settings from public.platform_settings;
  if p_payment_method = 'cash' and not v_settings.cod_enabled then
    raise exception 'Cash on delivery is not available right now' using errcode = '22023';
  end if;
  if v_online and not v_settings.online_payments_enabled then
    raise exception 'Online payment is not available yet. Please choose cash on delivery.' using errcode = '22023';
  end if;
  if char_length(p_delivery_instructions) > 500 then
    raise exception 'Delivery instructions are too long' using errcode = '22023';
  end if;

  -- Lock the promo row so concurrent checkouts cannot exceed its usage limits.
  if nullif(trim(p_promo_code), '') is not null then
    perform 1 from public.promo_codes where code = upper(trim(p_promo_code)) for update;
  end if;

  -- Lock stock-tracked products in the cart (in id order, to avoid deadlocks) so the quote's
  -- stock check and the decrement below see the same quantities.
  perform 1 from public.products p
  where p.stock_quantity is not null
    and p.id in (select private.try_uuid(l ->> 'product_id')
                 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]' end) l)
  order by p.id
  for update;

  v_quote := private.build_quote(v_uid, p_store_id, p_address_id, p_items, p_promo_code);
  if not (v_quote ->> 'ok')::boolean then
    raise exception '%', v_quote -> 'errors' -> 0 ->> 'message'
      using errcode = 'P0001', detail = (v_quote -> 'errors')::text;
  end if;
  if v_online and (v_quote ->> 'total')::bigint <= 0 then
    raise exception 'Nothing to pay online for this order; choose cash on delivery' using errcode = '22023';
  end if;

  update public.products p set stock_quantity = p.stock_quantity - w.qty
  from (select (l ->> 'product_id')::uuid as product_id, sum((l ->> 'quantity')::integer) as qty
        from jsonb_array_elements(v_quote -> 'items') l group by 1) w
  where p.id = w.product_id and p.stock_quantity is not null;

  select * into v_address from public.customer_addresses where id = p_address_id;
  select * into v_profile from public.profiles where id = v_uid;

  insert into public.orders (
    customer_id, store_id, idempotency_key, status, payment_method, payment_status, currency,
    subtotal, discount_total, delivery_fee, service_fee, tax_total, total, tax_bps, commission_bps,
    promo_code_id, delivery_address_line, delivery_city, delivery_latitude, delivery_longitude,
    delivery_instructions, distance_meters, contact_name, contact_phone, placed_at
  ) values (
    v_uid, p_store_id, p_idempotency_key,
    (case when v_online then 'pending_payment' else 'placed' end)::public.order_status,
    p_payment_method, 'pending', v_quote ->> 'currency',
    (v_quote ->> 'subtotal')::bigint, (v_quote ->> 'discount')::bigint, (v_quote ->> 'delivery_fee')::bigint,
    (v_quote ->> 'service_fee')::bigint, (v_quote ->> 'tax')::bigint, (v_quote ->> 'total')::bigint,
    (v_quote ->> 'tax_bps')::integer, (v_quote ->> 'commission_bps')::integer,
    (v_quote ->> 'promo_code_id')::uuid,
    concat_ws(', ', v_address.line1, v_address.line2), v_address.city, v_address.latitude, v_address.longitude,
    coalesce(nullif(trim(p_delivery_instructions), ''), v_address.instructions),
    (v_quote ->> 'distance_meters')::integer, v_profile.full_name, v_profile.phone,
    case when v_online then null else now() end
  ) returning * into v_order;

  for v_line in select * from jsonb_array_elements(v_quote -> 'items') loop
    insert into public.order_items (order_id, product_id, variant_id, product_name, variant_name, unit_price,
                                    addons_unit_total, quantity, line_total, notes)
    values (v_order.id, (v_line ->> 'product_id')::uuid, (v_line ->> 'variant_id')::uuid, v_line ->> 'product_name',
            v_line ->> 'variant_name', (v_line ->> 'unit_price')::bigint, (v_line ->> 'addons_unit_total')::bigint,
            (v_line ->> 'quantity')::integer, (v_line ->> 'line_total')::bigint, v_line ->> 'notes')
    returning id into v_item_id;
    for v_addon in select * from jsonb_array_elements(v_line -> 'addons') loop
      insert into public.order_item_addons (order_item_id, addon_id, addon_name, price)
      values (v_item_id, (v_addon ->> 'addon_id')::uuid, v_addon ->> 'name', (v_addon ->> 'price')::bigint);
    end loop;
  end loop;

  insert into public.order_status_history (order_id, from_status, to_status, actor, actor_id)
  values (v_order.id, null, v_order.status, 'customer', v_uid);

  insert into public.payments (order_id, provider, amount, currency, status)
  values (v_order.id, case when v_online then 'safepay' else 'cash' end, v_order.total, v_order.currency, 'pending');

  if v_order.promo_code_id is not null then
    insert into public.promo_redemptions (promo_code_id, user_id, order_id, discount_amount)
    values (v_order.promo_code_id, v_uid, v_order.id, v_order.discount_total);
    update public.promo_codes set times_redeemed = times_redeemed + 1 where id = v_order.promo_code_id;
  end if;

  insert into public.order_delivery_codes (order_id, code) values (v_order.id, private.new_delivery_code());

  -- The restaurant hears about online orders only once they are paid (see payment_confirm).
  if not v_online then
    perform private.notify_store_of_order(v_order);
  end if;

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
                            'status', v_order.status, 'total', v_order.total,
                            'currency', v_order.currency, 'payment_method', v_order.payment_method,
                            'replayed', false);
end;
$$;

create function private.notify_store_of_order(p_order public.orders)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'order.new', 'New order ' || p_order.order_number,
         'A new order is waiting for your confirmation.', jsonb_build_object('order_id', p_order.id)
  from public.store_members m where m.store_id = p_order.store_id;
$$;

-- ---------------------------------------------------------------------------
-- Releasing reservations: stock and promo usage come back when an order ends before the
-- restaurant accepted it (unpaid, cancelled or rejected).
-- ---------------------------------------------------------------------------
create function private.release_order_reservations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('cancelled', 'rejected', 'payment_failed') and old.status in ('pending_payment', 'placed') then
    update public.products p set stock_quantity = p.stock_quantity + w.qty
    from (select oi.product_id, sum(oi.quantity) as qty from public.order_items oi
          where oi.order_id = new.id and oi.product_id is not null group by 1) w
    where p.id = w.product_id and p.stock_quantity is not null;
    if new.promo_code_id is not null then
      delete from public.promo_redemptions where order_id = new.id;
      if found then
        update public.promo_codes set times_redeemed = greatest(times_redeemed - 1, 0) where id = new.promo_code_id;
      end if;
    end if;
  end if;
  return null;
end;
$$;
create trigger orders_release_reservations after update of status on public.orders
  for each row execute function private.release_order_reservations();

-- A paid online order that is cancelled or rejected is queued for a full refund.
create function private.queue_refund_for_cancelled_paid_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if new.status not in ('cancelled', 'rejected') or new.payment_method <> 'online' then
    return null;
  end if;
  select * into v_payment from public.payments
   where order_id = new.id and provider <> 'cash' and status = 'succeeded'
   order by created_at desc limit 1;
  if not found or exists (select 1 from public.refunds where order_id = new.id and status <> 'rejected') then
    return null;
  end if;
  insert into public.refunds (order_id, payment_id, amount, reason, status)
  values (new.id, v_payment.id, v_payment.amount, 'Order ' || new.status || ': ' || coalesce(new.cancellation_reason, 'no reason given'), 'pending');
  update public.payments set status = 'refund_pending' where id = v_payment.id;
  update public.orders set payment_status = 'refund_pending' where id = new.id;
  return null;
end;
$$;
create trigger orders_queue_refund after update of status on public.orders
  for each row execute function private.queue_refund_for_cancelled_paid_order();

-- ---------------------------------------------------------------------------
-- Service-role RPCs used by the payment Edge Functions. Not callable by any client role.
-- ---------------------------------------------------------------------------

-- Returns what to charge for an unpaid online order owned by the customer.
create function public.payment_prepare_checkout(p_order_id uuid, p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_payment public.payments;
  v_expires timestamptz;
begin
  select * into v_order from public.orders where id = p_order_id and customer_id = p_customer_id;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.payment_method <> 'online' then
    raise exception 'This order is paid in cash' using errcode = '22023';
  end if;
  if v_order.status <> 'pending_payment' then
    raise exception 'This order no longer needs payment' using errcode = '22023';
  end if;
  v_expires := v_order.created_at + make_interval(mins => (select payment_timeout_minutes from public.platform_settings));
  if v_expires <= now() then
    raise exception 'The time to pay for this order has run out' using errcode = '22023';
  end if;
  select * into v_payment from public.payments
   where order_id = p_order_id and provider = 'safepay' and status = 'pending'
   order by created_at desc limit 1;
  if not found then
    raise exception 'No pending payment for this order' using errcode = 'P0002';
  end if;
  return jsonb_build_object('payment_id', v_payment.id, 'amount', v_payment.amount, 'currency', v_payment.currency,
                            'order_number', v_order.order_number, 'expires_at', v_expires);
end;
$$;

-- Attaches (or replaces, on a retry) the provider's checkout reference to a pending payment.
create function public.payment_attach_tracker(p_payment_id uuid, p_tracker text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_tracker is null or char_length(p_tracker) not between 4 and 200 then
    raise exception 'Invalid tracker' using errcode = '22023';
  end if;
  update public.payments set provider_payment_id = p_tracker, failure_reason = null
   where id = p_payment_id and status = 'pending';
  if not found then
    raise exception 'Payment is not pending' using errcode = '22023';
  end if;
end;
$$;

-- Stores a verified provider event once. Returns false when it was already received.
create function public.payment_record_event(p_provider text, p_event_id text, p_event_type text, p_payload jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.payment_events (provider, event_id, event_type, payload, payment_id)
  values (p_provider, p_event_id, p_event_type, p_payload,
          (select id from public.payments where provider = p_provider
             and provider_payment_id = coalesce(p_payload ->> 'tracker', p_payload #>> '{data,tracker}',
                                                p_payload #>> '{data,notification,tracker}'))
          );
  return true;
exception when unique_violation then
  return false;
end;
$$;

-- Marks a payment as paid after the Edge Function verified the provider's signature. The amount
-- reported by the provider must match the stored amount exactly (minor units).
create function public.payment_confirm(p_provider text, p_tracker text, p_amount bigint, p_event_id text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_order public.orders;
begin
  select * into v_payment from public.payments
   where provider = p_provider and provider_payment_id = p_tracker
   for update;
  if not found then
    raise exception 'Unknown payment reference' using errcode = 'P0002';
  end if;
  if v_payment.status in ('succeeded', 'refund_pending', 'partially_refunded', 'refunded') then
    return 'already_confirmed';
  end if;
  if p_amount is distinct from v_payment.amount then
    update public.payments set failure_reason = 'Amount mismatch: provider reported ' || coalesce(p_amount::text, 'none')
     where id = v_payment.id;
    if p_event_id is not null then
      update public.payment_events set processing_error = 'amount mismatch', processed_at = now()
       where provider = p_provider and event_id = p_event_id;
    end if;
    return 'amount_mismatch';
  end if;

  update public.payments set status = 'succeeded', failure_reason = null where id = v_payment.id;
  update public.orders set payment_status = 'succeeded' where id = v_payment.order_id returning * into v_order;
  if p_event_id is not null then
    update public.payment_events set processed_at = now(), payment_id = v_payment.id
     where provider = p_provider and event_id = p_event_id;
  end if;

  if v_order.status = 'pending_payment' then
    v_order := private.apply_order_transition(v_order.id, 'placed', 'system', 'Payment received');
    perform private.notify_store_of_order(v_order);
    return 'confirmed';
  end if;
  -- Paid after the order expired or was cancelled: give the money back.
  insert into public.refunds (order_id, payment_id, amount, reason, status)
  select v_order.id, v_payment.id, v_payment.amount, 'Payment arrived after the order was ' || v_order.status, 'pending'
  where not exists (select 1 from public.refunds r where r.order_id = v_order.id and r.status <> 'rejected');
  update public.payments set status = 'refund_pending' where id = v_payment.id;
  update public.orders set payment_status = 'refund_pending' where id = v_order.id;
  return 'refund_queued';
end;
$$;

-- Records a failed attempt. The order stays payable (the customer may retry) until it expires.
create function public.payment_fail(p_provider text, p_tracker text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payments set failure_reason = left(coalesce(p_reason, 'Payment failed'), 500)
   where provider = p_provider and provider_payment_id = p_tracker and status = 'pending';
end;
$$;

-- Unpaid online orders expire; their reservations are released by the orders trigger.
create function private.expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select o.id from public.orders o
    where o.status = 'pending_payment'
      and o.created_at < now() - make_interval(mins => (select payment_timeout_minutes from public.platform_settings))
    order by o.created_at
    limit 200
    for update skip locked
  loop
    perform private.apply_order_transition(r.id, 'payment_failed', 'system', 'Payment was not completed in time');
    update public.payments set status = 'cancelled' where order_id = r.id and status = 'pending';
    update public.orders set payment_status = 'cancelled' where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Refunds (admin). Money is returned through the provider's dashboard (or in cash) and the
-- result is recorded here; settled orders get balancing ledger entries.
-- ---------------------------------------------------------------------------
create function public.admin_request_refund(p_order_id uuid, p_amount bigint, p_reason text,
                                            p_charged_to text default 'platform')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_open bigint;
  v_id uuid;
begin
  perform private.require_admin();
  if nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  if p_charged_to not in ('platform', 'merchant') then
    raise exception 'Choose who pays for the refund' using errcode = '22023';
  end if;
  select * into v_payment from public.payments
   where order_id = p_order_id and status in ('succeeded', 'refund_pending', 'partially_refunded')
   order by created_at desc limit 1 for update;
  if not found then
    raise exception 'This order has no completed payment to refund' using errcode = '22023';
  end if;
  select coalesce(sum(amount), 0) into v_open from public.refunds
   where payment_id = v_payment.id and status in ('pending', 'approved', 'succeeded');
  if p_amount is null or p_amount <= 0 or p_amount > v_payment.amount - v_open then
    raise exception 'The refund can be at most %', v_payment.amount - v_open using errcode = '22023';
  end if;
  insert into public.refunds (order_id, payment_id, amount, reason, status, requested_by, charged_to)
  values (p_order_id, v_payment.id, p_amount, trim(p_reason), 'pending', auth.uid(), p_charged_to)
  returning id into v_id;
  update public.payments set status = 'refund_pending' where id = v_payment.id;
  update public.orders set payment_status = 'refund_pending' where id = p_order_id;
  perform private.write_audit('refund.requested', 'order', p_order_id::text,
    jsonb_build_object('refund_id', v_id, 'amount', p_amount, 'charged_to', p_charged_to, 'reason', trim(p_reason)));
  return v_id;
end;
$$;

create function public.admin_complete_refund(p_refund_id uuid, p_status text, p_reference text default null,
                                              p_charged_to text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.refunds;
  v_payment public.payments;
  v_order public.orders;
  v_refunded bigint;
  v_pending bigint;
  v_new_status public.payment_status;
  v_charged text;
begin
  perform private.require_admin();
  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'Refund not found' using errcode = 'P0002';
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'This refund is already %', v_refund.status using errcode = '22023';
  end if;
  if p_status not in ('succeeded', 'rejected', 'failed') then
    raise exception 'Unknown refund status' using errcode = '22023';
  end if;
  if p_status = 'succeeded' and nullif(trim(p_reference), '') is null then
    raise exception 'Enter the refund reference from the payment provider (or cash receipt)' using errcode = '22023';
  end if;
  v_charged := coalesce(p_charged_to, v_refund.charged_to);
  if v_charged not in ('platform', 'merchant') then
    raise exception 'Choose who pays for the refund' using errcode = '22023';
  end if;
  select * into v_payment from public.payments where id = v_refund.payment_id for update;
  select * into v_order from public.orders where id = v_refund.order_id;

  update public.refunds
     set status = p_status, provider_refund_id = nullif(trim(p_reference), ''), reviewed_by = auth.uid(),
         charged_to = v_charged, completed_at = now()
   where id = p_refund_id;

  -- Settled (delivered) orders have ledger entries; balance them.
  if p_status = 'succeeded' and exists (select 1 from public.commission_records where order_id = v_order.id) then
    perform private.post_ledger_transaction(v_order.id, v_order.currency, jsonb_build_array(
      jsonb_build_object('account_type', case when v_payment.provider = 'cash' then 'platform_cash' else 'payment_clearing' end,
                         'account_id', null, 'amount', v_refund.amount, 'entry_type', 'refund',
                         'description', 'Refund ' || coalesce(nullif(trim(p_reference), ''), '')),
      jsonb_build_object('account_type', v_charged,
                         'account_id', case when v_charged = 'merchant' then v_order.store_id end,
                         'amount', -v_refund.amount, 'entry_type', 'refund',
                         'description', 'Refund for order ' || v_order.order_number)
    ));
  end if;

  select coalesce(sum(amount) filter (where status = 'succeeded'), 0),
         coalesce(sum(amount) filter (where status in ('pending', 'approved')), 0)
    into v_refunded, v_pending
    from public.refunds where payment_id = v_payment.id;
  v_new_status := case
    when v_pending > 0 then 'refund_pending'
    when v_refunded >= v_payment.amount then 'refunded'
    when v_refunded > 0 then 'partially_refunded'
    else 'succeeded' end;
  update public.payments set status = v_new_status where id = v_payment.id;
  update public.orders set payment_status = v_new_status where id = v_order.id;

  if p_status = 'succeeded' then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_order.customer_id, 'order.refund', 'Refund issued · ' || v_order.order_number,
            'Your refund has been processed. It can take a few days to appear on your statement.',
            jsonb_build_object('order_id', v_order.id, 'amount', v_refund.amount));
  end if;
  perform private.write_audit('refund.' || p_status, 'order', v_order.id::text,
    jsonb_build_object('refund_id', p_refund_id, 'amount', v_refund.amount, 'reference', p_reference,
                       'charged_to', v_charged));
end;
$$;

-- Restaurant payouts: only refunds charged to the restaurant reduce the payout; refund ledger lines
-- are not counted again as adjustments.
create or replace function public.admin_create_merchant_payout(p_store_id uuid, p_period_start date, p_period_end date)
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
   where l.account_type = 'merchant' and l.account_id = p_store_id and l.entry_type not in ('order_sale', 'refund')
     and l.created_at >= v_from and l.created_at < v_to;
  select coalesce(sum(r.amount), 0) into v_refunds from public.refunds r join public.orders o on o.id = r.order_id
   where o.store_id = p_store_id and r.status = 'succeeded' and r.charged_to = 'merchant'
     and r.completed_at >= v_from and r.completed_at < v_to;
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

-- ---------------------------------------------------------------------------
-- Push notifications. Each in-app notification is also sent to the user's devices for the app it
-- belongs to, through the Expo push service (via pg_net where available). Results are read back by
-- a scheduled job; tokens Expo reports as unregistered are removed.
-- ---------------------------------------------------------------------------
create table public.push_outbox (
  id bigint generated always as identity primary key,
  notification_id uuid not null references public.notifications (id) on delete cascade,
  device_token_id uuid references public.device_tokens (id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  request_id bigint,
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index push_outbox_open_idx on public.push_outbox (created_at) where status in ('queued', 'sending');
alter table public.push_outbox enable row level security;
-- No client access at all: no grants and no policies.
revoke all on public.push_outbox from anon, authenticated;

create function private.notification_app(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_type like 'delivery.%' or p_type like 'rider.%' then 'rider'
    when p_type = 'order.new' then 'merchant'
    else 'customer'
  end;
$$;

create function private.push_enabled()
returns boolean
language sql
stable
set search_path = ''
as $$
  select to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null;
$$;

-- Sends queued messages (one HTTP request per device; pg_net delivers after commit).
create function private.send_queued_push(p_notification_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_request bigint;
  n integer := 0;
begin
  if not private.push_enabled() then
    return 0;
  end if;
  for r in
    select o.id, t.token, nt.title, nt.body, nt.type, nt.data
    from public.push_outbox o
    join public.device_tokens t on t.id = o.device_token_id
    join public.notifications nt on nt.id = o.notification_id
    where o.status = 'queued' and o.attempts < 3
      and (p_notification_id is null or o.notification_id = p_notification_id)
    order by o.id
    limit 500
    for update of o skip locked
  loop
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
      into v_request
      using 'https://exp.host/--/api/v2/push/send',
            jsonb_build_object('to', r.token, 'title', r.title, 'body', r.body, 'sound', 'default',
                               'priority', 'high', 'channelId', 'default',
                               'data', coalesce(r.data, '{}'::jsonb) || jsonb_build_object('type', r.type)),
            '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb;
    update public.push_outbox set status = 'sending', request_id = v_request, attempts = attempts + 1 where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create function private.queue_push_for_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.push_outbox (notification_id, device_token_id)
  select new.id, t.id from public.device_tokens t
  where t.user_id = new.user_id and t.app = private.notification_app(new.type);
  if found then
    perform private.send_queued_push(new.id);
  end if;
  return null;
end;
$$;
create trigger notifications_queue_push after insert on public.notifications
  for each row execute function private.queue_push_for_notification();

-- Reads pg_net responses: marks messages sent/failed, retries transport errors, and removes
-- tokens Expo reports as DeviceNotRegistered.
create function private.process_push_results()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_ticket jsonb;
begin
  if not private.push_enabled() then
    return;
  end if;
  for r in execute $q$
    select o.id, o.device_token_id, o.attempts, resp.status_code, resp.content, resp.error_msg
    from public.push_outbox o
    join net._http_response resp on resp.id = o.request_id
    where o.status = 'sending'
    limit 1000
  $q$
  loop
    begin
      v_ticket := (r.content::jsonb) -> 'data';
    exception when others then
      v_ticket := null;
    end;
    if r.status_code = 200 and v_ticket ->> 'status' = 'ok' then
      update public.push_outbox set status = 'sent', sent_at = now(), error = null where id = r.id;
    elsif v_ticket #>> '{details,error}' = 'DeviceNotRegistered' then
      update public.push_outbox set status = 'failed', error = 'DeviceNotRegistered' where id = r.id;
      delete from public.device_tokens where id = r.device_token_id;
    elsif r.attempts < 3 and (r.status_code is null or r.status_code >= 500 or r.status_code = 429) then
      update public.push_outbox set status = 'queued', error = coalesce(r.error_msg, 'HTTP ' || r.status_code) where id = r.id;
    else
      update public.push_outbox
         set status = 'failed', error = left(coalesce(v_ticket ->> 'message', r.error_msg, 'HTTP ' || r.status_code), 500)
       where id = r.id;
    end if;
  end loop;
  perform private.send_queued_push();
  delete from public.push_outbox where created_at < now() - interval '7 days';
end;
$$;

-- ---------------------------------------------------------------------------
-- Customer-side tracking: the rider's first name, vehicle and latest position while delivering.
-- ---------------------------------------------------------------------------
create function public.customer_delivery_status(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not exists (select 1 from public.orders where id = p_order_id and customer_id = auth.uid()) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'assignment_status', d.status,
    'rider_name', split_part(coalesce(p.full_name, 'Your rider'), ' ', 1),
    'vehicle_type', rp.vehicle_type,
    'latitude', l.latitude,
    'longitude', l.longitude,
    'location_updated_at', l.recorded_at
  ) into v_result
  from public.delivery_assignments d
  join public.profiles p on p.id = d.rider_id
  join public.rider_profiles rp on rp.user_id = d.rider_id
  left join public.rider_locations l on l.rider_id = d.rider_id
  where d.order_id = p_order_id and d.status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')
  limit 1;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function private.notify_store_of_order(public.orders) from public, anon, authenticated;
revoke execute on function private.release_order_reservations() from public, anon, authenticated;
revoke execute on function private.queue_refund_for_cancelled_paid_order() from public, anon, authenticated;
revoke execute on function private.expire_unpaid_orders() from public, anon, authenticated;
revoke execute on function private.notification_app(text) from public, anon, authenticated;
revoke execute on function private.push_enabled() from public, anon, authenticated;
revoke execute on function private.send_queued_push(uuid) from public, anon, authenticated;
revoke execute on function private.queue_push_for_notification() from public, anon, authenticated;
revoke execute on function private.process_push_results() from public, anon, authenticated;

-- Payment state changes: Edge Functions only (service role).
revoke execute on function public.payment_prepare_checkout(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.payment_attach_tracker(uuid, text) from public, anon, authenticated;
revoke execute on function public.payment_record_event(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.payment_confirm(text, text, bigint, text) from public, anon, authenticated;
revoke execute on function public.payment_fail(text, text, text) from public, anon, authenticated;
do $grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    grant execute on function public.payment_prepare_checkout(uuid, uuid) to service_role;
    grant execute on function public.payment_attach_tracker(uuid, text) to service_role;
    grant execute on function public.payment_record_event(text, text, text, jsonb) to service_role;
    grant execute on function public.payment_confirm(text, text, bigint, text) to service_role;
    grant execute on function public.payment_fail(text, text, text) to service_role;
  end if;
end;
$grants$;

revoke execute on function public.admin_request_refund(uuid, bigint, text, text) from public, anon;
revoke execute on function public.admin_complete_refund(uuid, text, text, text) from public, anon;
revoke execute on function public.customer_delivery_status(uuid) from public, anon;
grant execute on function public.admin_request_refund(uuid, bigint, text, text) to authenticated;
grant execute on function public.admin_complete_refund(uuid, text, text, text) to authenticated;
grant execute on function public.customer_delivery_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled jobs and pg_net (hosted Supabase). Skipped where unavailable (e.g. tests).
-- ---------------------------------------------------------------------------
do $jobs$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_net with schema extensions;
    exception when others then
      raise notice 'pg_net unavailable: %', sqlerrm;
    end;
  end if;
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('oyoo-expire-unpaid-orders', '* * * * *', 'select private.expire_unpaid_orders()');
      perform cron.schedule('oyoo-push-results', '30 seconds', 'select private.process_push_results()');
    exception when others then
      raise notice 'cron scheduling skipped: %', sqlerrm;
    end;
  end if;
end;
$jobs$;
