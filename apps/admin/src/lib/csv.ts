/**
 * CSV for spreadsheets. Cells that start with = + - @ (or tab/CR) are prefixed with an apostrophe
 * so Excel/Sheets never run them as formulas (CSV injection).
 */
export function toCsv(
  header: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Byte-order mark so Excel opens UTF-8 (Urdu names, ₨) correctly.
  const bom = String.fromCharCode(0xfeff);
  return `${bom}${[header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
