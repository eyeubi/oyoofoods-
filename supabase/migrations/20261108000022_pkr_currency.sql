-- Oyoo Foods: launch currency is the Pakistani rupee (PKR).
--
-- Money stays in integer minor units (paisa, 1 rupee = 100 paisa), which is what Safepay expects.
-- Apps show whole rupees ("Rs 1,199") unless an amount has paisa.
--
-- One-time conversion: databases still on USD had their amounts entered as US cents
-- (1199 = $11.99). Those are rescaled ×100 so the same figure reads as rupees (119900 = Rs 1,199),
-- and every currency column becomes PKR. On a fresh database this only switches the setting.

alter table public.platform_settings alter column currency set default 'PKR';

do $$
begin
  if (select currency from public.platform_settings) <> 'USD' then
    return;
  end if;

  -- Ledger rows are append-only; this conversion is the one sanctioned rewrite.
  alter table public.financial_ledger_entries disable trigger ledger_append_only;

  update public.platform_settings
     set currency = 'PKR', service_fee = service_fee * 100, rider_base_fee = rider_base_fee * 100,
         rider_per_km_fee = rider_per_km_fee * 100;
  update public.service_areas
     set base_fee = base_fee * 100, per_km_fee = per_km_fee * 100,
         free_delivery_threshold = free_delivery_threshold * 100;
  update public.stores set min_order_amount = min_order_amount * 100 where min_order_amount <> 0;
  update public.products set price = price * 100;
  update public.product_variants set price = price * 100;
  update public.product_addons set price = price * 100;
  update public.promo_codes
     set value = case when discount_type = 'fixed' then value * 100 else value end,
         max_discount = max_discount * 100, min_subtotal = min_subtotal * 100;

  update public.orders
     set currency = 'PKR', subtotal = subtotal * 100, discount_total = discount_total * 100,
         delivery_fee = delivery_fee * 100, service_fee = service_fee * 100,
         tax_total = tax_total * 100, total = total * 100;
  update public.order_items
     set unit_price = unit_price * 100, addons_unit_total = addons_unit_total * 100,
         line_total = line_total * 100;
  update public.order_item_addons set price = price * 100;
  update public.payments set currency = 'PKR', amount = amount * 100;
  update public.refunds set amount = amount * 100;
  update public.promo_redemptions set discount_amount = discount_amount * 100;
  update public.delivery_assignments set rider_fee = rider_fee * 100;
  update public.commission_records
     set base_amount = base_amount * 100, commission_amount = commission_amount * 100,
         merchant_net = merchant_net * 100;
  update public.financial_ledger_entries set currency = 'PKR', amount = amount * 100;
  update public.merchant_payouts
     set currency = 'PKR', gross_amount = gross_amount * 100,
         commission_amount = commission_amount * 100, refund_amount = refund_amount * 100,
         adjustment_amount = adjustment_amount * 100, net_amount = net_amount * 100;
  update public.rider_payouts
     set currency = 'PKR', delivery_earnings = delivery_earnings * 100, tips = tips * 100,
         incentives = incentives * 100, deductions = deductions * 100, net_amount = net_amount * 100;

  alter table public.financial_ledger_entries enable trigger ledger_append_only;
end;
$$;
