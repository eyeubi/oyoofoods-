// Scheduling helpers. The server is authoritative (public.is_store_open and private.apply_schedule);
// these mirror its rules so the app only offers times that will be accepted.

export interface OpeningSlot {
  /** 0 = Sunday … 6 = Saturday (as in Postgres extract(dow)). */
  day_of_week: number;
  /** "HH:MM" or "HH:MM:SS" in the store's local time. */
  opens_at: string;
  closes_at: string;
}

/** Earliest and latest allowed scheduled times, relative to now (see private.apply_schedule). */
export const SCHEDULE_MIN_MINUTES = 45;
export const SCHEDULE_MAX_DAYS = 7;

const minutes = (t: string) => {
  const [h = '0', m = '0'] = t.split(':');
  return Number(h) * 60 + Number(m);
};

/**
 * Whether the store is open at a local day/time, with the same three cases as the SQL function:
 * a same-day slot, the evening part of an overnight slot, and the after-midnight part of an
 * overnight slot that started the previous day. No hours at all means always open.
 */
export function isOpenAt(hours: OpeningSlot[], dayOfWeek: number, minuteOfDay: number): boolean {
  if (!hours.length) return true;
  const yesterday = (dayOfWeek + 6) % 7;
  return hours.some((h) => {
    const open = minutes(h.opens_at);
    const close = minutes(h.closes_at);
    if (open < close)
      return h.day_of_week === dayOfWeek && minuteOfDay >= open && minuteOfDay < close;
    if (open > close) {
      return (
        (h.day_of_week === dayOfWeek && minuteOfDay >= open) ||
        (h.day_of_week === yesterday && minuteOfDay < close)
      );
    }
    return false;
  });
}

/**
 * Delivery times customers can pick: every `stepMinutes` on the given local date, at least
 * SCHEDULE_MIN_MINUTES (+ a 15-minute buffer) from now, within SCHEDULE_MAX_DAYS and opening hours.
 */
export function deliverySlots(
  day: Date,
  hours: OpeningSlot[],
  now: Date = new Date(),
  stepMinutes = 30,
): Date[] {
  const earliest = now.getTime() + (SCHEDULE_MIN_MINUTES + 15) * 60_000;
  const latest = now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000 - 60_000;
  const slots: Date[] = [];
  for (let m = 0; m < 24 * 60; m += stepMinutes) {
    const t = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      Math.floor(m / 60),
      m % 60,
    );
    if (t.getTime() < earliest || t.getTime() > latest) continue;
    if (isOpenAt(hours, t.getDay(), m)) slots.push(t);
  }
  return slots;
}
