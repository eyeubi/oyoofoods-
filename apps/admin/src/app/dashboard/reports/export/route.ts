import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { toCsv } from '@/lib/csv';
import { zonedToIso } from '@/lib/format';
import { buildReport, REPORTS, type ReportKind } from '@/lib/reports';

export const dynamic = 'force-dynamic';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** CSV download: /dashboard/reports/export?kind=orders&from=2026-10-01&to=2026-10-31 */
export async function GET(req: NextRequest) {
  // Admin check on every request; the data itself is also limited by RLS.
  const { supabase } = await requireAdmin();
  const params = req.nextUrl.searchParams;
  const kind = params.get('kind') as ReportKind | null;
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  if (!kind || !(kind in REPORTS) || !DATE.test(from) || !DATE.test(to) || to < from) {
    return NextResponse.json({ error: 'Choose a report and a valid date range.' }, { status: 400 });
  }
  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const report = await buildReport(
    supabase,
    kind,
    zonedToIso(`${from}T00:00`)!,
    zonedToIso(end.toISOString().slice(0, 16))!,
  );
  return new NextResponse(toCsv(report.header, report.rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="oyyo-${kind}-${from}-to-${to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
