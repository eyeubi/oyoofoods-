import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { createBanner, deleteBanner, setBannerActive } from './actions';

export const metadata: Metadata = { title: 'Home banners' };

interface Banner {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string | null;
  action: 'none' | 'store' | 'promo';
  promo_code: string | null;
  starts_at: string;
  ends_at: string | null;
  sort_order: number;
  is_active: boolean;
  store: { name: string } | null;
}

export default async function BannersPage() {
  const { supabase } = await requireAdmin();
  const [{ data, error }, { data: stores }] = await Promise.all([
    supabase
      .from('home_banners')
      .select('*, store:stores(name)')
      .order('sort_order')
      .order('created_at', { ascending: false }),
    supabase.from('stores').select('id, name').eq('status', 'approved').order('name'),
  ]);
  const banners = (data ?? []) as unknown as Banner[];
  const now = Date.now();
  const state = (b: Banner) =>
    !b.is_active
      ? ['hidden', 'badge-warn']
      : b.ends_at && new Date(b.ends_at).getTime() < now
        ? ['ended', 'badge-bad']
        : new Date(b.starts_at).getTime() > now
          ? ['scheduled', 'badge-info']
          : ['live', 'badge-good'];

  return (
    <>
      <h1>Home banners</h1>
      <p className="muted">
        Banners appear at the top of the customer app’s home screen, in sort order. A banner can
        open a restaurant or show a promo code. Use wide images (about 1200 × 500 px).
      </p>
      <section className="card stack">
        <h2>New banner</h2>
        <ActionForm action={createBanner}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="title">Title</label>
              <input id="title" name="title" maxLength={60} required placeholder="Weekend deal" />
            </div>
            <div className="field">
              <label htmlFor="subtitle">Subtitle (optional)</label>
              <input id="subtitle" name="subtitle" maxLength={120} placeholder="20% off burgers" />
            </div>
            <div className="field">
              <label htmlFor="action">When tapped</label>
              <select id="action" name="action" defaultValue="none">
                <option value="none">Nothing (information only)</option>
                <option value="store">Open a restaurant</option>
                <option value="promo">Show a promo code</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="store_id">Restaurant</label>
              <select id="store_id" name="store_id" defaultValue="">
                <option value="">—</option>
                {(stores ?? []).map((s) => (
                  <option key={s.id as string} value={s.id as string}>
                    {s.name as string}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="promo_code">Promo code</label>
              <input id="promo_code" name="promo_code" placeholder="WEEKEND20" />
            </div>
            <div className="field">
              <label htmlFor="image">Image (JPEG/PNG/WebP, max 2 MB)</label>
              <input id="image" name="image" type="file" accept="image/jpeg,image/png,image/webp" />
            </div>
            <div className="field">
              <label htmlFor="starts_at">Starts</label>
              <input id="starts_at" name="starts_at" type="datetime-local" />
            </div>
            <div className="field">
              <label htmlFor="ends_at">Ends (optional)</label>
              <input id="ends_at" name="ends_at" type="datetime-local" />
            </div>
            <div className="field">
              <label htmlFor="sort_order">Order</label>
              <input id="sort_order" name="sort_order" defaultValue={0} inputMode="numeric" />
            </div>
          </div>
          <div className="action-row">
            <button className="btn" type="submit">
              Create banner
            </button>
          </div>
        </ActionForm>
      </section>

      {error ? <p className="alert">Could not load banners: {error.message}</p> : null}
      {!banners.length ? <p className="muted">No banners yet.</p> : null}
      <div className="stack">
        {banners.map((b) => {
          const [label, tone] = state(b);
          return (
            <article key={b.id} className="card" style={{ display: 'flex', gap: 16 }}>
              {b.image_url ? (
                <img
                  src={b.image_url}
                  alt=""
                  style={{ width: 200, height: 84, objectFit: 'cover', borderRadius: 8 }}
                />
              ) : (
                <div className="banner-placeholder">{b.title}</div>
              )}
              <div className="stack" style={{ flex: 1, gap: 4 }}>
                <div className="row-between">
                  <strong>{b.title}</strong>
                  <span className={`badge ${tone}`}>{label}</span>
                </div>
                {b.subtitle ? <span className="muted">{b.subtitle}</span> : null}
                <span className="muted">
                  {b.action === 'store'
                    ? `Opens ${b.store?.name ?? 'restaurant'}`
                    : b.action === 'promo'
                      ? `Shows code ${b.promo_code}`
                      : 'Information only'}{' '}
                  · {dateTime(b.starts_at)} – {b.ends_at ? dateTime(b.ends_at) : 'no end'} · order{' '}
                  {b.sort_order}
                </span>
                <div className="action-row">
                  <ActionForm
                    action={setBannerActive.bind(null, b.id, !b.is_active)}
                    className="action-row"
                  >
                    <button className="btn btn-secondary btn-small" type="submit">
                      {b.is_active ? 'Hide' : 'Show'}
                    </button>
                  </ActionForm>
                  <ActionForm
                    action={deleteBanner.bind(null, b.id, b.image_url)}
                    className="action-row"
                    confirmText="Delete this banner?"
                  >
                    <button className="btn btn-secondary btn-small" type="submit">
                      Delete
                    </button>
                  </ActionForm>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
