-- Oyoo Foods: identity — profiles, roles, rider profiles, addresses, audit log, auth helpers.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 100),
  email text,
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_url text,
  status public.account_status not null default 'active',
  status_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
create index user_roles_role_idx on public.user_roles (role);

create table public.rider_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  approval_status public.approval_status not null default 'pending',
  approval_note text,
  vehicle_type text check (vehicle_type in ('bicycle', 'scooter', 'motorbike', 'car', 'on_foot')),
  vehicle_plate text check (char_length(vehicle_plate) <= 20),
  is_online boolean not null default false,
  last_online_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rider_profiles_online_idx on public.rider_profiles (is_online) where is_online;
create trigger rider_profiles_updated_at before update on public.rider_profiles
  for each row execute function private.set_updated_at();

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  line1 text not null check (char_length(line1) between 3 and 200),
  line2 text check (char_length(line2) <= 200),
  city text not null check (char_length(city) between 2 and 100),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  instructions text check (char_length(instructions) <= 500),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_addresses_user_idx on public.customer_addresses (user_id);
create unique index customer_addresses_one_default on public.customer_addresses (user_id) where is_default;
create trigger customer_addresses_updated_at before update on public.customer_addresses
  for each row execute function private.set_updated_at();

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

-- Audit logs are append-only, even for the table owner's normal code paths.
create function private.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function private.prevent_mutation();

-- ---------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so RLS policies can call them without
-- recursive policy evaluation; each only reveals facts about the calling user.
-- ---------------------------------------------------------------------------

create function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'
  );
$$;

create function private.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.user_id = auth.uid() and r.role = p_role and p.status = 'active'
  );
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin');
$$;

create function private.is_approved_rider()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('rider') and exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = auth.uid() and rp.approval_status = 'approved'
  );
$$;

create function private.write_audit(p_action text, p_entity_type text, p_entity_id text,
                                    p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sign-up: create a profile and the requested (non-admin) role.
-- ---------------------------------------------------------------------------

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role public.app_role;
  v_phone text := v_meta ->> 'phone';
begin
  -- Admin can never be requested at sign-up; unknown values fall back to customer.
  v_role := case v_meta ->> 'requested_role'
              when 'rider' then 'rider'::public.app_role
              when 'merchant' then 'merchant'::public.app_role
              else 'customer'::public.app_role
            end;

  insert into public.profiles (id, full_name, email, phone)
  values (
    new.id,
    left(nullif(trim(v_meta ->> 'full_name'), ''), 100),
    new.email,
    case when v_phone ~ '^\+[1-9][0-9]{7,14}$' then v_phone end
  );

  insert into public.user_roles (user_id, role) values (new.id, v_role);

  if v_role = 'rider' then
    insert into public.rider_profiles (user_id) values (new.id);
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

-- ---------------------------------------------------------------------------
-- Self-service RPCs
-- ---------------------------------------------------------------------------

-- Any active user may add the unprivileged customer role to themselves
-- (e.g. a rider who also wants to order food).
create function public.ensure_customer_role()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.is_active_user() then
    raise exception 'Account is not active' using errcode = '42501';
  end if;
  insert into public.user_roles (user_id, role) values (auth.uid(), 'customer')
  on conflict do nothing;
end;
$$;

-- Returns the caller's roles and account state; used by every app at sign-in.
create function public.get_my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'status', p.status,
    'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id = p.id), '[]'::jsonb),
    'rider_approval', (select rp.approval_status from public.rider_profiles rp where rp.user_id = p.id)
  )
  from public.profiles p
  where p.id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Admin RPCs (authorization enforced inside each function)
-- ---------------------------------------------------------------------------

create function public.admin_set_account_status(p_user_id uuid, p_status public.account_status,
                                                p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_user_id = auth.uid() then
    raise exception 'Administrators cannot change their own account status' using errcode = '42501';
  end if;
  update public.profiles set status = p_status, status_reason = p_reason where id = p_user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if p_status <> 'active' then
    update public.rider_profiles set is_online = false where user_id = p_user_id;
  end if;
  perform private.write_audit('account.status_changed', 'profile', p_user_id::text,
    jsonb_build_object('status', p_status, 'reason', p_reason));
end;
$$;

create function public.admin_set_rider_approval(p_user_id uuid, p_status public.approval_status,
                                                p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.rider_profiles
     set approval_status = p_status,
         approval_note = p_note,
         is_online = case when p_status = 'approved' then is_online else false end
   where user_id = p_user_id;
  if not found then
    raise exception 'Rider not found' using errcode = 'P0002';
  end if;
  perform private.write_audit('rider.approval_changed', 'rider', p_user_id::text,
    jsonb_build_object('status', p_status, 'note', p_note));
end;
$$;

create function public.admin_grant_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  insert into public.user_roles (user_id, role, granted_by) values (p_user_id, p_role, auth.uid())
  on conflict do nothing;
  if p_role = 'rider' then
    insert into public.rider_profiles (user_id) values (p_user_id) on conflict do nothing;
  end if;
  perform private.write_audit('role.granted', 'profile', p_user_id::text, jsonb_build_object('role', p_role));
end;
$$;

create function public.admin_revoke_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_user_id = auth.uid() and p_role = 'admin' then
    raise exception 'Administrators cannot revoke their own admin role' using errcode = '42501';
  end if;
  delete from public.user_roles where user_id = p_user_id and role = p_role;
  perform private.write_audit('role.revoked', 'profile', p_user_id::text, jsonb_build_object('role', p_role));
end;
$$;
