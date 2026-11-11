import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, money } from '@/lib/format';
import { createPromo, setDealBlocked, setPromoActive } from './actions';

export const metadata: Metadata = { title: 'Promotions' };

interface Promo {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percent' | 'fixed';
  value: number;
  max_discount: number | null;
  min_subtotal: number;
  funded_by: string;
  starts_at: string;
  ends_at: string | null;
  usage_limit: number | null;
  per_user_limit: number;
  times_redeemed: number;
  is_active: boolean;
  store: { name: string } | null;
}

interface Deal {
  store_id: string;
  percent_bps: number;
  min_subtotal: number;
  max_discount: number | null;
  ends_at: string | null;
  is_active: boolean;
  blocked_by_admin: boolean;
  updated_at: string;
  store: { name: string } | null;
}

export default async function PromosPage() {
  const { supabase } = await requireAdmin();
  const [{ data: settings }, { data, error }, { data: stores }, { data: dealRows }] =
    await Promise.all([
      supabase.from('platform_settings').select('currency').single(),
      supabase
        .from('promo_codes')
        .select('*, store:stores(name)')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('stores').select('id, name').eq('status', 'approved').order('name'),
      supabase
        .from('store_deals')
        .select(
          'store_id, percent_bps, min_subtotal, max_discount, ends_at, is_active, blocked_by_admin, updated_at, store:stores(name)',
        )
        .order('updated_at', { ascending: false }),
    ]);
  const deals = (dealRows ?? []) as unknown as Deal[];
  const currency = (settings?.currency as string | undefined) ?? 'PKR';
  const promos = (data ?? []) as unknown as Promo[];
  const now = Date.now();

  const state = (p: Promo) => {
    if (!p.is_active) return { text: 'paused', tone: 'badge-warn' };
    if (p.ends_at && new Date(p.ends_at).getTime() < now)
      return { text: 'ended', tone: 'badge-bad' };
    if (new Date(p.starts_at).getTime() > now) return { text: 'scheduled', tone: 'badge-info' };
    if (p.usage_limit !== null && p.times_redeemed >= p.usage_limit)
      return { text: 'used up', tone: 'badge-bad' };
    return { text: 'live', tone: 'badge-good' };
  };

  return (
    <>
      <h1>Promotions</h1>
      <section className="card stack">
        <h2>New promo code</h2>
        <ActionForm action={createPromo.bind(null, currency)}>
          <div className="form-grid">
            <Field label="Code" name="code" placeholder="WELCOME10" required />
            <Field label="Description (shown to customers)" name="description" />
            <div className="field">
              <label htmlFor="discount_type">Type</label>
              <select id="discount_type" name="discount_type" defaultValue="percent">
                <option value="percent">Percentage off</option>
                <option value="fixed">Fixed amount off</option>
              </select>
            </div>
            <Field
              label="Value (% or amount)"
              name="value"
              placeholder="10"
              inputMode="decimal"
              required
            />
            <Field label="Maximum discount (optional)" name="max_discount" inputMode="decimal" />
            <Field label="Minimum order" name="min_subtotal" placeholder="0" inputMode="decimal" />
            <div className="field">
              <label htmlFor="store_id">Store</label>
              <select id="store_id" name="store_id" defaultValue="">
                <option value="">All stores</option>
                {(stores ?? []).map((s) => (
                  <option key={s.id as string} value={s.id as string}>
                    {s.name as string}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="funded_by">Who pays the discount</label>
              <select id="funded_by" name="funded_by" defaultValue="platform">
                <option value="platform">Oyoo Foods (reimbursed to the store)</option>
                <option value="merchant">The store</option>
              </select>
            </div>
            <Field label="Starts" name="starts_at" type="datetime-local" />
            <Field label="Ends (optional)" name="ends_at" type="datetime-local" />
            <Field label="Total uses (optional)" name="usage_limit" inputMode="numeric" />
            <Field
              label="Uses per customer"
              name="per_user_limit"
              placeholder="1"
              inputMode="numeric"
            />
          </div>
          <div className="action-row">
            <button className="btn" type="submit">
              Create promo
            </button>
          </div>
        </ActionForm>
      </section>

      {error ? <p className="alert">Could not load promos: {error.message}</p> : null}
      {promos.length === 0 ? <p className="muted">No promo codes yet.</p> : null}
      {promos.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Discount</th>
                <th>Applies to</th>
                <th>Valid</th>
                <th className="num">Used</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {promos.map((p) => {
                const s = state(p);
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.code}</strong>
                      <div className="muted">{p.description ?? ''}</div>
                    </td>
                    <td>
                      {p.discount_type === 'percent'
                        ? `${p.value / 100}%`
                        : money(p.value, currency)}
                      {p.max_discount ? (
                        <div className="muted">max {money(p.max_discount, currency)}</div>
                      ) : null}
                      {p.min_subtotal ? (
                        <div className="muted">min order {money(p.min_subtotal, currency)}</div>
                      ) : null}
                    </td>
                    <td>
                      {p.store?.name ?? 'All stores'}
                      <div className="muted">paid by {p.funded_by}</div>
                    </td>
                    <td>
                      {dateTime(p.starts_at)}
                      <div className="muted">
                        until {p.ends_at ? dateTime(p.ends_at) : 'no end date'}
                      </div>
                    </td>
                    <td className="num">
                      {p.times_redeemed}
                      {p.usage_limit ? ` / ${p.usage_limit}` : ''}
                      <div className="muted">{p.per_user_limit} per customer</div>
                    </td>
                    <td>
                      <span className={`badge ${s.tone}`}>{s.text}</span>
                    </td>
                    <td>
                      <ActionForm
                        action={setPromoActive.bind(null, p.id, !p.is_active)}
                        className="action-row"
                      >
                        <button className="btn btn-secondary btn-small" type="submit">
                          {p.is_active ? 'Pause' : 'Activate'}
                        </button>
                      </ActionForm>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <section className="card">
        <h2>Restaurant deals</h2>
        <p className="muted">
          Owners and managers set these in the restaurant app: a percentage off the food, paid for
          by the restaurant. A deal and a promo code never stack; the bigger discount applies.
        </p>
        {deals.length === 0 ? <p className="muted">No restaurant has set a deal yet.</p> : null}
        {deals.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th>Deal</th>
                  <th>Until</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {deals.map((d) => {
                  const ended = d.ends_at !== null && new Date(d.ends_at).getTime() < now;
                  const status = d.blocked_by_admin
                    ? { text: 'blocked', tone: 'badge-bad' }
                    : !d.is_active
                      ? { text: 'off', tone: 'badge-warn' }
                      : ended
                        ? { text: 'ended', tone: 'badge-warn' }
                        : { text: 'live', tone: 'badge-good' };
                  return (
                    <tr key={d.store_id}>
                      <td>{d.store?.name ?? '—'}</td>
                      <td>
                        {d.percent_bps / 100}% off
                        <div className="muted">
                          {Number(d.min_subtotal)
                            ? `min ${money(d.min_subtotal, currency)}`
                            : 'no minimum'}
                          {d.max_discount ? ` · up to ${money(d.max_discount, currency)}` : ''}
                        </div>
                      </td>
                      <td>{d.ends_at ? dateTime(d.ends_at) : 'no end date'}</td>
                      <td>
                        <span className={`badge ${status.tone}`}>{status.text}</span>
                      </td>
                      <td>
                        <ActionForm
                          action={setDealBlocked.bind(null, d.store_id, !d.blocked_by_admin)}
                          className="action-row"
                        >
                          {d.blocked_by_admin ? null : (
                            <input name="reason" placeholder="Reason (sent to the restaurant)" />
                          )}
                          <button className="btn btn-secondary btn-small" type="submit">
                            {d.blocked_by_admin ? 'Allow deals' : 'Turn off'}
                          </button>
                        </ActionForm>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </>
  );
}

function Field({
  label,
  name,
  ...rest
}: { label: string; name: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} {...rest} />
    </div>
  );
}
