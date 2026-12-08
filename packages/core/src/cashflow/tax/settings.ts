// Reading a year's tax settings for the calculations. Every figure comes from
// the resolved settings (resolveConfig), never from a constant.

import type { YearConfig } from '../config/resolve.js';
import type { ConfigKey } from '../config/registry.js';
import { taxYearLabel } from '../taxYear.js';

/** A £ figure or rate from a year's settings. A missing or non-numeric value is an error, not a guess. */
export function settingNumber(year: Pick<YearConfig, 'year' | 'values'>, key: ConfigKey): number {
  const v = year.values[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Setting ${key} has no figure for ${taxYearLabel(year.year)}`);
  return v;
}

/** A £ figure that may not apply in a year (null, e.g. a cap that starts later). Anything else not a number is an error. */
export function settingNumberOrNull(year: Pick<YearConfig, 'year' | 'values'>, key: ConfigKey): number | null {
  const v = year.values[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Setting ${key} has no figure for ${taxYearLabel(year.year)}`);
  return v;
}

/** A yes/no rule from a year's settings (e.g. a change in the law from a tax year). A missing value is an error. */
export function settingFlag(year: Pick<YearConfig, 'year' | 'values'>, key: ConfigKey): boolean {
  const v = year.values[key];
  if (typeof v !== 'boolean') throw new Error(`Setting ${key} has no value for ${taxYearLabel(year.year)}`);
  return v;
}
