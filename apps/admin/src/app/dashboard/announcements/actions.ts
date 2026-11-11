'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

const AUDIENCE_LABEL: Record<string, string> = {
  customers: 'customers',
  riders: 'riders',
  merchants: 'restaurant teams',
  everyone: 'everyone',
};

/** Sends an announcement; the database checks admin access, lengths and the hourly limit. */
export async function sendAnnouncement(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const audience = text(form, 'audience');
  if (!audience || !(audience in AUDIENCE_LABEL)) return fail('Choose who should receive it.');
  const { data, error } = await supabase.rpc('admin_send_announcement', {
    p_audience: audience,
    p_title_en: text(form, 'title_en'),
    p_body_en: text(form, 'body_en'),
    p_title_ur: text(form, 'title_ur'),
    p_body_ur: text(form, 'body_ur'),
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/announcements');
  const sent = data as { recipients: number };
  return done(`Sent to ${sent.recipients} ${AUDIENCE_LABEL[audience]}.`);
}
