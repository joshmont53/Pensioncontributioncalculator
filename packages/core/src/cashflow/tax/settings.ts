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
