import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { money, moneyField } from '@/lib/format';
import { saveArea } from './actions';

export const metadata: Metadata = { title: 'Delivery areas' };

interface Area {
  id: string;
  name: string;
  city: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  is_active: boolean;
  base_fee: number;
  per_km_fee: number;
  included_meters: number;
  max_distance_meters: number;
  free_delivery_threshold: number | null;
}

export default async function AreasPage() {
  const { supabase } = await requireAdmin();
  const [{ data: settings }, { data, error }, { data: stores }] = await Promise.all([
    supabase.from('platform_settings').select('currency').single(),
    supabase.from('service_areas').select('*').order('name'),
    supabase.from('stores').select('service_area_id').eq('status', 'approved'),
  ]);
  const currency = (settings?.currency as string | undefined) ?? 'USD';
  const areas = (data ?? []) as Area[];
  const storeCount = new Map<string, number>();
  for (const s of stores ?? []) {
    const id = s.service_area_id as string | null;
    if (id) storeCount.set(id, (storeCount.get(id) ?? 0) + 1);
  }

  return (
    <>
      <h1>Delivery areas</h1>
      <p className="muted">
        Stores join the nearest active area that contains them. Customers can order from a store
        when they are within the area’s maximum delivery distance of it. Fee = base fee + per-km fee
        beyond the included distance; free above the threshold.
      </p>
      {error ? <p className="alert">Could not load areas: {error.message}</p> : null}
      {areas.map((a) => (
        <details key={a.id} className="card">
          <summary className="row-between" style={{ cursor: 'pointer' }}>
            <span>
              <strong>{a.name}</strong> · {a.city}{' '}
              <span className={`badge ${a.is_active ? 'badge-good' : 'badge-bad'}`}>
                {a.is_active ? 'active' : 'inactive'}
              </span>
            </span>
            <span className="muted">
              {storeCount.get(a.id) ?? 0} stores · {money(a.base_fee, currency)} +{' '}
              {money(a.per_km_fee, currency)}/km
            </span>
          </summary>
          <AreaForm area={a} currency={currency} />
        </details>
      ))}
      <section className="card stack">
        <h2>New delivery area</h2>
        <AreaForm area={null} currency={currency} />
      </section>
    </>
  );
}

function AreaForm({ area, currency }: { area: Area | null; currency: string }) {
  const prefix = area?.id ?? 'new';
  const km = (m: number | undefined) => (m === undefined ? '' : String(m / 1000));
  const fields: Array<[string, string, string | number | undefined, string?]> = [
    ['name', 'Name', area?.name],
    ['city', 'City', area?.city],
    ['center_lat', 'Centre latitude', area?.center_lat, 'decimal'],
    ['center_lng', 'Centre longitude', area?.center_lng, 'decimal'],
    ['radius_km', 'Area radius (km)', km(area?.radius_meters), 'decimal'],
    ['max_distance_km', 'Max delivery distance (km)', km(area?.max_distance_meters), 'decimal'],
    ['included_km', 'Included distance (km)', km(area?.included_meters ?? 0), 'decimal'],
    ['base_fee', 'Base fee', moneyField(area?.base_fee ?? 0, currency), 'decimal'],
    ['per_km_fee', 'Per-km fee', moneyField(area?.per_km_fee ?? 0, currency), 'decimal'],
    [
      'free_delivery_threshold',
      'Free delivery from (optional)',
      moneyField(area?.free_delivery_threshold, currency),
      'decimal',
    ],
  ];
  return (
    <ActionForm action={saveArea.bind(null, area?.id ?? null, currency)}>
      <div className="form-grid">
        {fields.map(([name, labelText, value, mode]) => (
          <div className="field" key={name}>
            <label htmlFor={`${prefix}-${name}`}>{labelText}</label>
            <input
              id={`${prefix}-${name}`}
              name={name}
              defaultValue={value ?? ''}
              inputMode={mode as 'decimal' | undefined}
              required={!name.startsWith('free')}
            />
          </div>
        ))}
        <label className="check">
          <input type="checkbox" name="is_active" defaultChecked={area?.is_active ?? true} /> Active
        </label>
      </div>
      <div className="action-row">
        <button className="btn" type="submit">
          {area ? 'Save changes' : 'Create area'}
        </button>
      </div>
    </ActionForm>
  );
}
