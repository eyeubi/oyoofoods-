'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput } from '@/lib/format';

const percentToBps = (v: string | null) =>
  v !== null && /^\d{1,3}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN;
const int = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : NaN);

export async function saveSettings(
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; RLS allows only admins to update settings and
  // a trigger writes each change to the audit log.
  const { supabase } = await requireAdmin();
  const row = {
    tax_bps: percentToBps(text(form, 'tax_percent')),
    default_commission_bps: percentToBps(text(form, 'commission_percent')),
    service_fee: moneyInput(text(form, 'service_fee'), currency),
    rider_base_fee: moneyInput(text(form, 'rider_base_fee'), currency),
    rider_per_km_fee: moneyInput(text(form, 'rider_per_km_fee'), currency),
    cod_enabled: form.get('cod_enabled') === 'on',
    online_payments_enabled: form.get('online_payments_enabled') === 'on',
    payment_timeout_minutes: int(text(form, 'payment_timeout_minutes')),
    customer_cancel_window_seconds: int(text(form, 'customer_cancel_window_seconds')),
    merchant_accept_minutes: int(text(form, 'merchant_accept_minutes')),
    rider_offer_timeout_seconds: int(text(form, 'rider_offer_timeout_seconds')),
    location_update_interval_seconds: int(text(form, 'location_update_interval_seconds')),
    location_stale_after_seconds: int(text(form, 'location_stale_after_seconds')),
    dispatch_radius_meters: Math.round(Number(text(form, 'dispatch_radius_km')) * 1000),
  };
  const bad = Object.entries(row).find(
    ([, v]) => v === null || (typeof v === 'number' && !Number.isFinite(v)),
  );
  if (bad) return fail(`Check the value for ${bad[0].replace(/_/g, ' ')}.`);
  if (row.tax_bps > 10000 || row.default_commission_bps > 10000) {
    return fail('Percentages cannot exceed 100.');
  }
  if (!row.cod_enabled && !row.online_payments_enabled) {
    return fail('Keep at least one payment method switched on.');
  }
  const { error } = await supabase.from('platform_settings').update(row).eq('id', true);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/settings');
  return done(
    'Settings saved. New orders use them immediately; existing orders keep their prices.',
  );
}

export async function saveCategory(
  categoryId: string | null,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const name = text(form, 'name');
  const slug = (text(form, 'slug') ?? name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const sort = int(text(form, 'sort_order') ?? '0');
  if (!name || !slug) return fail('Enter a name.');
  if (Number.isNaN(sort)) return fail('Sort order must be a whole number.');
  const row = { name, slug, sort_order: sort, is_active: form.get('is_active') === 'on' };
  const { error } = categoryId
    ? await supabase.from('store_categories').update(row).eq('id', categoryId)
    : await supabase.from('store_categories').insert(row);
  if (error) return fail(error.code === '23505' ? 'That name or slug is taken.' : error.message);
  revalidatePath('/dashboard/settings');
  return done(categoryId ? 'Category saved.' : 'Category added.');
}

const HTTPS = /^https:\/\/\S+$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Links shown in every app (sign-up, account and delete-account screens). Empty clears a link. */
export async function saveLegal(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const privacy = text(form, 'privacy_policy_url');
  const terms = text(form, 'terms_url');
  const email = text(form, 'support_email');
  if ((privacy && !HTTPS.test(privacy)) || (terms && !HTTPS.test(terms))) {
    return fail('Links must start with https://');
  }
  if (email && !EMAIL.test(email)) return fail('Enter a valid support email.');
  const { error } = await supabase
    .from('platform_settings')
    .update({ privacy_policy_url: privacy, terms_url: terms, support_email: email })
    .eq('id', true);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/settings');
  return done('Links saved. The apps show them right away.');
}
