// The config key registry (FAT-49): every value the calculations use that an
// adviser can override, with its label, unit, group and allowed range. Tax
// keys come from the shipped tax tables, so the two can't drift apart.
// assumption_overrides.key must be one of these (checked by the app).

import { TAX_KEYS, TAX_TABLE, type TaxKey, type TaxUnit } from '../taxTables/data.js';
import { ECONOMIC_ASSUMPTIONS, ECONOMIC_KEYS, ECONOMIC_MAX_RATE, ECONOMIC_MIN_RATE, type EconomicKey } from './economic.js';

export type ConfigKey = TaxKey | EconomicKey;
/** Tax units, months (rental void months), and a choice from a list (the shortfall funding strategy, by index). */
export type ConfigUnit = TaxUnit | 'months' | 'choice';

export interface ConfigKeyDef {
  key: ConfigKey;
  kind: 'tax' | 'economic';
  group: string;
  label: string;
  unit: ConfigUnit;
  min: number;
  max: number;
  integer: boolean;
  description?: string;
  /** A choice's options, by index. */
  options?: readonly string[];
}

/** Allowed override range by unit (tax keys). */
export const UNIT_RANGES: Record<ConfigUnit, { min: number; max: number; integer: boolean }> = {
  rate: { min: 0, max: 1, integer: false },
  gbp: { min: 0, max: 100_000_000, integer: false }, // not-config: override range limit
  gbpWeekly: { min: 0, max: 100_000, integer: false }, // not-config(not a tax figure): override range limit
  age: { min: 16, max: 100, integer: true }, // not-config: override range limit
  flag: { min: 0, max: 1, integer: true },
  years: { min: 1, max: 100, integer: true }, // not-config: override range limit
  months: { min: 0, max: 120, integer: true }, // not-config: override range limit (tax keys; rental void months has its own 0 to 12)
  choice: { min: 0, max: 0, integer: true }, // each choice setting has its own range: its options
};

const taxDefs = TAX_KEYS.map((key): ConfigKeyDef => {
  const d = TAX_TABLE[key];
  return { key, kind: 'tax', group: d.group, label: d.label, unit: d.unit as ConfigUnit, ...UNIT_RANGES[d.unit as ConfigUnit] };
});

/** The Settings group of the economic assumptions without their own. */
export const ECONOMIC_GROUP = 'Economic assumptions';

const economicDefs = ECONOMIC_KEYS.map((key): ConfigKeyDef => {
  const a = ECONOMIC_ASSUMPTIONS[key];
  return {
    key,
    kind: 'economic',
    group: a.group ?? ECONOMIC_GROUP,
    label: a.label,
    description: a.description,
    unit: a.unit ?? 'rate',
    min: a.min ?? ECONOMIC_MIN_RATE,
    max: a.max ?? ECONOMIC_MAX_RATE,
    integer: a.unit === 'flag' || a.unit === 'choice',
    ...(a.options ? { options: a.options } : {}),
  };
});

export const CONFIG_REGISTRY = Object.fromEntries([...economicDefs, ...taxDefs].map((d) => [d.key, d])) as Record<ConfigKey, ConfigKeyDef>;
export const CONFIG_KEYS = Object.keys(CONFIG_REGISTRY) as ConfigKey[];

export const isConfigKey = (key: string): key is ConfigKey => Object.prototype.hasOwnProperty.call(CONFIG_REGISTRY, key);
export const configKeyDef = (key: string): ConfigKeyDef | undefined => (isConfigKey(key) ? CONFIG_REGISTRY[key] : undefined);

const pct = (n: number) => `${Number((n * 100).toFixed(4))}%`;
const money = (n: number) => `£${n.toLocaleString('en-GB')}`;

/** Display form of a range end, in the key's unit. */
export function formatConfigBound(unit: ConfigUnit, n: number): string {
  if (unit === 'months') return `${n} ${n === 1 ? 'month' : 'months'}`;
  if (unit === 'years') return `${n} ${n === 1 ? 'year' : 'years'}`;
  if (unit === 'choice') return String(n);
  return unit === 'rate' ? pct(n) : unit === 'gbp' || unit === 'gbpWeekly' ? money(n) : String(n);
}

/** null if the value is allowed for the key, otherwise a message to show. */
export function checkConfigValue(key: string, value: number): string | null {
  const d = configKeyDef(key);
  if (!d) return `Unknown setting "${key}"`;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter a number';
  if (d.unit === 'flag') return value === 0 || value === 1 ? null : `${d.label} must be 1 (yes) or 0 (no)`;
  if (d.integer && !Number.isInteger(value)) return `${d.label} must be a whole number`;
  if (value < d.min || value > d.max) {
    return `${d.label} must be between ${formatConfigBound(d.unit, d.min)} and ${formatConfigBound(d.unit, d.max)}`;
  }
  return null;
}
