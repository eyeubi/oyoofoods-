import { describe, expect, it } from 'vitest';
import { estimateArrival, travelMinutes } from './eta';

const NOW = Date.parse('2026-11-06T12:00:00Z');
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

describe('travelMinutes', () => {
  it('is 4 minutes per km, rounded down, 10 when unknown', () => {
    expect(travelMinutes(1500)).toBe(6);
    expect(travelMinutes(999)).toBe(3);
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(null)).toBe(10);
  });
});

describe('estimateArrival', () => {
  it('uses the stored estimate before pickup', () => {
    expect(estimateArrival({ estimatedDeliveryAt: at(25), pickedUp: false, now: NOW })).toEqual({
      at: new Date(at(25)),
      late: false,
    });
  });

  it('uses a fresh rider position after pickup', () => {
    const r = estimateArrival({
      estimatedDeliveryAt: at(20),
      pickedUp: true,
      riderMetersAway: 2600,
      riderLocationAt: at(-1),
      now: NOW,
    });
    expect(r).toEqual({ at: new Date(at(10)), late: false });
    // A stale position falls back to the stored estimate; a rider next door is still a minute away.
    expect(
      estimateArrival({
        estimatedDeliveryAt: at(20),
        pickedUp: true,
        riderMetersAway: 2600,
        riderLocationAt: at(-10),
        now: NOW,
      })?.at,
    ).toEqual(new Date(at(20)));
    expect(
      estimateArrival({
        estimatedDeliveryAt: at(20),
        pickedUp: true,
        riderMetersAway: 50,
        riderLocationAt: at(0),
        now: NOW,
      })?.at,
    ).toEqual(new Date(at(1)));
  });

  it('is late 10 minutes after the estimate and never shows a time in the past', () => {
    expect(estimateArrival({ estimatedDeliveryAt: at(-5), pickedUp: false, now: NOW })).toEqual({
      at: new Date(NOW),
      late: false,
    });
    expect(estimateArrival({ estimatedDeliveryAt: at(-11), pickedUp: false, now: NOW })?.late).toBe(
      true,
    );
    expect(estimateArrival({ estimatedDeliveryAt: null, pickedUp: false, now: NOW })).toBeNull();
  });
});
