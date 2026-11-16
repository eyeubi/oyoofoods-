import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { haversineMeters, nextStatusesFor, ORDER_STATUS_LABELS } from '@oyoo/domain';
import type { OrderStatus } from '@oyoo/types';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, label, money, moneyField, orderBadge } from '@/lib/format';
import { assignRider, changeOrderStatus, requestRefund, resolveIssue } from '../actions';

export const metadata: Metadata = { title: 'Order' };

const LIVE = ['offered', 'accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'];

interface OrderDetail {
  id: string;
  order_number: string;
  status: OrderStatus;
  payment_method: string;
  payment_status: string;
  currency: string;
  subtotal: number;
  discount_total: number;
  delivery_fee: number;
  service_fee: number;
  tax_total: number;
  tip_amount: number;
  total: number;
  commission_bps: number;
  delivery_address_line: string;
  delivery_city: string;
  delivery_latitude: number;
  delivery_longitude: number;
  delivery_instructions: string | null;
  distance_meters: number;
  contact_name: string | null;
  contact_phone: string | null;
  cancellation_reason: string | null;
  created_at: string;
  delivered_at: string | null;
  store: {
    id: string;
    name: string;
    phone: string | null;
    latitude: number;
    longitude: number;
  } | null;
  customer: { full_name: string | null; email: string | null } | null;
  order_items: Array<{
    id: string;
    product_name: string;
    variant_name: string | null;
    quantity: number;
    line_total: number;
    notes: string | null;
    order_item_addons: Array<{ addon_name: string }>;
  }>;
  order_status_history: Array<{
    id: number;
    from_status: string | null;
    to_status: string;
    actor: string;
    reason: string | null;
    created_at: string;
  }>;
  payments: Array<{
    id: string;
    provider: string;
    provider_payment_id: string | null;
    amount: number;
    status: string;
    failure_reason: string | null;
    created_at: string;
  }>;
  order_issues: OrderIssue | OrderIssue[] | null;
  refunds: Array<{
    id: string;
    amount: number;
    status: string;
    reason: string;
    charged_to: string;
    provider_refund_id: string | null;
    created_at: string;
  }>;
  delivery_assignments: Array<{
    id: string;
    status: string;
    assigned_by: string;
    rider_fee: number;
    offered_at: string;
    responded_at: string | null;
    failure_reason: string | null;
    rider: { id: string; full_name: string | null; phone: string | null } | null;
  }>;
}

interface RiderOption {
  user_id: string;
  is_online: boolean;
  vehicle_type: string | null;
  profile: { full_name: string | null; status: string };
}

interface OrderIssue {
  id: string;
  kind: string;
  items: Array<{ name: string; quantity: number; amount: number }>;
  note: string | null;
  suggested_refund: number;
  status: 'open' | 'resolved' | 'rejected';
  resolution_note: string | null;
  ticket_id: string | null;
  created_at: string;
}

const ISSUE_LABELS: Record<string, string> = {
  missing_items: 'Missing items',
  wrong_items: 'Wrong items',
  quality: 'Food quality',
  damaged: 'Damaged or spilled',
  late: 'Very late',
  rider: 'Rider',
  other: 'Something else',
};

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  const { data } = await supabase
    .from('orders')
    .select(
      `*, store:stores(id, name, phone, latitude, longitude),
       customer:profiles!orders_customer_id_fkey(full_name, email),
       order_items(id, product_name, variant_name, quantity, line_total, notes, order_item_addons(addon_name)),
       order_status_history(id, from_status, to_status, actor, reason, created_at),
       delivery_assignments(id, status, assigned_by, rider_fee, offered_at, responded_at, failure_reason,
         rider:profiles!delivery_assignments_rider_id_fkey(id, full_name, phone)),
       payments(id, provider, provider_payment_id, amount, status, failure_reason, created_at),
       refunds(id, amount, status, reason, charged_to, provider_refund_id, created_at),
       order_issues(id, kind, items, note, suggested_refund, status, resolution_note, ticket_id, created_at)`,
    )
    .eq('id', id)
    .maybeSingle();
  if (!data) notFound();
  const o = data as unknown as OrderDetail;
  const c = o.currency;
  const issue = Array.isArray(o.order_issues) ? (o.order_issues[0] ?? null) : o.order_issues;
  const history = [...o.order_status_history].sort((a, b) => a.id - b.id);
  const assignments = [...o.delivery_assignments].sort((a, b) =>
    b.offered_at.localeCompare(a.offered_at),
  );
  const live = assignments.find((a) => LIVE.includes(a.status));
  const nextStatuses = nextStatusesFor(o.status, 'admin');
  const canAssign =
    ['accepted', 'preparing', 'ready_for_pickup'].includes(o.status) &&
    !['picked_up', 'arrived_at_customer'].includes(live?.status ?? '');

  // Riders an admin could pick: approved, active, not holding a delivery. Nearest first.
  let riders: Array<RiderOption & { distance: number | null }> = [];
  if (canAssign && o.store) {
    const { data: rows } = await supabase
      .from('rider_profiles')
      .select('user_id, is_online, vehicle_type, profile:profiles!inner(full_name, status)')
      .eq('approval_status', 'approved')
      .eq('profile.status', 'active')
      .limit(200);
    const candidates = (rows ?? []) as unknown as RiderOption[];
    const ids = candidates.map((r) => r.user_id);
    const [{ data: busy }, { data: locations }] = await Promise.all([
      supabase.from('delivery_assignments').select('rider_id').in('status', LIVE),
      supabase.from('rider_locations').select('rider_id, latitude, longitude').in('rider_id', ids),
    ]);
    const busyIds = new Set((busy ?? []).map((b) => b.rider_id as string));
    const where = new Map(
      (locations ?? []).map((l) => [
        l.rider_id as string,
        l as { latitude: number; longitude: number },
      ]),
    );
    const store = o.store;
    riders = candidates
      .filter((r) => !busyIds.has(r.user_id))
      .map((r) => {
        const at = where.get(r.user_id);
        return {
          ...r,
          distance: at
            ? haversineMeters(at.latitude, at.longitude, store.latitude, store.longitude)
            : null,
        };
      })
      .sort(
        (a, b) =>
          Number(b.is_online) - Number(a.is_online) ||
          (a.distance ?? Infinity) - (b.distance ?? Infinity),
      )
      .slice(0, 30);
  }

  return (
    <>
      <p>
        <Link href="/dashboard/orders">← Orders</Link>
      </p>
      <div className="row-between">
        <h1>{o.order_number}</h1>
        <span className={orderBadge(o.status)}>{ORDER_STATUS_LABELS[o.status]}</span>
      </div>
      {o.cancellation_reason ? <p className="alert">Reason: {o.cancellation_reason}</p> : null}

      <div className="grid-2">
        <section className="card stack">
          <h2>Details</h2>
          <dl className="kv">
            <dt>Placed</dt>
            <dd>{dateTime(o.created_at)}</dd>
            <dt>Store</dt>
            <dd>
              {o.store?.name ?? '—'} {o.store?.phone ? `· ${o.store.phone}` : ''}
            </dd>
            <dt>Customer</dt>
            <dd>
              {o.contact_name ?? o.customer?.full_name ?? '—'} · {o.contact_phone ?? 'no phone'}
              <div className="muted">{o.customer?.email}</div>
            </dd>
            <dt>Deliver to</dt>
            <dd>
              {o.delivery_address_line}, {o.delivery_city} ({(o.distance_meters / 1000).toFixed(1)}{' '}
              km)
              {o.delivery_instructions ? (
                <div className="muted">Note: {o.delivery_instructions}</div>
              ) : null}
            </dd>
            <dt>Payment</dt>
            <dd>
              {o.payment_method} · {label(o.payment_status)}
            </dd>
            {o.delivered_at ? (
              <>
                <dt>Delivered</dt>
                <dd>{dateTime(o.delivered_at)}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <section className="card stack">
          <h2>Items</h2>
          <ul className="docs">
            {o.order_items.map((i) => (
              <li key={i.id}>
                <span>
                  {i.quantity} × {i.product_name}
                  {i.variant_name ? ` (${i.variant_name})` : ''}
                  {i.order_item_addons.length ? (
                    <span className="muted">
                      {' '}
                      + {i.order_item_addons.map((a) => a.addon_name).join(', ')}
                    </span>
                  ) : null}
                  {i.notes ? <div className="muted">“{i.notes}”</div> : null}
                </span>
                <span className="num">{money(i.line_total, c)}</span>
              </li>
            ))}
          </ul>
          <dl className="kv">
            <dt>Subtotal</dt>
            <dd className="num">{money(o.subtotal, c)}</dd>
            {o.discount_total ? (
              <>
                <dt>Discount</dt>
                <dd className="num">−{money(o.discount_total, c)}</dd>
              </>
            ) : null}
            <dt>Delivery fee</dt>
            <dd className="num">{money(o.delivery_fee, c)}</dd>
            <dt>Service fee</dt>
            <dd className="num">{money(o.service_fee, c)}</dd>
            <dt>Tax</dt>
            <dd className="num">{money(o.tax_total, c)}</dd>
            {Number(o.tip_amount) ? (
              <>
                <dt>Rider tip</dt>
                <dd className="num">{money(o.tip_amount, c)}</dd>
              </>
            ) : null}
            <dt>
              <strong>Total</strong>
            </dt>
            <dd className="num">
              <strong>{money(o.total, c)}</strong>
            </dd>
            <dt>Commission rate</dt>
            <dd className="num">{(o.commission_bps / 100).toFixed(2)}%</dd>
          </dl>
        </section>
      </div>

      <div className="grid-2">
        <section className="card stack">
          <h2>Status history</h2>
          <ol className="docs">
            {history.map((h) => (
              <li key={h.id}>
                <span>
                  <span className={orderBadge(h.to_status)}>{label(h.to_status)}</span>{' '}
                  <span className="muted">by {h.actor}</span>
                  {h.reason ? <div className="muted">{h.reason}</div> : null}
                </span>
                <span className="muted">{dateTime(h.created_at)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="card stack">
          <h2>Delivery</h2>
          {assignments.length === 0 ? (
            <p className="muted">No rider has been offered this order.</p>
          ) : null}
          <ul className="docs">
            {assignments.map((a) => (
              <li key={a.id}>
                <span>
                  <strong>{a.rider?.full_name ?? 'Rider'}</strong>{' '}
                  <span className="badge">{label(a.status)}</span>
                  <div className="muted">
                    {a.rider?.phone ?? 'no phone'} · fee {money(a.rider_fee, c)} · by{' '}
                    {a.assigned_by}
                  </div>
                  {a.failure_reason ? <div className="muted">{a.failure_reason}</div> : null}
                </span>
                <span className="muted">{dateTime(a.offered_at)}</span>
              </li>
            ))}
          </ul>
          {canAssign ? (
            <ActionForm action={assignRider.bind(null, o.id)}>
              <h3>{live ? 'Reassign' : 'Assign a rider'}</h3>
              <select name="riderId" aria-label="Rider" defaultValue="auto">
                <option value="auto">Automatic (nearest available rider)</option>
                {riders.map((r) => (
                  <option key={r.user_id} value={r.user_id}>
                    {r.profile.full_name ?? 'Rider'} · {r.is_online ? 'online' : 'offline'}
                    {r.distance !== null ? ` · ${(r.distance / 1000).toFixed(1)} km` : ''}
                    {r.vehicle_type ? ` · ${label(r.vehicle_type)}` : ''}
                  </option>
                ))}
              </select>
              <input name="reason" placeholder="Reason (required)" aria-label="Reason" required />
              <div className="action-row">
                <button className="btn" type="submit">
                  {live ? 'Reassign' : 'Assign'}
                </button>
              </div>
            </ActionForm>
          ) : null}
        </section>
      </div>

      {issue ? (
        <section className="card stack">
          <h2>Problem reported by the customer</h2>
          <p>
            <span className={`badge ${issue.status === 'open' ? 'badge-warn' : 'badge-good'}`}>
              {issue.status}
            </span>{' '}
            <strong>{ISSUE_LABELS[issue.kind] ?? issue.kind}</strong> · {dateTime(issue.created_at)}
            {issue.ticket_id ? (
              <>
                {' '}
                · <Link href={`/dashboard/support/${issue.ticket_id}`}>support ticket</Link>
              </>
            ) : null}
          </p>
          {issue.items.length ? (
            <ul className="docs">
              {issue.items.map((it, i) => (
                <li key={i}>
                  <span>
                    {it.quantity}× {it.name}
                  </span>
                  <span className="num">{money(it.amount, c)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {issue.note ? <p className="muted">“{issue.note}”</p> : null}
          <p>
            Suggested refund: <strong>{money(issue.suggested_refund, c)}</strong>{' '}
            <span className="muted">
              (what was paid for the items named; it is prefilled below)
            </span>
          </p>
          {issue.status === 'open' ? (
            <ActionForm action={resolveIssue.bind(null, issue.id, o.id)}>
              <div className="action-row">
                <select name="status" aria-label="Outcome" defaultValue="resolved">
                  <option value="resolved">Sorted out</option>
                  <option value="rejected">Not upheld</option>
                </select>
                <input
                  name="note"
                  placeholder="Note for the customer (required)"
                  aria-label="Note"
                  required
                />
                <button className="btn btn-secondary" type="submit">
                  Close report
                </button>
              </div>
            </ActionForm>
          ) : (
            <p className="muted">Note to the customer: {issue.resolution_note}</p>
          )}
        </section>
      ) : null}

      <section className="card stack">
        <h2>Payment</h2>
        <ul className="docs">
          {o.payments.map((p) => (
            <li key={p.id}>
              <span>
                <strong>
                  {p.provider === 'cash' ? 'Cash on delivery' : `Online (${p.provider})`}
                </strong>{' '}
                <span className="badge">{label(p.status)}</span>
                {p.provider_payment_id ? (
                  <div className="muted">Reference {p.provider_payment_id}</div>
                ) : null}
                {p.failure_reason ? <div className="alert">{p.failure_reason}</div> : null}
              </span>
              <span className="num">{money(p.amount, c)}</span>
            </li>
          ))}
        </ul>
        {o.refunds.length ? (
          <>
            <h3>Refunds</h3>
            <ul className="docs">
              {o.refunds.map((r) => (
                <li key={r.id}>
                  <span>
                    <span className="badge">{r.status}</span> {r.reason}
                    <div className="muted">
                      charged to {r.charged_to} · {dateTime(r.created_at)}
                      {r.provider_refund_id ? ` · ref ${r.provider_refund_id}` : ''}
                    </div>
                  </span>
                  <span className="num">{money(r.amount, c)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {o.payments.some((p) =>
          ['succeeded', 'partially_refunded', 'refund_pending'].includes(p.status),
        ) ? (
          <ActionForm action={requestRefund.bind(null, o.id, c)}>
            <h3>Refund the customer</h3>
            <div className="action-row">
              <input
                name="amount"
                inputMode="decimal"
                defaultValue={moneyField(
                  issue && issue.suggested_refund > 0 ? issue.suggested_refund : o.total,
                  c,
                )}
                aria-label="Refund amount"
                style={{ maxWidth: 140 }}
                required
              />
              <select name="charged_to" aria-label="Who pays" defaultValue="platform">
                <option value="platform">Oyoo Foods pays</option>
                <option value="merchant">Deduct from the restaurant</option>
              </select>
              <input name="reason" placeholder="Reason (required)" aria-label="Reason" required />
              <button className="btn btn-secondary" type="submit">
                Request refund
              </button>
            </div>
          </ActionForm>
        ) : null}
      </section>

      {nextStatuses.length ? (
        <section className="card stack">
          <h2>Change status</h2>
          <p className="muted">
            Use only when the restaurant or rider cannot. The change notifies the customer and is
            recorded in the audit log.
          </p>
          <ActionForm
            action={changeOrderStatus.bind(null, o.id)}
            confirmText="Change this order's status?"
          >
            <div className="action-row">
              <select name="to" aria-label="New status" required defaultValue="">
                <option value="" disabled>
                  New status…
                </option>
                {nextStatuses.map((s) => (
                  <option key={s} value={s}>
                    {ORDER_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
              <input name="reason" placeholder="Reason (required)" aria-label="Reason" required />
              <button className="btn" type="submit">
                Apply
              </button>
            </div>
          </ActionForm>
        </section>
      ) : null}
    </>
  );
}
