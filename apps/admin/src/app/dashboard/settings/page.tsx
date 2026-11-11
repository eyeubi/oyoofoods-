import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, moneyField } from '@/lib/format';
import { saveCategory, saveLegal, saveSettings } from './actions';

export const metadata: Metadata = { title: 'Settings' };

interface Settings {
  currency: string;
  tax_bps: number;
  service_fee: number;
  default_commission_bps: number;
  rider_base_fee: number;
  rider_per_km_fee: number;
  cod_enabled: boolean;
  online_payments_enabled: boolean;
  payment_timeout_minutes: number;
  customer_cancel_window_seconds: number;
  merchant_accept_minutes: number;
  rider_offer_timeout_seconds: number;
  location_update_interval_seconds: number;
  location_stale_after_seconds: number;
  dispatch_radius_meters: number;
  privacy_policy_url: string | null;
  terms_url: string | null;
  support_email: string | null;
  updated_at: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export default async function SettingsPage() {
  const { supabase } = await requireAdmin();
  const [{ data, error }, { data: cats }] = await Promise.all([
    supabase.from('platform_settings').select('*').single(),
    supabase
      .from('store_categories')
      .select('id, name, slug, sort_order, is_active')
      .order('sort_order'),
  ]);
  if (error || !data) return <p className="alert">Could not load settings: {error?.message}</p>;
  const s = data as Settings;
  const c = s.currency;

  const fields: Array<{ name: string; label: string; value: string | number; hint?: string }> = [
    {
      name: 'tax_percent',
      label: 'Tax (%)',
      value: s.tax_bps / 100,
      hint: 'Charged on the discounted item subtotal',
    },
    {
      name: 'service_fee',
      label: `Service fee (${c})`,
      value: moneyField(s.service_fee, c),
      hint: 'Per order',
    },
    {
      name: 'commission_percent',
      label: 'Default commission (%)',
      value: s.default_commission_bps / 100,
      hint: 'Stores can have their own rate',
    },
    {
      name: 'rider_base_fee',
      label: `Rider pay per delivery (${c})`,
      value: moneyField(s.rider_base_fee, c),
    },
    {
      name: 'rider_per_km_fee',
      label: `Rider pay per km (${c})`,
      value: moneyField(s.rider_per_km_fee, c),
      hint: 'Store-to-customer distance',
    },
    {
      name: 'dispatch_radius_km',
      label: 'Rider search radius (km)',
      value: s.dispatch_radius_meters / 1000,
    },
    {
      name: 'rider_offer_timeout_seconds',
      label: 'Offer timeout (seconds)',
      value: s.rider_offer_timeout_seconds,
      hint: '15–600',
    },
    {
      name: 'location_update_interval_seconds',
      label: 'Rider location interval (s)',
      value: s.location_update_interval_seconds,
      hint: '5–300',
    },
    {
      name: 'location_stale_after_seconds',
      label: 'Location stale after (s)',
      value: s.location_stale_after_seconds,
      hint: 'At least 30',
    },
    {
      name: 'customer_cancel_window_seconds',
      label: 'Customer cancel window (s)',
      value: s.customer_cancel_window_seconds,
      hint: 'Before the store accepts',
    },
    {
      name: 'merchant_accept_minutes',
      label: 'Restaurant answer time (min)',
      value: s.merchant_accept_minutes,
      hint: '3–60; unanswered orders are cancelled after this',
    },
  ];

  return (
    <>
      <h1>Settings</h1>
      <section className="card stack">
        <div className="row-between">
          <h2>Platform</h2>
          <span className="muted">
            Currency {c} · last changed {dateTime(s.updated_at)}
          </span>
        </div>
        <ActionForm
          action={saveSettings.bind(null, c)}
          confirmText="Save platform settings? New orders and deliveries use them immediately."
        >
          <div className="form-grid">
            {fields.map((f) => (
              <div className="field" key={f.name}>
                <label htmlFor={f.name}>{f.label}</label>
                <input
                  id={f.name}
                  name={f.name}
                  defaultValue={f.value}
                  inputMode="decimal"
                  required
                />
                {f.hint ? <span className="hint">{f.hint}</span> : null}
              </div>
            ))}
            <label className="check">
              <input type="checkbox" name="cod_enabled" defaultChecked={s.cod_enabled} /> Cash on
              delivery
            </label>
            <label className="check">
              <input
                type="checkbox"
                name="online_payments_enabled"
                defaultChecked={s.online_payments_enabled}
              />{' '}
              Online payments (Safepay)
            </label>
            <div className="field">
              <label htmlFor="payment_timeout_minutes">Time to pay online (minutes)</label>
              <input
                id="payment_timeout_minutes"
                name="payment_timeout_minutes"
                defaultValue={s.payment_timeout_minutes}
                inputMode="numeric"
                required
              />
              <span className="hint">5–120; unpaid orders are cancelled after this</span>
            </div>
          </div>
          <p className="muted">
            Switch on online payments only after the Safepay keys are set and the payment functions
            are deployed (docs/API_INTEGRATIONS.md). Customers otherwise see an error at checkout.
          </p>
          <div className="action-row">
            <button className="btn" type="submit">
              Save settings
            </button>
          </div>
        </ActionForm>
      </section>

      <section className="card stack">
        <h2>Legal and contact</h2>
        <p className="muted">
          Required by Google Play and the App Store. The apps link to these on sign-up, in Account
          and on the delete-account screen. Publish the policy pages on your website first.
        </p>
        <ActionForm action={saveLegal}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="privacy_policy_url">Privacy policy URL</label>
              <input
                id="privacy_policy_url"
                name="privacy_policy_url"
                type="url"
                placeholder="https://oyoofoods.com/privacy"
                defaultValue={s.privacy_policy_url ?? ''}
              />
            </div>
            <div className="field">
              <label htmlFor="terms_url">Terms of service URL</label>
              <input
                id="terms_url"
                name="terms_url"
                type="url"
                placeholder="https://oyoofoods.com/terms"
                defaultValue={s.terms_url ?? ''}
              />
            </div>
            <div className="field">
              <label htmlFor="support_email">Support email</label>
              <input
                id="support_email"
                name="support_email"
                type="email"
                placeholder="support@oyoofoods.com"
                defaultValue={s.support_email ?? ''}
              />
            </div>
          </div>
          <div className="action-row">
            <button className="btn" type="submit">
              Save links
            </button>
          </div>
        </ActionForm>
      </section>

      <section className="card stack">
        <h2>Store categories</h2>
        <p className="muted">
          Shown as filters in the customer app. Hidden categories keep their stores.
        </p>
        {((cats ?? []) as Category[]).map((cat) => (
          <CategoryForm key={cat.id} category={cat} />
        ))}
        <h3>Add a category</h3>
        <CategoryForm category={null} />
      </section>
    </>
  );
}

function CategoryForm({ category }: { category: Category | null }) {
  const id = category?.id ?? 'new';
  return (
    <ActionForm action={saveCategory.bind(null, category?.id ?? null)} className="actions">
      <div className="action-row">
        <input
          name="name"
          defaultValue={category?.name}
          placeholder="Name"
          aria-label="Category name"
          required
        />
        <input
          name="slug"
          defaultValue={category?.slug}
          placeholder="slug (auto)"
          aria-label="Slug"
          style={{ maxWidth: 160 }}
        />
        <input
          name="sort_order"
          defaultValue={category?.sort_order ?? 0}
          aria-label="Sort order"
          inputMode="numeric"
          style={{ maxWidth: 80 }}
        />
        <label className="check" htmlFor={`active-${id}`}>
          <input
            id={`active-${id}`}
            type="checkbox"
            name="is_active"
            defaultChecked={category?.is_active ?? true}
          />{' '}
          Visible
        </label>
        <button className="btn btn-secondary btn-small" type="submit">
          {category ? 'Save' : 'Add'}
        </button>
      </div>
    </ActionForm>
  );
}
