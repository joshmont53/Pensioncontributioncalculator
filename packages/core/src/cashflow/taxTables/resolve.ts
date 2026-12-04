import { FIRST_TAX_YEAR, TAX_KEYS, TAX_TABLE, type TaxRounding, type TaxKey, type TaxKeyDef, type TaxValue } from './data.js';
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

/** A value to use instead of the published or projected one (adviser overrides, FAT-50). */
export type PinnedValue = (key: TaxKey, year: number) => TaxValue | undefined;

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

function round(value: number, rule: TaxRounding): number {
  // Small epsilon so e.g. 12570 * 1.02 = 12821.400000000001 doesn't round up a step.
  const eps = 1e-9;
  switch (rule) {
    case 'none': return value;
    case 'up1': return Math.ceil(value - eps);
    case 'up10': return Math.ceil(value / 10 - eps) * 10;
    case 'up100': return Math.ceil(value / 100 - eps) * 100;
    case 'up1000': return Math.ceil(value / 1000 - eps) * 1000;
    case 'nearest5': return Math.round(value / 5) * 5;
    case 'nearest0.05': return Math.round(value * 20) / 20;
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
): ResolvedTaxYear[] {
  const floor = assumptions.tripleLockMinimum ?? DEFAULT_PROJECTION_ASSUMPTIONS.tripleLockMinimum!;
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
      const pin = pinned?.(key, year);
      if (pin !== undefined) {
        // later projected years carry on from this value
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
      const last = prev!.values[key];
      if (projection.kind === 'sum') {
        sums.push(key); // needs this year's values of the keys it sums
      } else if (projection.kind === 'flat' || typeof last !== 'number') {
        values[key] = last;
        provenance[key] = { status: 'projected', rule: 'unchanged' };
      } else {
        const rate =
          projection.by === 'tripleLock'
            ? Math.max(rateFor(assumptions.cpi, year), rateFor(assumptions.earnings, year), rateFor(floor, year))
            : rateFor(assumptions[projection.by], year);
        values[key] = round(last * (1 + rate), projection.round);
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
