import { describe, expect, it } from 'vitest';
import { deliverySlots, isOpenAt } from './schedule';

const MON = 1;
const TUE = 2;

describe('isOpenAt', () => {
  it('handles same-day, overnight and no-hours cases like the database', () => {
    const lunch = [{ day_of_week: MON, opens_at: '11:00', closes_at: '15:00' }];
    expect(isOpenAt(lunch, MON, 11 * 60)).toBe(true);
    expect(isOpenAt(lunch, MON, 15 * 60)).toBe(false);
    expect(isOpenAt(lunch, TUE, 12 * 60)).toBe(false);

    const lateNight = [{ day_of_week: MON, opens_at: '18:00:00', closes_at: '02:00:00' }];
    expect(isOpenAt(lateNight, MON, 23 * 60)).toBe(true);
    expect(isOpenAt(lateNight, TUE, 60)).toBe(true); // after midnight, started Monday
    expect(isOpenAt(lateNight, TUE, 3 * 60)).toBe(false);
    expect(isOpenAt(lateNight, MON, 60)).toBe(false); // Sunday→Monday is not covered

    expect(isOpenAt([], TUE, 4 * 60)).toBe(true);
  });
});

describe('deliverySlots', () => {
  it('offers half-hour slots from 60 minutes ahead, inside opening hours only', () => {
    const now = new Date(2026, 10, 2, 12, 10); // Monday 2 Nov 2026, 12:10
    const hours = [{ day_of_week: MON, opens_at: '11:00', closes_at: '15:00' }];
    const today = deliverySlots(now, hours, now).map(
      (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`,
    );
    expect(today).toEqual(['13:30', '14:00', '14:30']);
    const tuesday = deliverySlots(new Date(2026, 10, 3), hours, now);
    expect(tuesday).toEqual([]);
  });

  it('never offers times more than 7 days ahead', () => {
    const now = new Date(2026, 10, 2, 12, 0);
    expect(deliverySlots(new Date(2026, 10, 10), [], now)).toEqual([]);
    expect(deliverySlots(new Date(2026, 10, 9), [], now).length).toBeGreaterThan(0);
  });
});
