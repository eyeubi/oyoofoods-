import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_TIMEZONE as TIMEZONE, money } from '@/lib/format';

export const metadata: Metadata = { title: 'Overview' };

const RANGES = {
  '24h': { label: 'Last 24 hours', days: 1 },
  '7d': { label: 'Last 7 days', days: 7 },
  '30d': { label: 'Last 30 days', days: 30 },
} as const;
type Range = keyof typeof RANGES;

interface Attention {
  id: string;
  order_number: string;
  store_name: string;
  kind: 'waiting_restaurant' | 'no_rider' | 'late';
  since: string;
}
const ATTENTION: Record<Attention['kind'], { label: string; tone: string }> = {
  waiting_restaurant: { label: 'Restaurant has not answered', tone: 'badge-warn' },
  no_rider: { label: 'No rider yet', tone: 'badge-bad' },
  late: { label: 'Running late', tone: 'badge-bad' },
};

interface Metrics {
  currency: string;
  orders: number;
  delivered: number;
  cancelled: number;
  gov: number;
  item_sales: number;
  discounts: number;
  delivery_fees: number;
  service_fees: number;
  tax: number;
  commission: number;
  rider_pay: number;
  platform_net: number;
  refunds: number;
  new_customers: number;
  daily: Array<{ day: string; orders: number; delivered: number; gov: number }>;
  top_stores: Array<{ store_id: string; name: string; orders: number; gov: number }>;
  live: Record<
    | 'in_progress'
    | 'awaiting_merchant'
    | 'awaiting_rider'
    | 'riders_online'
    | 'pending_stores'
    | 'pending_riders'
    | 'pending_documents'
    | 'open_tickets'
    | 'rider_cash_outstanding',
    number
  >;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const range: Range = params.range && params.range in RANGES ? (params.range as Range) : '7d';
  const to = new Date();
  const from = new Date(to.getTime() - RANGES[range].days * 86_400_000);

  const { data, error } = await supabase.rpc('admin_dashboard_metrics', {
    p_from: from.toISOString(),
    p_to: to.toISOString(),
    p_tz: TIMEZONE,
  });
  if (error || !data) {
    return (
      <>
        <h1>Overview</h1>
        <p className="alert">Could not load metrics: {error?.message ?? 'no data'}</p>
      </>
    );
  }
  const m = data as Metrics;
  // Individual orders that need someone now (cancelled automatically if a restaurant never answers).
  const { data: attentionData } = await supabase.rpc('admin_attention_orders');
  const attention = (attentionData ?? []) as Attention[];
  const now = Date.now();
  const c = m.currency;
  const aov = m.delivered ? Math.round(m.gov / m.delivered) : 0;
  const completion = m.orders ? Math.round((m.delivered / m.orders) * 100) : 0;

  const queue = [
    {
      label: 'Orders waiting for a restaurant',
      value: m.live.awaiting_merchant,
      href: '/dashboard/orders?status=placed',
    },
    {
      label: 'Orders without a rider',
      value: m.live.awaiting_rider,
      href: '/dashboard/orders?status=awaiting_rider',
    },
    {
      label: 'Stores to review',
      value: m.live.pending_stores,
      href: '/dashboard/stores?status=pending',
    },
    {
      label: 'Riders to review',
      value: m.live.pending_riders,
      href: '/dashboard/riders?status=pending',
    },
    { label: 'Open support tickets', value: m.live.open_tickets, href: '/dashboard/support' },
  ];

  return (
    <>
      <div className="row-between">
        <h1>Overview</h1>
        <nav className="tabs" aria-label="Period">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <Link
              key={r}
              href={`/dashboard?range=${r}`}
              aria-current={r === range ? 'page' : undefined}
            >
              {RANGES[r].label}
            </Link>
          ))}
        </nav>
      </div>

      <section className="stats" aria-label="Needs attention">
        {queue.map((q) => (
          <Link
            key={q.label}
            href={q.href}
            className="queue"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <div
              className="card"
              style={q.value ? { borderColor: 'var(--color-warning)' } : undefined}
            >
              <div className="muted">{q.label}</div>
              <div className="stat-value">{q.value}</div>
            </div>
          </Link>
        ))}
      </section>

      {attention.length ? (
        <section className="card" aria-label="Orders needing action">
          <h2>Orders needing action now</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Restaurant</th>
                  <th>Problem</th>
                  <th className="num">For</th>
                </tr>
              </thead>
              <tbody>
                {attention.map((a) => (
                  <tr key={`${a.kind}-${a.id}`}>
                    <td>
                      <Link href={`/dashboard/orders/${a.id}`}>{a.order_number}</Link>
                    </td>
                    <td>{a.store_name}</td>
                    <td>
                      <span className={`badge ${ATTENTION[a.kind].tone}`}>
                        {ATTENTION[a.kind].label}
                      </span>
                    </td>
                    <td className="num">
                      {Math.max(0, Math.round((now - new Date(a.since).getTime()) / 60_000))} min
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="stats" aria-label="Key figures">
        <Stat
          label="Gross order value"
          value={money(m.gov, c)}
          hint={`${m.delivered} delivered orders`}
        />
        <Stat
          label="Platform net revenue"
          value={money(m.platform_net, c)}
          hint="After merchant and rider shares"
        />
        <Stat label="Commission" value={money(m.commission, c)} />
        <Stat label="Average order value" value={money(aov, c)} />
        <Stat
          label="Orders"
          value={String(m.orders)}
          hint={`${completion}% delivered · ${m.cancelled} cancelled`}
        />
        <Stat label="New customers" value={String(m.new_customers)} />
        <Stat
          label="Riders online now"
          value={String(m.live.riders_online)}
          hint={`${m.live.in_progress} orders in progress`}
        />
        <Stat
          label="Rider cash outstanding"
          value={money(m.live.rider_cash_outstanding, c)}
          hint="COD cash not yet deposited"
        />
      </section>

      <div className="grid-2">
        <section className="card stack" aria-label="Daily delivered value">
          <h2>Delivered value per day</h2>
          <DailyChart daily={m.daily} currency={c} />
        </section>
        <section className="card stack" aria-label="Revenue breakdown">
          <h2>Where the money went</h2>
          <dl className="kv">
            <dt>Item sales (after discounts)</dt>
            <dd className="num">{money(m.item_sales, c)}</dd>
            <dt>Delivery fees</dt>
            <dd className="num">{money(m.delivery_fees, c)}</dd>
            <dt>Service fees</dt>
            <dd className="num">{money(m.service_fees, c)}</dd>
            <dt>Tax</dt>
            <dd className="num">{money(m.tax, c)}</dd>
            <dt>Discounts given</dt>
            <dd className="num">−{money(m.discounts, c)}</dd>
            <dt>Rider pay</dt>
            <dd className="num">{money(m.rider_pay, c)}</dd>
            <dt>Refunds</dt>
            <dd className="num">{money(m.refunds, c)}</dd>
          </dl>
        </section>
      </div>

      <section className="stack" aria-label="Top stores">
        <h2>Top stores</h2>
        {m.top_stores.length === 0 ? (
          <p className="muted">No delivered orders in this period.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Store</th>
                  <th className="num">Delivered orders</th>
                  <th className="num">Gross order value</th>
                </tr>
              </thead>
              <tbody>
                {m.top_stores.map((s) => (
                  <tr key={s.store_id}>
                    <td>{s.name}</td>
                    <td className="num">{s.orders}</td>
                    <td className="num">{money(s.gov, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="muted">
        Money figures count delivered orders placed in the period. Day buckets use {TIMEZONE}.
      </p>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <div className="muted">{label}</div>
      <div className="stat-value">{value}</div>
      {hint ? (
        <div className="muted" style={{ fontSize: '0.85rem' }}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

function DailyChart({ daily, currency }: { daily: Metrics['daily']; currency: string }) {
  if (daily.length === 0) return <p className="muted">No orders in this period.</p>;
  const max = Math.max(1, ...daily.map((d) => d.gov));
  return (
    <>
      <div className="bars" role="img" aria-label="Bar chart of delivered value per day">
        {daily.map((d) => (
          <div
            key={d.day}
            className="bar"
            title={`${d.day}: ${money(d.gov, currency)} · ${d.delivered}/${d.orders} delivered`}
            style={{ height: `${Math.max(2, (d.gov / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="bars-axis">
        <span>{daily[0]!.day}</span>
        <span>max {money(max, currency)}</span>
        <span>{daily.at(-1)!.day}</span>
      </div>
    </>
  );
}
