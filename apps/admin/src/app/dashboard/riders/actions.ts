'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import type { ActionState } from '../stores/actions';

const STATUSES = ['approved', 'rejected', 'suspended', 'pending'] as const;
type Status = (typeof STATUSES)[number];

export async function setRiderApproval(_prev: ActionState, form: FormData): Promise<ActionState> {
  // Every server action re-checks admin access; the database checks it again in the RPC.
  const { supabase } = await requireAdmin();
  const riderId = String(form.get('riderId') ?? '');
  const status = String(form.get('status') ?? '') as Status;
  const note = String(form.get('note') ?? '').trim() || null;
  if (!STATUSES.includes(status)) return { error: 'Unknown status.', ok: null };
  if ((status === 'rejected' || status === 'suspended') && !note) {
    return { error: 'Add a note explaining the decision; the rider will see it.', ok: null };
  }
  const { error } = await supabase.rpc('admin_set_rider_approval', {
    p_user_id: riderId,
    p_status: status,
    p_note: note,
  });
  if (error) return { error: error.message, ok: null };
  revalidatePath('/dashboard/riders');
  return { error: null, ok: `Rider ${status}.` };
}
