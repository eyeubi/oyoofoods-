import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { CartItemInput } from '@oyoo/validation';
import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'oyoo.cart.v1';

export interface CartLine {
  key: string;
  productId: string;
  productName: string;
  variantId: string | null;
  variantName: string | null;
  addonIds: string[];
  addonNames: string[];
  /** Display estimate only (base/variant price + add-ons). The server re-prices at checkout. */
  unitPrice: number;
  quantity: number;
  notes: string | null;
}

export interface CartStore {
  id: string;
  name: string;
}

interface CartState {
  store: CartStore | null;
  lines: CartLine[];
}

export type AddResult = 'added' | 'different_store';

interface CartContextValue extends CartState {
  hydrated: boolean;
  itemCount: number;
  estimatedSubtotal: number;
  /** Adds a line; refuses (returns 'different_store') when the cart holds another store's items. */
  add: (store: CartStore, line: Omit<CartLine, 'key'>) => AddResult;
  /** Empties the cart and starts a new one for `store`. */
  replace: (store: CartStore, line: Omit<CartLine, 'key'>) => void;
  /** Empties the cart and fills it with `lines` from `store` (used to order again). */
  fill: (store: CartStore, lines: Array<Omit<CartLine, 'key'>>) => void;
  setQuantity: (key: string, quantity: number) => void;
  clear: () => void;
  toCheckoutItems: () => CartItemInput[];
}

const CartContext = createContext<CartContextValue | null>(null);

export function lineKey(
  l: Pick<CartLine, 'productId' | 'variantId' | 'addonIds' | 'notes'>,
): string {
  return [
    l.productId,
    l.variantId ?? '',
    [...l.addonIds].sort().join(','),
    (l.notes ?? '').trim(),
  ].join('|');
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartState>({ store: null, lines: [] });
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    void readJson<CartState>(STORAGE_KEY).then((saved) => {
      if (saved?.store && Array.isArray(saved.lines)) setState(saved);
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (hydrated) void writeJson(STORAGE_KEY, state.lines.length ? state : null);
  }, [state, hydrated]);

  const merge = useCallback((lines: CartLine[], line: Omit<CartLine, 'key'>): CartLine[] => {
    const key = lineKey(line);
    const existing = lines.find((l) => l.key === key);
    if (existing) {
      return lines.map((l) =>
        l.key === key ? { ...l, quantity: Math.min(50, l.quantity + line.quantity) } : l,
      );
    }
    return [...lines, { ...line, key }];
  }, []);

  const add = useCallback(
    (store: CartStore, line: Omit<CartLine, 'key'>): AddResult => {
      if (state.store && state.store.id !== store.id && state.lines.length > 0)
        return 'different_store';
      setState((s) => ({ store, lines: merge(s.store?.id === store.id ? s.lines : [], line) }));
      return 'added';
    },
    [state.store, state.lines.length, merge],
  );

  const replace = useCallback(
    (store: CartStore, line: Omit<CartLine, 'key'>) => setState({ store, lines: merge([], line) }),
    [merge],
  );

  const fill = useCallback(
    (store: CartStore, lines: Array<Omit<CartLine, 'key'>>) =>
      setState({ store, lines: lines.reduce<CartLine[]>((all, l) => merge(all, l), []) }),
    [merge],
  );

  const setQuantity = useCallback((key: string, quantity: number) => {
    setState((s) => {
      const lines =
        quantity <= 0
          ? s.lines.filter((l) => l.key !== key)
          : s.lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(50, quantity) } : l));
      return { store: lines.length ? s.store : null, lines };
    });
  }, []);

  const clear = useCallback(() => setState({ store: null, lines: [] }), []);

  const value = useMemo<CartContextValue>(
    () => ({
      ...state,
      hydrated,
      itemCount: state.lines.reduce((n, l) => n + l.quantity, 0),
      estimatedSubtotal: state.lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
      add,
      replace,
      fill,
      setQuantity,
      clear,
      toCheckoutItems: () =>
        state.lines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          addonIds: l.addonIds,
          quantity: l.quantity,
          notes: l.notes,
        })),
    }),
    [state, hydrated, add, replace, fill, setQuantity, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
