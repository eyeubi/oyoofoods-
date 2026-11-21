-- Oyoo Food: the brand name is "Oyoo Food" (was "Oyoo Foods") in messages the database sends
-- (Phase 28). Functions copied from migrations 011, 013, 027 and 028 with only the name changed.
-- Notifications already sent keep their text.

create or replace function private.check_store_media()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_store_media_url(new.logo_url, new.id) or not private.is_store_media_url(new.cover_url, new.id) then
    raise exception 'Images must be uploaded through Oyoo Food' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function private.check_product_media()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_store_media_url(new.image_url, new.store_id) then
    raise exception 'Images must be uploaded through Oyoo Food' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.admin_record_cash_deposit(p_rider_id uuid, p_amount bigint, p_reference text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outstanding bigint;
  v_tx uuid;
begin
  perform private.require_admin();
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than zero' using errcode = '22023';
  end if;
  if nullif(trim(p_reference), '') is null then
    raise exception 'A receipt or reference is required' using errcode = '22023';
  end if;
  -- Serialize deposits per rider so two admins cannot record the same cash twice.
  perform pg_advisory_xact_lock(hashtext('oyoo.cash.' || p_rider_id::text));
  select coalesce(-sum(amount), 0) into v_outstanding from public.financial_ledger_entries
   where account_type = 'cash_clearing' and account_id = p_rider_id;
  if p_amount > v_outstanding then
    raise exception 'The rider only holds % in cash', v_outstanding using errcode = '22023';
  end if;
  v_tx := private.post_ledger_transaction(null, (select currency from public.platform_settings), jsonb_build_array(
    jsonb_build_object('account_type', 'cash_clearing', 'account_id', p_rider_id, 'amount', p_amount,
                       'entry_type', 'cash_deposit', 'description', trim(p_reference)),
    jsonb_build_object('account_type', 'platform_cash', 'account_id', null, 'amount', -p_amount,
                       'entry_type', 'cash_deposit', 'description', trim(p_reference))
  ));
  perform private.write_audit('rider.cash_deposit', 'rider', p_rider_id::text,
    jsonb_build_object('amount', p_amount, 'reference', trim(p_reference), 'transaction_id', v_tx));
  insert into public.notifications (user_id, type, title, body, data)
  values (p_rider_id, 'rider.cash_deposit', 'Cash deposit recorded',
          'Oyoo Food recorded a cash deposit from you. Reference: ' || trim(p_reference),
          jsonb_build_object('amount', p_amount, 'transaction_id', v_tx));
  return v_tx;
end;
$$;

create or replace function public.merchant_save_deal(p_store_id uuid, p_percent_bps integer, p_min_subtotal bigint default 0,
                                          p_max_discount bigint default null, p_ends_at timestamptz default null,
                                          p_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deal public.store_deals;
begin
  if not private.is_store_member(p_store_id, array['owner', 'manager']::public.store_member_role[]) then
    raise exception 'Only the owner or a manager can change deals' using errcode = '42501';
  end if;
  perform private.check_rate_limit('deal:' || auth.uid()::text, 30, interval '10 minutes');
  if p_percent_bps is null or p_percent_bps < 500 or p_percent_bps > 5000 or p_percent_bps % 100 <> 0 then
    raise exception 'A deal must be 5 to 50 percent off, in whole percent' using errcode = '22023';
  end if;
  if coalesce(p_min_subtotal, 0) < 0 or (p_max_discount is not null and p_max_discount <= 0) then
    raise exception 'Invalid input' using errcode = '22023';
  end if;
  if p_active and p_ends_at is not null and p_ends_at <= now() + interval '5 minutes' then
    raise exception 'Choose an end time in the future' using errcode = '22023';
  end if;
  if p_active and exists (select 1 from public.store_deals where store_id = p_store_id and blocked_by_admin) then
    raise exception 'Oyoo Food has turned off deals for this restaurant. Please contact support.' using errcode = '42501';
  end if;

  insert into public.store_deals as d (store_id, percent_bps, min_subtotal, max_discount, starts_at, ends_at,
                                       is_active, updated_by)
  values (p_store_id, p_percent_bps, coalesce(p_min_subtotal, 0), p_max_discount, now(), p_ends_at, p_active,
          auth.uid())
  on conflict (store_id) do update
    set percent_bps = excluded.percent_bps, min_subtotal = excluded.min_subtotal,
        max_discount = excluded.max_discount, starts_at = least(d.starts_at, now()),
        ends_at = excluded.ends_at, is_active = excluded.is_active, updated_by = excluded.updated_by
  returning * into v_deal;
  perform private.write_audit(case when p_active then 'deal.saved' else 'deal.turned_off' end, 'store', p_store_id::text,
    jsonb_build_object('percent_bps', p_percent_bps, 'min_subtotal', p_min_subtotal, 'max_discount', p_max_discount,
                       'ends_at', p_ends_at));
  return to_jsonb(v_deal);
end;
$$;

create or replace function public.admin_set_deal_blocked(p_store_id uuid, p_blocked boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_blocked and nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  update public.store_deals set blocked_by_admin = p_blocked, is_active = case when p_blocked then false else is_active end
   where store_id = p_store_id;
  if not found then
    raise exception 'This restaurant has no deal' using errcode = 'P0002';
  end if;
  perform private.write_audit(case when p_blocked then 'deal.blocked' else 'deal.allowed' end, 'store',
    p_store_id::text, jsonb_build_object('reason', p_reason));
  insert into public.notifications (user_id, type, title, body, data)
  select m.user_id, 'store.deal',
         case when p_blocked then 'Your deal was turned off' else 'You can run deals again' end,
         case when p_blocked then 'Oyoo Food turned off your restaurant deal. Reason: ' || trim(p_reason)
              else 'Oyoo Food allowed deals for your restaurant again.' end,
         jsonb_build_object('store_id', p_store_id)
  from public.store_members m where m.store_id = p_store_id and m.role in ('owner', 'manager');
end;
$$;

create or replace function private.notification_text_ur(p_title text, p_body text, out title text, out body text)
language plpgsql
stable
set search_path = ''
as $$
declare
  m text[];
  v_main text := p_body;
  v_reason text;
  v_main_ur text;
begin
  -- Titles: a known text, then "<label> · <order number>", then templates with a value.
  select t.ur into title from private.notification_texts_ur t where t.en = p_title;
  if title is null then
    m := regexp_match(p_title, '^(.+) · (\S+)$');
    if m is not null then
      select t.ur || ' · ' || m[2] into title from private.notification_texts_ur t where t.en = m[1];
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^New order (\S+)$');
    if m is not null then
      title := 'نیا آرڈر ' || m[1];
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^Start scheduled order (\S+)$');
    if m is not null then
      title := 'شیڈول آرڈر ' || m[1] || ' کی تیاری شروع کریں';
    end if;
  end if;
  if title is null then
    m := regexp_match(p_title, '^New ([1-5])★ review$');
    if m is not null then
      title := 'نیا ' || m[1] || '★ ریویو';
    end if;
  end if;
  title := coalesce(title, p_title);

  -- Bodies: an optional " Reason: …" suffix is kept as written after an Urdu label.
  m := regexp_match(p_body, '^(.*?) Reason: (.*)$');
  if m is not null then
    v_main := m[1];
    v_reason := m[2];
  end if;
  select t.ur into v_main_ur from private.notification_texts_ur t where t.en = v_main;
  if v_main_ur is not null then
    -- Fixed reasons written by the system are translated too; reasons typed by people stay as written.
    body := v_main_ur || coalesce(' وجہ: ' || coalesce((select t.ur from private.notification_texts_ur t
                                                       where t.en = v_reason), v_reason), '');
    return;
  end if;

  -- Templates with values; these never carry a reason suffix, so match the whole body.
  m := regexp_match(p_body, '^Pickup at (.+)\. Respond within (\d+) seconds\.$');
  if m is not null then
    body := m[1] || ' سے پک اپ۔ ' || m[2] || ' سیکنڈ میں جواب دیں۔';
    return;
  end if;
  m := regexp_match(p_body, '^Due at (\d\d:\d\d)\. Time to start preparing\.$');
  if m is not null then
    body := 'ڈیلیوری کا وقت ' || m[1] || ' ہے۔ تیاری شروع کر دیں۔';
    return;
  end if;
  m := regexp_match(p_body, '^It was cancelled because nobody accepted it in (\d+) minutes\.$');
  if m is not null then
    body := 'یہ منسوخ ہو گیا کیونکہ ' || m[1] || ' منٹ میں کسی نے اسے قبول نہیں کیا۔';
    return;
  end if;
  m := regexp_match(p_body, '^It was due to be ready at (\d\d:\d\d)\.$');
  if m is not null then
    body := 'اسے ' || m[1] || ' تک تیار ہونا تھا۔';
    return;
  end if;
  m := regexp_match(p_body, '^Oyoo Food recorded a cash deposit from you\. Reference: (.*)$');
  if m is not null then
    body := 'Oyoo Food نے آپ کا جمع کروایا ہوا کیش درج کر لیا ہے۔ حوالہ: ' || m[1];
    return;
  end if;
  m := regexp_match(p_body, '^(.+) joined as (owner|manager|staff)\.$');
  if m is not null then
    body := m[1] || ' بطور '
      || case m[2] when 'owner' then 'مالک' when 'manager' then 'مینیجر' else 'اسٹاف' end
      || ' ٹیم میں شامل ہو گئے ہیں۔';
    return;
  end if;

  -- Free text (support replies, review comments, chat) or an unknown template.
  body := p_body;
end;
$$;

-- Urdu texts keyed by the English message.
update private.notification_texts_ur
   set en = replace(en, 'Oyoo Foods', 'Oyoo Food'), ur = replace(ur, 'Oyoo Foods', 'Oyoo Food')
 where en like '%Oyoo Foods%' or ur like '%Oyoo Foods%';
