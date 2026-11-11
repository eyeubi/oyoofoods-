import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateOnly, dateTime, label, money } from '@/lib/format';
import { createPayout, recordCashDeposit, updatePayout } from './actions';
import { Refunds } from './Refunds';

export const metadata: Metadata = { title: 'Finance' };

const TABS = {
  merchant: 'Restaurant payouts',
  rider: 'Rider payouts',
  cash: 'Rider cash',
  refunds: 'Refunds',
} as const;
type Tab = keyof typeof TABS;

interface Payout {
  id: string;
  period_start: string;
  period_end: string;
  net_amount: number;
  currency: string;
  status: string;
  external_reference: string | null;
  paid_at: string | null;
  created_at: string;
  payee: string;
  breakdown: string;
}

/** Monday..Sunday of the previous week, as yyyy-mm-dd. */
function lastWeek(): { start: string; end: string } {
  const today = new Date();
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7) - 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { start: iso(monday), end: iso(sunday) };
}

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const tab: Tab = params.tab && params.tab in TABS ? (params.tab as Tab) : 'merchant';
  const { data: settings } = await supabase.from('platform_settings').select('currency').single();
  const currency = (settings?.currency as string | undefined) ?? 'PKR';
  const period = lastWeek();

  return (
    <>
      <h1>Finance</h1>
      <nav className="tabs" aria-label="Finance section">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={`/dashboard/finance?tab=${t}`}
            aria-current={t === tab ? 'page' : undefined}
          >
            {TABS[t]}
          </Link>
        ))}
      </nav>
      {tab === 'refunds' ? (
        <Refunds />
      ) : tab === 'cash' ? (
        <RiderCash currency={currency} />
      ) : (
        <Payouts kind={tab} period={period} />
      )}
    </>
  );

  async function Payouts({
    kind,
    period,
  }: {
    kind: 'merchant' | 'rider';
    period: { start: string; end: string };
  }) {
    const payees =
      kind === 'merchant'
        ? (
            (
              await supabase
                .from('stores')
                .select('id, name')
                .in('status', ['approved', 'suspended'])
                .order('name')
            ).data ?? []
          ).map((s) => ({ id: s.id as string, name: s.name as string }))
        : (
            (
              await supabase
                .from('rider_profiles')
                .select('user_id, profile:profiles!inner(full_name)')
                .eq('approval_status', 'approved')
            ).data ?? []
          ).map((r) => ({
            id: r.user_id as string,
            name: (r.profile as unknown as { full_name: string | null }).full_name ?? 'Rider',
          }));

    let payouts: Payout[];
    let error: string | null;
    if (kind === 'merchant') {
      const r = await supabase
        .from('merchant_payouts')
        .select('*, store:stores(name)')
        .order('created_at', { ascending: false })
        .limit(50);
      error = r.error?.message ?? null;
      payouts = (r.data ?? []).map((p) => ({
        ...(p as unknown as Payout),
        payee: (p.store as { name: string } | null)?.name ?? '—',
        breakdown: `sales ${money(p.gross_amount, p.currency)} − commission ${money(p.commission_amount, p.currency)}${
          Number(p.refund_amount) ? ` − refunds ${money(p.refund_amount, p.currency)}` : ''
        }${Number(p.adjustment_amount) ? ` + adjustments ${money(p.adjustment_amount, p.currency)}` : ''}`,
      }));
    } else {
      const r = await supabase
        .from('rider_payouts')
        .select('*, rider:profiles!rider_payouts_rider_id_fkey(full_name)')
        .order('created_at', { ascending: false })
        .limit(50);
      error = r.error?.message ?? null;
      payouts = (r.data ?? []).map((p) => ({
        ...(p as unknown as Payout),
        payee: (p.rider as { full_name: string | null } | null)?.full_name ?? 'Rider',
        breakdown: `deliveries ${money(p.delivery_earnings, p.currency)}${
          Number(p.tips) ? ` + tips ${money(p.tips, p.currency)}` : ''
        }`,
      }));
    }

    return (
      <>
        <section className="card stack">
          <h2>Create a payout</h2>
          <p className="muted">
            {kind === 'merchant'
              ? 'Totals the store’s delivered orders in the period (store timezone): item sales minus commission and refunds charged to the store, plus platform-funded discounts.'
              : 'Totals the rider’s delivery earnings in the period (UTC dates).'}{' '}
            Periods cannot overlap and must have ended.
          </p>
          <ActionForm action={createPayout.bind(null, kind)} className="actions">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="payee">{kind === 'merchant' ? 'Store' : 'Rider'}</label>
                <select id="payee" name="payee" required defaultValue="">
                  <option value="" disabled>
                    Choose…
                  </option>
                  {payees.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="start">From</label>
                <input id="start" name="start" type="date" defaultValue={period.start} required />
              </div>
              <div className="field">
                <label htmlFor="end">To (inclusive)</label>
                <input id="end" name="end" type="date" defaultValue={period.end} required />
              </div>
              <button className="btn" type="submit">
                Create payout
              </button>
            </div>
          </ActionForm>
        </section>

        {error ? <p className="alert">Could not load payouts: {error}</p> : null}
        {payouts.length === 0 ? (
          <p className="muted">No payouts yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{kind === 'merchant' ? 'Store' : 'Rider'}</th>
                  <th>Period</th>
                  <th className="num">Net</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.payee}
                      <div className="muted">created {dateOnly(p.created_at)}</div>
                    </td>
                    <td>
                      {dateOnly(p.period_start)} – {dateOnly(p.period_end)}
                      <div className="muted">{p.breakdown}</div>
                    </td>
                    <td className="num">{money(p.net_amount, p.currency)}</td>
                    <td>
                      <span
                        className={`badge ${p.status === 'paid' ? 'badge-good' : p.status === 'failed' || p.status === 'cancelled' ? 'badge-bad' : 'badge-warn'}`}
                      >
                        {label(p.status)}
                      </span>
                      {p.external_reference ? (
                        <div className="muted">ref {p.external_reference}</div>
                      ) : null}
                      {p.paid_at ? <div className="muted">{dateTime(p.paid_at)}</div> : null}
                    </td>
                    <td>
                      <PayoutActions kind={kind} payout={p} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }

  async function RiderCash({ currency }: { currency: string }) {
    const { data: riders } = await supabase
      .from('rider_profiles')
      .select('user_id, profile:profiles!inner(full_name, phone)')
      .in('approval_status', ['approved', 'suspended']);
    const list = (riders ?? []) as unknown as Array<{
      user_id: string;
      profile: { full_name: string | null; phone: string | null };
    }>;
    const { data: balances, error } = list.length
      ? await supabase.rpc('admin_rider_balances', { p_rider_ids: list.map((r) => r.user_id) })
      : { data: [], error: null };
    const byId = new Map(
      (
        (balances ?? []) as Array<{
          rider_id: string;
          cash_in_hand: number;
          unpaid_earnings: number;
        }>
      ).map((b) => [b.rider_id, b]),
    );
    const rows = list
      .map((r) => ({ ...r, balance: byId.get(r.user_id) }))
      .sort((a, b) => Number(b.balance?.cash_in_hand ?? 0) - Number(a.balance?.cash_in_hand ?? 0));

    return (
      <>
        <p className="muted">
          Cash in hand is the cash riders collected on delivery and have not handed over yet. Record
          a deposit when a rider pays cash in; the receipt reference is kept in the ledger and audit
          log.
        </p>
        {error ? <p className="alert">Could not load balances: {error.message}</p> : null}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Rider</th>
                <th className="num">Cash in hand</th>
                <th className="num">Unpaid earnings</th>
                <th>Record deposit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.user_id}>
                  <td>
                    {r.profile.full_name ?? 'Rider'}
                    <div className="muted">{r.profile.phone ?? ''}</div>
                  </td>
                  <td className="num">{money(r.balance?.cash_in_hand ?? 0, currency)}</td>
                  <td className="num">{money(r.balance?.unpaid_earnings ?? 0, currency)}</td>
                  <td>
                    {Number(r.balance?.cash_in_hand ?? 0) > 0 ? (
                      <ActionForm
                        action={recordCashDeposit.bind(null, r.user_id, currency)}
                        className="action-row"
                      >
                        <input
                          name="amount"
                          inputMode="decimal"
                          placeholder="Amount"
                          aria-label="Amount received"
                          required
                          style={{ maxWidth: 110 }}
                        />
                        <input
                          name="reference"
                          placeholder="Receipt / reference"
                          aria-label="Reference"
                          required
                        />
                        <button className="btn btn-small" type="submit">
                          Record
                        </button>
                      </ActionForm>
                    ) : (
                      <span className="muted">Nothing outstanding</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }
}

function PayoutActions({ kind, payout }: { kind: 'merchant' | 'rider'; payout: Payout }) {
  const next: Record<string, string[]> = {
    pending: ['processing', 'paid', 'cancelled'],
    processing: ['paid', 'failed'],
    failed: ['pending', 'cancelled'],
  };
  const options = next[payout.status] ?? [];
  if (!options.length) return <span className="muted">—</span>;
  return (
    <ActionForm action={updatePayout.bind(null, kind, payout.id)} className="action-row">
      <select name="status" aria-label="New payout status" defaultValue={options[0]}>
        {options.map((o) => (
          <option key={o} value={o}>
            Mark {label(o)}
          </option>
        ))}
      </select>
      <input name="reference" placeholder="Transfer reference" aria-label="Transfer reference" />
      <button className="btn btn-small" type="submit">
        Save
      </button>
    </ActionForm>
  );
}
