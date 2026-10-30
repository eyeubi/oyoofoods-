import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { DocumentActions } from '../stores/StoreActions';
import { RiderActions } from './RiderActions';

export const metadata: Metadata = { title: 'Riders' };

const FILTERS = ['pending', 'approved', 'rejected', 'suspended'] as const;
const PAGE_SIZE = 20;

interface RiderRow {
  user_id: string;
  approval_status: string;
  approval_note: string | null;
  vehicle_type: string | null;
  vehicle_plate: string | null;
  is_online: boolean;
  created_at: string;
  profile: { full_name: string | null; email: string | null; phone: string | null; status: string };
}

interface DocumentRow {
  id: string;
  owner_id: string;
  doc_type: string;
  status: string;
  storage_path: string;
}

export default async function RidersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const status = FILTERS.find((f) => f === params.status) ?? 'pending';
  const q = (params.q ?? '').trim();
  const page = Math.max(1, Number(params.page) || 1);

  let query = supabase
    .from('rider_profiles')
    .select(
      `user_id, approval_status, approval_note, vehicle_type, vehicle_plate, is_online, created_at,
       profile:profiles!inner(full_name, email, phone, status)`,
      { count: 'exact' },
    )
    .eq('approval_status', status)
    .order('created_at', { ascending: status === 'pending' })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.ilike('profile.full_name', `%${q}%`);
  const { data, error, count } = await query;
  const riders = (data ?? []) as unknown as RiderRow[];

  // Rider KYC documents are the ones not attached to a store.
  const ids = riders.map((r) => r.user_id);
  const docs = new Map<string, DocumentRow[]>();
  const signed = new Map<string, string>();
  if (ids.length) {
    const { data: rows } = await supabase
      .from('verification_documents')
      .select('id, owner_id, doc_type, status, storage_path')
      .in('owner_id', ids)
      .is('store_id', null)
      .order('created_at');
    for (const d of (rows ?? []) as DocumentRow[]) {
      docs.set(d.owner_id, [...(docs.get(d.owner_id) ?? []), d]);
    }
    const paths = (rows ?? []).map((d) => d.storage_path as string);
    if (paths.length) {
      // Private documents open through short-lived signed URLs; RLS lets admins sign them.
      const { data: urls } = await supabase.storage.from('documents').createSignedUrls(paths, 300);
      for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
    }
  }
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const pageHref = (p: number) =>
    `/dashboard/riders?status=${status}&q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <>
      <h1>Riders</h1>
      <nav className="tabs" aria-label="Rider status">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/dashboard/riders?status=${f}`}
            aria-current={f === status ? 'page' : undefined}
          >
            {f[0]!.toUpperCase() + f.slice(1)}
          </Link>
        ))}
      </nav>
      <form className="search" role="search">
        <input type="hidden" name="status" value={status} />
        <input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search riders" />
        <button className="btn btn-secondary" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="alert">Could not load riders: {error.message}</p> : null}
      {!error && riders.length === 0 ? <p className="muted">No {status} riders.</p> : null}
      <div className="stack">
        {riders.map((r) => {
          const riderDocs = docs.get(r.user_id) ?? [];
          return (
            <article key={r.user_id} className="card stack">
              <div className="row-between">
                <h2>{r.profile.full_name ?? 'Unnamed rider'}</h2>
                <span className={`badge badge-${r.approval_status}`}>{r.approval_status}</span>
              </div>
              <p className="muted">
                {r.profile.email ?? 'no email'} · {r.profile.phone ?? 'no phone'} · signed up{' '}
                {new Date(r.created_at).toLocaleDateString()}
                {r.is_online ? ' · online now' : ''}
              </p>
              <p className="muted">
                Vehicle:{' '}
                {r.vehicle_type
                  ? `${r.vehicle_type.replace('_', ' ')}${r.vehicle_plate ? ` (${r.vehicle_plate})` : ''}`
                  : 'not provided'}
              </p>
              {r.profile.status !== 'active' ? (
                <p className="alert">Account is {r.profile.status}.</p>
              ) : null}
              {r.approval_note ? <p className="muted">Last note: {r.approval_note}</p> : null}
              <h3>Documents</h3>
              {riderDocs.length === 0 ? <p className="muted">No documents uploaded.</p> : null}
              <ul className="docs">
                {riderDocs.map((d) => (
                  <li key={d.id}>
                    <span>
                      {signed.get(d.storage_path) ? (
                        <a href={signed.get(d.storage_path)} target="_blank" rel="noreferrer">
                          {d.doc_type.replace(/_/g, ' ')}
                        </a>
                      ) : (
                        d.doc_type.replace(/_/g, ' ')
                      )}{' '}
                      <span className={`badge badge-${d.status}`}>{d.status}</span>
                    </span>
                    {d.status === 'pending' ? <DocumentActions documentId={d.id} /> : null}
                  </li>
                ))}
              </ul>
              <RiderActions riderId={r.user_id} status={r.approval_status} />
            </article>
          );
        })}
      </div>
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={pageHref(page - 1)}>← Previous</Link> : <span />}
          <span className="muted">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={pageHref(page + 1)}>Next →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
