-- Oyoo Foods: in-app account deletion (Google Play / App Store requirement) and legal links.
--
-- Deleting an account removes or anonymizes personal data and makes sign-in impossible. Orders,
-- payments and ledger entries are financial records and are kept, without the person's name,
-- phone or street address. Accounts with work in progress, store owners and admins are refused
-- with a reason (owners must hand over or close their store with support first).

alter table public.platform_settings
  add column privacy_policy_url text check (privacy_policy_url ~ '^https://'),
  add column terms_url text check (terms_url ~ '^https://'),
  add column support_email text check (support_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

create function public.delete_my_account(p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_placeholder text;
begin
  if v_uid is null then
    raise exception 'Please sign in' using errcode = '42501';
  end if;
  if p_confirm is distinct from 'DELETE' then
    raise exception 'Type DELETE to confirm' using errcode = '22023';
  end if;
  perform private.check_rate_limit('delete_account:' || v_uid::text, 5, interval '1 hour');
  if private.has_role('admin') then
    raise exception 'Administrator accounts are removed by another administrator' using errcode = '42501';
  end if;
  if exists (select 1 from public.store_members where user_id = v_uid and role = 'owner') then
    raise exception 'You own a restaurant. Contact support to transfer or close it before deleting your account.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where customer_id = v_uid
             and status in ('pending_payment', 'placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way')) then
    raise exception 'You have an order in progress. You can delete your account once it is finished.' using errcode = '22023';
  end if;
  if exists (select 1 from public.delivery_assignments where rider_id = v_uid
             and status in ('offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer')) then
    raise exception 'Finish your current delivery before deleting your account.' using errcode = '22023';
  end if;
  if exists (select 1 from public.refunds r join public.orders o on o.id = r.order_id
             where o.customer_id = v_uid and r.status = 'pending') then
    raise exception 'A refund for you is still being processed. Please wait until it is complete.' using errcode = '22023';
  end if;

  -- Personal data that is not a financial record goes away.
  delete from public.customer_addresses where user_id = v_uid;
  delete from public.device_tokens where user_id = v_uid;
  delete from public.rider_locations where rider_id = v_uid;
  delete from public.notifications where user_id = v_uid;
  delete from public.store_members where user_id = v_uid;
  delete from public.verification_documents where owner_id = v_uid and store_id is null;
  update public.rider_profiles set is_online = false, vehicle_plate = null, approval_status = 'suspended',
         approval_note = 'Account deleted' where user_id = v_uid;

  -- Financial records stay, without contact details.
  update public.orders
     set contact_name = null, contact_phone = null, delivery_instructions = null,
         delivery_address_line = 'Removed (account deleted)'
   where customer_id = v_uid;
  update public.reviews set comment = null where customer_id = v_uid;
  update public.support_ticket_messages m set body = '[removed]'
    from public.support_tickets t where t.id = m.ticket_id and t.user_id = v_uid and m.author_id = v_uid;

  -- Sign-in becomes impossible: no email, phone, password or social identities remain.
  v_placeholder := 'deleted-' || v_uid::text || '@deleted.invalid';
  update auth.users
     set email = v_placeholder, phone = null, encrypted_password = null,
         raw_user_meta_data = '{}'::jsonb, email_change = null, email_change_token_new = null,
         confirmation_token = null, recovery_token = null
   where id = v_uid;
  delete from auth.identities where user_id = v_uid;
  -- Hosted Supabase also has sessions/refresh tokens and a ban column; clear them where present.
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using v_uid;
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    execute 'delete from auth.refresh_tokens where user_id = $1::text' using v_uid;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'update auth.users set banned_until = ''infinity'' where id = $1' using v_uid;
  end if;

  update public.profiles
     set full_name = 'Deleted user', email = null, phone = null, avatar_url = null,
         status = 'deleted', status_reason = 'Deleted by the user'
   where id = v_uid;
  perform private.write_audit('account.deleted', 'profile', v_uid::text, '{}'::jsonb);
end;
$$;

revoke execute on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Support from every app: tickets remember which app they came from, so replies notify that app
-- ('support.reply' → customer, 'rider.support_reply' → rider, 'store.support_reply' → merchant).
-- ---------------------------------------------------------------------------
alter table public.support_tickets
  add column app text not null default 'customer' check (app in ('customer', 'rider', 'merchant'));

drop function public.create_support_ticket(text, text, text, uuid);
create function public.create_support_ticket(p_category text, p_subject text, p_body text,
                                             p_order_id uuid default null, p_app text default 'customer')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not private.is_active_user() then
    raise exception 'Please sign in to contact support' using errcode = '42501';
  end if;
  perform private.check_rate_limit('ticket:' || auth.uid()::text, 10, interval '1 day');
  if p_app not in ('customer', 'rider', 'merchant') then
    raise exception 'Unknown app' using errcode = '22023';
  end if;
  if p_category not in ('order_issue', 'payment', 'delivery', 'account', 'merchant', 'rider', 'other') then
    raise exception 'Choose a topic' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_subject, ''))) not between 3 and 150 then
    raise exception 'Subject must be 3–150 characters' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 5000 then
    raise exception 'Describe the problem (up to 5000 characters)' using errcode = '22023';
  end if;
  if p_order_id is not null and not private.can_view_order(p_order_id) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  insert into public.support_tickets (user_id, order_id, category, subject, priority, app)
  values (auth.uid(), p_order_id, p_category, trim(p_subject),
          case when p_category in ('payment', 'order_issue') and p_order_id is not null then 'high' else 'normal' end,
          p_app)
  returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_id, body) values (v_id, auth.uid(), trim(p_body));
  return v_id;
end;
$$;
revoke execute on function public.create_support_ticket(text, text, text, uuid, text) from public, anon;
grant execute on function public.create_support_ticket(text, text, text, uuid, text) to authenticated;

create or replace function private.notify_ticket_reply()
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
    values (v_ticket.user_id,
            case v_ticket.app when 'rider' then 'rider.support_reply' when 'merchant' then 'store.support_reply'
                              else 'support.reply' end,
            'Reply from Oyoo support', left(new.body, 200),
            jsonb_build_object('ticket_id', v_ticket.id));
    if v_ticket.status = 'open' then
      update public.support_tickets set status = 'in_progress' where id = v_ticket.id;
    end if;
  end if;
  return null;
end;
$$;
