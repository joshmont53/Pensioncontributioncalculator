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

/** "civil_partner" → "civil partner". */
export function humanise(code: string): string {
  return code.replace(/_/g, ' ');
}
