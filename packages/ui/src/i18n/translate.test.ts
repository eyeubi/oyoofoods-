import { describe, expect, it } from 'vitest';
import { translate } from './translate';
import { UI_EN } from './ui-en';
import { UI_UR } from './ui-ur';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translate', () => {
  const en = { hi: 'Hello {name}', items_one: '{count} item', items_other: '{count} items' };
  const ur = { hi: 'سلام {name}' };

  it('fills placeholders and falls back to English for a missing key', () => {
    expect(translate(ur, en, 'hi', { name: 'Ali' })).toBe('سلام Ali');
    expect(translate(ur, en, 'items', { count: 1 })).toBe('1 item');
    expect(translate(ur, en, 'items', { count: 3 })).toBe('3 items');
  });

  it('returns the key itself when no dictionary has it', () => {
    expect(translate(ur, en, 'nope')).toBe('nope');
  });
});

describe('shared UI dictionaries', () => {
  it('use the same placeholders in English and Urdu', () => {
    for (const key of Object.keys(UI_EN) as Array<keyof typeof UI_EN>) {
      expect(placeholders(UI_UR[key]), key).toEqual(placeholders(UI_EN[key]));
      expect(UI_UR[key].trim(), key).not.toBe('');
    }
  });
});
