import type { MinorUnits } from '@oyoo/types';

// Client-side mirror of the option rules enforced by private.build_quote in SQL,
// so the product sheet can explain problems before checkout. The server remains authoritative.

export interface SelectableProduct {
  price: MinorUnits;
  is_available: boolean;
  variants: Array<{ id: string; price: MinorUnits; is_available: boolean }>;
  addon_groups: Array<{
    id: string;
    name: string;
    min_select: number;
    max_select: number;
    addons: Array<{ id: string; price: MinorUnits; is_available: boolean }>;
  }>;
}

export interface Selection {
  variantId: string | null;
  addonIds: string[];
}

export function selectionProblems(product: SelectableProduct, sel: Selection): string[] {
  const problems: string[] = [];
  if (!product.is_available) problems.push('This item is currently unavailable.');
  const variants = product.variants.filter((v) => v.is_available);
  if (variants.length > 0 && !variants.some((v) => v.id === sel.variantId))
    problems.push('Choose an option.');
  if (variants.length === 0 && sel.variantId) problems.push('This item has no options.');
  for (const g of product.addon_groups) {
    const chosen = g.addons.filter((a) => a.is_available && sel.addonIds.includes(a.id)).length;
    if (chosen < g.min_select || chosen > g.max_select) {
      problems.push(
        g.min_select === g.max_select
          ? `Choose ${g.min_select} for "${g.name}".`
          : `Choose ${g.min_select}–${g.max_select} for "${g.name}".`,
      );
    }
  }
  return problems;
}

/**
 * Toggles an add-on within its group. Single-choice groups (max 1) behave like radio buttons;
 * multi-choice groups ignore additions beyond max_select.
 */
export function toggleAddon(
  product: SelectableProduct,
  current: string[],
  groupId: string,
  addonId: string,
): string[] {
  const group = product.addon_groups.find((g) => g.id === groupId);
  if (!group) return current;
  const groupIds = new Set(group.addons.map((a) => a.id));
  if (current.includes(addonId)) return current.filter((id) => id !== addonId);
  if (group.max_select === 1) return [...current.filter((id) => !groupIds.has(id)), addonId];
  const inGroup = current.filter((id) => groupIds.has(id)).length;
  return inGroup >= group.max_select ? current : [...current, addonId];
}

/** Display estimate for one unit: variant (or base) price plus selected add-ons. */
export function estimateUnitPrice(product: SelectableProduct, sel: Selection): MinorUnits {
  const base = product.variants.find((v) => v.id === sel.variantId)?.price ?? product.price;
  const addons = product.addon_groups
    .flatMap((g) => g.addons)
    .filter((a) => sel.addonIds.includes(a.id))
    .reduce((sum, a) => sum + a.price, 0);
  return base + addons;
}
