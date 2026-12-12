// A scenario's pension choices (FAT-159), for the Pensions section. No components here, so Vite can hot-reload.

import type { ScenarioEvent } from '@calc/core/cashflow';

const years = (n: number) => `${n} year${n === 1 ? '' : 's'}`;

/** "deferred 2 years", "not deferred". */
export const deferralText = (n: number) => (n === 0 ? 'not deferred' : `deferred ${years(n)}`);

/** The scenario's choice about a record, or null if it uses the default (or the choice can't be read). */
export function choiceFor(events: ScenarioEvent[], scenarioId: string, record: { id: string }): ScenarioEvent | null {
  return events.find((e) => e.scenarioId === scenarioId && (e.statePensionId === record.id || e.dbPensionId === record.id)) ?? null;
}
