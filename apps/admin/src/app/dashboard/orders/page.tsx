import type { Metadata } from 'next';
import Link from 'next/link';
import { ORDER_STATUS_LABELS } from '@oyoo/domain';
import type { OrderStatus } from '@oyoo/types';
import { requireAdmin } from '@/lib/auth';
import { dateTime, money, orderBadge } from '@/lib/format';

export const metadata: Metadata = { title: 'Orders' };

const FILTERS: Record<string, { label: string; statuses: OrderStatus[] }> = {
  active: {
    label: 'In progress',
    statuses: ['placed', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way'],
  },
  placed: { label: 'Waiting for restaurant', statuses: ['placed'] },
  awaiting_rider: {
    label: 'Without rider',
    statuses: ['accepted', 'preparing', 'ready_for_pickup'],
  },
  delivered: { label: 'Delivered', statuses: ['delivered'] },
  problems: {
    label: 'Cancelled / failed',
    statuses: ['cancelled', 'rejected', 'delivery_failed', 'payment_failed'],
  },
  all: { label: 'All', statuses: [] },
};
const PAGE_SIZE = 25;
const LIVE_ASSIGNMENT = ['accepted', 'arrived_at_store', 'picked_up', 'arrived_at_customer'];

interface OrderRow {
  id: string;
  order_number: string;
  status: OrderStatus;
  payment_method: string;
  total: number;
  currency: string;
  created_at: string;
  delivery_city: string;
  store: { name: string } | null;
  customer: { full_name: string | null } | null;
  delivery_assignments: Array<{ status: string }>;
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const filter = params.status && params.status in FILTERS ? params.status : 'active';
  const q = (params.q ?? '').trim().toUpperCase();
  const page = Math.max(1, Number(params.page) || 1);

  let query = supabase
    .from('orders')
    .select(
      `id, order_number, status, payment_method, total, currency, created_at, delivery_city,
       store:stores(name), customer:profiles!orders_customer_id_fkey(full_name), delivery_assignments(status)`,
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const statuses = FILTERS[filter]!.statuses;
  if (statuses.length) query = query.in('status', statuses);
  if (q) query = query.ilike('order_number', `%${q}%`);
  const { data, error, count } = await query;
  let orders = (data ?? []) as unknown as OrderRow[];
  if (filter === 'awaiting_rider') {
    orders = orders.filter(
      (o) => !o.delivery_assignments.some((d) => LIVE_ASSIGNMENT.includes(d.status)),
    );
  }
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const href = (p: number) =>
    `/dashboard/orders?status=${filter}&q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <>
      <h1>Orders</h1>
      <nav className="tabs" aria-label="Order status">
        {Object.entries(FILTERS).map(([key, f]) => (
          <Link
            key={key}
            href={`/dashboard/orders?status=${key}`}
            aria-current={key === filter ? 'page' : undefined}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      <form className="search" role="search">
        <input type="hidden" name="status" value={filter} />
        <input
          name="q"
          defaultValue={q}
          placeholder="Order number, e.g. OY100003"
          aria-label="Search orders"
        />
        <button className="btn btn-secondary" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="alert">Could not load orders: {error.message}</p> : null}
      {!error && orders.length === 0 ? <p className="muted">No orders here.</p> : null}
      {orders.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Placed</th>
                <th>Store</th>
                <th>Customer</th>
                <th>Status</th>
                <th>Rider</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const live = o.delivery_assignments.find((d) => LIVE_ASSIGNMENT.includes(d.status));
                const offered = o.delivery_assignments.some((d) => d.status === 'offered');
                return (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/dashboard/orders/${o.id}`}>{o.order_number}</Link>
                    </td>
                    <td>{dateTime(o.created_at)}</td>
                    <td>{o.store?.name ?? '—'}</td>
                    <td>
                      {o.customer?.full_name ?? '—'}
                      <div className="muted">{o.delivery_city}</div>
                    </td>
                    <td>
                      <span className={orderBadge(o.status)}>{ORDER_STATUS_LABELS[o.status]}</span>
                    </td>
                    <td className="muted">
                      {live ? live.status.replace(/_/g, ' ') : offered ? 'offer sent' : '—'}
                    </td>
                    <td className="num">
                      {money(o.total, o.currency)}
                      <div className="muted">{o.payment_method}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {pages > 1 && filter !== 'awaiting_rider' ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={href(page - 1)}>← Previous</Link> : <span />}
          <span className="muted">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={href(page + 1)}>Next →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
