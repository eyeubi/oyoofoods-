import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as Location from 'expo-location';
import { getPublicSettings, listAddresses, type PublicSettings } from '@oyoo/api-client';
import type { CustomerAddress } from '@oyoo/types';
import { useAuth, useOnReconnect } from '@oyoo/ui';
import { cacheKeys, clearUserCache, readCache, writeCache } from './cache';
import { readJson, writeJson } from './storage';

const ONBOARDED_KEY = 'oyoo.onboarded.v1';
const SELECTED_ADDRESS_KEY = 'oyoo.selectedAddress.v1';

export interface DeliveryPoint {
  latitude: number;
  longitude: number;
  label: string;
  /** Present when the point is a saved address (required for checkout). */
  addressId: string | null;
}

export type LocateResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: 'denied' | 'unavailable' };

/** Asks for foreground location permission and returns the current position. */
export async function locateDevice(): Promise<LocateResult> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return { ok: false, reason: 'denied' };
  try {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { ok: true, latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

interface AppStateValue {
  ready: boolean;
  onboarded: boolean;
  completeOnboarding: () => void;
  settings: PublicSettings | null;
  currency: string;
  addresses: CustomerAddress[];
  refreshAddresses: () => Promise<void>;
  deliveryPoint: DeliveryPoint | null;
  selectAddress: (id: string) => void;
  /** Guest/one-off location from GPS, used for browsing only. */
  locateMe: () => Promise<LocateResult>;
}

const AppStateContext = createContext<AppStateValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const { client, status, session } = useAuth();
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gpsPoint, setGpsPoint] = useState<DeliveryPoint | null>(null);

  useEffect(() => {
    void Promise.all([
      readJson<boolean>(ONBOARDED_KEY),
      readJson<string>(SELECTED_ADDRESS_KEY),
    ]).then(([done, sel]) => {
      setOnboarded(Boolean(done));
      setSelectedId(sel);
      setReady(true);
    });
  }, []);

  // Settings and addresses: the saved copy first, so the app works when opened without internet.
  const loadSettings = useCallback(async () => {
    const r = await getPublicSettings(client);
    if (r.ok) {
      setSettings(r.data);
      void writeCache(cacheKeys.settings, r.data);
    }
  }, [client]);

  useEffect(() => {
    void readCache<PublicSettings>(cacheKeys.settings).then((c) => {
      if (c) setSettings((now) => now ?? c.data);
    });
    void loadSettings();
  }, [loadSettings]);

  const userId = session?.user.id ?? null;
  const refreshAddresses = useCallback(async () => {
    if (status !== 'signedIn' || !userId) {
      setAddresses([]);
      return;
    }
    const r = await listAddresses(client);
    if (r.ok) {
      setAddresses(r.data);
      void writeCache(cacheKeys.addresses(userId), r.data);
    }
  }, [client, status, userId]);

  useEffect(() => {
    if (status === 'signedIn' && userId) {
      void readCache<CustomerAddress[]>(cacheKeys.addresses(userId)).then((c) => {
        if (c) setAddresses((now) => (now.length ? now : c.data));
      });
    }
    void refreshAddresses();
  }, [refreshAddresses, status, userId]);

  // Saved orders and addresses belong to the person who signed out.
  useEffect(() => {
    if (status === 'signedOut') void clearUserCache();
  }, [status]);

  useOnReconnect(() => {
    void loadSettings();
    void refreshAddresses();
  });

  const completeOnboarding = useCallback(() => {
    setOnboarded(true);
    void writeJson(ONBOARDED_KEY, true);
  }, []);

  const selectAddress = useCallback((id: string) => {
    setSelectedId(id);
    void writeJson(SELECTED_ADDRESS_KEY, id);
  }, []);

  const locateMe = useCallback(async () => {
    const r = await locateDevice();
    if (r.ok)
      setGpsPoint({
        latitude: r.latitude,
        longitude: r.longitude,
        label: 'Current location',
        addressId: null,
      });
    return r;
  }, []);

  const deliveryPoint = useMemo<DeliveryPoint | null>(() => {
    const saved =
      addresses.find((a) => a.id === selectedId) ??
      addresses.find((a) => a.is_default) ??
      addresses[0] ??
      null;
    if (saved) {
      return {
        latitude: saved.latitude,
        longitude: saved.longitude,
        label: saved.label,
        addressId: saved.id,
      };
    }
    return gpsPoint;
  }, [addresses, selectedId, gpsPoint]);

  const value = useMemo<AppStateValue>(
    () => ({
      ready,
      onboarded,
      completeOnboarding,
      settings,
      currency: settings?.currency ?? 'PKR',
      addresses,
      refreshAddresses,
      deliveryPoint,
      selectAddress,
      locateMe,
    }),
    [
      ready,
      onboarded,
      completeOnboarding,
      settings,
      addresses,
      refreshAddresses,
      deliveryPoint,
      selectAddress,
      locateMe,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used inside <AppStateProvider>');
  return ctx;
}
