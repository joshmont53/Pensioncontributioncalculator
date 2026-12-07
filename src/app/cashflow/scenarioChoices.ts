// A scenario's pension choices (FAT-159), for the Pensions section. No components here, so Vite can hot-reload.

import { eventParams, type DbPension, type ScenarioEvent, type StatePension, type TakeDbPensionParams } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { dbStartAge } from './dbPensions';

const years = (n: number) => `${n} year${n === 1 ? '' : 's'}`;

/** "deferred 2 years", "not deferred". */
export const deferralText = (n: number) => (n === 0 ? 'not deferred' : `deferred ${years(n)}`);

/** "taken at 62 and 6 months, the most tax-free cash", "taken at 65, no tax-free cash". */
export function dbChoiceText(d: Pick<DbPension, 'normalRetirementAge'> & Pick<TakeDbPensionParams, 'startAgeYears' | 'startAgeMonths' | 'taxFreeCash' | 'taxFreeCashAmount'>): string {
  const cash = d.taxFreeCash === 'none' ? 'no tax-free cash' : d.taxFreeCash === 'maximum' ? 'the most tax-free cash' : `${formatMoney(d.taxFreeCashAmount ?? 0)} tax-free cash`;
  return `taken at ${dbStartAge(d)}, ${cash}`;
}

/** The scenario's choice about a record, or null if it uses the default (or the choice can't be read). */
export function choiceFor(events: ScenarioEvent[], scenarioId: string, record: { id: string }): ScenarioEvent | null {
  return events.find((e) => e.scenarioId === scenarioId && (e.statePensionId === record.id || e.dbPensionId === record.id)) ?? null;
}

/** "In Retire early: deferred 2 years (default: not deferred)", or "In Retire early: the default (not deferred)". */
export function stateChoiceSummary(scenarioName: string, sp: StatePension, event: ScenarioEvent | null): string {
  const p = event ? eventParams(event) : null;
  if (p?.ok && p.eventType === 'defer_state_pension') return `In ${scenarioName}: ${deferralText(p.params.deferralYears)} (default: ${deferralText(sp.deferralYears)})`;
  return `In ${scenarioName}: the default (${deferralText(sp.deferralYears)})`;
}

export function dbChoiceSummary(scenarioName: string, d: DbPension, event: ScenarioEvent | null): string {
  const p = event ? eventParams(event) : null;
  if (p?.ok && p.eventType === 'take_db_pension') return `In ${scenarioName}: ${dbChoiceText({ ...d, ...p.params })} (default: ${dbChoiceText(d)})`;
  return `In ${scenarioName}: the default (${dbChoiceText(d)})`;
}
