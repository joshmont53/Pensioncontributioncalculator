// Helpers for the settings panel (FAT-51). No components here, so Vite can
// hot-reload the screens.

import {
  CONFIG_KEYS, CONFIG_REGISTRY, FIRST_TAX_YEAR, checkConfigValue, describeSource, formatTaxValue, resolveConfig, taxYearOf,
  type AssumptionOverride, type ConfigKey, type ConfigKeyDef, type ConfigUnit, type ConfigValue, type OverrideLevel,
  type ResolvedConfig, type YearConfig,
} from '@calc/core/cashflow';

export const SETTINGS_PATH = '/cash-flow/settings';
export const assumptionsPath = (caseId: string, scenarioId: string) => `/cash-flow/cases/${caseId}/scenarios/${scenarioId}/assumptions`;

/** Label for the value box, by unit. */
export const VALUE_LABELS: Record<ConfigUnit, string> = { rate: 'Value (%)', gbp: 'Value (£)', gbpWeekly: 'Value (£ a week)', age: 'Value (age)', flag: 'Value' };

/** How many tax years the year picker and "varies" check cover. */
export const SETTINGS_YEARS = 50;

/** First year the panel shows: the case's first projected year, or this tax year; never before the tables start. */
export const firstSettingsYear = (startTaxYear?: number, today: string = new Date().toISOString().slice(0, 10)) =>
  Math.max(startTaxYear ?? taxYearOf(today), FIRST_TAX_YEAR);

export const LEVEL_LABELS: Record<OverrideLevel, string> = { global: 'Adviser default', case: 'This case', scenario: 'This scenario' };

/** A resolved value in its unit: "2.5%", "£12,570", "£241.30/wk", "Yes". */
export const formatSetting = (value: ConfigValue, unit: ConfigUnit) => formatTaxValue(value, unit);

/** The value as typed into the override box: rates in %, money in £, flags as yes/no. */
export function toInput(unit: ConfigUnit, value: number): string {
  if (unit === 'flag') return value === 1 ? 'yes' : 'no';
  if (unit === 'rate') return String(Number((value * 100).toFixed(4)));
  return String(value);
}

/** Reads the override box. Rates are entered in % (2.5 → 0.025). */
export function parseInput(def: ConfigKeyDef, text: string): { value: number } | { error: string } {
  if (def.unit === 'flag') {
    if (text === 'yes' || text === 'no') return { value: text === 'yes' ? 1 : 0 };
    return { error: 'Choose yes or no' };
  }
  const cleaned = text.replace(/[£,%\s]/g, '');
  if (cleaned === '' || !/^-?\d*\.?\d+$/.test(cleaned)) return { error: 'Enter a number' };
  const n = Number(cleaned);
  // numeric(18,6) in the database
  const value = def.unit === 'rate' ? Math.round(n * 10_000) / 1_000_000 : Math.round(n * 1_000_000) / 1_000_000;
  const problem = checkConfigValue(def.key, value);
  return problem ? { error: problem } : { value };
}

/** "Allowed: -20% to 20%". */
export function allowedText(def: ConfigKeyDef): string {
  if (def.unit === 'flag') return 'Yes or no';
  const f = (n: number) => (def.unit === 'rate' ? `${Number((n * 100).toFixed(4))}%` : def.unit === 'age' ? String(n) : `£${n.toLocaleString('en-GB')}`);
  return `Allowed: ${f(def.min)} to ${f(def.max)}${def.integer ? ', whole numbers' : ''}`;
}

export interface SettingGroup {
  name: string;
  kind: 'economic' | 'tax';
  keys: ConfigKey[];
}

/** Economic assumptions first, then the tax groups in table order. */
export function settingGroups(): SettingGroup[] {
  const groups: SettingGroup[] = [];
  for (const key of CONFIG_KEYS) {
    const d = CONFIG_REGISTRY[key];
    let g = groups.find((x) => x.name === d.group);
    if (!g) groups.push((g = { name: d.group, kind: d.kind, keys: [] }));
    g.keys.push(key);
  }
  return groups.sort((a, b) => Number(a.kind === 'tax') - Number(b.kind === 'tax'));
}

export interface LevelContext {
  level: OverrideLevel;
  caseId: string | null;
  scenarioId: string | null;
}

/** This level's own rows for a key, earliest first. */
export function rowsAtLevel(overrides: readonly AssumptionOverride[], ctx: LevelContext, key: string): AssumptionOverride[] {
  return overrides
    .filter(
      (o) =>
        o.key === key &&
        o.scope === ctx.level &&
        (ctx.level === 'global' || o.caseId === ctx.caseId) &&
        (ctx.level !== 'scenario' || o.scenarioId === ctx.scenarioId),
    )
    .sort((a, b) => (a.fromTaxYear ?? 0) - (b.fromTaxYear ?? 0));
}

export type Applies = 'all' | 'from' | 'only' | 'range';

export function appliesOf(o: Pick<AssumptionOverride, 'fromTaxYear' | 'toTaxYear'>): Applies {
  if (o.fromTaxYear == null && o.toTaxYear == null) return 'all';
  if (o.fromTaxYear != null && o.toTaxYear == null) return 'from';
  if (o.fromTaxYear != null && o.fromTaxYear === o.toTaxYear) return 'only';
  return 'range';
}

/** The years to save for an "applies to" choice. A range (from the grid) keeps its years. */
export function yearsFor(applies: Applies, year: number, existing?: Pick<AssumptionOverride, 'fromTaxYear' | 'toTaxYear'>) {
  switch (applies) {
    case 'all': return { fromTaxYear: null, toTaxYear: null };
    case 'from': return { fromTaxYear: year, toTaxYear: null };
    case 'only': return { fromTaxYear: year, toTaxYear: year };
    case 'range': return { fromTaxYear: existing?.fromTaxYear ?? null, toTaxYear: existing?.toTaxYear ?? null };
  }
}

const LEVELS_UP_TO: Record<OverrideLevel, OverrideLevel[]> = {
  global: ['global'],
  case: ['global', 'case'],
  scenario: ['global', 'case', 'scenario'],
};

/** Settings as seen at a level: that level's overrides and the ones below it, never the ones above. */
export function resolveForLevel(ctx: LevelContext, overrides: readonly AssumptionOverride[], firstYear: number, years = SETTINGS_YEARS): ResolvedConfig {
  return resolveConfig({
    fromYear: firstYear,
    toYear: firstYear + years - 1,
    overrides,
    caseId: ctx.level === 'global' ? null : ctx.caseId,
    scenarioId: ctx.level === 'scenario' ? ctx.scenarioId : null,
    levels: LEVELS_UP_TO[ctx.level],
  });
}

export type CellKind = 'own' | 'inherited' | 'default';

export interface CellState {
  text: string;
  /** own = overridden at this level; inherited = by a level below; default = shipped figures. */
  kind: CellKind;
  /** Where the value came from, for the tooltip. */
  source: string;
  /** This level's override covering the year, if any. */
  own?: { fromTaxYear: number | null; toTaxYear: number | null; note: string | null; value: number };
}

/** What one grid cell shows. */
export function cellState(year: YearConfig, key: ConfigKey, level: OverrideLevel, overrides: readonly AssumptionOverride[], ctx: LevelContext): CellState {
  const def = CONFIG_REGISTRY[key];
  const src = year.sources[key];
  const kind: CellKind = src.kind !== 'override' ? 'default' : src.level === level ? 'own' : 'inherited';
  const ownRow =
    kind === 'own'
      ? rowsAtLevel(overrides, ctx, key).find((o) => (o.fromTaxYear ?? 0) <= year.year && year.year <= (o.toTaxYear ?? 9999))
      : undefined;
  return {
    text: formatSetting(year.values[key], def.unit),
    kind,
    source: describeSource(src),
    ...(ownRow ? { own: { fromTaxYear: ownRow.fromTaxYear, toTaxYear: ownRow.toTaxYear, note: ownRow.note, value: ownRow.value } } : {}),
  };
}

/** Short form for grid cells: no "/wk", so columns stay narrow. */
export const formatCell = (value: ConfigValue, unit: ConfigUnit) => formatSetting(value, unit).replace('/wk', '');
