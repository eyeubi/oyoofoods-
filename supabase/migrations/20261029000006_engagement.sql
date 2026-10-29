-- Oyoo Foods: engagement — promo redemptions, reviews, notifications, device tokens, support.

create table public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete cascade,
  discount_amount bigint not null check (discount_amount >= 0),
  created_at timestamptz not null default now()
);
create index promo_redemptions_user_idx on public.promo_redemptions (promo_code_id, user_id);

-- One verified review per delivered order (enforced by the submit_review RPC).
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 1000),
  rider_rating smallint check (rider_rating between 1 and 5),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index reviews_store_idx on public.reviews (store_id, created_at desc) where not is_hidden;

create function private.refresh_store_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid := coalesce(new.store_id, old.store_id);
begin
  update public.stores s
     set rating_avg = coalesce((select round(avg(r.rating)::numeric, 2) from public.reviews r where r.store_id = v_store and not r.is_hidden), 0),
         rating_count = (select count(*) from public.reviews r where r.store_id = v_store and not r.is_hidden)
   where s.id = v_store;
  return null;
end;
$$;
create trigger reviews_refresh_rating after insert or update or delete on public.reviews
  for each row execute function private.refresh_store_rating();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios', 'android', 'web')),
  app text not null check (app in ('customer', 'rider', 'merchant', 'admin')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  category text not null check (category in ('order_issue', 'payment', 'delivery', 'account', 'merchant', 'rider', 'other')),
  subject text not null check (char_length(subject) between 3 and 150),
  status public.support_ticket_status not null default 'open',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_user_idx on public.support_tickets (user_id, created_at desc);
create index support_tickets_open_idx on public.support_tickets (created_at) where status in ('open', 'in_progress');
create trigger support_tickets_updated_at before update on public.support_tickets
  for each row execute function private.set_updated_at();

create table public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 5000),
  -- Internal notes are visible to admins only.
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index support_ticket_messages_ticket_idx on public.support_ticket_messages (ticket_id, created_at);
