'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { zonedToIso } from '@/lib/format';

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_BYTES = 2 * 1024 * 1024;

export async function createBanner(_prev: ActionState, form: FormData): Promise<ActionState> {
  // RLS and storage policies allow only admins to write banners and their images.
  const { supabase } = await requireAdmin();
  const title = text(form, 'title');
  const action = text(form, 'action') ?? 'none';
  const storeId = text(form, 'store_id');
  const promo = text(form, 'promo_code')?.toUpperCase() ?? null;
  if (!title || title.length < 2 || title.length > 60)
    return fail('Title must be 2–60 characters.');
  if (!['none', 'store', 'promo'].includes(action)) return fail('Choose what the banner opens.');
  if (action === 'store' && !storeId) return fail('Choose the restaurant the banner opens.');
  if (action === 'promo' && !promo) return fail('Enter the promo code the banner shows.');

  let imageUrl: string | null = null;
  const file = form.get('image');
  if (file instanceof File && file.size > 0) {
    const ext = IMAGE_TYPES[file.type];
    if (!ext) return fail('Upload a JPEG, PNG or WebP image.');
    if (file.size > MAX_BYTES) return fail('Image must be 2 MB or smaller.');
    const path = `banners/${randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from('public-media')
      .upload(path, Buffer.from(await file.arrayBuffer()), {
        contentType: file.type,
        upsert: false,
      });
    if (error) return fail(`Image upload failed: ${error.message}`);
    imageUrl = supabase.storage.from('public-media').getPublicUrl(path).data.publicUrl;
  }

  const startsAt = text(form, 'starts_at');
  const endsAt = text(form, 'ends_at');
  const { error } = await supabase.from('home_banners').insert({
    title,
    subtitle: text(form, 'subtitle'),
    image_url: imageUrl,
    action,
    store_id: action === 'store' ? storeId : null,
    promo_code: action === 'promo' ? promo : null,
    starts_at: startsAt ? zonedToIso(startsAt) : new Date().toISOString(),
    ends_at: endsAt ? zonedToIso(endsAt) : null,
    sort_order: Number(text(form, 'sort_order') ?? 0) || 0,
  });
  if (error) return fail(error.message);
  revalidatePath('/dashboard/banners');
  return done('Banner created. Customers see it on the home screen during its dates.');
}

export async function setBannerActive(
  bannerId: string,
  active: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase
    .from('home_banners')
    .update({ is_active: active })
    .eq('id', bannerId);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/banners');
  return done(active ? 'Banner shown.' : 'Banner hidden.');
}

export async function deleteBanner(
  bannerId: string,
  imageUrl: string | null,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from('home_banners').delete().eq('id', bannerId);
  if (error) return fail(error.message);
  const path = imageUrl?.split('/public-media/')[1];
  if (path?.startsWith('banners/')) await supabase.storage.from('public-media').remove([path]);
  revalidatePath('/dashboard/banners');
  return done('Banner deleted.');
}
