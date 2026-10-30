'use server';

import { redirect } from 'next/navigation';
import { toErrorMessage, type MyAccess } from '@oyoo/api-client';
import { signInSchema, firstError } from '@oyoo/validation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface LoginState {
  error: string | null;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { error: firstError(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: toErrorMessage(error) };

  const { data } = await supabase.rpc('get_my_access');
  const access = data as MyAccess | null;
  if (!access || access.status !== 'active' || !access.roles.includes('admin')) {
    await supabase.auth.signOut({ scope: 'local' });
    // Same message for wrong role and wrong password would hide too much from legitimate staff;
    // this reveals only that the credentials are valid for a non-admin account.
    return { error: 'This account does not have administrator access.' };
  }
  // Admins with an authenticator (or when it is required) confirm a code next.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  redirect(aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? '/login/mfa' : '/dashboard');
}

export async function logout(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: 'local' });
  redirect('/login');
}
