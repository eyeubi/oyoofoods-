-- Oyoo Food: discounted item prices are rounded to whole rupees (Rs 839, not Rs 839.30), so menus
-- and receipts show clean prices. Amounts are in paisa (100 per rupee); half a rupee rounds up.
create or replace function private.item_deal_price(p_product public.products, p_price bigint)
returns bigint
language sql
stable
set search_path = ''
as $$
  select case when public.item_deal_active(p_product.deal_percent_bps, p_product.deal_ends_at)
              then ((p_price - public.apply_bps(p_price, p_product.deal_percent_bps)) + 50) / 100 * 100
              else p_price end;
$$;
