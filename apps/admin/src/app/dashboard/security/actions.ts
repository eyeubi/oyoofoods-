'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

export async function setMfaRequired(
  required: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  // The database refuses to require MFA from a session that has not passed it (no lock-out).
  const { supabase } = await requireAdmin();
  const { error } = await supabase
    .from('platform_settings')
    .update({ admin_mfa_required: required })
    .eq('id', true);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/security');
  return done(
    required
      ? 'Two-step verification is now required for every administrator.'
      : 'Two-step verification is now optional.',
  );
}
