import { useCallback } from 'react';
import { getOrder, getStoreMenu, type OrderDetail } from '@oyoo/api-client';
import { planReorder } from '@oyoo/domain';
import { useAuth } from '@oyoo/ui';
import { useCart } from './cart';
import { menuCache } from './menuCache';

export type ReorderResult =
  | { status: 'added'; skipped: number }
  /** The cart holds another restaurant's items; call again with replaceCart to swap them. */
  | { status: 'different_store'; store: string }
  /** Nothing from the order is on the menu today. */
  | { status: 'nothing_available' }
  | { status: 'error'; error: string };

/**
 * Puts a past order back in the cart, checked against today's menu: dishes, options or extras that
 * are gone or unavailable are left out and prices are today's (checkout re-prices on the server).
 */
export function useReorder() {
  const { client } = useAuth();
  const cart = useCart();

  return useCallback(
    async (
      order: OrderDetail | string,
      opts: { replaceCart?: boolean } = {},
    ): Promise<ReorderResult> => {
      let detail: OrderDetail;
      if (typeof order === 'string') {
        const r = await getOrder(client, order);
        if (!r.ok) return { status: 'error', error: r.error };
        detail = r.data;
      } else detail = order;
      const store = detail.store;
      if (!store) return { status: 'nothing_available' };
      if (!opts.replaceCart && cart.store && cart.store.id !== store.id && cart.lines.length > 0) {
        return { status: 'different_store', store: cart.store.name };
      }

      const menu = await getStoreMenu(client, store.id);
      if (!menu.ok) return { status: 'error', error: menu.error };
      menuCache.set(menu.data);
      const products = menu.data.sections.flatMap((s) => s.products);
      const plan = planReorder(
        detail.items.map((i) => ({
          productId: i.product_id,
          variantId: i.variant_id,
          addonIds: i.addons.map((a) => a.addon_id),
          quantity: i.quantity,
        })),
        { products },
      );
      if (!plan.lines.length) return { status: 'nothing_available' };

      cart.fill(
        { id: store.id, name: store.name },
        plan.lines.map(({ index, unitPrice }) => {
          const item = detail.items[index]!;
          return {
            productId: item.product_id!,
            productName: item.product_name,
            variantId: item.variant_id,
            variantName: item.variant_name,
            addonIds: item.addons.map((a) => a.addon_id!),
            addonNames: item.addons.map((a) => a.addon_name),
            unitPrice,
            quantity: item.quantity,
            notes: item.notes,
          };
        }),
      );
      return { status: 'added', skipped: plan.skipped };
    },
    [client, cart],
  );
}
