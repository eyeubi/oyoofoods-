import type { MinorUnits } from '@oyoo/types';

const MINOR_DIGITS: Record<string, number> = { JPY: 0, KWD: 3, BHD: 3, OMR: 3 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/**
 * Currencies stored with minor units (paisa) but normally shown in whole units: 'Rs 1,199', not
 * 'Rs 1,199.00'. A fractional amount still shows its decimals.
 */
const WHOLE_UNIT_DISPLAY = new Set(['PKR']);

/** True when the amount should be shown without decimals in this currency. */
export function showsWholeUnits(amount: MinorUnits, currency: string): boolean {
  return (
    WHOLE_UNIT_DISPLAY.has(currency.toUpperCase()) && amount % 10 ** minorDigits(currency) === 0
  );
}

/** Formats minor units for display only. Never parse the result back into money. */
export function formatMoney(amount: MinorUnits, currency: string, locale?: string): string {
  const digits = minorDigits(currency);
  const shown = showsWholeUnits(amount, currency) ? 0 : digits;
  if (currency.toUpperCase() === 'PKR') {
    // "Rs 1,199" as people in Pakistan write it; Intl gives "PKR 1,199" in many locales, and
    // Hermes on Android does not reliably support narrow symbols.
    const n = new Intl.NumberFormat(locale, {
      minimumFractionDigits: shown,
      maximumFractionDigits: shown,
    }).format(Math.abs(amount) / 10 ** digits);
    return `${amount < 0 ? '-' : ''}Rs ${n}`;
  }
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: shown,
    maximumFractionDigits: shown,
  }).format(amount / 10 ** digits);
}
