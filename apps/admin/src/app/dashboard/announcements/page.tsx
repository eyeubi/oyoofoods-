import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { sendAnnouncement } from './actions';

export const metadata: Metadata = { title: 'Announcements' };

interface Announcement {
  id: string;
  audience: string;
  title_en: string;
  body_en: string;
  title_ur: string | null;
  recipients: number;
  sent_at: string;
}

const AUDIENCES = [
  { value: 'customers', label: 'All customers' },
  { value: 'riders', label: 'All riders' },
  { value: 'merchants', label: 'All restaurant teams' },
  { value: 'everyone', label: 'Everyone' },
];

export default async function AnnouncementsPage() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from('announcements')
    .select('id, audience, title_en, body_en, title_ur, recipients, sent_at')
    .order('sent_at', { ascending: false })
    .limit(50);
  const sent = (data ?? []) as Announcement[];

  return (
    <>
      <h1>Announcements</h1>
      <p className="muted">
        A short message to everyone in a group, shown in their app&apos;s notifications and sent as
        a push. People who use the app in Urdu get the Urdu text when you write one. Up to 5 an
        hour.
      </p>

      <section className="card stack">
        <h2>New announcement</h2>
        <ActionForm
          action={sendAnnouncement}
          className="stack"
          confirmText="Send this announcement now? It cannot be taken back."
        >
          <div className="field">
            <label htmlFor="audience">Send to</label>
            <select id="audience" name="audience" defaultValue="customers">
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="title_en">Title (English)</label>
            <input id="title_en" name="title_en" maxLength={80} required />
          </div>
          <div className="field">
            <label htmlFor="body_en">Message (English)</label>
            <textarea id="body_en" name="body_en" maxLength={300} rows={3} required />
          </div>
          <div className="field">
            <label htmlFor="title_ur">Title (Urdu, optional)</label>
            <input id="title_ur" name="title_ur" maxLength={80} dir="rtl" lang="ur" />
          </div>
          <div className="field">
            <label htmlFor="body_ur">Message (Urdu, optional)</label>
            <textarea id="body_ur" name="body_ur" maxLength={300} rows={3} dir="rtl" lang="ur" />
          </div>
          <div className="action-row">
            <button className="btn" type="submit">
              Send announcement
            </button>
          </div>
        </ActionForm>
      </section>

      {error ? <p className="alert">Could not load announcements: {error.message}</p> : null}
      {sent.length === 0 ? <p className="muted">Nothing sent yet.</p> : null}
      {sent.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Sent</th>
                <th>To</th>
                <th>Message</th>
                <th className="num">People</th>
              </tr>
            </thead>
            <tbody>
              {sent.map((a) => (
                <tr key={a.id}>
                  <td>{dateTime(a.sent_at)}</td>
                  <td>{AUDIENCES.find((x) => x.value === a.audience)?.label ?? a.audience}</td>
                  <td>
                    <strong>{a.title_en}</strong>
                    <div className="muted">{a.body_en}</div>
                    {a.title_ur ? <div className="muted">Urdu included</div> : null}
                  </td>
                  <td className="num">{a.recipients}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
