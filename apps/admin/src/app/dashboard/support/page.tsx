import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, label } from '@/lib/format';
import { setReviewHidden } from './actions';

export const metadata: Metadata = { title: 'Support' };

const TABS = { open: 'Open tickets', closed: 'Resolved / closed', reviews: 'Reviews' } as const;
type Tab = keyof typeof TABS;

interface Ticket {
  id: string;
  app: string;
  category: string;
  subject: string;
  status: string;
  priority: string;
  created_at: string;
  updated_at: string;
  user: { full_name: string | null; email: string | null } | null;
  order: { order_number: string } | null;
}

interface Review {
  id: string;
  rating: number;
  rider_rating: number | null;
  comment: string | null;
  is_hidden: boolean;
  created_at: string;
  store: { name: string } | null;
  order: { order_number: string; id: string } | null;
}

const PRIORITY_TONE: Record<string, string> = {
  urgent: 'badge-bad',
  high: 'badge-warn',
  normal: '',
  low: '',
};

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const tab: Tab = params.tab && params.tab in TABS ? (params.tab as Tab) : 'open';

  return (
    <>
      <h1>Support</h1>
      <nav className="tabs" aria-label="Support section">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={`/dashboard/support?tab=${t}`}
            aria-current={t === tab ? 'page' : undefined}
          >
            {TABS[t]}
          </Link>
        ))}
      </nav>
      {tab === 'reviews' ? <Reviews /> : <Tickets open={tab === 'open'} />}
    </>
  );

  async function Tickets({ open }: { open: boolean }) {
    const { data, error } = await supabase
      .from('support_tickets')
      .select(
        `id, app, category, subject, status, priority, created_at, updated_at,
         user:profiles!support_tickets_user_id_fkey(full_name, email), order:orders(order_number)`,
      )
      .in('status', open ? ['open', 'in_progress'] : ['resolved', 'closed'])
      .order(open ? 'created_at' : 'updated_at', { ascending: open })
      .limit(100);
    const tickets = (data ?? []) as unknown as Ticket[];
    if (error) return <p className="alert">Could not load tickets: {error.message}</p>;
    if (!tickets.length) {
      return (
        <p className="muted">
          {open ? 'No open tickets. ' : 'Nothing here yet. '}
          Tickets appear here when users contact support (in-app help forms are still to come).
        </p>
      );
    }
    return (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Subject</th>
              <th>From</th>
              <th>App · topic</th>
              <th>Priority</th>
              <th>Status</th>
              <th>{open ? 'Opened' : 'Updated'}</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id}>
                <td>
                  <Link href={`/dashboard/support/${t.id}`}>{t.subject}</Link>
                  {t.order ? <div className="muted">{t.order.order_number}</div> : null}
                </td>
                <td>
                  {t.user?.full_name ?? '—'}
                  <div className="muted">{t.user?.email}</div>
                </td>
                <td>
                  {t.app} · {label(t.category)}
                </td>
                <td>
                  <span className={`badge ${PRIORITY_TONE[t.priority] ?? ''}`}>{t.priority}</span>
                </td>
                <td>{label(t.status)}</td>
                <td>{dateTime(open ? t.created_at : t.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  async function Reviews() {
    const { data, error } = await supabase
      .from('reviews')
      .select(
        'id, rating, rider_rating, comment, is_hidden, created_at, store:stores(name), order:orders(id, order_number)',
      )
      .order('created_at', { ascending: false })
      .limit(100);
    const reviews = (data ?? []) as unknown as Review[];
    if (error) return <p className="alert">Could not load reviews: {error.message}</p>;
    if (!reviews.length) return <p className="muted">No reviews yet.</p>;
    return (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Store</th>
              <th>Rating</th>
              <th>Comment</th>
              <th>Date</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {reviews.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.store?.name ?? '—'}
                  {r.order ? (
                    <div>
                      <Link href={`/dashboard/orders/${r.order.id}`}>{r.order.order_number}</Link>
                    </div>
                  ) : null}
                </td>
                <td>
                  {'★'.repeat(r.rating)}
                  <span className="muted">{'★'.repeat(5 - r.rating)}</span>
                  {r.rider_rating ? <div className="muted">rider {r.rider_rating}/5</div> : null}
                </td>
                <td>{r.comment ?? <span className="muted">No comment</span>}</td>
                <td>{dateTime(r.created_at)}</td>
                <td>
                  <ActionForm
                    action={setReviewHidden.bind(null, r.id, !r.is_hidden)}
                    className="action-row"
                  >
                    {r.is_hidden ? <span className="badge badge-bad">hidden</span> : null}
                    <button className="btn btn-secondary btn-small" type="submit">
                      {r.is_hidden ? 'Show' : 'Hide'}
                    </button>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
}
