'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput } from '@/lib/format';

export async function changeOrderStatus(
  orderId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; the database checks it again in the RPC.
  const { supabase } = await requireAdmin();
  const to = text(form, 'to');
  const reason = text(form, 'reason');
  if (!to) return fail('Choose the new status.');
  if (!reason) return fail('A reason is required; it is stored in the audit log.');
  const { error } = await supabase.rpc('admin_update_order_status', {
    p_order_id: orderId,
    p_to: to,
    p_reason: reason,
  });
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/orders/${orderId}`);
  return done(`Order moved to ${to.replace(/_/g, ' ')}.`);
}

export async function assignRider(
  orderId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const rider = text(form, 'riderId');
  const reason = text(form, 'reason');
  if (!reason) return fail('A reason is required; it is stored in the audit log.');
  const { data, error } = await supabase.rpc('admin_assign_rider', {
    p_order_id: orderId,
    p_rider_id: rider === 'auto' || !rider ? null : rider,
    p_reason: reason,
  });
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/orders/${orderId}`);
  return done(
    data
      ? 'Offer sent to the rider.'
      : 'Released for automatic dispatch; no rider is available right now.',
  );
}

export async function requestRefund(
  orderId: string,
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const amount = moneyInput(text(form, 'amount'), currency);
  const reason = text(form, 'reason');
  const chargedTo = text(form, 'charged_to') === 'merchant' ? 'merchant' : 'platform';
  if (!amount || amount <= 0) return fail('Enter the amount to refund.');
  if (!reason) return fail('A reason is required.');
  const { error } = await supabase.rpc('admin_request_refund', {
    p_order_id: orderId,
    p_amount: amount,
    p_reason: reason,
    p_charged_to: chargedTo,
  });
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/orders/${orderId}`);
  return done('Refund requested. Pay it back, then complete it under Finance → Refunds.');
}

/** Closes a customer's problem report; the database sends the note to the customer. */
export async function resolveIssue(
  issueId: string,
  orderId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const status = text(form, 'status') === 'rejected' ? 'rejected' : 'resolved';
  const note = text(form, 'note');
  if (!note) return fail('Write a note for the customer.');
  const { error } = await supabase.rpc('admin_resolve_order_issue', {
    p_issue_id: issueId,
    p_status: status,
    p_note: note,
  });
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/orders/${orderId}`);
  return done('Report closed; the customer has been told.');
}
