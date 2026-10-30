'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput } from '@/lib/format';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function createPayout(
  kind: 'merchant' | 'rider',
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; the database checks it again in the RPC.
  const { supabase } = await requireAdmin();
  const payee = text(form, 'payee');
  const start = text(form, 'start');
  const end = text(form, 'end');
  if (!payee) return fail(kind === 'merchant' ? 'Choose a store.' : 'Choose a rider.');
  if (!start || !end || !DATE.test(start) || !DATE.test(end)) return fail('Choose the period.');
  const { error } =
    kind === 'merchant'
      ? await supabase.rpc('admin_create_merchant_payout', {
          p_store_id: payee,
          p_period_start: start,
          p_period_end: end,
        })
      : await supabase.rpc('admin_create_rider_payout', {
          p_rider_id: payee,
          p_period_start: start,
          p_period_end: end,
        });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/finance');
  return done('Payout created. Pay it, then mark it paid with the transfer reference.');
}

export async function updatePayout(
  kind: 'merchant' | 'rider',
  payoutId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const status = text(form, 'status');
  if (!status) return fail('Choose an action.');
  const { error } = await supabase.rpc('admin_update_payout', {
    p_kind: kind,
    p_payout_id: payoutId,
    p_status: status,
    p_reference: text(form, 'reference'),
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/finance');
  return done(`Payout marked ${status}.`);
}

export async function recordCashDeposit(
  riderId: string,
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const amount = moneyInput(text(form, 'amount'), currency);
  const reference = text(form, 'reference');
  if (!amount || amount <= 0) return fail('Enter the amount received.');
  if (!reference) return fail('Enter the receipt number or reference.');
  const { error } = await supabase.rpc('admin_record_cash_deposit', {
    p_rider_id: riderId,
    p_amount: amount,
    p_reference: reference,
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/finance');
  return done('Deposit recorded.');
}

export async function completeRefund(
  refundId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const status = text(form, 'status');
  if (status !== 'succeeded' && status !== 'rejected' && status !== 'failed') {
    return fail('Choose the result.');
  }
  const { error } = await supabase.rpc('admin_complete_refund', {
    p_refund_id: refundId,
    p_status: status,
    p_reference: text(form, 'reference'),
    p_charged_to: text(form, 'charged_to'),
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/finance');
  return done(
    status === 'succeeded' ? 'Refund completed; the customer was notified.' : `Refund ${status}.`,
  );
}
