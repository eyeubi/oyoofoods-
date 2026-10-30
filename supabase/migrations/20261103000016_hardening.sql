-- Oyoo Foods: hardening — rate limits, client error reporting, customer support tickets.

-- ---------------------------------------------------------------------------
-- Rate limiting: fixed-window counters per key. A call over the limit raises, which rolls back
-- its own increment, so the caller stays blocked until the window ends. Clients cannot read or
-- write the counters.
-- ---------------------------------------------------------------------------
create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

create function private.check_rate_limit(p_key text, p_max integer, p_window interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seconds double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_seconds) * v_seconds);
  v_hits integer;
begin
  insert into private.rate_limits (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = private.rate_limits.hits + 1
  returning hits into v_hits;
  if v_hits > p_max then
    raise exception 'Too many requests. Please wait a little and try again.'
      using errcode = '54000', hint = 'rate_limited';
  end if;
end;
$$;

-- Who is calling: the user id, or the client IP for anonymous requests (PostgREST header).
create function private.caller_key()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.uid()::text,
    'ip:' || split_part(coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', 'unknown'), ',', 1)
  );
$$;

-- Generic insert throttle for tables clients write directly: TG_ARGV = (name, max, interval).
-- Admins are not throttled.
create function private.throttle_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_admin() then
    perform private.check_rate_limit(tg_argv[0] || ':' || auth.uid()::text, tg_argv[1]::integer, tg_argv[2]::interval);
  end if;
  return new;
end;
$$;
create trigger customer_addresses_throttle before insert on public.customer_addresses
  for each row execute function private.throttle_insert('address', '30', '1 hour');
create trigger verification_documents_throttle before insert on public.verification_documents
  for each row execute function private.throttle_insert('document', '20', '1 day');
create trigger support_ticket_messages_throttle before insert on public.support_ticket_messages
  for each row execute function private.throttle_insert('ticket_message', '60', '1 hour');
create trigger product_categories_throttle before insert on public.product_categories
  for each row execute function private.throttle_insert('menu_category', '100', '1 hour');

-- Quotes: generous for normal browsing, tight for promo-code guessing. Now volatile (it counts).
create or replace function public.quote_order(p_store_id uuid, p_address_id uuid, p_items jsonb,
                                              p_promo_code text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_quote jsonb;
begin
  perform private.require_customer();
  perform private.check_rate_limit('quote:' || auth.uid()::text, 120, interval '10 minutes');
  if nullif(trim(p_promo_code), '') is not null then
    perform private.check_rate_limit('promo:' || auth.uid()::text, 20, interval '10 minutes');
  end if;
  v_quote := private.build_quote(auth.uid(), p_store_id, p_address_id, p_items, p_promo_code);
  -- Internal fields stay server-side.
  return v_quote - 'commission_bps' - 'promo_code_id';
end;
$$;

create or replace function public.register_device_token(p_token text, p_platform text, p_app text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_user() then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  perform private.check_rate_limit('device_token:' || auth.uid()::text, 20, interval '1 hour');
  if char_length(p_token) not between 10 and 512 then
    raise exception 'Invalid token' using errcode = '22023';
  end if;
  insert into public.device_tokens (user_id, token, platform, app)
  values (auth.uid(), p_token, p_platform, p_app)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, app = excluded.app, last_seen_at = now();
end;
$$;

-- Delivery codes: besides 5 attempts per order, at most 15 wrong codes per rider per hour
-- across all orders. Implemented as a wrapper check before the existing logic.
create function private.limit_code_attempts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.failed_attempts > old.failed_attempts and auth.uid() is not null then
    perform private.check_rate_limit('delivery_code:' || auth.uid()::text, 15, interval '1 hour');
  end if;
  return new;
end;
$$;
create trigger order_delivery_codes_limit before update of failed_attempts on public.order_delivery_codes
  for each row execute function private.limit_code_attempts();

-- ---------------------------------------------------------------------------
-- Client error reporting: apps send crashes and unexpected errors; admins read them.
-- ---------------------------------------------------------------------------
create table public.client_errors (
  id bigint generated always as identity primary key,
  app text not null check (app in ('customer', 'rider', 'merchant', 'admin')),
  user_id uuid references public.profiles (id) on delete set null,
  fingerprint text not null,
  message text not null,
  stack text,
  context jsonb not null default '{}'::jsonb,
  platform text,
  app_version text,
  created_at timestamptz not null default now()
);
create index client_errors_recent_idx on public.client_errors (created_at desc);
create index client_errors_fingerprint_idx on public.client_errors (fingerprint, created_at desc);
alter table public.client_errors enable row level security;
grant select on public.client_errors to authenticated;
create policy client_errors_admin_select on public.client_errors for select to authenticated
  using (private.is_admin());

create function public.report_client_error(p_app text, p_message text, p_stack text default null,
                                           p_context jsonb default '{}'::jsonb, p_platform text default null,
                                           p_app_version text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := left(coalesce(nullif(trim(p_message), ''), 'Unknown error'), 1000);
  v_stack text := left(p_stack, 8000);
  v_context jsonb := case when p_context is null or pg_column_size(p_context) > 4000 then '{}'::jsonb else p_context end;
begin
  if p_app not in ('customer', 'rider', 'merchant', 'admin') then
    raise exception 'Unknown app' using errcode = '22023';
  end if;
  perform private.check_rate_limit('client_error:' || private.caller_key(), 30, interval '1 hour');
  insert into public.client_errors (app, user_id, fingerprint, message, stack, context, platform, app_version)
  values (p_app, auth.uid(),
          md5(p_app || '|' || v_message || '|' || coalesce(split_part(v_stack, E'\n', 2), '')),
          v_message, v_stack, v_context, left(p_platform, 20), left(p_app_version, 40));
end;
$$;

-- ---------------------------------------------------------------------------
-- Support tickets from the apps: ticket and first message in one call; replies reopen resolved
-- tickets.
-- ---------------------------------------------------------------------------
create function public.create_support_ticket(p_category text, p_subject text, p_body text,
                                             p_order_id uuid default null)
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
  insert into public.support_tickets (user_id, order_id, category, subject, priority)
  values (auth.uid(), p_order_id, p_category, trim(p_subject),
          case when p_category in ('payment', 'order_issue') and p_order_id is not null then 'high' else 'normal' end)
  returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_id, body) values (v_id, auth.uid(), trim(p_body));
  return v_id;
end;
$$;

create function private.reopen_ticket_on_user_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.support_tickets set status = 'open'
   where id = new.ticket_id and user_id = new.author_id and status = 'resolved';
  return null;
end;
$$;
create trigger support_ticket_messages_reopen after insert on public.support_ticket_messages
  for each row execute function private.reopen_ticket_on_user_reply();

-- Users cannot post on closed tickets.
drop policy support_ticket_messages_insert on public.support_ticket_messages;
create policy support_ticket_messages_insert on public.support_ticket_messages for insert to authenticated
  with check (
    author_id = (select auth.uid()) and private.is_active_user() and (
      private.is_admin()
      or (not is_internal and exists (
        select 1 from public.support_tickets t
        where t.id = ticket_id and t.user_id = (select auth.uid()) and t.status <> 'closed'))
    )
  );

-- ---------------------------------------------------------------------------
-- Housekeeping
-- ---------------------------------------------------------------------------
create function private.prune_operational_data()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.rate_limits where window_start < now() - interval '2 days';
  delete from public.client_errors where created_at < now() - interval '30 days';
$$;

revoke all on private.rate_limits from public, anon, authenticated;
revoke execute on function private.check_rate_limit(text, integer, interval) from public, anon, authenticated;
revoke execute on function private.caller_key() from public, anon, authenticated;
revoke execute on function private.throttle_insert() from public, anon, authenticated;
revoke execute on function private.limit_code_attempts() from public, anon, authenticated;
revoke execute on function private.reopen_ticket_on_user_reply() from public, anon, authenticated;
revoke execute on function private.prune_operational_data() from public, anon, authenticated;
revoke execute on function public.report_client_error(text, text, text, jsonb, text, text) from public;
revoke execute on function public.create_support_ticket(text, text, text, uuid) from public, anon;
grant execute on function public.report_client_error(text, text, text, jsonb, text, text) to anon, authenticated;
grant execute on function public.create_support_ticket(text, text, text, uuid) to authenticated;

do $jobs$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('oyoo-prune-operational', '17 3 * * *', 'select private.prune_operational_data()');
  end if;
exception when others then
  raise notice 'cron scheduling skipped: %', sqlerrm;
end;
$jobs$;
