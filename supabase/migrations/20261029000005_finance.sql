-- Oyoo Foods: finance — payments, webhook events, refunds, commission, ledger, payouts.
-- All amounts are integer minor units. No client role can write to these tables directly.

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  provider text not null check (provider in ('cash', 'sandbox', 'stripe')),
  provider_payment_id text,
  amount bigint not null check (amount >= 0),
  currency char(3) not null,
  status public.payment_status not null default 'pending',
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index payments_order_idx on public.payments (order_id);
create trigger payments_updated_at before update on public.payments
  for each row execute function private.set_updated_at();

-- Every verified webhook is stored once; the unique key makes redelivery a no-op.
create table public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_id text not null,
  event_type text not null,
  payment_id uuid references public.payments (id) on delete set null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  unique (provider, event_id)
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  payment_id uuid references public.payments (id) on delete restrict,
  amount bigint not null check (amount > 0),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'succeeded', 'failed', 'rejected')),
  provider_refund_id text,
  requested_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index refunds_order_idx on public.refunds (order_id);
create trigger refunds_updated_at before update on public.refunds
  for each row execute function private.set_updated_at();

create table public.commission_records (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete restrict,
  store_id uuid not null references public.stores (id) on delete restrict,
  base_amount bigint not null check (base_amount >= 0),
  commission_bps integer not null check (commission_bps between 0 and 10000),
  commission_amount bigint not null check (commission_amount >= 0),
  merchant_net bigint not null,
  created_at timestamptz not null default now(),
  check (merchant_net = base_amount - commission_amount)
);
create index commission_records_store_idx on public.commission_records (store_id, created_at desc);

-- Double-entry ledger. Lines sharing a transaction_id must sum to zero.
-- Positive amount = credit to the account (money owed to it), negative = debit.
create table public.financial_ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null,
  account_type text not null check (account_type in ('platform', 'merchant', 'rider', 'customer', 'cash_clearing', 'payment_clearing')),
  account_id uuid,
  order_id uuid references public.orders (id) on delete restrict,
  amount bigint not null check (amount <> 0),
  currency char(3) not null,
  entry_type text not null,
  description text,
  created_at timestamptz not null default now()
);
create index ledger_transaction_idx on public.financial_ledger_entries (transaction_id);
create index ledger_account_idx on public.financial_ledger_entries (account_type, account_id, created_at desc);
create index ledger_order_idx on public.financial_ledger_entries (order_id);
create trigger ledger_append_only before update or delete on public.financial_ledger_entries
  for each row execute function private.prevent_mutation();

-- Posts a balanced set of ledger lines atomically. p_lines: [{account_type, account_id, amount, entry_type, description}]
create function private.post_ledger_transaction(p_order_id uuid, p_currency char(3), p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx uuid := gen_random_uuid();
  v_sum bigint;
begin
  select coalesce(sum((l ->> 'amount')::bigint), 0) into v_sum from jsonb_array_elements(p_lines) l;
  if v_sum <> 0 then
    raise exception 'Unbalanced ledger transaction (sum = %)', v_sum using errcode = '22023';
  end if;
  insert into public.financial_ledger_entries (transaction_id, account_type, account_id, order_id, amount, currency, entry_type, description)
  select v_tx, l ->> 'account_type', (l ->> 'account_id')::uuid, p_order_id, (l ->> 'amount')::bigint,
         p_currency, l ->> 'entry_type', l ->> 'description'
  from jsonb_array_elements(p_lines) l
  where (l ->> 'amount')::bigint <> 0;
  return v_tx;
end;
$$;

create table public.merchant_payouts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete restrict,
  period_start date not null,
  period_end date not null,
  gross_amount bigint not null,
  commission_amount bigint not null,
  refund_amount bigint not null default 0,
  adjustment_amount bigint not null default 0,
  net_amount bigint not null,
  currency char(3) not null,
  status public.payout_status not null default 'pending',
  external_reference text,
  paid_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  check (net_amount = gross_amount - commission_amount - refund_amount + adjustment_amount),
  unique (store_id, period_start, period_end)
);
create trigger merchant_payouts_updated_at before update on public.merchant_payouts
  for each row execute function private.set_updated_at();

create table public.rider_payouts (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete restrict,
  period_start date not null,
  period_end date not null,
  delivery_earnings bigint not null default 0,
  tips bigint not null default 0,
  incentives bigint not null default 0,
  deductions bigint not null default 0,
  net_amount bigint not null,
  currency char(3) not null,
  status public.payout_status not null default 'pending',
  external_reference text,
  paid_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  check (net_amount = delivery_earnings + tips + incentives - deductions),
  unique (rider_id, period_start, period_end)
);
create trigger rider_payouts_updated_at before update on public.rider_payouts
  for each row execute function private.set_updated_at();
