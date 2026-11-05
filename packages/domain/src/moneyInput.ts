import type { MinorUnits } from '@oyoo/types';
import { minorDigits, showsWholeUnits } from './money';

/**
 * Parses a price typed by a person ("12", "12.5", "1,250.00") into integer minor units using
 * string arithmetic only, so no floating-point rounding can creep in. Returns null if invalid.
 */
export function parseMoneyInput(text: string, currency: string): MinorUnits | null {
  const digits = minorDigits(currency);
  const cleaned = text.trim().replace(/,/g, '');
  const pattern = digits === 0 ? /^\d{1,10}$/ : new RegExp(`^\\d{1,10}(\\.\\d{0,${digits}})?$`);
  if (!pattern.test(cleaned)) return null;
  const [whole = '0', fraction = ''] = cleaned.split('.');
  const value =
    Number(whole) * 10 ** digits + Number((fraction + '0'.repeat(digits)).slice(0, digits) || '0');
  return Number.isSafeInteger(value) ? value : null;
}

/** Formats minor units for an editable text field (no currency symbol, no grouping). */
export function formatMoneyInput(amount: MinorUnits, currency: string): string {
  const digits = minorDigits(currency);
  if (digits === 0) return String(amount);
  if (showsWholeUnits(amount, currency)) return String(amount / 10 ** digits);
  const s = String(amount).padStart(digits + 1, '0');
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`;
}
