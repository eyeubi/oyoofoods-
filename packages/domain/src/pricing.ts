import type { MinorUnits, PromoDiscountType } from '@oyoo/types';

// Integer-only money math. Every function here has an equivalent in SQL
// (supabase/migrations/*_pricing.sql); the server result is always authoritative.

/** Rounds `amount * bps / 10000` half-up for non-negative integers. */
export function applyBps(amount: MinorUnits, bps: number): MinorUnits {
  assertNonNegativeInt(amount, 'amount');
  assertNonNegativeInt(bps, 'bps');
  return Math.floor((amount * bps + 5000) / 10000);
}

export interface DeliveryFeeRule {
  baseFee: MinorUnits;
  perKmFee: MinorUnits;
  includedMeters: number;
  maxDistanceMeters: number;
  freeDeliveryThreshold: MinorUnits | null;
}

export type DeliveryFeeResult =
  { ok: true; fee: MinorUnits } | { ok: false; reason: 'out_of_range' };

export function calculateDeliveryFee(
  rule: DeliveryFeeRule,
  distanceMeters: number,
  subtotal: MinorUnits,
): DeliveryFeeResult {
  assertNonNegativeInt(distanceMeters, 'distanceMeters');
  if (distanceMeters > rule.maxDistanceMeters) return { ok: false, reason: 'out_of_range' };
  if (rule.freeDeliveryThreshold !== null && subtotal >= rule.freeDeliveryThreshold) {
    return { ok: true, fee: 0 };
  }
  const extraMeters = Math.max(0, distanceMeters - rule.includedMeters);
  const distanceFee = Math.floor((rule.perKmFee * extraMeters + 500) / 1000);
  return { ok: true, fee: rule.baseFee + distanceFee };
}

export interface PromoRule {
  discountType: PromoDiscountType;
  /** Basis points for 'percent' (1000 = 10%), minor units for 'fixed'. */
  value: number;
  maxDiscount: MinorUnits | null;
  minSubtotal: MinorUnits;
}

export function calculatePromoDiscount(rule: PromoRule, subtotal: MinorUnits): MinorUnits {
  assertNonNegativeInt(subtotal, 'subtotal');
  if (subtotal < rule.minSubtotal) return 0;
  let discount = rule.discountType === 'percent' ? applyBps(subtotal, rule.value) : rule.value;
  if (rule.maxDiscount !== null) discount = Math.min(discount, rule.maxDiscount);
  return Math.min(discount, subtotal);
}

export interface OrderTotalsInput {
  subtotal: MinorUnits;
  discount: MinorUnits;
  deliveryFee: MinorUnits;
  serviceFee: MinorUnits;
  taxBps: number;
}

export interface OrderTotals {
  subtotal: MinorUnits;
  discount: MinorUnits;
  deliveryFee: MinorUnits;
  serviceFee: MinorUnits;
  tax: MinorUnits;
  total: MinorUnits;
}

/** Tax is charged on the discounted item subtotal only (not on fees). */
export function calculateOrderTotals(input: OrderTotalsInput): OrderTotals {
  const discount = Math.min(input.discount, input.subtotal);
  const tax = applyBps(input.subtotal - discount, input.taxBps);
  return {
    subtotal: input.subtotal,
    discount,
    deliveryFee: input.deliveryFee,
    serviceFee: input.serviceFee,
    tax,
    total: input.subtotal - discount + input.deliveryFee + input.serviceFee + tax,
  };
}

/** Platform commission is charged on the discounted item subtotal. */
export function calculateCommission(
  subtotal: MinorUnits,
  discount: MinorUnits,
  commissionBps: number,
) {
  const base = subtotal - Math.min(discount, subtotal);
  const commission = applyBps(base, commissionBps);
  return { base, commission, merchantNet: base - commission };
}

/**
 * Rider pay for one delivery: base fee plus a per-km fee on the store-to-customer distance,
 * rounded half-up. Mirrors private.rider_fee in SQL.
 */
export function calculateRiderFee(
  baseFee: MinorUnits,
  perKmFee: MinorUnits,
  distanceMeters: number,
): MinorUnits {
  assertNonNegativeInt(baseFee, 'baseFee');
  assertNonNegativeInt(perKmFee, 'perKmFee');
  assertNonNegativeInt(distanceMeters, 'distanceMeters');
  return baseFee + Math.floor((perKmFee * distanceMeters + 500) / 1000);
}

function assertNonNegativeInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${value}`);
  }
}
