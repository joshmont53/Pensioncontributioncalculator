// Display formatting for the cash flow screens (UK conventions).

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/London',
});

/** "2026-04-06" or an ISO timestamp → "6 Apr 2026". */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : dateFormat.format(d);
}

const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const poundsAndPence = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 55000 → "£55,000"; 1234.5 → "£1,234.50" (pence shown only when there are some). */
export function formatMoney(value: number): string {
  return (Number.isInteger(value) ? pounds : poundsAndPence).format(value);
}

/** Rounded to the pound, for projected figures: 45357.4 → "£45,357". */
export function formatPounds(value: number): string {
  return pounds.format(Math.round(value) || 0);
}

/** 0.035 → "3.5%". */
export function formatRate(value: number): string {
  return `${Number((value * 100).toFixed(4))}%`;
}

/** "civil_partner" → "civil partner". */
export function humanise(code: string): string {
  return code.replace(/_/g, ' ');
}

/** Today's date in the UK as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
}

/** "1 Jun 1988 – 1 Mar 1999", "since 5 May 2001", "ended 1 Mar 1999" or "—". */
export function formatPeriod(start: string | null, end: string | null): string {
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return `since ${formatDate(start)}`;
  if (end) return `ended ${formatDate(end)}`;
  return '—';
}
