-- Phase 13: notifications in the recipient's language.
--
-- Each person's app language is saved on their profile (`locale`, set by the apps when the language changes).
-- Notifications are still written in English by every RPC/trigger; a BEFORE INSERT trigger rewrites the title and
-- body for Urdu readers from a fixed list of the English templates used in this schema. The push queue reads the
-- stored row after insert, so the in-app inbox and the phone notification both show the translated text.
-- Free text inside a message (restaurant names, order numbers, reasons, support replies, review comments) is kept
-- as written. A message that matches no known template stays in English.

alter table public.profiles
  add column locale text not null default 'en' check (locale in ('en', 'ur'));

-- The existing profiles_update_own policy limits this to the person's own row.
grant update (locale) on public.profiles to authenticated;

create function private.notification_text_ur(p_title text, p_body text, out title text, out body text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  m text[];
  v_main text := p_body;
  v_reason text;
  v_main_ur text;
begin
  -- Titles: fixed texts, then "<label> · <order number>", then templates with a value.
  title := case p_title
    when 'New delivery offer' then 'ڈیلیوری کی نئی پیشکش'
    when 'Delivery reassigned' then 'ڈیلیوری کسی اور کو دے دی گئی'
    when 'Cash deposit recorded' then 'کیش جمع ہونا درج ہو گیا'
    when 'Reply from Oyoo support' then 'Oyoo سپورٹ کا جواب'
    when 'New team member' then 'ٹیم کا نیا رکن'
  end;
  if title is null then
    m := regexp_match(p_title, '^(.+) · (\S+)$');
    if m is not null then
      title := case m[1]
        when 'Order accepted' then 'آرڈر قبول ہو گیا'
        when 'Being prepared' then 'تیار ہو رہا ہے'
        when 'Ready for pickup' then 'پک اپ کے لیے تیار'
        when 'Picked up' then 'رائیڈر نے اٹھا لیا'
        when 'On the way' then 'راستے میں ہے'
        when 'Delivered' then 'پہنچا دیا گیا'
        when 'Order not accepted' then 'آرڈر قبول نہیں ہوا'
        when 'Order cancelled' then 'آرڈر منسوخ'
        when 'Delivery problem' then 'ڈیلیوری میں مسئلہ'
        when 'Delivery cancelled' then 'ڈیلیوری منسوخ'
        when 'Refund issued' then 'رقم واپس کر دی گئی'
      end || ' · ' || m[2];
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
  v_main_ur := case v_main
    when 'A new order is waiting for your confirmation.' then 'ایک نیا آرڈر آپ کی تصدیق کا منتظر ہے۔'
    when 'The restaurant has accepted your order.' then 'ریسٹورنٹ نے آپ کا آرڈر قبول کر لیا ہے۔'
    when 'Your food is being prepared.' then 'آپ کا کھانا تیار ہو رہا ہے۔'
    when 'Your order is ready and waiting for a rider.' then 'آپ کا آرڈر تیار ہے اور رائیڈر کا انتظار ہے۔'
    when 'A rider has picked up your order.' then 'رائیڈر نے آپ کا آرڈر اٹھا لیا ہے۔'
    when 'Your order is on its way.' then 'آپ کا آرڈر راستے میں ہے۔'
    when 'Enjoy your meal!' then 'کھانے کا لطف اٹھائیں!'
    when 'The restaurant could not accept your order.' then 'ریسٹورنٹ آپ کا آرڈر قبول نہیں کر سکا۔'
    when 'Your order has been cancelled.' then 'آپ کا آرڈر منسوخ کر دیا گیا ہے۔'
    when 'We could not complete your delivery. Support will contact you.'
      then 'ہم آپ کی ڈیلیوری مکمل نہیں کر سکے۔ سپورٹ ٹیم آپ سے رابطہ کرے گی۔'
    when 'This delivery is no longer needed.' then 'اس ڈیلیوری کی اب ضرورت نہیں۔'
    when 'This delivery was reassigned by Oyoo support.' then 'Oyoo سپورٹ نے یہ ڈیلیوری کسی اور رائیڈر کو دے دی ہے۔'
    when 'Your refund has been processed. It can take a few days to appear on your statement.'
      then 'آپ کی رقم واپس کر دی گئی ہے۔ اکاؤنٹ میں ظاہر ہونے میں چند دن لگ سکتے ہیں۔'
    when 'A customer rated their order.' then 'ایک کسٹمر نے اپنے آرڈر کی ریٹنگ دی ہے۔'
  end;
  if v_main_ur is not null then
    body := v_main_ur || coalesce(' وجہ: ' || v_reason, '');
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
  m := regexp_match(p_body, '^Oyoo Foods recorded a cash deposit from you\. Reference: (.*)$');
  if m is not null then
    body := 'Oyoo Foods نے آپ کا جمع کروایا ہوا کیش درج کر لیا ہے۔ حوالہ: ' || m[1];
    return;
  end if;
  m := regexp_match(p_body, '^(.+) joined as (owner|manager|staff)\.$');
  if m is not null then
    body := m[1] || ' بطور '
      || case m[2] when 'owner' then 'مالک' when 'manager' then 'مینیجر' else 'اسٹاف' end
      || ' ٹیم میں شامل ہو گئے ہیں۔';
    return;
  end if;

  -- Free text (support replies, review comments) or an unknown template.
  body := p_body;
end;
$$;

create function private.localize_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text record;
begin
  if (select p.locale from public.profiles p where p.id = new.user_id) = 'ur' then
    select * into v_text from private.notification_text_ur(new.title, new.body);
    new.title := v_text.title;
    new.body := v_text.body;
  end if;
  return new;
end;
$$;

create trigger notifications_localize before insert on public.notifications
  for each row execute function private.localize_notification();

revoke execute on function private.notification_text_ur(text, text) from public, anon, authenticated;
revoke execute on function private.localize_notification() from public, anon, authenticated;
