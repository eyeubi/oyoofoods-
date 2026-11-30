import {
  createClient,
  type AuthError,
  type PostgrestError,
  type SupabaseClient,
  type SupportedStorage,
} from '@supabase/supabase-js';
import { createResilientFetch, NETWORK_MESSAGE, setProbeTarget, TIMEOUT_MESSAGE } from './network';

export type OyooClient = SupabaseClient;

export interface ClientOptions {
  url: string;
  anonKey: string;
  /** Secure session storage (e.g. SecureStore-backed on mobile). Omit on the web to use cookies/localStorage. */
  storage?: SupportedStorage;
  /** Mobile apps must pass false; deep-link auth callbacks are handled explicitly. */
  detectSessionInUrl?: boolean;
}

export function createOyooClient(options: ClientOptions): OyooClient {
  setProbeTarget(options.url, options.anonKey);
  return createClient(options.url, options.anonKey, {
    // Time limits and retries for reads; see network.ts. PostgREST's own retries are switched off
    // so that a failed read is retried once in one place, not by both layers.
    global: { fetch: createResilientFetch() },
    db: { retry: false },
    auth: {
      storage: options.storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: options.detectSessionInUrl ?? false,
    },
  });
}

/** Uniform result type so screens never need try/catch around API calls. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export function toErrorMessage(
  error: AuthError | PostgrestError | Error | null | undefined,
): string {
  if (!error) return 'Something went wrong. Please try again.';
  const msg = error.message || '';
  if (/Invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/Email not confirmed/i.test(msg))
    return 'Please verify your email address before signing in.';
  if (/User already registered/i.test(msg)) return 'An account with this email already exists.';
  if (/rate limit|too many requests/i.test(msg))
    return 'Too many attempts. Please wait a moment and try again.';
  if (/JWT expired|session.*(expired|missing)/i.test(msg))
    return 'Your session has expired. Please sign in again.';
  if (/TimeoutError|timed out|too slow/i.test(msg)) return TIMEOUT_MESSAGE;
  // Browsers, React Native and expo/fetch (which passes on the Android exception) word a lost
  // connection differently.
  if (
    /Failed to fetch|fetch failed|Network request failed|Load failed|NetworkError|UnknownHost|Unable to resolve host|SocketTimeout|ConnectException|SSLException|ENOTFOUND|ECONNRESET|ECONNREFUSED|connection (abort|reset|refused)/i.test(
      msg,
    )
  )
    return NETWORK_MESSAGE;
  // Database errors raised by our RPCs carry user-safe messages.
  return msg || 'Something went wrong. Please try again.';
}
