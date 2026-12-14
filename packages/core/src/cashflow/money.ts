// Money convention (FAT-43, decision B): the engine calculates at full
// precision and rounds only for display. Checks treat two amounts as equal
// when they round to the same penny.

/** Differences smaller than half a penny are treated as zero. */
export const MONEY_TOLERANCE = 0.005; // not-config: half a penny

export function roundPence(amount: number): number {
  // Round half away from zero, with a tiny nudge so 0.125 → 0.13 despite binary floating point.
  const sign = amount < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(amount) * 100 + 1e-7)) / 100; // not-config: float tolerance
}

export function moneyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < MONEY_TOLERANCE;
}

// one formatter for every amount: toLocaleString with options builds a new one each time, which is slow
const POUNDS = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatMoney(amount: number): string {
  const r = roundPence(amount);
  const s = POUNDS.format(Math.abs(r));
  return `${r < 0 ? '-' : ''}£${s}`;
}
