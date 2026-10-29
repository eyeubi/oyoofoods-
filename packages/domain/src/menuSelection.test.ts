import { describe, expect, it } from 'vitest';
import {
  estimateUnitPrice,
  selectionProblems,
  toggleAddon,
  type SelectableProduct,
} from './menuSelection';

const pizza: SelectableProduct = {
  price: 1000,
  is_available: true,
  variants: [
    { id: 'm', price: 1000, is_available: true },
    { id: 'l', price: 1400, is_available: true },
  ],
  addon_groups: [
    {
      id: 'spice',
      name: 'Spice',
      min_select: 1,
      max_select: 1,
      addons: [
        { id: 'mild', price: 0, is_available: true },
        { id: 'hot', price: 0, is_available: true },
      ],
    },
    {
      id: 'extras',
      name: 'Extras',
      min_select: 0,
      max_select: 2,
      addons: [
        { id: 'cheese', price: 100, is_available: true },
        { id: 'olives', price: 80, is_available: true },
        { id: 'egg', price: 90, is_available: true },
      ],
    },
  ],
};

describe('menu selection', () => {
  it('requires a variant and the minimum choices', () => {
    expect(selectionProblems(pizza, { variantId: null, addonIds: [] })).toEqual([
      'Choose an option.',
      'Choose 1 for "Spice".',
    ]);
    expect(selectionProblems(pizza, { variantId: 'l', addonIds: ['hot'] })).toEqual([]);
  });

  it('treats single-choice groups as radio buttons and caps multi-choice groups', () => {
    let sel = toggleAddon(pizza, [], 'spice', 'mild');
    sel = toggleAddon(pizza, sel, 'spice', 'hot');
    expect(sel).toEqual(['hot']);
    sel = toggleAddon(pizza, sel, 'extras', 'cheese');
    sel = toggleAddon(pizza, sel, 'extras', 'olives');
    sel = toggleAddon(pizza, sel, 'extras', 'egg'); // over max 2: ignored
    expect(sel).toEqual(['hot', 'cheese', 'olives']);
    expect(toggleAddon(pizza, sel, 'extras', 'cheese')).toEqual(['hot', 'olives']);
  });

  it('estimates the unit price from the variant and add-ons', () => {
    expect(estimateUnitPrice(pizza, { variantId: 'l', addonIds: ['hot', 'cheese'] })).toBe(1500);
    expect(estimateUnitPrice(pizza, { variantId: null, addonIds: [] })).toBe(1000);
  });

  it('flags unavailable items', () => {
    expect(
      selectionProblems(
        { ...pizza, is_available: false },
        { variantId: 'm', addonIds: ['mild'] },
      )[0],
    ).toMatch(/unavailable/);
  });
});
