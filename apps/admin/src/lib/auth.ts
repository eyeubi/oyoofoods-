import 'server-only';
import { redirect } from 'next/navigation';
import type { MyAccess } from '@oyoo/api-client';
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
  return { supabase, userId: data.user.id, email: data.user.email };
}
