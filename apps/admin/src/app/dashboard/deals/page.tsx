import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { money, moneyField } from '@/lib/format';
import { deleteComboAction, saveComboAction, setComboAvailable } from './actions';

export const metadata: Metadata = { title: 'Deals' };

interface ComboRow {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  price: number;
  is_available: boolean;
  store: { name: string } | null;
  product_combo_items: Array<{
    product_id: string;
    quantity: number;
    sort_order: number;
    item: { name: string; price: number } | null;
  }>;
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  product_variants: Array<{ is_available: boolean }>;
  product_addon_groups: Array<{ min_select: number }>;
}

/** The items bought separately and the percent a deal saves. */
function saving(c: ComboRow) {
  const list = c.product_combo_items.reduce(
    (n, x) => n + Number(x.item?.price ?? 0) * x.quantity,
    0,
  );
  const percent = list > c.price ? Math.round(((list - c.price) / list) * 100) : 0;
  return { list, percent };
}

/**
 * Combo deals: a few of a restaurant's items at one price. Restaurant owners and managers make them
 * in the restaurant app; Oyoo admins can make, change, pause and remove them here for any restaurant.
 */
export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string; edit?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const [{ data: settings }, { data: stores }, { data: rows, error }] = await Promise.all([
    supabase.from('platform_settings').select('currency').single(),
    supabase.from('stores').select('id, name').eq('status', 'approved').order('name'),
    supabase
      .from('products')
      .select(
        'id, store_id, name, description, image_url, price, is_available, store:stores(name), product_combo_items!product_combo_items_combo_id_fkey(product_id, quantity, sort_order, item:products!product_combo_items_product_id_fkey(name, price))',
      )
      .eq('is_combo', true)
      .eq('is_archived', false)
      .order('created_at', { ascending: false })
      .limit(300),
  ]);
  const currency = (settings?.currency as string | undefined) ?? 'PKR';
  const combos = (rows ?? []) as unknown as ComboRow[];
  const editing = params.edit ? (combos.find((c) => c.id === params.edit) ?? null) : null;
  const storeId = editing?.store_id ?? params.store ?? null;

  // The chosen restaurant's plain items (no sizes, no required extras) that can go in a deal.
  let items: MenuItem[] = [];
  if (storeId) {
    const { data } = await supabase
      .from('products')
      .select('id, name, price, product_variants(is_available), product_addon_groups(min_select)')
      .eq('store_id', storeId)
      .eq('is_combo', false)
      .eq('is_archived', false)
      .order('name');
    items = ((data ?? []) as unknown as MenuItem[]).filter(
      (p) =>
        !p.product_variants.some((v) => v.is_available) &&
        !p.product_addon_groups.some((g) => g.min_select > 0),
    );
  }
  const qty = new Map(editing?.product_combo_items.map((x) => [x.product_id, x.quantity]) ?? []);
  const storeName = (stores ?? []).find((s) => s.id === storeId)?.name as string | undefined;

  return (
    <>
      <h1>Deals</h1>
      <p className="muted">
        A deal is a few of a restaurant&apos;s items at one price, for example 1 burger, 1 fries and
        1 cold drink. Customers see deals on the home screen and at the top of the menu. Restaurants
        make their own in the restaurant app. Single-item discounts are set per item by the
        restaurant.
      </p>

      <section className="card stack">
        <h2>{editing ? `Edit “${editing.name}”` : 'New deal'}</h2>
        <form method="get" className="action-row">
          <select name="store" defaultValue={storeId ?? ''} aria-label="Restaurant">
            <option value="">Choose a restaurant…</option>
            {(stores ?? []).map((s) => (
              <option key={s.id as string} value={s.id as string}>
                {s.name as string}
              </option>
            ))}
          </select>
          <button className="btn btn-secondary btn-small" type="submit">
            Show menu
          </button>
          {editing ? (
            <Link className="btn btn-secondary btn-small" href="/dashboard/deals">
              Cancel editing
            </Link>
          ) : null}
        </form>

        {storeId ? (
          <ActionForm
            key={editing?.id ?? storeId}
            action={saveComboAction.bind(null, storeId, editing?.id ?? null, currency)}
          >
            <p className="muted">Restaurant: {storeName ?? '—'}</p>
            <div className="form-grid">
              <Field label="Deal name" name="name" defaultValue={editing?.name} required />
              <Field
                label="Price"
                name="price"
                inputMode="decimal"
                defaultValue={editing ? moneyField(editing.price, currency) : undefined}
                required
              />
              <Field
                label="Description (optional)"
                name="description"
                defaultValue={editing?.description ?? undefined}
              />
              <Field
                label="Photo URL (optional)"
                name="image_url"
                defaultValue={editing?.image_url ?? undefined}
              />
            </div>
            <label className="action-row">
              <input
                type="checkbox"
                name="is_available"
                defaultChecked={editing ? editing.is_available : true}
              />
              On the menu now
            </label>
            {items.length === 0 ? (
              <p className="muted">
                This restaurant has no plain items yet (items with sizes or required extras cannot
                be in a deal).
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="num">Menu price</th>
                      <th className="num">How many in the deal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td className="num">{money(p.price, currency)}</td>
                        <td className="num">
                          <input
                            name={`qty_${p.id}`}
                            type="number"
                            min={0}
                            max={20}
                            defaultValue={qty.get(p.id) ?? 0}
                            aria-label={`How many ${p.name}`}
                            style={{ width: 80 }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="action-row">
              <button className="btn" type="submit">
                {editing ? 'Save deal' : 'Create deal'}
              </button>
            </div>
          </ActionForm>
        ) : (
          <p className="muted">Choose a restaurant to pick the items in the deal.</p>
        )}
      </section>

      {error ? <p className="alert">Could not load deals: {error.message}</p> : null}
      {combos.length === 0 ? <p className="muted">No deals yet.</p> : null}
      {combos.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Deal</th>
                <th>Restaurant</th>
                <th>What&apos;s in it</th>
                <th className="num">Price</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {combos.map((c) => {
                const s = saving(c);
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      {c.description ? <div className="muted">{c.description}</div> : null}
                    </td>
                    <td>{c.store?.name ?? '—'}</td>
                    <td>
                      {[...c.product_combo_items]
                        .sort((a, b) => a.sort_order - b.sort_order)
                        .map((x) => `${x.quantity}× ${x.item?.name ?? '?'}`)
                        .join(', ')}
                    </td>
                    <td className="num">
                      {money(c.price, currency)}
                      <div className="muted">
                        <s>{money(s.list, currency)}</s> · {s.percent}% off
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${c.is_available ? 'badge-good' : 'badge-warn'}`}>
                        {c.is_available ? 'on menu' : 'paused'}
                      </span>
                    </td>
                    <td>
                      <div className="action-row">
                        <Link
                          className="btn btn-secondary btn-small"
                          href={`/dashboard/deals?edit=${c.id}`}
                        >
                          Edit
                        </Link>
                        <ActionForm
                          action={setComboAvailable.bind(null, c.id, !c.is_available)}
                          className="action-row"
                        >
                          <button className="btn btn-secondary btn-small" type="submit">
                            {c.is_available ? 'Pause' : 'Put on menu'}
                          </button>
                        </ActionForm>
                        <ActionForm
                          action={deleteComboAction.bind(null, c.id)}
                          className="action-row"
                          confirmText={`Remove the deal “${c.name}”? Customers will no longer see it.`}
                        >
                          <button className="btn btn-secondary btn-small" type="submit">
                            Remove
                          </button>
                        </ActionForm>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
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
