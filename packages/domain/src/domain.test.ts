import { describe, expect, it } from 'vitest';
import {
  applyBps,
  calculateCommission,
  calculateDeliveryFee,
  calculateOrderTotals,
  calculatePromoDiscount,
  calculateRiderFee,
  canTransition,
  formatMoney,
  haversineMeters,
  isTerminalStatus,
  nextStatusesFor,
  ORDER_TRANSITIONS,
} from './index';

describe('order state machine', () => {
  it('allows the happy path with the correct actors', () => {
    expect(canTransition('placed', 'accepted', 'merchant')).toBe(true);
    expect(canTransition('accepted', 'preparing', 'merchant')).toBe(true);
    expect(canTransition('preparing', 'ready_for_pickup', 'merchant')).toBe(true);
    expect(canTransition('ready_for_pickup', 'picked_up', 'rider')).toBe(true);
    expect(canTransition('picked_up', 'on_the_way', 'rider')).toBe(true);
    expect(canTransition('on_the_way', 'delivered', 'rider')).toBe(true);
  });

  it('rejects skipped steps and wrong actors', () => {
    expect(canTransition('placed', 'delivered', 'admin')).toBe(false);
    expect(canTransition('preparing', 'delivered', 'merchant')).toBe(false);
    expect(canTransition('on_the_way', 'delivered', 'merchant')).toBe(false);
    expect(canTransition('placed', 'accepted', 'customer')).toBe(false);
    expect(canTransition('accepted', 'cancelled', 'customer')).toBe(false);
    expect(canTransition('pending_payment', 'placed', 'customer')).toBe(false);
  });

  it('has no transitions out of terminal states', () => {
    for (const t of ORDER_TRANSITIONS) expect(isTerminalStatus(t.from)).toBe(false);
    expect(nextStatusesFor('delivered', 'admin')).toEqual([]);
  });

  it('has no duplicate transitions', () => {
    const keys = ORDER_TRANSITIONS.map((t) => `${t.from}>${t.to}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('pricing', () => {
  it('applyBps rounds half up with integers only', () => {
    expect(applyBps(1000, 1500)).toBe(150);
    expect(applyBps(333, 5000)).toBe(167); // 166.5 -> 167
    expect(applyBps(0, 1700)).toBe(0);
    expect(() => applyBps(10.5, 100)).toThrow(RangeError);
    expect(() => applyBps(-1, 100)).toThrow(RangeError);
  });

  const rule = {
    baseFee: 200,
    perKmFee: 50,
    includedMeters: 2000,
    maxDistanceMeters: 10000,
    freeDeliveryThreshold: 5000,
  };

  it('calculates distance-based delivery fees', () => {
    expect(calculateDeliveryFee(rule, 1500, 1000)).toEqual({ ok: true, fee: 200 });
    expect(calculateDeliveryFee(rule, 4500, 1000)).toEqual({ ok: true, fee: 325 }); // 200 + 2.5km*50
    expect(calculateDeliveryFee(rule, 4500, 5000)).toEqual({ ok: true, fee: 0 });
    expect(calculateDeliveryFee(rule, 10001, 1000)).toEqual({ ok: false, reason: 'out_of_range' });
  });

  it('caps promo discounts and enforces minimum subtotal', () => {
    const pct = {
      discountType: 'percent' as const,
      value: 2000,
      maxDiscount: 300,
      minSubtotal: 1000,
    };
    expect(calculatePromoDiscount(pct, 999)).toBe(0);
    expect(calculatePromoDiscount(pct, 1000)).toBe(200);
    expect(calculatePromoDiscount(pct, 5000)).toBe(300);
    const fixed = { discountType: 'fixed' as const, value: 800, maxDiscount: null, minSubtotal: 0 };
    expect(calculatePromoDiscount(fixed, 500)).toBe(500); // never exceeds subtotal
  });

  it('computes totals with tax on the discounted subtotal', () => {
    expect(
      calculateOrderTotals({
        subtotal: 2000,
        discount: 200,
        deliveryFee: 300,
        serviceFee: 50,
        taxBps: 1000,
      }),
    ).toEqual({
      subtotal: 2000,
      discount: 200,
      deliveryFee: 300,
      serviceFee: 50,
      tax: 180,
      total: 2330,
    });
  });

  it('computes commission on the discounted subtotal', () => {
    expect(calculateCommission(2000, 200, 1500)).toEqual({
      base: 1800,
      commission: 270,
      merchantNet: 1530,
    });
  });

  it('computes rider pay from base and per-km fees, rounding half-up', () => {
    expect(calculateRiderFee(150, 30, 0)).toBe(150);
    expect(calculateRiderFee(150, 30, 2550)).toBe(227); // 76.5 -> 77
    expect(calculateRiderFee(0, 0, 9000)).toBe(0);
    expect(() => calculateRiderFee(150, 30, -1)).toThrow(RangeError);
  });
});

describe('formatting and geo', () => {
  it('formats minor units', () => {
    expect(formatMoney(12345, 'USD', 'en-US')).toBe('$123.45');
    expect(formatMoney(500, 'JPY', 'en-US')).toBe('¥500');
    // Rupees are stored in paisa but shown whole unless there are paisa.
    // Intl puts a non-breaking space after the symbol.
    expect(formatMoney(119900, 'PKR', 'en-PK').replace(/\s/, ' ')).toBe('Rs 1,199');
    expect(formatMoney(119950, 'PKR', 'en-PK').replace(/\s/, ' ')).toBe('Rs 1,199.50');
    expect(formatMoney(-50000, 'PKR', 'en-US')).toBe('-Rs 500');
  });

  it('computes haversine distance', () => {
    expect(haversineMeters(0, 0, 0, 0)).toBe(0);
    const d = haversineMeters(24.8607, 67.0011, 24.8707, 67.0011); // ~1.11 km
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1120);
  });
});
