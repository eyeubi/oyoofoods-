import type { Metadata } from 'next';
import { requireAdmin } from '@/lib/auth';

export const metadata: Metadata = { title: 'Overview' };

/** Live counts read through admin RLS policies. Full metrics arrive in Phase 5. */
export default async function DashboardPage() {
  const { supabase } = await requireAdmin();

  const count = async (
    table: string,
    filter?: (q: ReturnType<typeof base>) => ReturnType<typeof base>,
  ) => {
    const q = filter ? filter(base(table)) : base(table);
    const { count: n, error } = await q;
    return error ? null : n;
  };
  function base(table: string) {
    return supabase.from(table).select('*', { count: 'exact', head: true });
  }

  const [customers, approvedStores, pendingStores, pendingRiders, orders] = await Promise.all([
    count('user_roles', (q) => q.eq('role', 'customer')),
    count('stores', (q) => q.eq('status', 'approved')),
    count('stores', (q) => q.eq('status', 'pending')),
    count('rider_profiles', (q) => q.eq('approval_status', 'pending')),
    count('orders'),
  ]);

  const stats = [
    { label: 'Registered customers', value: customers },
    { label: 'Approved stores', value: approvedStores },
    { label: 'Stores awaiting approval', value: pendingStores },
    { label: 'Riders awaiting approval', value: pendingRiders },
    { label: 'Total orders', value: orders },
  ];

  return (
    <>
      <h1>Overview</h1>
      <section className="stats" aria-label="Key figures">
        {stats.map((s) => (
          <div className="card" key={s.label}>
            <div className="muted">{s.label}</div>
            <div className="stat-value">{s.value ?? '—'}</div>
          </div>
        ))}
      </section>
      <p className="muted">
        Figures are read live from the database. A dash means the value could not be loaded.
      </p>
    </>
  );
}
