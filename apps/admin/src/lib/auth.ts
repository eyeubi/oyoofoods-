import 'server-only';
import { redirect } from 'next/navigation';
import type { MyAccess } from '@oyoo/api-client';
import { getMfaStatus } from './mfa';
import { createSupabaseServerClient } from './supabase/server';

export interface AdminContext {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  userId: string;
  email: string | undefined;
}

/**
 * Verifies the caller is an active admin. Call at the top of every admin page and server action:
 * the proxy only refreshes sessions and is not an authorization boundary.
 */
export async function requireAdmin(): Promise<AdminContext> {
  const supabase = await createSupabaseServerClient();
  // getUser() validates the JWT with Supabase Auth; getSession() alone would trust the cookie.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect('/login');

  const { data: access } = await supabase.rpc('get_my_access');
  const a = access as MyAccess | null;
  if (!a || a.status !== 'active' || !a.roles.includes('admin')) {
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login?error=not_admin');
  }
  // Two-step verification: required by platform setting, and always asked once an admin has an
  // authenticator. The database enforces the same rule (private.is_admin requires aal2).
  const mfa = await getMfaStatus(supabase);
  if (!mfa.verified && (mfa.required || mfa.enrolled)) redirect('/login/mfa');
  return { supabase, userId: data.user.id, email: data.user.email };
}
