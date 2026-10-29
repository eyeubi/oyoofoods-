import type { MinorUnits } from '@oyoo/types';

const MINOR_DIGITS: Record<string, number> = { JPY: 0, KWD: 3, BHD: 3, OMR: 3 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/** Formats minor units for display only. Never parse the result back into money. */
export function formatMoney(amount: MinorUnits, currency: string, locale?: string): string {
  const digits = minorDigits(currency);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount / 10 ** digits);
}
