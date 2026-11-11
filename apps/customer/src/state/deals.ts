import { useEffect, useState } from 'react';
import { listLiveDeals, type StoreDeal } from '@oyoo/api-client';
import { useAuth, useOnReconnect } from '@oyoo/ui';

// Live restaurant deals, shared by every screen and refreshed at most once a minute.
const FRESH_MS = 60_000;
let cache: { at: number; deals: Map<string, StoreDeal> } = { at: 0, deals: new Map() };
let loading: Promise<void> | null = null;
const listeners = new Set<(deals: Map<string, StoreDeal>) => void>();

/** Whole percent off for a deal (2000 basis points → 20). */
export const dealPercent = (deal: StoreDeal | undefined | null) =>
  deal ? Math.round(deal.percent_bps / 100) : null;

export function useLiveDeals(): Map<string, StoreDeal> {
  const { client } = useAuth();
  const [deals, setDeals] = useState(cache.deals);

  const refresh = (force = false) => {
    if (!force && Date.now() - cache.at < FRESH_MS) return;
    loading ??= listLiveDeals(client)
      .then((r) => {
        if (!r.ok) return;
        cache = { at: Date.now(), deals: r.data };
        for (const l of listeners) l(r.data);
      })
      .finally(() => {
        loading = null;
      });
  };

  useEffect(() => {
    listeners.add(setDeals);
    setDeals(cache.deals);
    refresh();
    return () => {
      listeners.delete(setDeals);
    };
    // refresh only depends on the client.
  }, [client]);
  useOnReconnect(() => refresh(true));

  return deals;
}
