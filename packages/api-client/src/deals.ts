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
