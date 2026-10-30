'use client';

import { useEffect } from 'react';
import { reportAdminError } from '@/lib/report-error';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void reportAdminError(error.message, error.digest ?? null, window.location.pathname);
  }, [error]);

  return (
    <section className="card stack" role="alert">
      <h1>Something went wrong</h1>
      <p className="muted">
        This page failed to load. The error was recorded
        {error.digest ? ` (reference ${error.digest})` : ''}.
      </p>
      <div className="action-row">
        <button className="btn" type="button" onClick={reset}>
          Try again
        </button>
      </div>
    </section>
  );
}
