-- Oyoo Foods: catalog — service areas, stores, members, hours, menus, verification documents.

-- A service area is a circular delivery zone that also carries its delivery-fee rule.
create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  city text not null,
  center_lat double precision not null check (center_lat between -90 and 90),
  center_lng double precision not null check (center_lng between -180 and 180),
  radius_meters integer not null check (radius_meters > 0),
  is_active boolean not null default true,
  base_fee bigint not null default 0 check (base_fee >= 0),
  per_km_fee bigint not null default 0 check (per_km_fee >= 0),
  included_meters integer not null default 0 check (included_meters >= 0),
  max_distance_meters integer not null check (max_distance_meters > 0),
  free_delivery_threshold bigint check (free_delivery_threshold >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger service_areas_updated_at before update on public.service_areas
  for each row execute function private.set_updated_at();

create table public.store_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  icon text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description text check (char_length(description) <= 1000),
  logo_url text,
  cover_url text,
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  address_line text not null,
  city text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  timezone text not null default 'UTC',
  service_area_id uuid references public.service_areas (id) on delete set null,
  status public.approval_status not null default 'pending',
  approval_note text,
  is_open boolean not null default true,
  temporarily_closed_until timestamptz,
  prep_time_minutes integer not null default 20 check (prep_time_minutes between 1 and 180),
  min_order_amount bigint not null default 0 check (min_order_amount >= 0),
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stores_status_idx on public.stores (status);
create index stores_service_area_idx on public.stores (service_area_id);
create index stores_name_trgm_idx on public.stores using gin (name extensions.gin_trgm_ops);
create trigger stores_updated_at before update on public.stores
  for each row execute function private.set_updated_at();

-- Keeps each store attached to the nearest active service area containing it.
create function private.assign_store_service_area()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select a.id into new.service_area_id
  from public.service_areas a
  where a.is_active
    and public.haversine_meters(a.center_lat, a.center_lng, new.latitude, new.longitude) <= a.radius_meters
  order by public.haversine_meters(a.center_lat, a.center_lng, new.latitude, new.longitude)
  limit 1;
  return new;
end;
$$;
create trigger stores_assign_service_area before insert or update of latitude, longitude on public.stores
  for each row execute function private.assign_store_service_area();

-- Commercial terms are kept apart from the publicly readable stores table. Admin-only.
-- No row means the platform default commission applies.
create table public.store_commission_overrides (
  store_id uuid primary key references public.stores (id) on delete cascade,
  commission_bps integer not null check (commission_bps between 0 and 10000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.store_category_links (
  store_id uuid not null references public.stores (id) on delete cascade,
  category_id uuid not null references public.store_categories (id) on delete cascade,
  primary key (store_id, category_id)
);
create index store_category_links_category_idx on public.store_category_links (category_id);

create table public.store_members (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.store_member_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index store_members_user_idx on public.store_members (user_id);

-- Opening hours in the store's local timezone. closes_at < opens_at means the slot crosses midnight.
create table public.store_hours (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6), -- 0 = Sunday
  opens_at time not null,
  closes_at time not null,
  check (opens_at <> closes_at),
  unique (store_id, day_of_week, opens_at)
);

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (store_id, name),
  unique (id, store_id)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  category_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  image_url text,
  price bigint not null check (price >= 0),
  is_available boolean not null default true,
  is_archived boolean not null default false,
  -- Null = stock not tracked (typical for restaurants). Otherwise decremented at checkout.
  stock_quantity integer check (stock_quantity >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A product's category must belong to the same store.
  foreign key (category_id, store_id) references public.product_categories (id, store_id)
    on delete set null (category_id)
);
create index products_store_idx on public.products (store_id) where not is_archived;
create index products_category_idx on public.products (category_id);
create index products_name_trgm_idx on public.products using gin (name extensions.gin_trgm_ops);
create trigger products_updated_at before update on public.products
  for each row execute function private.set_updated_at();

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- Absolute price for this variant; replaces the product's base price.
  price bigint not null check (price >= 0),
  is_available boolean not null default true,
  sort_order integer not null default 0,
  unique (product_id, name)
);

create table public.product_addon_groups (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= 1),
  sort_order integer not null default 0,
  check (min_select <= max_select),
  unique (product_id, name)
);

create table public.product_addons (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.product_addon_groups (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  price bigint not null default 0 check (price >= 0),
  is_available boolean not null default true,
  sort_order integer not null default 0,
  unique (group_id, name)
);
create index product_addons_group_idx on public.product_addons (group_id);

-- KYC documents for riders and stores; files live in the private `documents` bucket.
create table public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid references public.stores (id) on delete cascade,
  doc_type text not null check (doc_type in (
    'national_id', 'driving_license', 'vehicle_registration', 'business_license',
    'tax_certificate', 'food_permit', 'other')),
  storage_path text not null,
  status public.approval_status not null default 'pending',
  review_note text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index verification_documents_owner_idx on public.verification_documents (owner_id);
create index verification_documents_pending_idx on public.verification_documents (created_at) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Store helpers
-- ---------------------------------------------------------------------------

create function private.is_store_member(p_store_id uuid,
                                        p_roles public.store_member_role[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('merchant') and exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  );
$$;

create function private.is_store_public(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.stores s where s.id = p_store_id and s.status = 'approved');
$$;

-- True when an approved store is accepting orders at p_at (store-local opening hours).
-- A store with no hours rows is treated as open whenever its is_open toggle is on.
create function public.is_store_open(p_store_id uuid, p_at timestamptz default now())
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.stores;
  v_local timestamp;
  v_dow smallint;
  v_time time;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.status <> 'approved' or not v_store.is_open then
    return false;
  end if;
  if v_store.temporarily_closed_until is not null and v_store.temporarily_closed_until > p_at then
    return false;
  end if;
  if not exists (select 1 from public.store_hours h where h.store_id = p_store_id) then
    return true;
  end if;

  v_local := p_at at time zone v_store.timezone;
  v_dow := extract(dow from v_local)::smallint;
  v_time := v_local::time;

  return exists (
    select 1 from public.store_hours h
    where h.store_id = p_store_id and (
      -- Same-day slot
      (h.opens_at < h.closes_at and h.day_of_week = v_dow and v_time >= h.opens_at and v_time < h.closes_at)
      -- Overnight slot, evening part (today)
      or (h.opens_at > h.closes_at and h.day_of_week = v_dow and v_time >= h.opens_at)
      -- Overnight slot, after-midnight part (started yesterday)
      or (h.opens_at > h.closes_at and h.day_of_week = (v_dow + 6) % 7 and v_time < h.closes_at)
    )
  );
end;
$$;

-- Approve, reject or suspend a store.
create function public.admin_set_store_status(p_store_id uuid, p_status public.approval_status,
                                              p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.stores set status = p_status, approval_note = p_note where id = p_store_id;
  if not found then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  perform private.write_audit('store.status_changed', 'store', p_store_id::text,
    jsonb_build_object('status', p_status, 'note', p_note));
end;
$$;

-- Pass null to remove the override and fall back to the platform default.
create function public.admin_set_store_commission(p_store_id uuid, p_commission_bps integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer;
begin
  perform private.require_admin();
  if not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  select commission_bps into v_old from public.store_commission_overrides where store_id = p_store_id for update;
  if p_commission_bps is null then
    delete from public.store_commission_overrides where store_id = p_store_id;
  else
    insert into public.store_commission_overrides (store_id, commission_bps, updated_by)
    values (p_store_id, p_commission_bps, auth.uid())
    on conflict (store_id) do update
      set commission_bps = excluded.commission_bps, updated_by = excluded.updated_by, updated_at = now();
  end if;
  perform private.write_audit('store.commission_changed', 'store', p_store_id::text,
    jsonb_build_object('old_bps', v_old, 'new_bps', p_commission_bps));
end;
$$;

-- Merchant onboarding: a user with the merchant role registers a store (pending approval)
-- and becomes its owner. Admin approval is required before it is visible to customers.
create function public.register_store(p_name text, p_address_line text, p_city text,
                                      p_latitude double precision, p_longitude double precision,
                                      p_phone text default null, p_description text default null,
                                      p_timezone text default 'UTC')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_slug text;
begin
  if not private.has_role('merchant') then
    raise exception 'Merchant role required' using errcode = '42501';
  end if;
  if (select count(*) from public.store_members where user_id = auth.uid() and role = 'owner') >= 5 then
    raise exception 'Store limit reached' using errcode = '54000';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown timezone %', p_timezone using errcode = '22023';
  end if;

  v_slug := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'store'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  insert into public.stores (name, slug, description, phone, address_line, city, latitude, longitude,
                             timezone, created_by)
  values (trim(p_name), v_slug, p_description, p_phone, p_address_line, p_city, p_latitude, p_longitude,
          p_timezone, auth.uid())
  returning id into v_store_id;

  insert into public.store_members (store_id, user_id, role) values (v_store_id, auth.uid(), 'owner');
  perform private.write_audit('store.registered', 'store', v_store_id::text, jsonb_build_object('name', p_name));
  return v_store_id;
end;
$$;
