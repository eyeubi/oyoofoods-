import { describe, expect, it } from 'vitest';
import { planReorder, type MenuForReorder } from './reorder';

const menu: MenuForReorder = {
  products: [
    {
      id: 'burger',
      price: 900,
      is_available: true,
      variants: [],
      addon_groups: [
        {
          addons: [
            { id: 'cheese', price: 100, is_available: true },
            { id: 'bacon', price: 150, is_available: false },
          ],
        },
      ],
    },
    {
      id: 'pizza',
      price: 1200,
      is_available: true,
      variants: [
        { id: 'large', price: 1600, is_available: true },
        { id: 'small', price: 800, is_available: false },
      ],
      addon_groups: [],
    },
    { id: 'soup', price: 500, is_available: false, variants: [], addon_groups: [] },
  ],
};

describe('planReorder', () => {
  it('keeps available lines at today’s prices', () => {
    const r = planReorder(
      [
        { productId: 'burger', variantId: null, addonIds: ['cheese'], quantity: 2 },
        { productId: 'pizza', variantId: 'large', addonIds: [], quantity: 1 },
      ],
      menu,
    );
    expect(r).toEqual({
      lines: [
        { index: 0, unitPrice: 1000 },
        { index: 1, unitPrice: 1600 },
      ],
      skipped: 0,
    });
  });

  it('leaves out removed or unavailable dishes, options and extras', () => {
    const r = planReorder(
      [
        { productId: 'soup', variantId: null, addonIds: [], quantity: 1 },
        { productId: 'gone', variantId: null, addonIds: [], quantity: 1 },
        { productId: null, variantId: null, addonIds: [], quantity: 1 },
        { productId: 'pizza', variantId: 'small', addonIds: [], quantity: 1 },
        { productId: 'burger', variantId: null, addonIds: ['bacon'], quantity: 1 },
        { productId: 'burger', variantId: null, addonIds: [null], quantity: 1 },
        { productId: 'burger', variantId: null, addonIds: [], quantity: 1 },
      ],
      menu,
    );
    expect(r).toEqual({ lines: [{ index: 6, unitPrice: 900 }], skipped: 6 });
  });
});
