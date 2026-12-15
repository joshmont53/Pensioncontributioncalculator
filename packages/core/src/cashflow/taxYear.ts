// UK tax years run 6 April to 5 April. A tax year is identified by the
// calendar year it starts in: 2026 = 2026/27 (6 Apr 2026 – 5 Apr 2027).

/** Tax year containing an ISO date (YYYY-MM-DD). Parsed as text, so time zones can't shift it. */
export function taxYearOf(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate); // not-config: date format
  if (!m) throw new Error(`Expected a YYYY-MM-DD date, got "${isoDate}"`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]); // not-config(not a tax figure): date part
  return month > 4 || (month === 4 && day >= 6) ? year : year - 1; // not-config(not a tax figure): tax year starts 6 April
}

/** 2026 → "2026/27"; 2099 → "2099/00". */
export function taxYearLabel(startYear: number): string {
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`;
}
