-- Oyoo Foods: orders — settings, promos, orders, state machine, delivery assignments, rider locations.

-- Single-row platform configuration. Only admins may change it.
create table public.platform_settings (
  id boolean primary key default true check (id),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000),
  service_fee bigint not null default 0 check (service_fee >= 0),
  default_commission_bps integer not null default 1500 check (default_commission_bps between 0 and 10000),
  rider_base_fee bigint not null default 0 check (rider_base_fee >= 0),
  cod_enabled boolean not null default true,
  online_payments_enabled boolean not null default false,
  customer_cancel_window_seconds integer not null default 120 check (customer_cancel_window_seconds >= 0),
  rider_offer_timeout_seconds integer not null default 60 check (rider_offer_timeout_seconds between 15 and 600),
  location_update_interval_seconds integer not null default 15 check (location_update_interval_seconds between 5 and 300),
  location_stale_after_seconds integer not null default 120 check (location_stale_after_seconds >= 30),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (id) values (true);
create trigger platform_settings_updated_at before update on public.platform_settings
  for each row execute function private.set_updated_at();

create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  description text,
  discount_type public.promo_discount_type not null,
  -- Basis points for 'percent', minor units for 'fixed'.
  value integer not null check (value > 0),
  max_discount bigint check (max_discount > 0),
  min_subtotal bigint not null default 0 check (min_subtotal >= 0),
  store_id uuid references public.stores (id) on delete cascade,
  funded_by text not null default 'platform' check (funded_by in ('platform', 'merchant')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  usage_limit integer check (usage_limit > 0),
  per_user_limit integer not null default 1 check (per_user_limit > 0),
  times_redeemed integer not null default 0 check (times_redeemed >= 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_type <> 'percent' or value <= 10000),
  check (ends_at is null or ends_at > starts_at)
);
create trigger promo_codes_updated_at before update on public.promo_codes
  for each row execute function private.set_updated_at();

create sequence public.order_number_seq start 100001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('OY' || nextval('public.order_number_seq')),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  store_id uuid not null references public.stores (id) on delete restrict,
  idempotency_key uuid not null,
  status public.order_status not null,
  payment_method public.payment_method not null,
  payment_status public.payment_status not null default 'pending',
  currency char(3) not null,
  -- Money snapshot (minor units). The check below keeps the total consistent.
  subtotal bigint not null check (subtotal >= 0),
  discount_total bigint not null default 0 check (discount_total >= 0 and discount_total <= subtotal),
  delivery_fee bigint not null default 0 check (delivery_fee >= 0),
  service_fee bigint not null default 0 check (service_fee >= 0),
  tax_total bigint not null default 0 check (tax_total >= 0),
  total bigint not null check (total >= 0),
  tax_bps integer not null,
  commission_bps integer not null,
  promo_code_id uuid references public.promo_codes (id) on delete set null,
  -- Delivery snapshot: copied at checkout so later address edits don't change history.
  delivery_address_line text not null,
  delivery_city text not null,
  delivery_latitude double precision not null,
  delivery_longitude double precision not null,
  delivery_instructions text check (char_length(delivery_instructions) <= 500),
  distance_meters integer not null check (distance_meters >= 0),
  contact_name text,
  contact_phone text,
  estimated_ready_at timestamptz,
  cancellation_reason text,
  placed_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, idempotency_key),
  check (total = subtotal - discount_total + delivery_fee + service_fee + tax_total)
);
create index orders_customer_idx on public.orders (customer_id, created_at desc);
create index orders_store_idx on public.orders (store_id, created_at desc);
create index orders_status_idx on public.orders (status) where status not in ('delivered', 'cancelled', 'rejected', 'payment_failed', 'delivery_failed');
create trigger orders_updated_at before update on public.orders
  for each row execute function private.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  variant_id uuid references public.product_variants (id) on delete set null,
  product_name text not null,
  variant_name text,
  unit_price bigint not null check (unit_price >= 0),
  addons_unit_total bigint not null default 0 check (addons_unit_total >= 0),
  quantity integer not null check (quantity between 1 and 50),
  line_total bigint not null,
  notes text check (char_length(notes) <= 300),
  check (line_total = (unit_price + addons_unit_total) * quantity)
);
create index order_items_order_idx on public.order_items (order_id);

create table public.order_item_addons (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  addon_id uuid references public.product_addons (id) on delete set null,
  addon_name text not null,
  price bigint not null check (price >= 0)
);
create index order_item_addons_item_idx on public.order_item_addons (order_item_id);

-- The enforced order state machine. Mirrors ORDER_TRANSITIONS in @oyoo/domain.
create table public.order_status_transitions (
  from_status public.order_status not null,
  to_status public.order_status not null,
  actor public.actor_type not null,
  primary key (from_status, to_status, actor)
);
insert into public.order_status_transitions (from_status, to_status, actor) values
  ('pending_payment', 'placed', 'system'),
  ('pending_payment', 'payment_failed', 'system'),
  ('pending_payment', 'cancelled', 'customer'),
  ('pending_payment', 'cancelled', 'admin'),
  ('pending_payment', 'cancelled', 'system'),
  ('placed', 'accepted', 'merchant'),
  ('placed', 'accepted', 'admin'),
  ('placed', 'rejected', 'merchant'),
  ('placed', 'rejected', 'admin'),
  ('placed', 'cancelled', 'customer'),
  ('placed', 'cancelled', 'admin'),
  ('placed', 'cancelled', 'system'),
  ('accepted', 'preparing', 'merchant'),
  ('accepted', 'preparing', 'admin'),
  ('accepted', 'cancelled', 'merchant'),
  ('accepted', 'cancelled', 'admin'),
  ('preparing', 'ready_for_pickup', 'merchant'),
  ('preparing', 'ready_for_pickup', 'admin'),
  ('preparing', 'cancelled', 'merchant'),
  ('preparing', 'cancelled', 'admin'),
  ('ready_for_pickup', 'picked_up', 'rider'),
  ('ready_for_pickup', 'picked_up', 'admin'),
  ('ready_for_pickup', 'cancelled', 'admin'),
  ('picked_up', 'on_the_way', 'rider'),
  ('picked_up', 'on_the_way', 'admin'),
  ('picked_up', 'delivery_failed', 'rider'),
  ('picked_up', 'delivery_failed', 'admin'),
  ('on_the_way', 'delivered', 'rider'),
  ('on_the_way', 'delivered', 'admin'),
  ('on_the_way', 'delivery_failed', 'rider'),
  ('on_the_way', 'delivery_failed', 'admin');

create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  actor public.actor_type not null,
  actor_id uuid references public.profiles (id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history (order_id, created_at);

-- Proof-of-delivery code. Readable only by the ordering customer; riders verify via RPC.
create table public.order_delivery_codes (
  order_id uuid primary key references public.orders (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  failed_attempts integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete restrict,
  status public.delivery_assignment_status not null default 'offered',
  assigned_by public.actor_type not null default 'system',
  rider_fee bigint not null default 0 check (rider_fee >= 0),
  offered_at timestamptz not null default now(),
  expires_at timestamptz,
  responded_at timestamptz,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- At most one live assignment per order: two riders can never hold the same delivery.
create unique index delivery_assignments_one_active_per_order on public.delivery_assignments (order_id)
  where status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer');
-- A rider carries at most one accepted delivery at a time (initial dispatch policy).
create unique index delivery_assignments_one_active_per_rider on public.delivery_assignments (rider_id)
  where status in ('accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer');
create index delivery_assignments_rider_idx on public.delivery_assignments (rider_id, created_at desc);
create trigger delivery_assignments_updated_at before update on public.delivery_assignments
  for each row execute function private.set_updated_at();

-- Latest known rider position only (no history), to minimize location data retained.
create table public.rider_locations (
  rider_id uuid primary key references public.profiles (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  heading real,
  speed_mps real,
  accuracy_meters real,
  recorded_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Order access helpers
-- ---------------------------------------------------------------------------

create function private.is_assigned_rider(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_approved_rider() and exists (
    select 1 from public.delivery_assignments d
    where d.order_id = p_order_id and d.rider_id = auth.uid()
      and d.status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer', 'delivered', 'failed')
  );
$$;

create function private.can_view_order(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id and (
      o.customer_id = auth.uid()
      or private.is_store_member(o.store_id)
      or private.is_assigned_rider(o.id)
      or private.is_admin()
    )
  );
$$;

-- Defense in depth: any status change, from any code path, must follow the state machine.
create function private.guard_order_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and not exists (
    select 1 from public.order_status_transitions t
    where t.from_status = old.status and t.to_status = new.status
  ) then
    raise exception 'Invalid order status transition % -> %', old.status, new.status using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger orders_guard_status before update of status on public.orders
  for each row execute function private.guard_order_status();

-- Applies a validated transition with a row lock and records history.
-- Internal only: callers must have already established that the actor is entitled to act on the order.
create function private.apply_order_transition(p_order_id uuid, p_to public.order_status,
                                               p_actor public.actor_type, p_reason text default null)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_from public.order_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.order_status_transitions t
    where t.from_status = v_order.status and t.to_status = p_to and t.actor = p_actor
  ) then
    raise exception 'Transition % -> % is not allowed for %', v_order.status, p_to, p_actor
      using errcode = '22023';
  end if;
  v_from := v_order.status;

  update public.orders
     set status = p_to,
         cancellation_reason = case when p_to in ('cancelled', 'rejected', 'delivery_failed') then p_reason else cancellation_reason end,
         delivered_at = case when p_to = 'delivered' then now() else delivered_at end,
         placed_at = case when p_to = 'placed' then now() else placed_at end
   where id = p_order_id
  returning * into v_order;

  insert into public.order_status_history (order_id, from_status, to_status, actor, actor_id, reason)
  values (p_order_id, v_from, p_to, p_actor, auth.uid(), p_reason);
  return v_order;
end;
$$;

-- Merchant-side order actions: accept, reject, start preparing, ready for pickup, cancel.
create function public.merchant_update_order_status(p_order_id uuid, p_to public.order_status,
                                                    p_reason text default null,
                                                    p_prep_minutes integer default null)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or not private.is_store_member(v_order.store_id) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if p_to in ('rejected', 'cancelled') and nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  v_order := private.apply_order_transition(p_order_id, p_to, 'merchant', p_reason);
  if p_to = 'accepted' and p_prep_minutes is not null then
    if p_prep_minutes not between 1 and 180 then
      raise exception 'Preparation time must be between 1 and 180 minutes' using errcode = '22023';
    end if;
    update public.orders set estimated_ready_at = now() + make_interval(mins => p_prep_minutes)
     where id = p_order_id returning * into v_order;
  end if;
  return v_order;
end;
$$;

-- Customers may cancel only before the merchant accepts, and only within the cancel window.
create function public.customer_cancel_order(p_order_id uuid, p_reason text default null)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_window integer;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.customer_id <> auth.uid() then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  select customer_cancel_window_seconds into v_window from public.platform_settings;
  if v_order.status = 'placed' and v_order.placed_at < now() - make_interval(secs => v_window) then
    raise exception 'The cancellation window has passed; please contact support' using errcode = '22023';
  end if;
  return private.apply_order_transition(p_order_id, 'cancelled', 'customer', coalesce(p_reason, 'Cancelled by customer'));
end;
$$;

create function public.admin_update_order_status(p_order_id uuid, p_to public.order_status, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  perform private.require_admin();
  if nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required for administrative status changes' using errcode = '22023';
  end if;
  v_order := private.apply_order_transition(p_order_id, p_to, 'admin', p_reason);
  perform private.write_audit('order.status_overridden', 'order', p_order_id::text,
    jsonb_build_object('to', p_to, 'reason', p_reason));
  return v_order;
end;
$$;
