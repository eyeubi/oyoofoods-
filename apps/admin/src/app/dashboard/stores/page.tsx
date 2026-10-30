import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { ActionForm } from '@/components/ActionForm';
import { setStoreCommission } from './actions';
import { DocumentActions, StoreActions } from './StoreActions';

export const metadata: Metadata = { title: 'Stores' };

const FILTERS = ['pending', 'approved', 'rejected', 'suspended'] as const;
const PAGE_SIZE = 20;

interface StoreRow {
  id: string;
  name: string;
  city: string;
  address_line: string;
  phone: string | null;
  status: string;
  approval_note: string | null;
  service_area_id: string | null;
  created_at: string;
  store_members: Array<{
    role: string;
    profile: { full_name: string | null; email: string | null } | null;
  }>;
  store_commission_overrides: { commission_bps: number } | null;
  verification_documents: Array<{
    id: string;
    doc_type: string;
    status: string;
    storage_path: string;
    created_at: string;
  }>;
}

export default async function StoresPage({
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
    .from('stores')
    .select(
      `id, name, city, address_line, phone, status, approval_note, service_area_id, created_at,
       store_members(role, profile:profiles(full_name, email)),
       verification_documents(id, doc_type, status, storage_path, created_at),
       store_commission_overrides(commission_bps)`,
      { count: 'exact' },
    )
    .eq('status', status)
    .order('created_at', { ascending: status === 'pending' })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.ilike('name', `%${q}%`);
  const { data, error, count } = await query;
  const stores = (data ?? []) as unknown as StoreRow[];
  const { data: settings } = await supabase
    .from('platform_settings')
    .select('default_commission_bps')
    .single();
  const defaultCommission = Number(settings?.default_commission_bps ?? 0) / 100;

  // Private documents are opened through short-lived signed URLs; RLS allows admins to sign them.
  const paths = stores.flatMap((s) => s.verification_documents.map((d) => d.storage_path));
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: urls } = await supabase.storage.from('documents').createSignedUrls(paths, 300);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  return (
    <>
      <h1>Stores</h1>
      <nav className="tabs" aria-label="Store status">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/dashboard/stores?status=${f}`}
            aria-current={f === status ? 'page' : undefined}
          >
            {f[0]!.toUpperCase() + f.slice(1)}
          </Link>
        ))}
      </nav>
      <form className="search" role="search">
        <input type="hidden" name="status" value={status} />
        <input
          name="q"
          defaultValue={q}
          placeholder="Search by store name"
          aria-label="Search stores"
        />
        <button className="btn btn-secondary" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="alert">Could not load stores: {error.message}</p> : null}
      {!error && stores.length === 0 ? <p className="muted">No {status} stores.</p> : null}
      <div className="stack">
        {stores.map((s) => {
          const owner = s.store_members.find((m) => m.role === 'owner')?.profile;
          return (
            <article key={s.id} className="card stack">
              <div className="row-between">
                <h2>{s.name}</h2>
                <span className={`badge badge-${s.status}`}>{s.status}</span>
              </div>
              <p className="muted">
                {s.address_line}, {s.city} · {s.phone ?? 'no phone'} · registered{' '}
                {new Date(s.created_at).toLocaleDateString()}
              </p>
              <p className="muted">
                Owner:{' '}
                {owner
                  ? `${owner.full_name ?? '—'} (${owner.email ?? 'no email'})`
                  : 'none assigned'}
              </p>
              {!s.service_area_id ? (
                <p className="alert">
                  Outside every active delivery area — customers cannot order.
                </p>
              ) : null}
              {s.approval_note ? <p className="muted">Last note: {s.approval_note}</p> : null}
              <h3>Documents</h3>
              {s.verification_documents.length === 0 ? (
                <p className="muted">No documents uploaded.</p>
              ) : null}
              <ul className="docs">
                {s.verification_documents.map((d) => (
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
              <h3>Commission</h3>
              <ActionForm action={setStoreCommission.bind(null, s.id)} className="action-row">
                <input
                  name="percent"
                  inputMode="decimal"
                  defaultValue={
                    s.store_commission_overrides
                      ? s.store_commission_overrides.commission_bps / 100
                      : ''
                  }
                  placeholder={`Default (${defaultCommission}%)`}
                  aria-label="Commission percent"
                  style={{ maxWidth: 180 }}
                />
                <button className="btn btn-secondary btn-small" type="submit">
                  Save rate
                </button>
              </ActionForm>
              <StoreActions storeId={s.id} status={s.status} />
            </article>
          );
        })}
      </div>
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? (
            <Link
              href={`/dashboard/stores?status=${status}&q=${encodeURIComponent(q)}&page=${page - 1}`}
            >
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link
              href={`/dashboard/stores?status=${status}&q=${encodeURIComponent(q)}&page=${page + 1}`}
            >
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
