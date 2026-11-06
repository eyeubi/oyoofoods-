import { toErrorMessage, type OyooClient, type Result } from './core';

export * from './core';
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

/** Saves the app language on the profile so notifications and pushes arrive in that language. */
export async function setMyLocale(
  client: OyooClient,
  userId: string,
  locale: 'en' | 'ur',
): Promise<Result<null>> {
  const { error } = await client.from('profiles').update({ locale }).eq('id', userId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export type { Session, User, AuthChangeEvent, SupportedStorage } from '@supabase/supabase-js';

export * from './customer';
export * from './merchant';
export * from './rider';

/** Saves this device's push token for the given app (moves it if another account used it). */
export async function registerPushToken(
  client: OyooClient,
  input: {
    token: string;
    platform: 'ios' | 'android' | 'web';
    app: 'customer' | 'rider' | 'merchant';
  },
): Promise<Result<null>> {
  const { error } = await client.rpc('register_device_token', {
    p_token: input.token,
    p_platform: input.platform,
    p_app: input.app,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

/** Removes this device's push token on sign-out so the next user does not get the alerts. */
export async function unregisterPushToken(client: OyooClient, token: string): Promise<void> {
  await client.from('device_tokens').delete().eq('token', token);
}

export interface ClientErrorReport {
  app: 'customer' | 'rider' | 'merchant' | 'admin';
  message: string;
  stack?: string | null;
  context?: Record<string, unknown>;
  platform?: string | null;
  appVersion?: string | null;
}

/** Sends an error report for admins to review. Never throws: reporting must not cause errors. */
export async function reportClientError(
  client: OyooClient,
  report: ClientErrorReport,
): Promise<void> {
  try {
    await client.rpc('report_client_error', {
      p_app: report.app,
      p_message: report.message,
      p_stack: report.stack ?? null,
      p_context: report.context ?? {},
      p_platform: report.platform ?? null,
      p_app_version: report.appVersion ?? null,
    });
  } catch {
    // ignore
  }
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

/** The signed-in user's notifications for one app, newest first (RLS limits rows to the user). */
export async function listNotifications(
  client: OyooClient,
  types: { include?: string[]; exclude?: string[] } = {},
  limit = 50,
): Promise<Result<AppNotification[]>> {
  let q = client
    .from('notifications')
    .select('id, type, title, body, data, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (types.include?.length) q = q.or(types.include.map((t) => `type.like.${t}`).join(','));
  for (const t of types.exclude ?? []) q = q.not('type', 'like', t);
  const { data, error } = await q;
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as AppNotification[] };
}

export async function markNotificationsRead(client: OyooClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await client.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
}

/**
 * Permanently deletes the signed-in user's account (personal data removed, order records kept
 * anonymized). `confirm` must be the word DELETE. Signs out locally afterwards.
 */
export async function deleteMyAccount(client: OyooClient, confirm: string): Promise<Result<null>> {
  const { error } = await client.rpc('delete_my_account', { p_confirm: confirm });
  if (error) return { ok: false, error: toErrorMessage(error) };
  await client.auth.signOut({ scope: 'local' });
  return { ok: true, data: null };
}
