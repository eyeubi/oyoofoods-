'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, text, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';
import { moneyInput } from '@/lib/format';

function parseArea(form: FormData, currency: string) {
  const num = (name: string) => {
    const v = text(form, name);
    return v === null ? NaN : Number(v);
  };
  const km = (name: string) => Math.round(num(name) * 1000);
  const name = text(form, 'name');
  const city = text(form, 'city');
  const lat = num('center_lat');
  const lng = num('center_lng');
  const radius = km('radius_km');
  const maxDistance = km('max_distance_km');
  const included = km('included_km');
  const baseFee = moneyInput(text(form, 'base_fee') ?? '0', currency);
  const perKm = moneyInput(text(form, 'per_km_fee') ?? '0', currency);
  const freeText = text(form, 'free_delivery_threshold');
  const free = freeText === null ? null : moneyInput(freeText, currency);

  if (!name || !city) return { error: 'Name and city are required.' } as const;
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) {
    return { error: 'Enter a valid centre latitude and longitude.' } as const;
  }
  if (!(radius > 0) || !(maxDistance > 0) || !(included >= 0)) {
    return { error: 'Distances must be positive numbers of kilometres.' } as const;
  }
  if (baseFee === null || perKm === null || (freeText !== null && free === null)) {
    return { error: 'Fees must be valid amounts.' } as const;
  }
  return {
    row: {
      name,
      city,
      center_lat: lat,
      center_lng: lng,
      radius_meters: radius,
      max_distance_meters: maxDistance,
      included_meters: included,
      base_fee: baseFee,
      per_km_fee: perKm,
      free_delivery_threshold: free,
      is_active: form.get('is_active') === 'on',
    },
  } as const;
}

export async function saveArea(
  areaId: string | null,
  currency: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  // Every server action re-checks admin access; RLS allows only admins to write service areas.
  const { supabase } = await requireAdmin();
  const parsed = parseArea(form, currency);
  if (!parsed.row) return fail(parsed.error ?? 'Check the area details.');
  const { error } = areaId
    ? await supabase.from('service_areas').update(parsed.row).eq('id', areaId)
    : await supabase.from('service_areas').insert(parsed.row);
  if (error) return fail(error.code === '23505' ? 'An area with that name exists.' : error.message);
  revalidatePath('/dashboard/areas');
  return done(areaId ? 'Area updated.' : 'Area created.');
}
