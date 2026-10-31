import type { Metadata } from 'next';
import { requireAdmin } from '@/lib/auth';
import { zonedToIso } from '@/lib/format';
import { buildReport, REPORTS, type ReportKind } from '@/lib/reports';

export const metadata: Metadata = { title: 'Reports' };

const DESCRIPTIONS: Record<ReportKind, string> = {
  orders: 'Every order in the period with status, payment and all money columns.',
  stores:
    'Delivered orders per restaurant: order value, item sales, commission and restaurant net.',
  riders: 'Delivered orders per rider: deliveries, earnings and cash collected.',
  payouts: 'Restaurant and rider payouts created in the period, with status and bank reference.',
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; preview?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const today = new Date();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const from = /^\d{4}-\d{2}-\d{2}$/.test(params.from ?? '') ? params.from! : iso(monthStart);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(params.to ?? '') ? params.to! : iso(today);
  const preview = (
    params.preview && params.preview in REPORTS ? params.preview : 'stores'
  ) as ReportKind;

  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  let report: Awaited<ReturnType<typeof buildReport>> | null = null;
  let error: string | null = null;
  try {
    report = await buildReport(
      supabase,
      preview,
      zonedToIso(`${from}T00:00`)!,
      zonedToIso(end.toISOString().slice(0, 16))!,
    );
  } catch (e) {
    error = (e as Error).message;
  }
  const qs = (kind: ReportKind) => `kind=${kind}&from=${from}&to=${to}`;

  return (
    <>
      <h1>Reports</h1>
      <form className="card action-row" method="get">
        <div className="field">
          <label htmlFor="from">From</label>
          <input id="from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="field">
          <label htmlFor="to">To (inclusive)</label>
          <input id="to" name="to" type="date" defaultValue={to} />
        </div>
        <input type="hidden" name="preview" value={preview} />
        <button className="btn btn-secondary" type="submit" style={{ alignSelf: 'flex-end' }}>
          Apply
        </button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Report</th>
              <th>Contents</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(Object.keys(REPORTS) as ReportKind[]).map((k) => (
              <tr key={k}>
                <td>
                  <strong>{REPORTS[k]}</strong>
                </td>
                <td className="muted">{DESCRIPTIONS[k]}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <a className="btn btn-small" href={`/dashboard/reports/export?${qs(k)}`}>
                    Download CSV
                  </a>{' '}
                  <a
                    className="btn btn-secondary btn-small"
                    href={`/dashboard/reports?${qs(k).replace(`kind=${k}`, `preview=${k}`)}`}
                  >
                    Preview
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="stack">
        <h2>
          Preview: {REPORTS[preview]} ({from} – {to})
        </h2>
        {error ? <p className="alert">Could not build the report: {error}</p> : null}
        {report && report.rows.length === 0 ? (
          <p className="muted">No data in this period.</p>
        ) : null}
        {report && report.rows.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {report.header.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j}>{c ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {report && report.rows.length > 50 ? (
          <p className="muted">Showing 50 of {report.rows.length} rows; the CSV has all of them.</p>
        ) : null}
        <p className="muted">
          Dates use the admin timezone. Amounts are in major units (e.g. 1234.50) so spreadsheets
          can add them up.
        </p>
      </section>
    </>
  );
}
