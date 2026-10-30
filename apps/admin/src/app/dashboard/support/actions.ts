'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export async function replyToTicket(
  ticketId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; RLS allows admins to post on any ticket.
  const { supabase, userId } = await requireAdmin();
  const body = text(form, 'body');
  if (!body) return fail('Write a message.');
  const internal = form.get('internal') === 'on';
  const { error } = await supabase.from('support_ticket_messages').insert({
    ticket_id: ticketId,
    author_id: userId,
    body,
    is_internal: internal,
  });
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/support/${ticketId}`);
  return done(internal ? 'Internal note added.' : 'Reply sent; the customer was notified.');
}

export async function updateTicket(
  ticketId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase, userId } = await requireAdmin();
  const status = text(form, 'status');
  const priority = text(form, 'priority');
  if (!status || !STATUSES.includes(status) || !priority || !PRIORITIES.includes(priority)) {
    return fail('Choose a status and priority.');
  }
  const { error } = await supabase
    .from('support_tickets')
    .update({
      status,
      priority,
      assigned_to: form.get('assign_me') === 'on' ? userId : null,
    })
    .eq('id', ticketId);
  if (error) return fail(error.message);
  revalidatePath(`/dashboard/support/${ticketId}`);
  return done('Ticket updated.');
}

export async function setReviewHidden(
  reviewId: string,
  hidden: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from('reviews').update({ is_hidden: hidden }).eq('id', reviewId);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/support');
  return done(hidden ? 'Review hidden.' : 'Review visible again.');
}
