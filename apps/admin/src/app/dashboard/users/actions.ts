'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

export async function setAccountStatus(
  userId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; the database checks it again in the RPC.
  const { supabase } = await requireAdmin();
  const status = text(form, 'status');
  const reason = text(form, 'reason');
  if (status !== 'active' && status !== 'suspended') return fail('Unknown status.');
  if (status === 'suspended' && !reason) return fail('Add a reason for the suspension.');
  const { error } = await supabase.rpc('admin_set_account_status', {
    p_user_id: userId,
    p_status: status,
    p_reason: reason,
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/users');
  return done(status === 'active' ? 'Account reactivated.' : 'Account suspended.');
}
