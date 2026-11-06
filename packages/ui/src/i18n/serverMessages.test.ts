import { describe, expect, it } from 'vitest';
import { localizeMessage } from './serverMessages';

// Every key is checked against the real message sources in supabase/tests/server-messages.test.ts.
describe('localizeMessage', () => {
  it('translates known messages for Urdu, with or without a final full stop', () => {
    expect(localizeMessage('Your cart is empty.', 'ur')).toBe('آپ کی ٹوکری خالی ہے۔');
    expect(localizeMessage('Finish your current delivery first', 'ur')).toBe(
      'پہلے موجودہ ڈیلیوری مکمل کریں۔',
    );
  });

  it('fills in names and numbers', () => {
    expect(localizeMessage('Gilgit Grill is closed right now.', 'ur')).toBe(
      'Gilgit Grill اس وقت بند ہے۔',
    );
    expect(localizeMessage('Only 2 left of Chapshuro.', 'ur')).toBe('Chapshuro کے صرف 2 باقی ہیں۔');
    expect(localizeMessage('Choose 1–3 for "Sauces" (Burger).', 'ur')).toBe(
      '"Sauces" (Burger) کے لیے 1–3 منتخب کریں۔',
    );
  });

  it('leaves English, Urdu and unknown text unchanged', () => {
    expect(localizeMessage('Your cart is empty.', 'en')).toBe('Your cart is empty.');
    expect(localizeMessage('آپ کی ٹوکری خالی ہے۔', 'ur')).toBe('آپ کی ٹوکری خالی ہے۔');
    expect(localizeMessage('Something brand new', 'ur')).toBe('Something brand new');
  });
});
