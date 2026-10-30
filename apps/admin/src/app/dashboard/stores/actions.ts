'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

export type { ActionState };

const STATUSES = ['approved', 'rejected', 'suspended', 'pending'] as const;
type Status = (typeof STATUSES)[number];

export async function setStoreStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  // Every server action re-checks admin access; the database checks it again in the RPC.
  const { supabase } = await requireAdmin();
  const storeId = String(form.get('storeId') ?? '');
  const status = String(form.get('status') ?? '') as Status;
  const note = String(form.get('note') ?? '').trim() || null;
  if (!STATUSES.includes(status)) return { error: 'Unknown status.', ok: null };
  if ((status === 'rejected' || status === 'suspended') && !note) {
    return { error: 'Add a note explaining the decision; the merchant will see it.', ok: null };
  }
  const { error } = await supabase.rpc('admin_set_store_status', {
    p_store_id: storeId,
    p_status: status,
    p_note: note,
  });
  if (error) return { error: error.message, ok: null };
  revalidatePath('/dashboard/stores');
  return { error: null, ok: `Store ${status}.` };
}

export async function reviewDocument(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const documentId = String(form.get('documentId') ?? '');
  const status = String(form.get('status') ?? '');
  const note = String(form.get('note') ?? '').trim() || null;
  if (status !== 'approved' && status !== 'rejected') return { error: 'Unknown status.', ok: null };
  const { error } = await supabase.rpc('admin_review_document', {
    p_document_id: documentId,
    p_status: status,
    p_note: note,
  });
  if (error) return { error: error.message, ok: null };
  // Rider and store documents share this action.
  revalidatePath('/dashboard/stores');
  revalidatePath('/dashboard/riders');
  return { error: null, ok: `Document ${status}.` };
}

export async function setStoreCommission(
  storeId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const raw = String(form.get('percent') ?? '').trim();
  let bps: number | null = null;
  if (raw !== '') {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) > 100) {
      return {
        error: 'Enter a percentage between 0 and 100, or leave empty for the default.',
        ok: null,
      };
    }
    bps = Math.round(Number(raw) * 100);
  }
  const { error } = await supabase.rpc('admin_set_store_commission', {
    p_store_id: storeId,
    p_commission_bps: bps,
  });
  if (error) return { error: error.message, ok: null };
  revalidatePath('/dashboard/stores');
  return {
    error: null,
    ok: bps === null ? 'Store uses the default commission.' : `Commission set to ${raw}%.`,
  };
}
