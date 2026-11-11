-- Oyoo Foods: "kitchen busy" mode (Phase 22).
-- During a rush any team member can add 10, 20 or 30 minutes to the restaurant's preparation time for
-- 30, 60 or 120 minutes. The extra time is added to prep_time_minutes itself, so every estimate that
-- already uses it (restaurant list, checkout, delivery estimate, scheduled-order reminders, the answer
-- clock) follows without change; a job takes it off again when the time is up. While busy, the normal
-- preparation time cannot be edited, so the restore is always exact.

alter table public.stores
  add column busy_extra_minutes integer not null default 0 check (busy_extra_minutes between 0 and 60),
  add column busy_until timestamptz,
  add check ((busy_extra_minutes = 0) = (busy_until is null));

create function private.guard_prep_time_while_busy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.prep_time_minutes is distinct from old.prep_time_minutes and old.busy_extra_minutes > 0
     and coalesce(current_setting('oyoo.busy_change', true), '') <> 'on' then
    raise exception 'End busy mode before changing the preparation time' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger stores_guard_prep_time_while_busy before update of prep_time_minutes on public.stores
  for each row execute function private.guard_prep_time_while_busy();

-- Sets (or ends, with 0 extra minutes) busy mode. Returns the store's prep time and busy state.
create function public.merchant_set_busy(p_store_id uuid, p_extra_minutes integer, p_for_minutes integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores;
begin
  if not private.is_store_member(p_store_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_extra_minutes is null or p_extra_minutes not in (0, 10, 20, 30)
     or (p_extra_minutes > 0 and (p_for_minutes is null or p_for_minutes not in (30, 60, 120))) then
    raise exception 'Choose 10, 20 or 30 extra minutes for 30, 60 or 120 minutes' using errcode = '22023';
  end if;
  perform private.check_rate_limit('busy:' || auth.uid()::text, 30, interval '10 minutes');
  perform set_config('oyoo.busy_change', 'on', true);
  update public.stores
     set prep_time_minutes = least(180, prep_time_minutes - busy_extra_minutes + p_extra_minutes),
         busy_extra_minutes = p_extra_minutes,
         busy_until = case when p_extra_minutes > 0 then now() + make_interval(mins => p_for_minutes) end
   where id = p_store_id
  returning * into v_store;
  perform set_config('oyoo.busy_change', 'off', true);
  perform private.write_audit(case when p_extra_minutes > 0 then 'store.busy_on' else 'store.busy_off' end,
    'store', p_store_id::text, jsonb_build_object('extra_minutes', p_extra_minutes, 'for_minutes', p_for_minutes));
  return jsonb_build_object('prep_time_minutes', v_store.prep_time_minutes,
                            'busy_extra_minutes', v_store.busy_extra_minutes, 'busy_until', v_store.busy_until);
end;
$$;

-- Every minute: busy mode whose time is up is taken off again.
create function private.end_expired_busy_mode()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform set_config('oyoo.busy_change', 'on', true);
  update public.stores
     set prep_time_minutes = greatest(1, prep_time_minutes - busy_extra_minutes),
         busy_extra_minutes = 0, busy_until = null
   where busy_extra_minutes > 0 and busy_until <= now();
  get diagnostics n = row_count;
  perform set_config('oyoo.busy_change', 'off', true);
  return n;
end;
$$;

revoke execute on function private.end_expired_busy_mode() from public, anon, authenticated;
revoke execute on function public.merchant_set_busy(uuid, integer, integer) from public, anon;
grant execute on function public.merchant_set_busy(uuid, integer, integer) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('oyoo-end-busy-mode', '* * * * *', 'select private.end_expired_busy_mode()');
  end if;
end;
$$;
