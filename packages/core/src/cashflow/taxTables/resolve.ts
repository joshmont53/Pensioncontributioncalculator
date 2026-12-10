import { FIRST_TAX_YEAR, TAX_KEYS, TAX_TABLE, type IndexBy, type TaxRounding, type TaxKey, type TaxKeyDef, type TaxValue } from './data.js';
import type { SourceId } from './sources.js';
import { economicDefaultRate } from '../config/economic.js';

/**
 * Uprating assumptions for years after the published figures. A number applies
 * to every year; a function can vary by tax year. Phase 1b makes these
 * adviser-configurable (global, case and scenario, per year).
 */
export interface ProjectionAssumptions {
  cpi: number | ((year: number) => number);
  rpi: number | ((year: number) => number);
  earnings: number | ((year: number) => number);
  /** Triple lock floor; defaults to the economic.tripleLockMinimum setting. */
  tripleLockMinimum?: number | ((year: number) => number);
}

/**
 * A value to use instead of the published or projected one (adviser overrides,
 * FAT-50), or an uprating rule (FAT-145): last year's figure × (1 + rate),
 * with the figure's rounding. A rule can't apply in the first year (there's no
 * previous figure), so that year keeps its published value.
 */
export type PinnedValue = (key: TaxKey, year: number) => TaxValue | { rate: number; round: TaxRounding } | undefined;

/**
 * The figure a projected year rises from, instead of last year's (FAT-147:
 * last year's figure as it would have been without overrides that have
 * ended). undefined = last year's figure.
 */
export type ProjectFrom = (key: TaxKey, year: number) => TaxValue | undefined;

/** The rate an index or rule uses in a year; the triple lock is the highest of CPI, earnings and its minimum. */
export function indexRate(by: IndexBy, assumptions: ProjectionAssumptions, year: number): number {
  if (by !== 'tripleLock') return rateFor(assumptions[by], year);
  const floor = assumptions.tripleLockMinimum ?? DEFAULT_PROJECTION_ASSUMPTIONS.tripleLockMinimum!;
  return Math.max(rateFor(assumptions.cpi, year), rateFor(assumptions.earnings, year), rateFor(floor, year));
}

/** The shipped economic defaults (config/economic.ts); overrides are applied by the resolver (FAT-50). */
export const DEFAULT_PROJECTION_ASSUMPTIONS: ProjectionAssumptions = {
  cpi: economicDefaultRate('economic.cpi'),
  rpi: economicDefaultRate('economic.rpi'),
  earnings: economicDefaultRate('economic.earnings'),
  tripleLockMinimum: economicDefaultRate('economic.tripleLockMinimum'),
};

export type Provenance =
  | { status: 'legislated' | 'announced'; source: SourceId; note?: string }
  | { status: 'projected'; rule: string }
  | { status: 'pinned' };

export interface ResolvedTaxYear {
  year: number;
  values: { [K in TaxKey]: TaxValue };
  provenance: { [K in TaxKey]: Provenance };
}

const def = (key: TaxKey): TaxKeyDef => TAX_TABLE[key] as TaxKeyDef;
const rateFor = (a: number | ((y: number) => number), year: number) => (typeof a === 'function' ? a(year) : a);

export function roundTax(value: number, rule: TaxRounding): number {
  // Small epsilon so e.g. 12570 * 1.02 = 12821.400000000001 doesn't round up a step.
  const eps = 1e-9; // not-config: float tolerance
  switch (rule) {
    case 'none': return value;
    case 'up1': return Math.ceil(value - eps);
    case 'up10': return Math.ceil(value / 10 - eps) * 10; // not-config: rounding step
    case 'up100': return Math.ceil(value / 100 - eps) * 100;
    case 'up1000': return Math.ceil(value / 1000 - eps) * 1000; // not-config(not a tax figure): rounding step
    case 'nearest5': return Math.round(value / 5) * 5; // not-config(not a tax figure): rounding step
    case 'nearest0.05': return Math.round(value * 20) / 20; // not-config(not a tax figure): rounding step
    case 'nearest1': return Math.round(value + eps);
    case 'nearest0.01': return Math.round(value * 100 + eps) / 100;
  }
}

function published(key: TaxKey, year: number): { value: TaxValue; provenance: Provenance } {
  const segment = [...def(key).segments].reverse().find((s) => s.from <= year);
  if (!segment) throw new Error(`No published value for ${key} in ${year}`);
  const provenance: Provenance = segment.note
    ? { status: segment.status, source: segment.source, note: segment.note }
    : { status: segment.status, source: segment.source };
  return { value: segment.value, provenance };
}

/**
 * Every tax table value for each year from 2026/27 to `toYear`, in order.
 * Years up to each key's `knownTo` use the published figures; later years
 * follow the key's projection rule.
 */
export function resolveTaxYears(
  toYear: number,
  assumptions: ProjectionAssumptions = DEFAULT_PROJECTION_ASSUMPTIONS,
  pinned?: PinnedValue,
  projectFrom?: ProjectFrom,
): ResolvedTaxYear[] {
  if (!Number.isInteger(toYear) || toYear < FIRST_TAX_YEAR) {
    throw new Error(`Tax tables start in ${FIRST_TAX_YEAR}; got ${toYear}`);
  }
  const years: ResolvedTaxYear[] = [];
  for (let year = FIRST_TAX_YEAR; year <= toYear; year++) {
    const prev = years.at(-1);
    const values = {} as ResolvedTaxYear['values'];
    const provenance = {} as ResolvedTaxYear['provenance'];
    const sums: TaxKey[] = [];

    for (const key of TAX_KEYS) {
      const d = def(key);
      let pin = pinned?.(key, year);
      if (pin !== null && typeof pin === 'object') {
        const last = prev?.values[key];
        // first year: nothing to uprate from, so the published figure stands
        pin = prev === undefined ? undefined : typeof last === 'number' ? roundTax(last * (1 + pin.rate), pin.round) : last;
      }
      if (pin !== undefined) {
        // later projected years carry on from this value while the override runs (after it, see ProjectFrom)
        values[key] = pin;
        provenance[key] = { status: 'pinned' };
        continue;
      }
      if (year <= d.knownTo) {
        const p = published(key, year);
        values[key] = p.value;
        provenance[key] = p.provenance;
        continue;
      }
      const projection = d.projection;
      const from = projectFrom?.(key, year);
      const last = from === undefined ? prev!.values[key] : from;
      if (projection.kind === 'sum') {
        sums.push(key); // needs this year's values of the keys it sums
      } else if (projection.kind === 'rpiPlus') {
        // set each September from the previous March's RPI: the assumed RPI for the year before (FAT-87)
        values[key] = indexRate('rpi', assumptions, year - 1) + projection.plus;
        provenance[key] = { status: 'projected', rule: projection.plus ? `RPI (year before) + ${Number((projection.plus * 100).toFixed(4))}%` : 'RPI (year before)' };
      } else if (projection.kind === 'flat' || typeof last !== 'number') {
        values[key] = last;
        provenance[key] = { status: 'projected', rule: 'unchanged' };
      } else {
        const rate = indexRate(projection.by, assumptions, year);
        values[key] = roundTax(last * (1 + rate), projection.round);
        provenance[key] = { status: 'projected', rule: projection.by === 'tripleLock' ? 'triple lock' : `${projection.by.toUpperCase()}` };
      }
    }

    for (const key of sums) {
      const projection = def(key).projection as { kind: 'sum'; of: readonly TaxKey[] };
      values[key] = projection.of.reduce((total, k) => total + (values[k] as number), 0);
      provenance[key] = { status: 'projected', rule: `= ${projection.of.join(' + ')}` };
    }

    years.push({ year, values, provenance });
  }
  return years;
}

/** The tax table values for one tax year (2026 = 2026/27). */
export function resolveTaxYear(year: number, assumptions?: ProjectionAssumptions, pinned?: PinnedValue): ResolvedTaxYear {
  return resolveTaxYears(year, assumptions, pinned).at(-1)!;
}

/**
 * A key's published value for a year before the tables start (FAT-87: the
 * student loan interest rates set in September 2025, which 2026/27 blends
 * with). Adviser overrides don't reach these years.
 */
export function publishedTaxValue(key: TaxKey, year: number): TaxValue {
  return published(key, year).value;
}
