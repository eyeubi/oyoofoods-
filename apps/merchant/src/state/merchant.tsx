import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getPublicSettings, listMyStores, type MerchantStore } from '@oyoo/api-client';
import { useAuth } from '@oyoo/ui';

const SELECTED_KEY = 'oyoo.merchant.selectedStore.v1';

interface MerchantContextValue {
  loading: boolean;
  error: string | null;
  stores: MerchantStore[];
  store: MerchantStore | null;
  currency: string;
  /** Minutes to answer a new order before it is cancelled automatically. */
  acceptMinutes: number;
  canEditMenu: boolean;
  selectStore: (id: string) => void;
  refresh: () => Promise<void>;
}

const MerchantContext = createContext<MerchantContextValue | null>(null);

export function MerchantProvider({ children }: { children: ReactNode }) {
  const { client, session } = useAuth();
  const userId = session?.user.id;
  const [stores, setStores] = useState<MerchantStore[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currency, setCurrency] = useState('PKR');
  const [acceptMinutes, setAcceptMinutes] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) {
      // Signed out: no stores, nothing to load.
      setStores([]);
      setLoading(false);
      return;
    }
    const r = await listMyStores(client, userId);
    if (r.ok) {
      setStores(r.data);
      setError(null);
    } else setError(r.error);
    setLoading(false);
  }, [client, userId]);

  useEffect(() => {
    void AsyncStorage.getItem(SELECTED_KEY)
      .then(setSelectedId)
      .catch(() => undefined);
    void getPublicSettings(client).then((r) => {
      if (!r.ok) return;
      setCurrency(r.data.currency);
      setAcceptMinutes(r.data.merchant_accept_minutes);
    });
  }, [client]);

  // Reload whenever the signed-in user changes (sign-in, sign-out, account switch).
  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  const selectStore = useCallback((id: string) => {
    setSelectedId(id);
    void AsyncStorage.setItem(SELECTED_KEY, id).catch(() => undefined);
  }, []);

  const store = stores.find((s) => s.id === selectedId) ?? stores[0] ?? null;

  const value = useMemo<MerchantContextValue>(
    () => ({
      loading,
      error,
      stores,
      store,
      currency,
      acceptMinutes,
      canEditMenu: store?.role === 'owner' || store?.role === 'manager',
      selectStore,
      refresh,
    }),
    [loading, error, stores, store, currency, acceptMinutes, selectStore, refresh],
  );
  return <MerchantContext.Provider value={value}>{children}</MerchantContext.Provider>;
}

export function useMerchant(): MerchantContextValue {
  const ctx = useContext(MerchantContext);
  if (!ctx) throw new Error('useMerchant must be used inside <MerchantProvider>');
  return ctx;
}

/** Narrowed accessor for screens that only render once a store exists. */
export function useCurrentStore() {
  const m = useMerchant();
  if (!m.store) throw new Error('No store selected');
  return { ...m, store: m.store };
}
