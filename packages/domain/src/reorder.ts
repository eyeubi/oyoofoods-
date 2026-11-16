import type { MinorUnits } from '@oyoo/types';

/** One line of a past order, as needed to order it again. */
export interface PastLine {
  productId: string | null;
  variantId: string | null;
  addonIds: Array<string | null>;
  quantity: number;
}

/** The parts of today's menu that decide whether a past line can be ordered again. */
export interface MenuForReorder {
  products: Array<{
    id: string;
    price: MinorUnits;
    is_available: boolean;
    variants: Array<{ id: string; price: MinorUnits; is_available: boolean }>;
    addon_groups: Array<{
      addons: Array<{ id: string; price: MinorUnits; is_available: boolean }>;
    }>;
  }>;
}

export interface PlannedLine {
  /** Index of the line in the past order. */
  index: number;
  /** Today's price for one item (product or option, plus extras); a display estimate. */
  unitPrice: MinorUnits;
}

/**
 * Which lines of a past order can go back into the cart today: a line is left out when its dish,
 * its option or any of its extras has been removed or is unavailable. Prices are today's.
 */
export function planReorder(
  lines: PastLine[],
  menu: MenuForReorder,
): { lines: PlannedLine[]; skipped: number } {
  const products = new Map(menu.products.map((p) => [p.id, p]));
  const planned: PlannedLine[] = [];
  lines.forEach((line, index) => {
    const product = line.productId ? products.get(line.productId) : undefined;
    if (!product || !product.is_available || line.quantity < 1) return;
    let base = product.price;
    if (line.variantId) {
      const variant = product.variants.find((v) => v.id === line.variantId);
      if (!variant || !variant.is_available) return;
      base = variant.price;
    }
    const addons = product.addon_groups.flatMap((g) => g.addons);
    let extras = 0;
    for (const id of line.addonIds) {
      const addon = id ? addons.find((a) => a.id === id) : undefined;
      if (!addon || !addon.is_available) return;
      extras += addon.price;
    }
    planned.push({ index, unitPrice: base + extras });
  });
  return { lines: planned, skipped: lines.length - planned.length };
}
