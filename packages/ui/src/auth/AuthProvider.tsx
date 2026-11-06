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
import { AppState, Platform } from 'react-native';
import {
  createOyooClient,
  fetchMyAccess,
  setMyLocale,
  signOut as apiSignOut,
  type MyAccess,
  type OyooClient,
  type Session,
} from '@oyoo/api-client';
import type { PublicEnv } from '@oyoo/config';
import { useI18n } from '../i18n/I18nProvider';
import { forgetCurrentPushToken } from '../push/token';
import { secureSessionStorage } from './secureStorage';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface AuthContextValue {
  client: OyooClient;
  status: AuthStatus;
  session: Session | null;
  access: MyAccess | null;
  accessError: string | null;
  /** True when the session ended without the user signing out (e.g. refresh token expired or revoked). */
  sessionExpired: boolean;
  refreshAccess: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ env, children }: { env: PublicEnv; children: ReactNode }) {
  const client = useMemo(
    () =>
      createOyooClient({
        url: env.supabaseUrl,
        anonKey: env.supabaseAnonKey,
        // SecureStore (Keychain/Keystore) on devices; browsers (web previews) use supabase-js's default localStorage.
        storage: Platform.OS === 'web' ? undefined : secureSessionStorage,
      }),
    [env.supabaseUrl, env.supabaseAnonKey],
  );
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<MyAccess | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const explicitSignOut = useRef(false);

  const loadAccess = useCallback(async () => {
    const result = await fetchMyAccess(client);
    if (result.ok) {
      setAccess(result.data);
      setAccessError(null);
    } else {
      setAccess(null);
      setAccessError(result.error);
    }
  }, [client]);

  useEffect(() => {
    let mounted = true;
    client.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session) await loadAccess();
      if (mounted) setInitialized(true);
    });

    const { data: sub } = client.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'SIGNED_OUT') {
        setAccess(null);
        setSessionExpired(!explicitSignOut.current);
        explicitSignOut.current = false;
      }
      if (event === 'SIGNED_IN') {
        setSessionExpired(false);
        // Defer: calling Supabase inside the callback can deadlock the auth lock.
        setTimeout(() => void loadAccess(), 0);
      }
    });

    // Only refresh tokens while the app is in the foreground.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
      appState.remove();
    };
  }, [client, loadAccess]);

  const signOut = useCallback(async () => {
    explicitSignOut.current = true;
    // Remove this device's push token while the session can still authorize the delete.
    await forgetCurrentPushToken(client);
    await apiSignOut(client);
  }, [client]);

  // Keep the profile's language in step with the app, so notifications and pushes use it too.
  const { language, ready: languageReady } = useI18n();
  const userId = session?.user.id ?? null;
  const syncedLocale = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) {
      syncedLocale.current = null;
      return;
    }
    if (!languageReady) return;
    const key = `${userId}:${language}`;
    if (syncedLocale.current === key) return;
    syncedLocale.current = key;
    void setMyLocale(client, userId, language).then((result) => {
      // Try again on the next change or sign-in if this one did not save.
      if (!result.ok && syncedLocale.current === key) syncedLocale.current = null;
    });
  }, [client, userId, language, languageReady]);

  const status: AuthStatus = !initialized ? 'loading' : session ? 'signedIn' : 'signedOut';

  const value = useMemo<AuthContextValue>(
    () => ({
      client,
      status,
      session,
      access,
      accessError,
      sessionExpired,
      refreshAccess: loadAccess,
      signOut,
    }),
    [client, status, session, access, accessError, sessionExpired, loadAccess, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
