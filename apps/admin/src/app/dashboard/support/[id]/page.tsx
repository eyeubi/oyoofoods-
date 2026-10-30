import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime, label } from '@/lib/format';
import { replyToTicket, updateTicket } from '../actions';

export const metadata: Metadata = { title: 'Ticket' };

interface TicketDetail {
  id: string;
  user_id: string;
  category: string;
  subject: string;
  status: string;
  priority: string;
  assigned_to: string | null;
  created_at: string;
  user: { full_name: string | null; email: string | null; phone: string | null } | null;
  order: { id: string; order_number: string } | null;
  support_ticket_messages: Array<{
    id: string;
    author_id: string | null;
    body: string;
    is_internal: boolean;
    created_at: string;
    author: { full_name: string | null } | null;
  }>;
}

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, userId } = await requireAdmin();
  const { id } = await params;
  const { data } = await supabase
    .from('support_tickets')
    .select(
      `id, user_id, category, subject, status, priority, assigned_to, created_at,
       user:profiles!support_tickets_user_id_fkey(full_name, email, phone),
       order:orders(id, order_number),
       support_ticket_messages(id, author_id, body, is_internal, created_at,
         author:profiles!support_ticket_messages_author_id_fkey(full_name))`,
    )
    .eq('id', id)
    .maybeSingle();
  if (!data) notFound();
  const t = data as unknown as TicketDetail;
  const messages = [...t.support_ticket_messages].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );

  return (
    <>
      <p>
        <Link href="/dashboard/support">← Support</Link>
      </p>
      <div className="row-between">
        <h1>{t.subject}</h1>
        <span className="badge">{label(t.status)}</span>
      </div>
      <p className="muted">
        {t.user?.full_name ?? 'User'} · {t.user?.email} {t.user?.phone ? `· ${t.user.phone}` : ''} ·{' '}
        {label(t.category)} · opened {dateTime(t.created_at)}
        {t.order ? (
          <>
            {' '}
            · <Link href={`/dashboard/orders/${t.order.id}`}>{t.order.order_number}</Link>
          </>
        ) : null}
      </p>

      <section className="card stack">
        <h2>Conversation</h2>
        {messages.length === 0 ? <p className="muted">No messages yet.</p> : null}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`message ${m.is_internal ? 'internal' : m.author_id !== t.user_id ? 'staff' : ''}`}
          >
            <div className="muted" style={{ fontSize: '0.85rem' }}>
              {m.author?.full_name ?? 'Unknown'} · {dateTime(m.created_at)}
              {m.is_internal ? ' · internal note' : ''}
            </div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
          </div>
        ))}
        <ActionForm action={replyToTicket.bind(null, t.id)}>
          <textarea
            name="body"
            aria-label="Message"
            placeholder="Write a reply…"
            required
            maxLength={5000}
          />
          <div className="action-row">
            <label className="check">
              <input type="checkbox" name="internal" /> Internal note (not shown to the user)
            </label>
            <button className="btn" type="submit">
              Send
            </button>
          </div>
        </ActionForm>
      </section>

      <section className="card stack">
        <h2>Ticket</h2>
        <ActionForm action={updateTicket.bind(null, t.id)} className="action-row">
          <select name="status" defaultValue={t.status} aria-label="Status">
            {['open', 'in_progress', 'resolved', 'closed'].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <select name="priority" defaultValue={t.priority} aria-label="Priority">
            {['low', 'normal', 'high', 'urgent'].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" name="assign_me" defaultChecked={t.assigned_to === userId} />{' '}
            Assigned to me
          </label>
          <button className="btn btn-secondary" type="submit">
            Update
          </button>
        </ActionForm>
      </section>
    </>
  );
}
