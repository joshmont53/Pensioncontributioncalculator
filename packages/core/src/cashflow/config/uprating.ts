// Uprating rules (FAT-145): instead of a £ figure, an override can say how a £
// figure rises each year from a given year: frozen, with CPI, RPI, earnings,
// the triple lock, or a fixed % a year. Rules only apply to £ figures.

import { FIRST_TAX_YEAR, TAX_TABLE, type TaxKeyDef, type TaxRounding } from '../taxTables/data.js';
import { taxYearLabel } from '../taxYear.js';
import { ECONOMIC_MAX_RATE, ECONOMIC_MIN_RATE } from './economic.js';
import { checkConfigValue, configKeyDef, formatConfigBound, isConfigKey } from './registry.js';

export const UPRATE_METHODS = ['none', 'cpi', 'rpi', 'earnings', 'tripleLock', 'fixed'] as const;
export type UprateMethod = (typeof UPRATE_METHODS)[number];

export const UPRATE_METHOD_LABELS: Record<UprateMethod, string> = {
  none: 'Frozen',
  cpi: 'CPI',
  rpi: 'RPI',
  earnings: 'Earnings',
  tripleLock: 'Triple lock',
  fixed: 'Fixed % a year',
};

/** Only £ figures (a year or a week) can have an uprating rule. */
export function canHaveUpratingRule(key: string): boolean {
  const unit = configKeyDef(key)?.unit;
  return unit === 'gbp' || unit === 'gbpWeekly';
}

/** The rounding a rule uses: the figure's statutory rounding if it has one, else nearest £1 (a year) or 1p (a week). */
export function ruleRounding(key: string): TaxRounding {
  const d = isConfigKey(key) ? (TAX_TABLE as Record<string, TaxKeyDef>)[key] : undefined;
  if (d?.projection.kind === 'index') return d.projection.round;
  return configKeyDef(key)?.unit === 'gbpWeekly' ? 'nearest0.01' : 'nearest1';
}

export const ROUNDING_LABELS: Record<TaxRounding, string> = {
  none: 'not rounded',
  up1: 'rounded up to the next £1',
  up10: 'rounded up to the next £10',
  up100: 'rounded up to the next £100',
  up1000: 'rounded up to the next £1,000',
  nearest5: 'rounded to the nearest £5',
  'nearest0.05': 'rounded to the nearest 5p',
  nearest1: 'rounded to the nearest £1',
  'nearest0.01': 'rounded to the nearest 1p',
};

const pct = (n: number) => formatConfigBound('rate', n);

/**
 * null if the override is allowed: a value in the key's range, or a rule on a
 * £ figure (a fixed rule's value is its rate; other rules store 0).
 */
export function checkOverrideValue(key: string, uprateBy: UprateMethod | null | undefined, value: number): string | null {
  if (uprateBy == null) return checkConfigValue(key, value);
  if (!isConfigKey(key)) return `Unknown setting "${key}"`;
  if (!canHaveUpratingRule(key)) return 'Only £ figures can have an uprating rule';
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter a number';
  if (uprateBy !== 'fixed') return value === 0 ? null : 'Only a fixed rule has a rate';
  if (value < ECONOMIC_MIN_RATE || value > ECONOMIC_MAX_RATE) {
    return `Rate must be between ${pct(ECONOMIC_MIN_RATE)} and ${pct(ECONOMIC_MAX_RATE)} a year`;
  }
  return null;
}

/** e.g. "CPI", "3% a year", "frozen". */
export function describeRule(uprateBy: UprateMethod, rate: number): string {
  switch (uprateBy) {
    case 'none': return 'frozen';
    case 'fixed': return `${pct(rate)} a year`;
    case 'tripleLock': return 'triple lock';
    case 'earnings': return 'earnings';
    default: return uprateBy.toUpperCase();
  }
}

/** How the shipped tables project a tax figure after its published years. */
export function describeShippedUprating(key: string): string | null {
  const d = isConfigKey(key) ? (TAX_TABLE as Record<string, TaxKeyDef>)[key] : undefined;
  if (!d) return null;
  const after = ` after ${taxYearLabel(d.knownTo)}`;
  const p = d.projection;
  if (p.kind === 'flat') return `Unchanged${after}`;
  if (p.kind === 'rpiPlus') return `Follows RPI for the year before${p.plus ? ` + ${Number((p.plus * 100).toFixed(4))}%` : ''}${after}`; // not-config: decimal places shown
  if (p.kind === 'sum') return `${p.of.map((k) => configKeyDef(k)?.label ?? k).join(' + ')}${after}`;
  const by = p.by === 'tripleLock' ? 'the triple lock' : p.by === 'earnings' ? 'earnings' : p.by.toUpperCase();
  return `Rises with ${by}${after}`;
}

/**
 * The published years (first, last) a rule from `from` to `to` would replace,
 * or null if it only covers projected years. Used to warn before saving.
 */
export function publishedYearsIn(key: string, from: number | null, to: number | null): [number, number] | null {
  const d = isConfigKey(key) ? (TAX_TABLE as Record<string, TaxKeyDef>)[key] : undefined;
  if (!d) return null;
  // a rule never changes the first year (nothing to uprate from)
  const first = Math.max(from ?? -Infinity, d.segments[0].from, FIRST_TAX_YEAR + 1);
  const last = Math.min(to ?? Infinity, d.knownTo);
  return first <= last ? [first, last] : null;
}
