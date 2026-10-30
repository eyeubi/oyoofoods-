import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { listFavoriteStoreIds, setFavoriteStore } from '@oyoo/api-client';
import { useAuth } from '@oyoo/ui';

interface FavoritesValue {
  ids: Set<string>;
  isFavorite: (storeId: string) => boolean;
  /** Optimistic toggle; reverts if the server refuses. Returns an error message, if any. */
  toggle: (storeId: string) => Promise<string | null>;
}

const FavoritesContext = createContext<FavoritesValue | null>(null);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { client, session } = useAuth();
  const userId = session?.user.id;
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!userId) {
      setIds(new Set());
      return;
    }
    void listFavoriteStoreIds(client).then((r) => r.ok && setIds(new Set(r.data)));
  }, [client, userId]);

  const toggle = useCallback(
    async (storeId: string) => {
      if (!userId) return 'Sign in to save favourites.';
      const next = !ids.has(storeId);
      const apply = (on: boolean) =>
        setIds((prev) => {
          const copy = new Set(prev);
          if (on) copy.add(storeId);
          else copy.delete(storeId);
          return copy;
        });
      apply(next);
      const r = await setFavoriteStore(client, userId, storeId, next);
      if (!r.ok) {
        apply(!next);
        return r.error;
      }
      return null;
    },
    [client, userId, ids],
  );

  const value = useMemo<FavoritesValue>(
    () => ({ ids, isFavorite: (id) => ids.has(id), toggle }),
    [ids, toggle],
  );
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error('useFavorites must be used inside FavoritesProvider');
  return ctx;
}
