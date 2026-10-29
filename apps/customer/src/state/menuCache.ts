import type { StoreDetail } from '@oyoo/api-client';

// The store screen caches its menu so the product sheet opens instantly without a refetch.
// Prices shown here are display estimates; checkout re-prices on the server.
const cache = new Map<string, StoreDetail>();

export const menuCache = {
  get: (storeId: string) => cache.get(storeId),
  set: (store: StoreDetail) => cache.set(store.id, store),
};
