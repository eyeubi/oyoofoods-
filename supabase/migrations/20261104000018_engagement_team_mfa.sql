-- Oyoo Foods: ratings and reviews, restaurant team invitations, admin MFA enforcement.

-- ---------------------------------------------------------------------------
-- Reviews: one per delivered order, within 14 days, by the ordering customer. Restaurants may
-- reply once (editable). Riders get an average rating from rider_rating.
-- ---------------------------------------------------------------------------
alter table public.reviews
  add column merchant_reply text check (char_length(merchant_reply) <= 1000),
  add column merchant_replied_at timestamptz;

alter table public.rider_profiles
  add column rating_avg numeric(3, 2) not null default 0,
  add column rating_count integer not null default 0;

create function public.submit_review(p_order_id uuid, p_rating integer, p_rider_rating integer default null,
                                     p_comment text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_id uuid;
begin
  perform private.require_customer();
  select * into v_order from public.orders where id = p_order_id and customer_id = auth.uid();
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'You can rate an order once it has been delivered' using errcode = '22023';
  end if;
  if v_order.delivered_at < now() - interval '14 days' then
    raise exception 'Reviews can be left up to 14 days after delivery' using errcode = '22023';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or (p_rider_rating is not null and p_rider_rating not between 1 and 5) then
    raise exception 'Ratings are 1 to 5 stars' using errcode = '22023';
  end if;
  if char_length(p_comment) > 1000 then
    raise exception 'Comments can be up to 1000 characters' using errcode = '22023';
  end if;
  begin
    insert into public.reviews (order_id, customer_id, store_id, rating, rider_rating, comment)
    values (p_order_id, auth.uid(), v_order.store_id, p_rating, p_rider_rating, nullif(trim(p_comment), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You have already reviewed this order' using errcode = '23505';
  end;
  return v_id;
end;
$$;

create function public.merchant_reply_review(p_review_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid;
begin
  select store_id into v_store from public.reviews where id = p_review_id;
  if not found or not private.is_store_member(v_store, '{owner,manager}') then
    raise exception 'Review not found' using errcode = 'P0002';
  end if;
  if char_length(trim(coalesce(p_reply, ''))) not between 1 and 1000 then
    raise exception 'Replies are 1 to 1000 characters' using errcode = '22023';
  end if;
  update public.reviews set merchant_reply = trim(p_reply), merchant_replied_at = now() where id = p_review_id;
end;
$$;

-- Public review list for a store: first name only, hidden reviews excluded.
create function public.store_reviews(p_store_id uuid, p_limit integer default 20, p_before timestamptz default null)
returns table (id uuid, rating smallint, comment text, author text, created_at timestamptz,
               merchant_reply text, merchant_replied_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, split_part(coalesce(p.full_name, 'Customer'), ' ', 1),
         r.created_at, r.merchant_reply, r.merchant_replied_at
  from public.reviews r
  join public.profiles p on p.id = r.customer_id
  where r.store_id = p_store_id and not r.is_hidden and private.is_store_public(p_store_id)
    and (p_before is null or r.created_at < p_before)
  order by r.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

create function private.refresh_rider_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider uuid;
begin
  select d.rider_id into v_rider from public.delivery_assignments d
   where d.order_id = coalesce(new.order_id, old.order_id) and d.status = 'delivered'
   order by d.delivered_at desc limit 1;
  if v_rider is null then
    return null;
  end if;
  update public.rider_profiles rp
     set rating_avg = coalesce((
           select round(avg(r.rider_rating)::numeric, 2) from public.reviews r
           join public.delivery_assignments d on d.order_id = r.order_id and d.status = 'delivered'
           where d.rider_id = v_rider and r.rider_rating is not null and not r.is_hidden), 0),
         rating_count = (
           select count(*) from public.reviews r
           join public.delivery_assignments d on d.order_id = r.order_id and d.status = 'delivered'
           where d.rider_id = v_rider and r.rider_rating is not null and not r.is_hidden)
   where rp.user_id = v_rider;
  return null;
end;
$$;
create trigger reviews_refresh_rider_rating after insert or update or delete on public.reviews
  for each row execute function private.refresh_rider_rating();

-- The restaurant hears about new reviews.
create function private.notify_store_of_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'order.review', 'New ' || new.rating || '★ review',
         coalesce(left(new.comment, 140), 'A customer rated their order.'),
         jsonb_build_object('order_id', new.order_id, 'review_id', new.id)
  from public.store_members m where m.store_id = new.store_id and m.role in ('owner', 'manager');
  return null;
end;
$$;
create trigger reviews_notify_store after insert on public.reviews
  for each row execute function private.notify_store_of_review();

-- 'order.review' alerts belong to the merchant app.
create or replace function private.notification_app(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_type like 'delivery.%' or p_type like 'rider.%' then 'rider'
    when p_type in ('order.new', 'order.review') or p_type like 'store.%' then 'merchant'
    else 'customer'
  end;
$$;

-- ---------------------------------------------------------------------------
-- Restaurant team: owners invite managers and staff by email; the invitee accepts in the
-- merchant app after signing in with that email. Nothing reveals whether an email has an account.
-- ---------------------------------------------------------------------------
create table public.store_invitations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.store_member_role not null check (role in ('manager', 'staff')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create unique index store_invitations_one_pending on public.store_invitations (store_id, email) where status = 'pending';
create index store_invitations_email_idx on public.store_invitations (email) where status = 'pending';
alter table public.store_invitations enable row level security;
grant select on public.store_invitations to authenticated;
create policy store_invitations_select on public.store_invitations for select to authenticated
  using (private.is_store_member(store_id, '{owner}') or private.is_admin());

create function public.merchant_invite_member(p_store_id uuid, p_email text, p_role public.store_member_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_id uuid;
begin
  if not private.is_store_member(p_store_id, '{owner}') then
    raise exception 'Only the store owner can invite team members' using errcode = '42501';
  end if;
  perform private.check_rate_limit('invite:' || auth.uid()::text, 20, interval '1 day');
  if p_role not in ('manager', 'staff') then
    raise exception 'Choose manager or staff' using errcode = '22023';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_members m join public.profiles p on p.id = m.user_id
             where m.store_id = p_store_id and lower(p.email) = v_email) then
    raise exception 'That person is already on your team' using errcode = '23505';
  end if;
  update public.store_invitations set status = 'revoked'
   where store_id = p_store_id and email = v_email and status = 'pending';
  insert into public.store_invitations (store_id, email, role, invited_by)
  values (p_store_id, v_email, p_role, auth.uid())
  returning id into v_id;
  perform private.write_audit('store.member_invited', 'store', p_store_id::text,
    jsonb_build_object('email', v_email, 'role', p_role));
  return v_id;
end;
$$;

create function public.merchant_revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.store_invitations i set status = 'revoked'
   where i.id = p_invitation_id and i.status = 'pending' and private.is_store_member(i.store_id, '{owner}');
  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Pending invitations for the signed-in user's own email.
create function public.my_store_invitations()
returns table (id uuid, store_id uuid, store_name text, role public.store_member_role, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.store_id, s.name, i.role, i.expires_at
  from public.store_invitations i
  join public.stores s on s.id = i.store_id
  join public.profiles p on p.id = auth.uid()
  where i.status = 'pending' and i.expires_at > now() and i.email = lower(p.email)
  order by i.created_at desc;
$$;

create function public.accept_store_invitation(p_invitation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.store_invitations;
  v_email text;
begin
  if auth.uid() is null or not private.is_active_user() then
    raise exception 'Please sign in' using errcode = '42501';
  end if;
  select lower(email) into v_email from public.profiles where id = auth.uid();
  select * into v_inv from public.store_invitations
   where id = p_invitation_id and status = 'pending' and expires_at > now() and email = v_email
   for update;
  if not found then
    raise exception 'This invitation is no longer valid' using errcode = 'P0002';
  end if;
  insert into public.store_members (store_id, user_id, role) values (v_inv.store_id, auth.uid(), v_inv.role)
  on conflict (store_id, user_id) do nothing;
  insert into public.user_roles (user_id, role) values (auth.uid(), 'merchant') on conflict do nothing;
  update public.store_invitations set status = 'accepted', accepted_by = auth.uid() where id = v_inv.id;
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'store.member_joined', 'New team member',
         coalesce((select full_name from public.profiles where id = auth.uid()), v_email) || ' joined as ' || v_inv.role || '.',
         jsonb_build_object('store_id', v_inv.store_id)
  from public.store_members m where m.store_id = v_inv.store_id and m.role = 'owner';
  return v_inv.store_id;
end;
$$;

-- Team list for owners (store_members RLS shows owners only their own row's peers' ids, not names).
create function public.merchant_team(p_store_id uuid)
returns table (user_id uuid, full_name text, email text, role public.store_member_role, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_store_member(p_store_id, '{owner}') then
    raise exception 'Store not found' using errcode = 'P0002';
  end if;
  return query
  select m.user_id, p.full_name, p.email, m.role, m.created_at
  from public.store_members m join public.profiles p on p.id = m.user_id
  where m.store_id = p_store_id
  order by (m.role = 'owner') desc, m.created_at;
end;
$$;

create function public.merchant_update_member(p_store_id uuid, p_user_id uuid, p_role public.store_member_role default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_store_member(p_store_id, '{owner}') then
    raise exception 'Only the store owner can change the team' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own membership' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_members where store_id = p_store_id and user_id = p_user_id and role = 'owner') then
    raise exception 'Owners cannot be changed here' using errcode = '22023';
  end if;
  if p_role is null then
    delete from public.store_members where store_id = p_store_id and user_id = p_user_id;
  elsif p_role in ('manager', 'staff') then
    update public.store_members set role = p_role where store_id = p_store_id and user_id = p_user_id;
  else
    raise exception 'Choose manager or staff' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Team member not found' using errcode = 'P0002';
  end if;
  perform private.write_audit(case when p_role is null then 'store.member_removed' else 'store.member_role_changed' end,
    'store', p_store_id::text, jsonb_build_object('user_id', p_user_id, 'role', p_role));
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin MFA. When required, admin privileges need an MFA-verified session (JWT aal = 'aal2').
-- It can only be switched on from a session that is already aal2, so nobody locks themselves out.
-- ---------------------------------------------------------------------------
alter table public.platform_settings add column admin_mfa_required boolean not null default false;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin')
     and (not coalesce((select s.admin_mfa_required from public.platform_settings s), false)
          or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2');
$$;

create function private.guard_admin_mfa_setting()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.admin_mfa_required and not old.admin_mfa_required
     and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and auth.uid() is not null then
    raise exception 'Set up two-step verification for your own account before requiring it' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger platform_settings_guard_mfa before update of admin_mfa_required on public.platform_settings
  for each row execute function private.guard_admin_mfa_setting();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function private.refresh_rider_rating() from public, anon, authenticated;
revoke execute on function private.notify_store_of_review() from public, anon, authenticated;
revoke execute on function private.guard_admin_mfa_setting() from public, anon, authenticated;
revoke execute on function public.submit_review(uuid, integer, integer, text) from public, anon;
revoke execute on function public.merchant_reply_review(uuid, text) from public, anon;
revoke execute on function public.store_reviews(uuid, integer, timestamptz) from public;
revoke execute on function public.merchant_invite_member(uuid, text, public.store_member_role) from public, anon;
revoke execute on function public.merchant_revoke_invitation(uuid) from public, anon;
revoke execute on function public.my_store_invitations() from public, anon;
revoke execute on function public.accept_store_invitation(uuid) from public, anon;
revoke execute on function public.merchant_team(uuid) from public, anon;
revoke execute on function public.merchant_update_member(uuid, uuid, public.store_member_role) from public, anon;
grant execute on function public.submit_review(uuid, integer, integer, text) to authenticated;
grant execute on function public.merchant_reply_review(uuid, text) to authenticated;
grant execute on function public.store_reviews(uuid, integer, timestamptz) to anon, authenticated;
grant execute on function public.merchant_invite_member(uuid, text, public.store_member_role) to authenticated;
grant execute on function public.merchant_revoke_invitation(uuid) to authenticated;
grant execute on function public.my_store_invitations() to authenticated;
grant execute on function public.accept_store_invitation(uuid) to authenticated;
grant execute on function public.merchant_team(uuid) to authenticated;
grant execute on function public.merchant_update_member(uuid, uuid, public.store_member_role) to authenticated;
