'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput } from '@/lib/format';

/**
 * Creates or updates a combo deal for a restaurant. The form has name, description, image_url,
 * price, is_available and one qty_<productId> number per menu item. save_combo checks the items
 * and that the deal costs less than its items bought separately.
 */
export async function saveComboAction(
  storeId: string,
  comboId: string | null,
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const price = moneyInput(text(form, 'price'), currency);
  if (!price || price <= 0) return fail('Enter the deal price.');
  const items: Array<{ product_id: string; quantity: number }> = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith('qty_')) continue;
    const quantity = Number(String(value).trim() || '0');
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
      return fail('Quantities must be whole numbers from 0 to 20.');
    }
    if (quantity > 0) items.push({ product_id: key.slice(4), quantity });
  }
  const { error } = await supabase.rpc('save_combo', {
    p_store_id: storeId,
    p_combo: {
      id: comboId,
      name: text(form, 'name'),
      description: text(form, 'description'),
      image_url: text(form, 'image_url'),
      price,
      is_available: form.get('is_available') === 'on',
      items,
    },
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/deals');
  if (comboId) return done('Deal saved.');
  redirect(`/dashboard/deals?store=${storeId}`);
}

/** Puts a deal on or takes it off the menu for now, keeping its items and price. */
export async function setComboAvailable(
  comboId: string,
  available: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { data: combo, error: readError } = await supabase
    .from('products')
    .select(
      'store_id, name, description, image_url, price, product_combo_items!product_combo_items_combo_id_fkey(product_id, quantity, sort_order)',
    )
    .eq('id', comboId)
    .eq('is_combo', true)
    .single();
  if (readError || !combo) return fail(readError?.message ?? 'Deal not found.');
  const parts = (
    (combo.product_combo_items ?? []) as Array<{
      product_id: string;
      quantity: number;
      sort_order: number;
    }>
  ).sort((a, b) => a.sort_order - b.sort_order);
  const { error } = await supabase.rpc('save_combo', {
    p_store_id: combo.store_id,
    p_combo: {
      id: comboId,
      name: combo.name,
      description: combo.description,
      image_url: combo.image_url,
      price: combo.price,
      is_available: available,
      items: parts.map((p) => ({ product_id: p.product_id, quantity: p.quantity })),
    },
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/deals');
  return done(available ? 'Deal is on the menu.' : 'Deal taken off the menu for now.');
}

export async function deleteComboAction(
  comboId: string,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc('delete_combo', { p_combo_id: comboId });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/deals');
  return done('Deal removed.');
}
