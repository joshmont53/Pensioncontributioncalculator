// Helpers for the settings panel (FAT-51). No components here, so Vite can
// hot-reload the screens.

import {
  CONFIG_KEYS, CONFIG_REGISTRY, FIRST_TAX_YEAR, FUNDING_GROUP, ROUNDING_LABELS, checkConfigValue, checkOverrideValue, describeSource, formatConfigBound,
  formatTaxValue, publishedYearsIn, resolveConfig, ruleRounding, taxYearLabel, taxYearOf,
  type AssumptionOverride, type ConfigKey, type ConfigKeyDef, type ConfigUnit, type ConfigValue, type OverrideLevel,
  type ResolvedConfig, type UprateMethod, type YearConfig,
} from '@calc/core/cashflow';

export const SETTINGS_PATH = '/cash-flow/settings';
export const assumptionsPath = (caseId: string, scenarioId: string) => `/cash-flow/cases/${caseId}/scenarios/${scenarioId}/assumptions`;

/** Label for the value box, by unit. */
export const VALUE_LABELS: Record<ConfigUnit, string> = { rate: 'Value (%)', gbp: 'Value (£)', gbpWeekly: 'Value (£ a week)', age: 'Value (age)', flag: 'Value', months: 'Value (months)', choice: 'Value' };

/** How many tax years the year picker and "varies" check cover. */
export const SETTINGS_YEARS = 50;

/** First year the panel shows: the case's first projected year, or this tax year; never before the tables start. */
export const firstSettingsYear = (startTaxYear?: number, today: string = new Date().toISOString().slice(0, 10)) =>
  Math.max(startTaxYear ?? taxYearOf(today), FIRST_TAX_YEAR);

export const LEVEL_LABELS: Record<OverrideLevel, string> = { global: 'Adviser default', case: 'This case', scenario: 'This scenario' };

/** A resolved value in its unit: "2.5%", "£12,570", "£241.30/wk", "Yes". */
export const formatSetting = (value: ConfigValue, unit: ConfigUnit) => formatTaxValue(value, unit);

/** An override's stored value in words: a flag as Yes or No, a choice by its name (the funding strategy). */
export function overrideValueText(def: ConfigKeyDef, value: number): string {
  if (def.unit === 'choice') return def.options?.[value] ?? String(value);
  return formatSetting(def.unit === 'flag' ? value === 1 : value, def.unit);
}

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
  if (def.unit === 'choice') return 'One of the list';
  const f = (n: number) => (def.unit === 'rate' ? `${Number((n * 100).toFixed(4))}%` : def.unit === 'age' ? String(n) : def.unit === 'months' ? `${n} months` : def.unit === 'years' ? `${n} years` : `£${n.toLocaleString('en-GB')}`);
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

/** The Settings tabs (FAT-155, as in the mockup). The settings tabs hold groups; Life expectancy and Overrides are their own. */
export type SettingsTab = 'economic' | 'incomeTax' | 'ni' | 'otherTax' | 'life' | 'funding' | 'overrides';
export interface SettingsTabDef {
  id: SettingsTab;
  label: string;
  /** The setting groups on this tab, in order (none for Life expectancy and Overrides). */
  groups: SettingGroup[];
  /** Has its own layout, without the year picker or the Year by year grid (Shortfall funding). */
  ownLayout?: boolean;
}

const OWN_TAB: Record<string, SettingsTab> = { 'Income tax': 'incomeTax', 'National Insurance': 'ni' };

/**
 * Economic, Income tax, National Insurance, Other tax (every other tax group), Life expectancy, Shortfall funding
 * (FAT-113, its own layout), Overrides.
 */
export function settingsTabs(): SettingsTabDef[] {
  const groups = settingGroups();
  const tabOf = (g: SettingGroup): SettingsTab =>
    g.name === FUNDING_GROUP ? 'funding' : g.kind === 'economic' ? 'economic' : OWN_TAB[g.name] ?? 'otherTax';
  const tab = (id: SettingsTab, label: string): SettingsTabDef => ({ id, label, groups: groups.filter((g) => tabOf(g) === id) });
  return [
    tab('economic', 'Economic'), tab('incomeTax', 'Income tax'), tab('ni', 'National Insurance'), tab('otherTax', 'Other tax'),
    { id: 'life', label: 'Life expectancy', groups: [] }, { ...tab('funding', 'Shortfall funding'), ownLayout: true }, { id: 'overrides', label: 'Overrides', groups: [] },
  ];
}

/** Which tab a setting is on. */
export function tabOfKey(key: ConfigKey): SettingsTabDef {
  const tabs = settingsTabs();
  return tabs.find((t) => t.groups.some((g) => g.keys.includes(key))) ?? tabs[0];
}

/**
 * What happens after the years shown, from the first year not shown: an uprating rule or override (at any
 * level) says so; a projected tax figure gives its rule.
 */
export function afterText(next: YearConfig | undefined, key: ConfigKey): string {
  if (!next) return '';
  const src = next.sources[key];
  if (src.kind === 'rule') {
    const t = ruleText(src.uprateBy, src.rate);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (src.kind === 'override') return OVERRIDE_NAMES[src.level];
  if (src.kind === 'tax' && src.provenance.status === 'projected') return src.provenance.rule.charAt(0).toUpperCase() + src.provenance.rule.slice(1);
  if (src.kind === 'economic') return src.sameAs ? `Same as ${CONFIG_REGISTRY[src.sameAs].label}` : 'As before';
  return 'Published figures';
}

const OVERRIDE_NAMES: Record<OverrideLevel, string> = { global: 'Adviser default', case: 'Case override', scenario: 'Scenario override' };

/** Whether a year's figure is a published tax figure (black in the tax tables) rather than projected or assumed. */
export const isPublished = (year: YearConfig, key: ConfigKey) => {
  const src = year.sources[key];
  return src.kind === 'tax' && src.provenance.status !== 'projected';
};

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

/** Every override at this level, by setting in registry order, then earliest first (the Overrides tab). */
export function overridesAtLevel(overrides: readonly AssumptionOverride[], ctx: LevelContext): AssumptionOverride[] {
  return CONFIG_KEYS.flatMap((k) => rowsAtLevel(overrides, ctx, k));
}

/** Overrides set at the levels below that this level uses unless it overrides them: adviser defaults, then the case's. */
export function inheritedOverrides(overrides: readonly AssumptionOverride[], ctx: LevelContext): AssumptionOverride[] {
  if (ctx.level === 'global') return [];
  const below: LevelContext[] = [{ level: 'global', caseId: null, scenarioId: null }];
  if (ctx.level === 'scenario') below.push({ level: 'case', caseId: ctx.caseId, scenarioId: null });
  return below.flatMap((l) => overridesAtLevel(overrides, l));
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

/**
 * own / inherited = a value set at this level / a level below; ownRule /
 * inheritedRule = the figure follows an uprating rule (FAT-145); default =
 * shipped figures.
 */
export type CellKind = 'own' | 'inherited' | 'ownRule' | 'inheritedRule' | 'default';

type OwnRow = Pick<AssumptionOverride, 'fromTaxYear' | 'toTaxYear' | 'note' | 'value' | 'uprateBy'>;

export interface CellState {
  text: string;
  kind: CellKind;
  /** Where the value came from, for the tooltip. */
  source: string;
  /** This level's value covering the year, if any. */
  own?: OwnRow;
  /** This level's uprating rule covering the year, if any (a value at the level beats it). */
  ownRule?: OwnRow;
}

const coversYear = (o: Pick<AssumptionOverride, 'fromTaxYear' | 'toTaxYear'>, year: number) =>
  (o.fromTaxYear ?? 0) <= year && year <= (o.toTaxYear ?? 9999);
const pick = (o: AssumptionOverride): OwnRow => ({ fromTaxYear: o.fromTaxYear, toTaxYear: o.toTaxYear, note: o.note, value: o.value, uprateBy: o.uprateBy });

/** Whether a resolved value came from an override or rule (at any level). */
export const isOverriddenSource = (kind: string) => kind === 'override' || kind === 'rule';

/** What one grid cell shows. */
export function cellState(year: YearConfig, key: ConfigKey, level: OverrideLevel, overrides: readonly AssumptionOverride[], ctx: LevelContext): CellState {
  const def = CONFIG_REGISTRY[key];
  const src = year.sources[key];
  const kind: CellKind =
    src.kind === 'override' ? (src.level === level ? 'own' : 'inherited')
    : src.kind === 'rule' ? (src.level === level ? 'ownRule' : 'inheritedRule')
    : 'default';
  const mine = rowsAtLevel(overrides, ctx, key).filter((o) => coversYear(o, year.year));
  const own = mine.find((o) => o.uprateBy == null);
  const ownRule = mine.find((o) => o.uprateBy != null);
  return {
    text: formatSetting(year.values[key], def.unit),
    kind,
    source: describeSource(src),
    ...(own ? { own: pick(own) } : {}),
    ...(ownRule ? { ownRule: pick(ownRule) } : {}),
  };
}

/** Reads a fixed rule's rate box, in % a year (3 → 0.03). */
export function parseRuleRate(key: string, text: string): { value: number } | { error: string } {
  const cleaned = text.replace(/[%\s]/g, '');
  if (cleaned === '' || !/^-?\d*\.?\d+$/.test(cleaned)) return { error: 'Enter a rate' };
  const value = Math.round(Number(cleaned) * 10_000) / 1_000_000;
  const problem = checkOverrideValue(key, 'fixed', value);
  return problem ? { error: problem } : { value };
}

/** A rule in words: "rises with CPI", "rises 3% a year", "frozen". */
export function ruleText(uprateBy: UprateMethod, rate: number): string {
  switch (uprateBy) {
    case 'none': return 'frozen';
    case 'fixed': return `rises ${formatConfigBound('rate', rate)} a year`;
    case 'tripleLock': return 'rises with the triple lock';
    case 'earnings': return 'rises with earnings';
    default: return `rises with ${uprateBy.toUpperCase()}`;
  }
}

/** "Rounded up to the next £10 each year." */
export const ruleRoundingText = (key: string) => {
  const r = ROUNDING_LABELS[ruleRounding(key)];
  return `${r.charAt(0).toUpperCase()}${r.slice(1)} each year.`;
};

/** Warning when a rule would replace published figures, or null. */
export function publishedWarning(key: string, from: number | null, to: number | null): string | null {
  const span = publishedYearsIn(key, from, to);
  if (!span) return null;
  const years = span[0] === span[1] ? taxYearLabel(span[0]) : `${taxYearLabel(span[0])} to ${taxYearLabel(span[1])}`;
  return `This replaces the published ${span[0] === span[1] ? 'figure' : 'figures'} for ${years}.`;
}

/** Short form for grid cells: no "/wk", so columns stay narrow. */
export const formatCell = (value: ConfigValue, unit: ConfigUnit) => formatSetting(value, unit).replace('/wk', '');
