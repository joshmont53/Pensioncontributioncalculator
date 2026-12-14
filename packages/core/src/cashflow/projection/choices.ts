// A scenario's pension choices (FAT-159): each pension record holds the facts
// and a default choice; a scenario other than the base can make a different
// one. This swaps the chosen values into the facts before planning, so the
// State Pension and DB calculations are unchanged. Choices that can't be used
// become warnings, never silent changes.

import type { DbPensionFacts } from '../dbPension/income.js';
import { formatMoney } from '../money.js';
import { eventParams, isPensionChoice, type ScenarioEvent } from '../schemas/scenarioEvents.js';
import type { StatePensionFacts } from '../statePension/income.js';

export type ScenarioChoice = Pick<ScenarioEvent, 'id' | 'eventType' | 'statePensionId' | 'dbPensionId' | 'params'>
  & Partial<Pick<ScenarioEvent, 'dcPensionId' | 'investmentId' | 'propertyId' | 'bondId' | 'assetId' | 'targetAssetId' | 'triggerKind' | 'triggerValue' | 'sortOrder' | 'personId' | 'outgoingId' | 'liabilityId' | 'policyId'>>;

/** A choice used, and what it changed, for the year's notes. */
export interface ScenarioChoiceUsed { id: string; personId: string; text: string }

export interface ChoiceFacts {
  statePensions?: readonly StatePensionFacts[];
  dbPensions?: readonly DbPensionFacts[];
}

const years = (n: number) => `${n} year${n === 1 ? '' : 's'}`;
const deferText = (n: number) => (n === 0 ? 'claims the State Pension at State Pension age' : `defers the State Pension ${years(n)}`);
const startText = (d: Pick<DbPensionFacts, 'startAgeYears' | 'startAgeMonths' | 'normalRetirementAge'>) =>
  d.startAgeYears == null
    ? `at the normal retirement age (${d.normalRetirementAge})`
    : `at ${d.startAgeYears}${d.startAgeMonths ? ` and ${d.startAgeMonths} month${d.startAgeMonths === 1 ? '' : 's'}` : ''}`;
const cashText = (d: Pick<DbPensionFacts, 'taxFreeCash' | 'taxFreeCashAmount'>) =>
  d.taxFreeCash === 'none' ? 'no tax-free cash' : d.taxFreeCash === 'maximum' ? 'the most tax-free cash' : `${formatMoney(d.taxFreeCashAmount ?? 0)} tax-free cash`;

/**
 * The facts with the scenario's choices in place of each record's default,
 * and a line for each choice used. The base scenario always uses the defaults.
 * Only the pension choices: DC withdrawal plans (FAT-68) are read by the
 * engine directly, in every scenario.
 */
export function applyScenarioChoices<F extends ChoiceFacts>(
  facts: F, scenario: { isBase?: boolean; events?: readonly ScenarioChoice[] }, names: (personId: string) => string, warnings: string[],
): { facts: F; used: ScenarioChoiceUsed[] } {
  const events = (scenario.events ?? []).filter((e) => isPensionChoice(e.eventType));
  const used: ScenarioChoiceUsed[] = [];
  if (events.length === 0) return { facts, used };
  if (scenario.isBase) {
    warnings.push(`This is the base scenario, so each pension uses its own default; ${events.length === 1 ? 'the 1 pension choice made while it wasn’t the base isn’t' : `the ${events.length} pension choices made while it wasn’t the base aren’t`} used.`);
    return { facts, used };
  }

  const statePensions = [...(facts.statePensions ?? [])];
  const dbPensions = [...(facts.dbPensions ?? [])];
  for (const e of events) {
    const p = eventParams(e);
    if (!p.ok) {
      warnings.push(`A scenario pension choice couldn’t be read (${p.reason}), so the default is used.`);
      continue;
    }
    if (p.eventType === 'defer_state_pension') {
      const i = statePensions.findIndex((x) => x.id === e.statePensionId);
      if (i < 0) continue; // its State Pension isn't projected (a warning says why) or was removed
      const sp = statePensions[i];
      statePensions[i] = { ...sp, deferralYears: p.params.deferralYears };
      used.push({ id: e.id, personId: sp.personId, text: `In this scenario ${names(sp.personId)} ${deferText(p.params.deferralYears)} (the record’s default: ${sp.deferralYears === 0 ? 'no deferral' : years(sp.deferralYears)}).` });
    } else if (p.eventType === 'take_db_pension') {
      const i = dbPensions.findIndex((x) => x.id === e.dbPensionId);
      if (i < 0) continue;
      const d = dbPensions[i];
      if (d.inPayment) {
        warnings.push(`${names(d.personId)}’s ${d.schemeName} pension is already being paid, so this scenario’s choice of when to take it isn’t used.`);
        continue;
      }
      let chosen = { ...d, ...p.params };
      if (chosen.taxFreeCash !== 'none' && chosen.commutationFactor == null) {
        warnings.push(`${names(d.personId)}’s ${d.schemeName} pension has no commutation factor, so this scenario’s tax-free cash isn’t taken; add the factor to the scheme to use it.`);
        chosen = { ...chosen, taxFreeCash: 'none', taxFreeCashAmount: null };
      }
      dbPensions[i] = chosen;
      used.push({
        id: e.id,
        personId: d.personId,
        text: `In this scenario ${names(d.personId)} takes the ${d.schemeName} pension ${startText(chosen)} with ${cashText(chosen)} (the record’s default: ${startText(d)}, ${cashText(d)}).`,
      });
    }
  }
  return { facts: { ...facts, statePensions, dbPensions }, used };
}
