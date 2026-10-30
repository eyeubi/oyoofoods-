import 'server-only';
import type { createSupabaseServerClient } from './supabase/server';

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export interface MfaStatus {
  /** The session has passed a TOTP check. */
  verified: boolean;
  /** The user has a verified authenticator, so a code can be requested. */
  enrolled: boolean;
  /** Platform setting: admins must use two-step verification. */
  required: boolean;
}

export async function getMfaStatus(supabase: Client): Promise<MfaStatus> {
  const [{ data: aal }, { data: settings }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.from('platform_settings').select('admin_mfa_required').single(),
  ]);
  return {
    verified: aal?.currentLevel === 'aal2',
    enrolled: aal?.nextLevel === 'aal2',
    required: Boolean(settings?.admin_mfa_required),
  };
}
