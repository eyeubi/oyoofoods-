-- Oyoo Foods: foundation — extensions, schemas, enums and shared helpers.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Internal helpers live in `private`, which is NOT exposed through the Data API.
create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

create type public.app_role as enum ('customer', 'rider', 'merchant', 'admin');
create type public.account_status as enum ('active', 'suspended', 'deleted');
create type public.approval_status as enum ('pending', 'approved', 'rejected', 'suspended');
create type public.order_status as enum (
  'pending_payment', 'placed', 'accepted', 'preparing', 'ready_for_pickup',
  'picked_up', 'on_the_way', 'delivered',
  'payment_failed', 'rejected', 'cancelled', 'delivery_failed'
);
create type public.payment_method as enum ('cash', 'online');
create type public.payment_status as enum (
  'pending', 'succeeded', 'failed', 'cancelled', 'refund_pending', 'partially_refunded', 'refunded'
);
create type public.delivery_assignment_status as enum (
  'offered', 'accepted', 'rejected', 'expired', 'cancelled',
  'arrived_at_store', 'picked_up', 'arrived_at_customer', 'delivered', 'failed'
);
create type public.payout_status as enum ('pending', 'processing', 'paid', 'failed', 'cancelled');
create type public.store_member_role as enum ('owner', 'manager', 'staff');
create type public.promo_discount_type as enum ('percent', 'fixed');
create type public.support_ticket_status as enum ('open', 'in_progress', 'resolved', 'closed');
create type public.actor_type as enum ('customer', 'merchant', 'rider', 'admin', 'system');

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Integer half-up rounding of amount * bps / 10000. Mirrors applyBps() in @oyoo/domain.
create function public.apply_bps(p_amount bigint, p_bps integer)
returns bigint
language sql
immutable
strict
set search_path = ''
as $$
  select (p_amount * p_bps + 5000) / 10000;
$$;

-- Great-circle distance in whole meters. Mirrors haversineMeters() in @oyoo/domain.
create function public.haversine_meters(lat1 double precision, lng1 double precision,
                                        lat2 double precision, lng2 double precision)
returns integer
language sql
immutable
strict
set search_path = ''
as $$
  select round(2 * 6371008.8 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))::integer;
$$;
