// Config resolver (FAT-50): every setting's value for each tax year, and where
// it came from. Priority: scenario override > case override > adviser default
// (global override) > shipped tax tables and economic defaults.
//
// Overrides at one level can't overlap in years (database exclusion
// constraint), so at most one per level applies to a year. While an override
// runs, later projected figures carry on from it; sums follow their parts; and
// CPI/RPI/earnings overrides drive uprating.
//
// An override ends at its last year (FAT-147): afterwards a figure goes back
// to what it would have been without it ("2027/28 only" means only that
// year). A year an override doesn't cover is projected from last year's figure
// as it would have been without the overrides that have ended. Uprating rules
// still rise from the actual previous figure, so "£25,000 in 2028/29, then 3%
// a year" works. Economic assumptions aren't affected: a one-year CPI change
// still moves every figure that rises with CPI afterwards.
//
// Uprating rules (FAT-145) are overrides with uprateBy set: from their first
// year, a £ figure rises from last year's by the rule. Precedence is by level
// first; within a level a value beats a rule (values and rules may overlap).

import type { AssumptionOverride } from '../schemas/assumptionOverrides.js';
import { SOURCES } from '../taxTables/sources.js';
import { FIRST_TAX_YEAR, TAX_TABLE, type TaxKey, type TaxValue } from '../taxTables/data.js';
import { indexRate, resolveTaxYears, type PinnedValue, type Provenance, type ProjectionAssumptions, type ResolvedTaxYear } from '../taxTables/resolve.js';
import { taxYearLabel } from '../taxYear.js';
import { ECONOMIC_ASSUMPTIONS, ECONOMIC_KEYS, economicDefault, type EconomicKey } from './economic.js';
import { CONFIG_REGISTRY, configKeyDef, type ConfigKey } from './registry.js';
import { checkOverrideValue, describeRule, ruleRounding, type UprateMethod } from './uprating.js';

export type OverrideLevel = 'global' | 'case' | 'scenario';
export type ConfigValue = TaxValue;
export type OverrideRow = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;

export type ConfigSource =
  | { kind: 'override'; level: OverrideLevel; overrideId: string; fromTaxYear: number | null; toTaxYear: number | null; note: string | null }
  | {
      kind: 'rule'; level: OverrideLevel; overrideId: string; fromTaxYear: number | null; toTaxYear: number | null; note: string | null;
      uprateBy: UprateMethod; rate: number;
    }
  | { kind: 'tax'; provenance: Exclude<Provenance, { status: 'pinned' }> }
  | { kind: 'economic'; basis: string; sameAs?: EconomicKey };

export interface YearConfig {
  year: number;
  values: Record<ConfigKey, ConfigValue>;
  sources: Record<ConfigKey, ConfigSource>;
}

export interface ResolveConfigInput {
  fromYear: number;
  toYear: number;
  /** e.g. repository overrides.listForCase(caseId). Rows for other cases or scenarios are skipped. */
  overrides: readonly OverrideRow[];
  caseId?: string | null;
  scenarioId?: string | null;
  /** Which override levels to apply (default all). Use inheritedLevels() to see what a level inherits. */
  levels?: readonly OverrideLevel[];
}

export interface IgnoredOverride {
  id: string;
  key: string;
  reason: string;
}

export interface ResolvedConfig {
  years: YearConfig[];
  /** Rows that apply here but can't be used (unknown setting, a value now out of range, or a rule on a figure that isn't £). */
  ignored: IgnoredOverride[];
}

const PRIORITY: readonly OverrideLevel[] = ['scenario', 'case', 'global'];

/** The levels below this one: what it falls back to when its override is removed. */
export function inheritedLevels(level: OverrideLevel): OverrideLevel[] {
  return level === 'scenario' ? ['global', 'case'] : level === 'case' ? ['global'] : [];
}

const covers = (o: OverrideRow, year: number) => (o.fromTaxYear == null || o.fromTaxYear <= year) && (o.toTaxYear == null || year <= o.toTaxYear);

export function resolveConfig(input: ResolveConfigInput): ResolvedConfig {
  const { fromYear, toYear } = input;
  if (!Number.isInteger(fromYear) || !Number.isInteger(toYear) || fromYear < FIRST_TAX_YEAR) {
    throw new Error(`Settings start in ${taxYearLabel(FIRST_TAX_YEAR)}; got ${fromYear}`);
  }
  if (toYear < fromYear) throw new Error(`The last year (${toYear}) is before the first (${fromYear})`);
  const levels = new Set(input.levels ?? PRIORITY);

  // The rows that apply, by key and level.
  const ignored: IgnoredOverride[] = [];
  const byKey = new Map<string, Map<OverrideLevel, OverrideRow[]>>();
  /** Tax figure overrides with a last year, for FAT-147. */
  const ending: OverrideRow[] = [];
  for (const o of input.overrides) {
    const applies =
      o.scope === 'global' ||
      (o.scope === 'case' && input.caseId != null && o.caseId === input.caseId) ||
      (o.scope === 'scenario' && input.scenarioId != null && o.scenarioId === input.scenarioId && o.caseId === input.caseId);
    if (!applies || !levels.has(o.scope)) continue;
    const problem = checkOverrideValue(o.key, o.uprateBy, o.value);
    if (problem) {
      ignored.push({ id: o.id, key: o.key, reason: problem });
      continue;
    }
    const perLevel = byKey.get(o.key) ?? new Map<OverrideLevel, OverrideRow[]>();
    perLevel.set(o.scope, [...(perLevel.get(o.scope) ?? []), o]);
    byKey.set(o.key, perLevel);
    if (o.toTaxYear != null && o.key in TAX_TABLE) ending.push(o);
  }

  const overrideFor = (key: string, year: number, active: (o: OverrideRow) => boolean = () => true): OverrideRow | undefined => {
    const perLevel = byKey.get(key);
    if (!perLevel) return undefined;
    for (const level of PRIORITY) {
      const rows = perLevel.get(level)?.filter((o) => covers(o, year) && active(o)) ?? [];
      const hit = rows.find((o) => o.uprateBy == null) ?? rows[0];
      if (hit) return hit;
    }
    return undefined;
  };

  // Economic assumptions (memoised; "same as" defaults follow the resolved key).
  const econCache = new Map<string, number>();
  const econ = (key: EconomicKey, year: number): number => {
    const cacheKey = `${key}@${year}`;
    let v = econCache.get(cacheKey);
    if (v === undefined) {
      v = overrideFor(key, year)?.value ?? economicDefault(key, year, (k, y) => econ(k, y));
      econCache.set(cacheKey, v);
    }
    return v;
  };

  const assumptions: ProjectionAssumptions = {
    cpi: (y) => econ('economic.cpi', y),
    rpi: (y) => econ('economic.rpi', y),
    earnings: (y) => econ('economic.earnings', y),
    tripleLockMinimum: (y) => econ('economic.tripleLockMinimum', y),
  };
  const asValue = (key: string, n: number): TaxValue => (configKeyDef(key)?.unit === 'flag' ? n === 1 : n);
  const ruleRate = (o: OverrideRow, year: number): number =>
    o.uprateBy === 'none' ? 0 : o.uprateBy === 'fixed' ? o.value : indexRate(o.uprateBy!, assumptions, year);
  const pinnedBy = (active?: (o: OverrideRow) => boolean): PinnedValue => (key, year) => {
    const hit = overrideFor(key, year, active);
    if (!hit) return undefined;
    return hit.uprateBy ? { rate: ruleRate(hit, year), round: ruleRounding(key) } : asValue(key, hit.value);
  };

  // FAT-147: the figures as they would be without the overrides that have
  // ended before a year. The ended set only grows, so it's identified by its size.
  const shadows = new Map<number, ResolvedTaxYear[]>();
  const withoutEnded = (year: number): ResolvedTaxYear[] | undefined => {
    const count = ending.filter((o) => o.toTaxYear! < year).length;
    if (count === 0) return undefined;
    let chain = shadows.get(count);
    if (!chain) {
      chain = resolveTaxYears(toYear, assumptions, pinnedBy((o) => o.toTaxYear == null || o.toTaxYear >= year));
      shadows.set(count, chain);
    }
    return chain;
  };
  const projectFrom = (key: TaxKey, year: number) => withoutEnded(year)?.[year - 1 - FIRST_TAX_YEAR]?.values[key];

  const tax = resolveTaxYears(toYear, assumptions, pinnedBy(), projectFrom);

  const years: YearConfig[] = [];
  for (const t of tax) {
    if (t.year < fromYear) continue;
    const values = {} as Record<ConfigKey, ConfigValue>;
    const sources = {} as Record<ConfigKey, ConfigSource>;
    for (const key of Object.keys(TAX_TABLE) as TaxKey[]) {
      values[key] = t.values[key];
      const hit = overrideFor(key, t.year);
      const p = t.provenance[key];
      // a rule in the first year keeps the published figure, so that's the source
      sources[key] = hit && p.status === 'pinned' ? overrideSource(hit, ruleRate(hit, t.year)) : { kind: 'tax', provenance: p as Exclude<Provenance, { status: 'pinned' }> };
    }
    for (const key of ECONOMIC_KEYS) {
      // a yes/no assumption (shortfall funding, FAT-113) is a boolean, as a tax flag is; the rest are numbers
      values[key] = ECONOMIC_ASSUMPTIONS[key].unit === 'flag' ? econ(key, t.year) === 1 : econ(key, t.year);
      const hit = overrideFor(key, t.year);
      sources[key] = hit ? overrideSource(hit) : economicSource(key, t.year);
    }
    years.push({ year: t.year, values, sources });
  }
  return { years, ignored };
}

/** One year's settings. */
export function resolveYearConfig(year: number, input: Omit<ResolveConfigInput, 'fromYear' | 'toYear'>): YearConfig {
  return resolveConfig({ ...input, fromYear: year, toYear: year }).years[0];
}

function overrideSource(o: OverrideRow, rate = 0): ConfigSource {
  const base = { level: o.scope, overrideId: o.id, fromTaxYear: o.fromTaxYear, toTaxYear: o.toTaxYear, note: o.note };
  return o.uprateBy ? { kind: 'rule', ...base, uprateBy: o.uprateBy, rate: o.uprateBy === 'fixed' ? o.value : rate } : { kind: 'override', ...base };
}

function economicSource(key: EconomicKey, year: number): ConfigSource {
  const a = ECONOMIC_ASSUMPTIONS[key];
  const d = [...a.defaults].reverse().find((x) => x.from <= year) ?? a.defaults[0];
  return 'sameAs' in d ? { kind: 'economic', basis: a.basis, sameAs: d.sameAs } : { kind: 'economic', basis: a.basis };
}

const LEVEL_NAMES: Record<OverrideLevel, string> = { scenario: 'Scenario override', case: 'Case override', global: 'Adviser default' };
const RULE_NAMES: Record<OverrideLevel, string> = { scenario: 'Scenario rule', case: 'Case rule', global: 'Adviser rule' };

/** The years an override covers, e.g. "2027/28 only", "from 2031/32", "all years". */
export function describeYears(from: number | null, to: number | null): string {
  if (from == null && to == null) return 'all years';
  if (from != null && to != null) return from === to ? `${taxYearLabel(from)} only` : `${taxYearLabel(from)} to ${taxYearLabel(to)}`;
  return from != null ? `from ${taxYearLabel(from)}` : `to ${taxYearLabel(to!)}`;
}

/** Plain-English label for where a value came from. */
export function describeSource(source: ConfigSource): string {
  switch (source.kind) {
    case 'override': {
      const years = describeYears(source.fromTaxYear, source.toTaxYear);
      const sep = years.startsWith('from') || years.startsWith('to ') ? ' ' : ', ';
      return `${LEVEL_NAMES[source.level]}${sep}${years}${source.note ? ` (${source.note})` : ''}`;
    }
    case 'rule': {
      const years = describeYears(source.fromTaxYear, source.toTaxYear);
      const sep = years.startsWith('from') || years.startsWith('to ') ? ' ' : ', ';
      const how = describeRule(source.uprateBy, source.uprateBy === 'fixed' ? source.rate : 0);
      return `${RULE_NAMES[source.level]}${sep}${years}: ${how}${source.note ? ` (${source.note})` : ''}`;
    }
    case 'economic':
      return source.sameAs ? `Default: same as ${CONFIG_REGISTRY[source.sameAs].label}` : `Default: ${source.basis}`;
    case 'tax': {
      const p = source.provenance;
      if (p.status === 'projected') return `Projected: ${p.rule}`;
      return `${p.status === 'legislated' ? 'Legislated' : 'Announced'}: ${SOURCES[p.source].title}`;
    }
  }
}
