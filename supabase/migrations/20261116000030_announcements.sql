-- Oyoo Foods: announcements from admins (Phase 21).
-- An admin sends a short message to all customers, riders or restaurant teams (or everyone), e.g.
-- "Deliveries are slower because of snowfall". Each person gets it in the app's notification list
-- and as a push, in Urdu when they read Urdu and an Urdu text was given. Every send is recorded.

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('customers', 'riders', 'merchants', 'everyone')),
  title_en text not null check (char_length(title_en) between 1 and 80),
  body_en text not null check (char_length(body_en) between 1 and 300),
  title_ur text check (char_length(title_ur) between 1 and 80),
  body_ur text check (char_length(body_ur) between 1 and 300),
  recipients integer not null default 0,
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  check ((title_ur is null) = (body_ur is null))
);
alter table public.announcements enable row level security;
grant select on public.announcements to authenticated;
create policy announcements_admin_select on public.announcements for select to authenticated
  using (private.is_admin());

create function public.admin_send_announcement(p_audience text, p_title_en text, p_body_en text,
                                               p_title_ur text default null, p_body_ur text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title_en text := nullif(trim(p_title_en), '');
  v_body_en text := nullif(trim(p_body_en), '');
  v_title_ur text := nullif(trim(p_title_ur), '');
  v_body_ur text := nullif(trim(p_body_ur), '');
  v_id uuid;
  v_count integer;
begin
  perform private.require_admin();
  if p_audience is null or p_audience not in ('customers', 'riders', 'merchants', 'everyone') then
    raise exception 'Choose who should receive the announcement' using errcode = '22023';
  end if;
  if v_title_en is null or v_body_en is null or char_length(v_title_en) > 80 or char_length(v_body_en) > 300 then
    raise exception 'Write an English title (up to 80 characters) and message (up to 300)' using errcode = '22023';
  end if;
  if (v_title_ur is null) <> (v_body_ur is null) or char_length(v_title_ur) > 80 or char_length(v_body_ur) > 300 then
    raise exception 'Give both an Urdu title and message, or neither' using errcode = '22023';
  end if;
  perform private.check_rate_limit('announcement:' || auth.uid()::text, 5, interval '1 hour');

  insert into public.announcements (audience, title_en, body_en, title_ur, body_ur, sent_by)
  values (p_audience, v_title_en, v_body_en, v_title_ur, v_body_ur, auth.uid())
  returning id into v_id;

  -- One notification per person per app; the type decides which app shows it.
  with targets as (
    select distinct r.user_id,
           case r.role when 'rider' then 'rider.announcement'
                       when 'merchant' then 'store.announcement'
                       else 'announcement' end as type,
           p.locale
    from public.user_roles r
    join public.profiles p on p.id = r.user_id and p.status = 'active'
    where (r.role = 'customer' and p_audience in ('customers', 'everyone'))
       or (r.role = 'rider' and p_audience in ('riders', 'everyone'))
       or (r.role = 'merchant' and p_audience in ('merchants', 'everyone'))
  ), sent as (
    insert into public.notifications (user_id, type, title, body, data)
    select t.user_id, t.type,
           case when t.locale = 'ur' and v_title_ur is not null then v_title_ur else v_title_en end,
           case when t.locale = 'ur' and v_body_ur is not null then v_body_ur else v_body_en end,
           jsonb_build_object('announcement_id', v_id)
    from targets t
    returning 1
  )
  select count(*) into v_count from sent;

  update public.announcements set recipients = v_count where id = v_id;
  perform private.write_audit('announcement.sent', 'announcement', v_id::text,
    jsonb_build_object('audience', p_audience, 'recipients', v_count));
  return jsonb_build_object('id', v_id, 'recipients', v_count);
end;
$$;

revoke execute on function public.admin_send_announcement(text, text, text, text, text) from public, anon;
grant execute on function public.admin_send_announcement(text, text, text, text, text) to authenticated;
