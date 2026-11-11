'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput, zonedToIso } from '@/lib/format';

/** Percent text ("12.5") to basis points (1250), or null when invalid. */
function percentToBps(value: string | null): number | null {
  if (!value || !/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const bps = Math.round(Number(value) * 100);
  return bps > 0 && bps <= 10000 ? bps : null;
}

const optionalInt = (value: string | null) =>
  value === null ? null : /^\d+$/.test(value) ? Number(value) : NaN;

export async function createPromo(
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; RLS allows only admins to write promo codes.
  const { supabase, userId } = await requireAdmin();
  const code = (text(form, 'code') ?? '').toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return fail('Code: 3–32 letters, numbers, dashes or underscores.');
  }
  const type = text(form, 'discount_type');
  if (type !== 'percent' && type !== 'fixed') return fail('Choose the discount type.');
  const value =
    type === 'percent'
      ? percentToBps(text(form, 'value'))
      : moneyInput(text(form, 'value'), currency);
  if (!value || value <= 0) {
    return fail(
      type === 'percent'
        ? 'Enter a percentage between 0.01 and 100.'
        : 'Enter the discount amount.',
    );
  }
  const maxDiscount = text(form, 'max_discount');
  const max = maxDiscount === null ? null : moneyInput(maxDiscount, currency);
  if (maxDiscount !== null && !max) return fail('Maximum discount is not a valid amount.');
  const minSubtotal = moneyInput(text(form, 'min_subtotal') ?? '0', currency);
  if (minSubtotal === null) return fail('Minimum order is not a valid amount.');
  const usageLimit = optionalInt(text(form, 'usage_limit'));
  const perUser = optionalInt(text(form, 'per_user_limit')) ?? 1;
  if (Number.isNaN(usageLimit) || Number.isNaN(perUser) || perUser < 1 || usageLimit === 0) {
    return fail('Usage limits must be whole numbers above zero.');
  }
  const startsAt = text(form, 'starts_at');
  const endsAt = text(form, 'ends_at');
  const funded = text(form, 'funded_by') === 'merchant' ? 'merchant' : 'platform';
  const storeId = text(form, 'store_id');
  if (funded === 'merchant' && !storeId) {
    return fail('A merchant-funded promo must be limited to one store.');
  }

  const { error } = await supabase.from('promo_codes').insert({
    code,
    description: text(form, 'description'),
    discount_type: type,
    value,
    max_discount: max,
    min_subtotal: minSubtotal,
    store_id: storeId,
    funded_by: funded,
    starts_at: startsAt ? zonedToIso(startsAt) : new Date().toISOString(),
    ends_at: endsAt ? zonedToIso(endsAt) : null,
    usage_limit: usageLimit,
    per_user_limit: perUser,
    created_by: userId,
  });
  if (error) {
    return fail(error.code === '23505' ? 'That code already exists.' : error.message);
  }
  revalidatePath('/dashboard/promos');
  return done(`Promo ${code} created.`);
}

export async function setPromoActive(
  promoId: string,
  active: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase
    .from('promo_codes')
    .update({ is_active: active })
    .eq('id', promoId);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/promos');
  return done(active ? 'Promo activated.' : 'Promo paused.');
}

/** Blocks a restaurant's deals (a reason is required and sent to the owner) or allows them again. */
export async function setDealBlocked(
  storeId: string,
  blocked: boolean,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const reason = text(form, 'reason');
  if (blocked && !reason) return fail('Give a reason; the restaurant will see it.');
  const { error } = await supabase.rpc('admin_set_deal_blocked', {
    p_store_id: storeId,
    p_blocked: blocked,
    p_reason: reason,
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/promos');
  return done(blocked ? 'Deal turned off; the restaurant was told why.' : 'Deals allowed again.');
}
