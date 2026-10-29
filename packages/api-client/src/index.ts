import {
  createClient,
  type AuthError,
  type PostgrestError,
  type SupabaseClient,
  type SupportedStorage,
} from '@supabase/supabase-js';
import type { AccountStatus, AppRole, ApprovalStatus, Profile } from '@oyoo/types';
import {
  firstError,
  profileUpdateSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  type ProfileUpdateInput,
  type SignInInput,
  type SignUpInput,
} from '@oyoo/validation';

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
  return createClient(options.url, options.anonKey, {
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
  if (/Failed to fetch|Network request failed/i.test(msg))
    return 'Network error. Check your connection and try again.';
  // Database errors raised by our RPCs carry user-safe messages.
  return msg || 'Something went wrong. Please try again.';
}

export interface MyAccess {
  user_id: string;
  status: AccountStatus;
  roles: AppRole[];
  rider_approval: ApprovalStatus | null;
}

export async function signUp(
  client: OyooClient,
  input: SignUpInput,
  emailRedirectTo?: string,
): Promise<Result<{ needsEmailConfirmation: boolean }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { email, password, fullName, phone, role } = parsed.data;
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo,
      // requested_role is untrusted input: the database trigger only accepts customer/rider/merchant.
      data: { full_name: fullName, phone: phone ?? null, requested_role: role },
    },
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: { needsEmailConfirmation: !data.session } };
}

export async function signIn(client: OyooClient, input: SignInInput): Promise<Result<null>> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { error } = await client.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function requestPasswordReset(
  client: OyooClient,
  email: string,
  redirectTo?: string,
): Promise<Result<null>> {
  const parsed = resetPasswordSchema.safeParse({ email });
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { error } = await client.auth.resetPasswordForEmail(parsed.data.email, { redirectTo });
  // Always report success to avoid revealing which emails are registered.
  if (error && !/not found/i.test(error.message))
    return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function signOut(client: OyooClient): Promise<void> {
  // 'local' clears this device's session even when offline; the refresh token is revoked server-side when reachable.
  await client.auth.signOut({ scope: 'local' });
}

export async function fetchMyAccess(client: OyooClient): Promise<Result<MyAccess>> {
  const { data, error } = await client.rpc('get_my_access');
  if (error) return { ok: false, error: toErrorMessage(error) };
  if (!data) return { ok: false, error: 'Profile not found.' };
  return { ok: true, data: data as MyAccess };
}

export async function ensureCustomerRole(client: OyooClient): Promise<Result<null>> {
  const { error } = await client.rpc('ensure_customer_role');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function fetchMyProfile(client: OyooClient): Promise<Result<Profile>> {
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, phone, email, avatar_url, status, created_at, updated_at')
    .single();
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as Profile };
}

export async function updateMyProfile(
  client: OyooClient,
  userId: string,
  input: ProfileUpdateInput,
): Promise<Result<null>> {
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { error } = await client
    .from('profiles')
    .update({ full_name: parsed.data.fullName, phone: parsed.data.phone ?? null })
    .eq('id', userId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export type { Session, User, AuthChangeEvent, SupportedStorage } from '@supabase/supabase-js';

export * from './customer';
export * from './merchant';
