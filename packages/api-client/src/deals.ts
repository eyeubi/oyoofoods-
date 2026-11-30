import type { MinorUnits } from '@oyoo/types';
import { toErrorMessage, type OyooClient, type Result } from './core';

/** A restaurant's automatic deal: a percentage off the food, paid for by the restaurant. */
export interface StoreDeal {
  store_id: string;
  /** 500–5000 (5–50 %). */
  percent_bps: number;
  min_subtotal: MinorUnits;
  max_discount: MinorUnits | null;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  blocked_by_admin: boolean;
}

/** How a deal applied to a checkout quote. */
export interface QuoteDeal {
  percent_bps: number;
  min_subtotal: MinorUnits;
  max_discount: MinorUnits | null;
  ends_at: string | null;
  applied: boolean;
  amount: MinorUnits;
  /** True when the deal was bigger than the promo code the customer entered, which was not used. */
  promo_replaced?: boolean;
}

const COLUMNS =
  'store_id, percent_bps, min_subtotal, max_discount, starts_at, ends_at, is_active, blocked_by_admin';

function toDeal(row: Record<string, unknown>): StoreDeal {
  return {
    ...(row as unknown as StoreDeal),
    min_subtotal: Number(row.min_subtotal),
    max_discount: row.max_discount === null ? null : Number(row.max_discount),
  };
}

/** True while a deal is on, allowed and inside its time window. */
export function isDealLive(deal: StoreDeal, now = new Date()): boolean {
  return (
    deal.is_active &&
    !deal.blocked_by_admin &&
    new Date(deal.starts_at) <= now &&
    (deal.ends_at === null || new Date(deal.ends_at) > now)
  );
}

/** Live deals by restaurant id (customers see only live deals of approved restaurants). */
export async function listLiveDeals(client: OyooClient): Promise<Result<Map<string, StoreDeal>>> {
  const { data, error } = await client
    .from('store_deals')
    .select(COLUMNS)
    .eq('is_active', true)
    .eq('blocked_by_admin', false);
  if (error) return { ok: false, error: toErrorMessage(error) };
  const deals = (data ?? [])
    .map((r) => toDeal(r as Record<string, unknown>))
    .filter((d) => isDealLive(d));
  return { ok: true, data: new Map(deals.map((d) => [d.store_id, d])) };
}

/** The restaurant's deal for its own team, whether on or off; null when it never had one. */
export async function getStoreDeal(
  client: OyooClient,
  storeId: string,
): Promise<Result<StoreDeal | null>> {
  const { data, error } = await client
    .from('store_deals')
    .select(COLUMNS)
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data ? toDeal(data as Record<string, unknown>) : null };
}

export async function saveStoreDeal(
  client: OyooClient,
  input: {
    storeId: string;
    percentBps: number;
    minSubtotal: MinorUnits;
    maxDiscount: MinorUnits | null;
    endsAt: string | null;
    active: boolean;
  },
): Promise<Result<StoreDeal>> {
  const { data, error } = await client.rpc('merchant_save_deal', {
    p_store_id: input.storeId,
    p_percent_bps: input.percentBps,
    p_min_subtotal: input.minSubtotal,
    p_max_discount: input.maxDiscount,
    p_ends_at: input.endsAt,
    p_active: input.active,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: toDeal(data as Record<string, unknown>) };
}

// ---------------------------------------------------------------------------
// Item deals: a discount on one item of a menu, separate from the restaurant's deal on everything.

/** True while an item's discount is set and has not ended (same rule as the server). */
export function isItemDealLive(percentBps: number | null, endsAt: string | null, now = new Date()): boolean {
  return percentBps !== null && (endsAt === null || new Date(endsAt) > now);
}

/**
 * The price after an item discount, rounded to whole rupees (100 paisa) the way the server does
 * (private.item_deal_price).
 */
export function itemDealPrice(price: MinorUnits, percentBps: number | null): MinorUnits {
  if (!percentBps) return price;
  const off = price - Math.floor((price * percentBps + 5000) / 10000);
  return Math.floor((off + 50) / 100) * 100;
}

/** An item on discount, for the home screen. */
export interface ItemDeal {
  product_id: string;
  store_id: string;
  name: string;
  image_url: string | null;
  /** Menu price (the lowest available size when the item has sizes). */
  list_price: MinorUnits;
  /** Price after the discount. */
  price: MinorUnits;
  /** Whole percent, e.g. 20. */
  percent: number;
  ends_at: string | null;
  has_sizes: boolean;
}

/** Items on discount at the given restaurants (those delivering to the customer), biggest first. */
export async function listItemDeals(
  client: OyooClient,
  storeIds: string[],
  limit = 20,
): Promise<Result<ItemDeal[]>> {
  if (!storeIds.length) return { ok: true, data: [] };
  const { data, error } = await client
    .from('products')
    .select('id, store_id, name, image_url, price, deal_percent_bps, deal_ends_at, product_variants(price, is_available)')
    .in('store_id', storeIds)
    .eq('is_archived', false)
    .eq('is_available', true)
    .not('deal_percent_bps', 'is', null)
    .order('deal_percent_bps', { ascending: false })
    .limit(limit * 2);
  if (error) return { ok: false, error: toErrorMessage(error) };
  const now = new Date();
  const items = ((data ?? []) as Array<Record<string, unknown>>)
    .filter((p) => isItemDealLive(p.deal_percent_bps as number | null, p.deal_ends_at as string | null, now))
    .map((p): ItemDeal => {
      const sizes = ((p.product_variants as Array<{ price: number; is_available: boolean }>) ?? []).filter(
        (v) => v.is_available,
      );
      const list = sizes.length ? Math.min(...sizes.map((v) => Number(v.price))) : Number(p.price);
      const bps = Number(p.deal_percent_bps);
      return {
        product_id: p.id as string,
        store_id: p.store_id as string,
        name: p.name as string,
        image_url: (p.image_url as string | null) ?? null,
        list_price: list,
        price: itemDealPrice(list, bps),
        percent: Math.round(bps / 100),
        ends_at: (p.deal_ends_at as string | null) ?? null,
        has_sizes: sizes.length > 0,
      };
    });
  return { ok: true, data: items.slice(0, limit) };
}

/** Owners and managers put a discount on one item; `percentBps` null takes it off. */
export async function setItemDeal(
  client: OyooClient,
  input: { productId: string; percentBps: number | null; endsAt: string | null },
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_set_item_deal', {
    p_product_id: input.productId,
    p_percent_bps: input.percentBps,
    p_ends_at: input.endsAt,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}
