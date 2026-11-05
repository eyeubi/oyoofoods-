import 'server-only';
import { formatMoneyInput } from '@oyoo/domain';
import type { AdminContext } from './auth';
import { ADMIN_TIMEZONE } from './format';

type Client = AdminContext['supabase'];

export const REPORTS = {
  orders: 'Orders',
  stores: 'Restaurant earnings',
  riders: 'Rider earnings',
  payouts: 'Payouts',
} as const;
export type ReportKind = keyof typeof REPORTS;

export interface Report {
  header: string[];
  rows: Array<Array<string | number | null>>;
}

const MAX_ROWS = 20_000;

/** Reads every page of a query (PostgREST returns at most 1000 rows per request). */
async function all<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const local = (iso: string | null) =>
  iso
    ? new Date(iso)
        .toLocaleString('en-GB', { timeZone: ADMIN_TIMEZONE, hour12: false })
        .replace(',', '')
    : null;

interface OrderRow {
  order_number: string;
  created_at: string;
  scheduled_for: string | null;
  delivered_at: string | null;
  status: string;
  payment_method: string;
  payment_status: string;
  currency: string;
  subtotal: number;
  discount_total: number;
  delivery_fee: number;
  service_fee: number;
  tax_total: number;
  total: number;
  commission_bps: number;
  delivery_city: string;
  store_id: string;
  store: { name: string } | null;
  delivery_assignments: Array<{ status: string; rider_fee: number; rider_id: string }>;
}

async function orders(supabase: Client, from: string, to: string): Promise<OrderRow[]> {
  return all<OrderRow>((a, b) =>
    supabase
      .from('orders')
      .select(
        `order_number, created_at, scheduled_for, delivered_at, status, payment_method, payment_status, currency,
         subtotal, discount_total, delivery_fee, service_fee, tax_total, total, commission_bps, delivery_city,
         store_id, store:stores(name), delivery_assignments(status, rider_fee, rider_id)`,
      )
      .gte('created_at', from)
      .lt('created_at', to)
      .order('created_at')
      .range(a, b),
  );
}

export async function buildReport(
  supabase: Client,
  kind: ReportKind,
  from: string,
  to: string,
): Promise<Report> {
  const { data: settings } = await supabase.from('platform_settings').select('currency').single();
  const currency = (settings?.currency as string | undefined) ?? 'PKR';
  const m = (minor: number | string | null | undefined) =>
    formatMoneyInput(Number(minor ?? 0), currency);

  if (kind === 'orders') {
    const rows = await orders(supabase, from, to);
    return {
      header: [
        'Order',
        'Placed',
        'Scheduled for',
        'Delivered',
        'Restaurant',
        'City',
        'Status',
        'Payment',
        'Payment status',
        `Subtotal (${currency})`,
        'Discount',
        'Delivery fee',
        'Service fee',
        'Tax',
        'Total',
        'Commission %',
      ],
      rows: rows.map((o) => [
        o.order_number,
        local(o.created_at),
        local(o.scheduled_for),
        local(o.delivered_at),
        o.store?.name ?? '',
        o.delivery_city,
        o.status,
        o.payment_method,
        o.payment_status,
        m(o.subtotal),
        m(o.discount_total),
        m(o.delivery_fee),
        m(o.service_fee),
        m(o.tax_total),
        m(o.total),
        (o.commission_bps / 100).toFixed(2),
      ]),
    };
  }

  if (kind === 'stores') {
    const rows = (await orders(supabase, from, to)).filter((o) => o.status === 'delivered');
    const by = new Map<
      string,
      { name: string; count: number; gov: number; sales: number; commission: number }
    >();
    for (const o of rows) {
      const base = Number(o.subtotal) - Number(o.discount_total);
      const commission = Math.floor((base * o.commission_bps + 5000) / 10000);
      const s = by.get(o.store_id) ?? {
        name: o.store?.name ?? '',
        count: 0,
        gov: 0,
        sales: 0,
        commission: 0,
      };
      s.count += 1;
      s.gov += Number(o.total);
      s.sales += base;
      s.commission += commission;
      by.set(o.store_id, s);
    }
    return {
      header: [
        'Restaurant',
        'Delivered orders',
        `Order value (${currency})`,
        'Item sales',
        'Commission',
        'Restaurant net',
      ],
      rows: [...by.values()]
        .sort((a, b) => b.gov - a.gov)
        .map((s) => [
          s.name,
          s.count,
          m(s.gov),
          m(s.sales),
          m(s.commission),
          m(s.sales - s.commission),
        ]),
    };
  }

  if (kind === 'riders') {
    const rows = (await orders(supabase, from, to)).filter((o) => o.status === 'delivered');
    const by = new Map<string, { count: number; fees: number; cash: number }>();
    for (const o of rows) {
      const a = o.delivery_assignments.find((d) => d.status === 'delivered');
      if (!a) continue;
      const r = by.get(a.rider_id) ?? { count: 0, fees: 0, cash: 0 };
      r.count += 1;
      r.fees += Number(a.rider_fee);
      if (o.payment_method === 'cash') r.cash += Number(o.total);
      by.set(a.rider_id, r);
    }
    const ids = [...by.keys()];
    const { data: profiles } = ids.length
      ? await supabase.from('profiles').select('id, full_name, phone').in('id', ids)
      : { data: [] };
    const names = new Map((profiles ?? []).map((p) => [p.id as string, p]));
    return {
      header: ['Rider', 'Phone', 'Deliveries', `Earnings (${currency})`, 'Cash collected'],
      rows: [...by.entries()]
        .sort((a, b) => b[1].fees - a[1].fees)
        .map(([id, r]) => [
          (names.get(id)?.full_name as string | undefined) ?? 'Rider',
          (names.get(id)?.phone as string | undefined) ?? '',
          r.count,
          m(r.fees),
          m(r.cash),
        ]),
    };
  }

  // payouts
  const [merchant, rider] = await Promise.all([
    all<Record<string, unknown>>((a, b) =>
      supabase
        .from('merchant_payouts')
        .select(
          'period_start, period_end, net_amount, status, external_reference, paid_at, store:stores(name)',
        )
        .gte('created_at', from)
        .lt('created_at', to)
        .order('created_at')
        .range(a, b),
    ),
    all<Record<string, unknown>>((a, b) =>
      supabase
        .from('rider_payouts')
        .select(
          'period_start, period_end, net_amount, status, external_reference, paid_at, rider:profiles!rider_payouts_rider_id_fkey(full_name)',
        )
        .gte('created_at', from)
        .lt('created_at', to)
        .order('created_at')
        .range(a, b),
    ),
  ]);
  const row = (type: string, name: string, p: Record<string, unknown>) => [
    type,
    name,
    p.period_start as string,
    p.period_end as string,
    m(p.net_amount as number),
    p.status as string,
    (p.external_reference as string | null) ?? '',
    local(p.paid_at as string | null),
  ];
  return {
    header: [
      'Type',
      'Payee',
      'Period start',
      'Period end',
      `Net (${currency})`,
      'Status',
      'Reference',
      'Paid at',
    ],
    rows: [
      ...merchant.map((p) =>
        row('Restaurant', (p.store as { name: string } | null)?.name ?? '', p),
      ),
      ...rider.map((p) =>
        row('Rider', (p.rider as { full_name: string | null } | null)?.full_name ?? '', p),
      ),
    ],
  };
}
