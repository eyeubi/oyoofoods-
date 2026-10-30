import { formatMoney, formatMoneyInput, parseMoneyInput } from '@oyoo/domain';
import type { OrderStatus } from '@oyoo/types';

/** Admin dates and day buckets use this timezone (set ADMIN_TIMEZONE to change it). */
export const ADMIN_TIMEZONE = process.env.ADMIN_TIMEZONE ?? 'Asia/Karachi';

export const money = (minor: number | string | null | undefined, currency: string) =>
  formatMoney(Number(minor ?? 0), currency);

export const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: ADMIN_TIMEZONE,
      })
    : '—';

export const dateOnly = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: ADMIN_TIMEZONE })
    : '—';

export const label = (s: string) => s.replace(/_/g, ' ');

/** Parses an amount typed in major units ("12.50") into minor units, or null if invalid. */
export function moneyInput(value: string | null, currency: string): number | null {
  return value === null ? null : parseMoneyInput(value, currency);
}

/** Minor units as an editable value for a form input. */
export const moneyField = (minor: number | string | null | undefined, currency: string) =>
  minor === null || minor === undefined ? '' : formatMoneyInput(Number(minor), currency);

const ORDER_TONES: Partial<Record<OrderStatus, string>> = {
  placed: 'warn',
  accepted: 'info',
  preparing: 'info',
  ready_for_pickup: 'info',
  picked_up: 'info',
  on_the_way: 'info',
  delivered: 'good',
  rejected: 'bad',
  cancelled: 'bad',
  delivery_failed: 'bad',
  payment_failed: 'bad',
};

export const orderBadge = (status: string) =>
  `badge badge-${ORDER_TONES[status as OrderStatus] ?? 'pending'}`;

/** Converts a datetime-local value ("2026-11-01T18:30") entered in ADMIN_TIMEZONE to an ISO instant. */
export function zonedToIso(local: string, tz = ADMIN_TIMEZONE): string | null {
  // Read the wall-clock value as if it were UTC, then shift by the zone's offset at that moment.
  const guess = new Date(`${local.length === 16 ? `${local}:00` : local}Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return new Date(guess.getTime() - (shown - guess.getTime())).toISOString();
}
