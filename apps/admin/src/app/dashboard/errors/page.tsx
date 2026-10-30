import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { dateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Errors' };

const APPS = ['all', 'customer', 'rider', 'merchant', 'admin'] as const;
type AppFilter = (typeof APPS)[number];

interface ErrorRow {
  id: number;
  app: string;
  fingerprint: string;
  message: string;
  stack: string | null;
  context: Record<string, unknown>;
  platform: string | null;
  app_version: string | null;
  user_id: string | null;
  created_at: string;
}

interface Group {
  fingerprint: string;
  latest: ErrorRow;
  count: number;
  users: Set<string>;
  first: string;
}

/** Crashes and unexpected errors reported by the apps (last 7 days), grouped by fingerprint. */
export default async function ErrorsPage({
  searchParams,
}: {
  searchParams: Promise<{ app?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const app: AppFilter = APPS.find((a) => a === params.app) ?? 'all';
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();

  let query = supabase
    .from('client_errors')
    .select(
      'id, app, fingerprint, message, stack, context, platform, app_version, user_id, created_at',
    )
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (app !== 'all') query = query.eq('app', app);
  const { data, error } = await query;

  const groups = new Map<string, Group>();
  for (const row of (data ?? []) as ErrorRow[]) {
    const g = groups.get(row.fingerprint);
    if (g) {
      g.count += 1;
      g.first = row.created_at;
      if (row.user_id) g.users.add(row.user_id);
    } else {
      groups.set(row.fingerprint, {
        fingerprint: row.fingerprint,
        latest: row,
        count: 1,
        users: new Set(row.user_id ? [row.user_id] : []),
        first: row.created_at,
      });
    }
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count);

  return (
    <>
      <h1>Errors</h1>
      <p className="muted">
        Crashes and unexpected errors reported by the apps in the last 7 days, most frequent first.
        Reports are kept for 30 days.
      </p>
      <nav className="tabs" aria-label="App">
        {APPS.map((a) => (
          <Link
            key={a}
            href={`/dashboard/errors?app=${a}`}
            aria-current={a === app ? 'page' : undefined}
          >
            {a === 'all' ? 'All apps' : a[0]!.toUpperCase() + a.slice(1)}
          </Link>
        ))}
      </nav>
      {error ? <p className="alert">Could not load errors: {error.message}</p> : null}
      {!error && sorted.length === 0 ? <p className="muted">No errors reported. 🎉</p> : null}
      <div className="stack">
        {sorted.map((g) => (
          <article key={g.fingerprint} className="card stack">
            <div className="row-between">
              <strong style={{ wordBreak: 'break-word' }}>{g.latest.message}</strong>
              <span className="badge badge-bad">{g.count}×</span>
            </div>
            <p className="muted">
              {g.latest.app} · {g.latest.platform ?? 'unknown platform'}
              {g.latest.app_version ? ` · v${g.latest.app_version}` : ''} · {g.users.size} signed-in
              user{g.users.size === 1 ? '' : 's'} · first {dateTime(g.first)} · last{' '}
              {dateTime(g.latest.created_at)}
            </p>
            <details>
              <summary className="muted">Stack and context</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>
                {g.latest.stack ?? 'No stack trace'}
                {'\n\n'}
                {JSON.stringify(g.latest.context, null, 2)}
              </pre>
            </details>
          </article>
        ))}
      </div>
    </>
  );
}
