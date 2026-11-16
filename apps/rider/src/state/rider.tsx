import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Vibration } from 'react-native';
import * as Location from 'expo-location';
import {
  getPublicSettings,
  getRiderProfile,
  getRiderWork,
  isConnectionError,
  setRiderOnline,
  updateRiderLocation,
  type Result,
  type RiderProfile,
  type RiderWork,
} from '@oyoo/api-client';
import { useAuth, useOnReconnect, useT } from '@oyoo/ui';
import type { RiderKey } from '@/i18n/en';
import { startDeliveryTracking, stopDeliveryTracking } from '@/lib/backgroundLocation';

/** How often the app re-reads its work while online (offers also arrive over Realtime). */
const POLL_MS = 10_000;

type LocateResult =
  { ok: true; latitude: number; longitude: number } | { ok: false; error: RiderKey };

async function locate(): Promise<LocateResult> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    return { ok: false, error: 'location.denied' };
  }
  try {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { ok: true, latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return { ok: false, error: 'location.unavailable' };
  }
}

interface RiderContextValue {
  profile: RiderProfile | null;
  profileLoading: boolean;
  approved: boolean;
  work: RiderWork | null;
  currency: string;
  error: string | null;
  switching: boolean;
  refreshProfile: () => Promise<void>;
  refreshWork: () => Promise<void>;
  setOnline: (online: boolean) => Promise<void>;
  /** Runs a work-changing call (respond, step) and keeps the returned state. */
  apply: (call: Promise<Result<RiderWork>>) => Promise<boolean>;
  clearError: () => void;
}

const RiderContext = createContext<RiderContextValue | null>(null);

export function RiderProvider({ children }: { children: ReactNode }) {
  const { client, session, access } = useAuth();
  const t = useT();
  const userId = session?.user.id;
  const approved = access?.rider_approval === 'approved' && access.status === 'active';
  const [profile, setProfile] = useState<RiderProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [work, setWork] = useState<RiderWork | null>(null);
  const [currency, setCurrency] = useState('PKR');
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const lastOfferId = useRef<string | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      setProfileLoading(false);
      return;
    }
    const r = await getRiderProfile(client, userId);
    if (r.ok) setProfile(r.data);
    setProfileLoading(false);
  }, [client, userId]);

  const keepWork = useCallback((next: RiderWork) => {
    // Buzz once for each new offer.
    const offerId = next.offer?.id ?? null;
    if (offerId && offerId !== lastOfferId.current) Vibration.vibrate([0, 500, 250, 500]);
    lastOfferId.current = offerId;
    setWork(next);
  }, []);

  const refreshWork = useCallback(async () => {
    if (!approved) {
      setWork(null);
      return;
    }
    const r = await getRiderWork(client);
    if (r.ok) {
      keepWork(r.data);
      // A connection error from an earlier check is over once a check succeeds.
      setError((e) => (isConnectionError(e) ? null : e));
    }
    // Background checks on a weak signal keep the last delivery on screen; the offline notice
    // already says the connection is down, so only other errors are shown.
    else if (!isConnectionError(r.error)) setError(r.error);
  }, [client, approved, keepWork]);
  useOnReconnect(() => void refreshWork());

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    void refreshWork();
  }, [refreshWork]);

  useEffect(() => {
    void getPublicSettings(client).then((r) => r.ok && setCurrency(r.data.currency));
  }, [client]);

  const online = work?.is_online ?? false;
  const busy = Boolean(work?.active);
  const intervalSeconds = work?.location_update_interval_seconds ?? 15;

  // Poll while online or delivering, and whenever the app returns to the foreground.
  useEffect(() => {
    if (!approved || (!online && !busy)) return;
    const timer = setInterval(() => void refreshWork(), POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshWork();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [approved, online, busy, refreshWork]);

  // New offers and cancellations arrive instantly over Realtime (RLS limits rows to this rider).
  useEffect(() => {
    if (!approved || !userId) return;
    const channel = client
      .channel(`rider-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'delivery_assignments',
          filter: `rider_id=eq.${userId}`,
        },
        () => void refreshWork(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, approved, userId, refreshWork]);

  // While a delivery is in progress, keep sharing location in the background too (app minimised or
  // screen off). Stops as soon as the delivery ends or the rider signs out.
  useEffect(() => {
    if (!approved || !busy) {
      void stopDeliveryTracking();
      return;
    }
    void startDeliveryTracking(intervalSeconds);
  }, [approved, busy, intervalSeconds]);

  // Share location in the foreground while online or delivering.
  useEffect(() => {
    if (!approved || (!online && !busy)) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    let lastSent = 0;
    void (async () => {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted' || cancelled) return;
      sub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: intervalSeconds * 1000,
          distanceInterval: 25,
        },
        (pos) => {
          const now = Date.now();
          if (now - lastSent < intervalSeconds * 1000 * 0.8) return;
          lastSent = now;
          void updateRiderLocation(client, {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            heading: pos.coords.heading,
            speed: pos.coords.speed,
            accuracy: pos.coords.accuracy,
          });
        },
      );
      if (cancelled) sub.remove();
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [client, approved, online, busy, intervalSeconds]);

  const setOnline = useCallback(
    async (next: boolean) => {
      setSwitching(true);
      setError(null);
      let r: Result<RiderWork>;
      if (next) {
        const at = await locate();
        if (!at.ok) {
          setError(t(at.error));
          setSwitching(false);
          return;
        }
        r = await setRiderOnline(client, true, at);
      } else {
        r = await setRiderOnline(client, false);
      }
      if (r.ok) keepWork(r.data);
      else setError(r.error);
      setSwitching(false);
    },
    [client, keepWork, t],
  );

  const apply = useCallback(
    async (call: Promise<Result<RiderWork>>) => {
      setError(null);
      const r = await call;
      if (r.ok) {
        keepWork(r.data);
        return true;
      }
      setError(r.error);
      void refreshWork();
      return false;
    },
    [keepWork, refreshWork],
  );

  const value = useMemo<RiderContextValue>(
    () => ({
      profile,
      profileLoading,
      approved,
      work,
      currency,
      error,
      switching,
      refreshProfile,
      refreshWork,
      setOnline,
      apply,
      clearError: () => setError(null),
    }),
    [
      profile,
      profileLoading,
      approved,
      work,
      currency,
      error,
      switching,
      refreshProfile,
      refreshWork,
      setOnline,
      apply,
    ],
  );

  return <RiderContext.Provider value={value}>{children}</RiderContext.Provider>;
}

export function useRider(): RiderContextValue {
  const ctx = useContext(RiderContext);
  if (!ctx) throw new Error('useRider must be used inside RiderProvider');
  return ctx;
}
