import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, label, money } from '@/lib/format';
import { completeRefund } from './actions';

interface RefundRow {
  id: string;
  amount: number;
  status: string;
  reason: string;
  charged_to: string;
  provider_refund_id: string | null;
  created_at: string;
  completed_at: string | null;
  order: { id: string; order_number: string; currency: string } | null;
  payment: { provider: string; provider_payment_id: string | null } | null;
}

/**
 * Refunds are paid back through the Safepay dashboard (online) or in cash, then recorded here
 * with the reference. Completing one balances the ledger and notifies the customer.
 */
export async function Refunds() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from('refunds')
    .select(
      `id, amount, status, reason, charged_to, provider_refund_id, created_at, completed_at,
       order:orders(id, order_number, currency), payment:payments(provider, provider_payment_id)`,
    )
    .order('created_at', { ascending: false })
    .limit(100);
  const refunds = (data ?? []) as unknown as RefundRow[];
  if (error) return <p className="alert">Could not load refunds: {error.message}</p>;
  if (!refunds.length) return <p className="muted">No refunds yet.</p>;

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Reason</th>
            <th className="num">Amount</th>
            <th>Status</th>
            <th>Complete</th>
          </tr>
        </thead>
        <tbody>
          {refunds.map((r) => (
            <tr key={r.id}>
              <td>
                {r.order ? (
                  <Link href={`/dashboard/orders/${r.order.id}`}>{r.order.order_number}</Link>
                ) : (
                  '—'
                )}
                <div className="muted">
                  {r.payment?.provider === 'cash'
                    ? 'cash'
                    : `online · ${r.payment?.provider_payment_id ?? ''}`}
                </div>
              </td>
              <td>
                {r.reason}
                <div className="muted">
                  requested {dateTime(r.created_at)} · charged to {r.charged_to}
                </div>
              </td>
              <td className="num">{money(r.amount, r.order?.currency ?? 'USD')}</td>
              <td>
                <span
                  className={`badge ${r.status === 'succeeded' ? 'badge-good' : r.status === 'pending' ? 'badge-warn' : 'badge-bad'}`}
                >
                  {label(r.status)}
                </span>
                {r.provider_refund_id ? (
                  <div className="muted">ref {r.provider_refund_id}</div>
                ) : null}
              </td>
              <td>
                {r.status === 'pending' ? (
                  <ActionForm action={completeRefund.bind(null, r.id)} className="action-row">
                    <select name="status" aria-label="Result" defaultValue="succeeded">
                      <option value="succeeded">Refunded</option>
                      <option value="rejected">Reject</option>
                      <option value="failed">Failed</option>
                    </select>
                    <select name="charged_to" aria-label="Who pays" defaultValue={r.charged_to}>
                      <option value="platform">Oyoo Foods pays</option>
                      <option value="merchant">Restaurant pays</option>
                    </select>
                    <input
                      name="reference"
                      placeholder="Refund reference"
                      aria-label="Refund reference"
                    />
                    <button className="btn btn-small" type="submit">
                      Save
                    </button>
                  </ActionForm>
                ) : (
                  <span className="muted">{dateTime(r.completed_at)}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
