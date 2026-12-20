// Taking money from a defined contribution pension (FAT-68). Pure; every rate
// comes from the resolved settings or the statutory rules in rules.ts.
//
// A pot's withdrawal plans are scenario decisions (scenario_events), each
// starting at an age:
//   - drawdown      when it starts, crystallise all or an amount of the
//                   uncrystallised fund: its tax-free cash (a quarter, or the
//                   pot's protected rate) is paid out and the rest moves to
//                   the crystallised part; then taxable income each year from
//                   the crystallised part
//   - UFPLS         an amount each year from the uncrystallised part: a
//                   quarter tax-free, the rest taxable
//   - tax-free cash only: when it starts, crystallise and take the tax-free
//                   cash, with no income
//   - small pot     (FAT-160) when it starts, the whole pot as one lump sum:
//                   a quarter of the uncrystallised part tax-free, using none
//                   of the Lump Sum Allowance; the rest taxed. Paid last in
//                   its year; whether it can be paid (the limit, the three
//                   non-occupational pots) is checked by the projection
// Each year's withdrawals come off at the start of the year, before growth,
// in this order: crystallisations, then UFPLS, then drawdown income (so
// income can come from funds crystallised that year). Each is capped at what
// is left in the part it comes from, and the cap is recorded.
// Tax-free cash is limited by what's left of the member's Lump Sum Allowance
// (FAT-69): on crystallising, only what's covered is paid and the rest of the
// amount goes into drawdown; an UFPLS is taxed on the part not covered.
//
// Ages are taken on 6 April, when the year's withdrawals come off: a plan
// runs in the tax years the member is at least its start age on 6 April, to
// the last they're its end age, and not before a year they can draw on the
// pot on 6 April (the user's choice, so money is never taken before the age
// chosen). A regular amount is the first year's; it rises each year after by
// CPI or a fixed rate, if chosen.
// Plans of someone who has died stop; an inherited pot has none (Phase 8).

import { escalationFactor, type RateLookup } from '../escalation.js';
import type { DcDrawdownParams, DcSmallPotParams, DcTfcOnlyParams, DcUfplsParams, DcWithdrawalType } from '../schemas/scenarioEvents.js';
import { longDate } from '../statePension/index.js';
import { taxYearLabel, taxYearOf } from '../taxYear.js';
import { addYears, type DcStartOfYearFlows, type PensionAccess } from './fund.js';
import type { YearConfig } from '../config/resolve.js';
import { settingNumber } from '../tax/settings.js';
import {
  DC_PCLS_FRACTION, NON_OCCUPATIONAL_SMALL_POTS, OCCUPATIONAL_DC_PENSION_TYPES, SMALL_POT_TAX_FREE_FRACTION, UFPLS_TAX_FREE_FRACTION,
} from './rules.js';

/** A withdrawal plan as the engine reads it. */
export type DcPlanFacts = { id: string; dcPensionId: string; startAge: number; sortOrder: number } & (
  | { eventType: 'dc_drawdown'; params: DcDrawdownParams }
  | { eventType: 'dc_ufpls'; params: DcUfplsParams }
  | { eventType: 'dc_tfc_only'; params: DcTfcOnlyParams }
  | { eventType: 'dc_small_pot'; params: DcSmallPotParams }
);

/** When a plan runs. */
export interface DcPlanSchedule {
  plan: DcPlanFacts;
  /** The first tax year anything is taken (null: never, within the projection). */
  firstYear: number | null;
  /** The last tax year of regular amounts (null: no end). */
  lastYear: number | null;
  /** Whether its crystallisation happens in the first year (not if the plan started before the projection). */
  crystallises: boolean;
}

const EVENT_ORDER: Record<DcWithdrawalType, number> = { dc_tfc_only: 0, dc_drawdown: 1, dc_ufpls: 2, dc_small_pot: 3 }; // not-config(not a tax figure): sort order

/** The first tax year that starts on or after a date (its own year if it is 6 April). */
const firstYearFrom = (date: string) => {
  const y = taxYearOf(date);
  return date === `${y}-04-06` ? y : y + 1;
};
/** The first tax year someone is `age` on 6 April. */
export const firstYearAged = (dateOfBirth: string, age: number) => firstYearFrom(addYears(dateOfBirth, age));

/**
 * When a plan runs, from the member's date of birth and when they can draw on
 * the pot, within the projection's years. Warnings say why a plan starts late
 * or doesn't run.
 */
export function scheduleDcPlan(
  plan: DcPlanFacts, dateOfBirth: string | null, access: PensionAccess, firstProjected: number, lastProjected: number, what: string, warnings: string[],
): DcPlanSchedule {
  const none: DcPlanSchedule = { plan, firstYear: null, lastYear: null, crystallises: false };
  if (!dateOfBirth) {
    warnings.push(`${what} isn’t used: it starts at an age, and there’s no date of birth.`);
    return none;
  }
  if (!access.from) {
    warnings.push(`${what} isn’t used: the pension can’t be drawn on within the projection.`);
    return none;
  }
  const startYear = firstYearAged(dateOfBirth, plan.startAge);
  const accessYear0 = firstYearFrom(access.from);
  if (plan.eventType === 'dc_small_pot') {
    // one payment that empties the pot: at its age, within the projection, once the pot can be drawn on; never moved later
    if (startYear < firstProjected) {
      warnings.push(`${what} isn’t used: its start age is before ${taxYearLabel(firstProjected)}. If the pot was paid out, remove it.`);
      return none;
    }
    if (accessYear0 > startYear) {
      warnings.push(`${what} isn’t used: the pension can’t be drawn on until ${longDate(access.from)}. A small pot is paid at the age chosen or not at all.`);
      return none;
    }
    if (startYear > lastProjected) return none;
    return { plan, firstYear: startYear, lastYear: startYear, crystallises: false };
  }
  const endAge = plan.eventType === 'dc_tfc_only' ? null : plan.params.endAge;
  const lastYear = endAge == null ? null : firstYearAged(dateOfBirth, endAge + 1) - 1;
  const accessYear = accessYear0;
  let firstYear = Math.max(startYear, firstProjected);
  if (accessYear > firstYear) {
    warnings.push(`${what} would start before the pension can be drawn on (from ${longDate(access.from)}), so it starts in ${taxYearLabel(accessYear)}.`);
    firstYear = accessYear;
  }
  // A plan whose start age is before the projection has already crystallised,
  // unless the pot couldn't be drawn on then either (it starts when it can).
  const crystallises = startYear >= firstProjected || accessYear > firstProjected;
  if (!crystallises && plan.eventType !== 'dc_ufpls') {
    warnings.push(`${what} started before ${taxYearLabel(firstProjected)}, so what it crystallised is taken to be in the pot’s crystallised value.`);
  }
  const regular = plan.eventType !== 'dc_tfc_only';
  const ends = regular ? lastYear : firstYear;
  if (firstYear > lastProjected || (ends != null && ends < firstYear)) return none;
  return { plan, firstYear, lastYear: regular ? lastYear : firstYear, crystallises };
}

/** One step of a pot's withdrawals in a year. */
export type DcStep =
  | { kind: 'crystallise'; planId: string; amount: number | 'all' }
  | { kind: 'ufpls'; planId: string; amount: number }
  | { kind: 'drawdown'; planId: string; amount: number; firstYear: number; factor: number }
  | { kind: 'small_pot'; planId: string }
  /**
   * Buying an annuity (FAT-200): `portion` of the pot (uncrystallised money first), with the tax-free cash asked for
   * ('max': the pot's rate of the uncrystallised money used); the rest leaves the pot to buy it. Taken first.
   */
  | { kind: 'annuity'; planId: string; portion: { kind: 'all' } | { kind: 'amount'; amount: number } | { kind: 'percent'; share: number }; taxFreeCash: { kind: 'max' } | { kind: 'amount'; amount: number } | { kind: 'none' } };

/** An annuity is bought first; a small pot is paid last: it takes whatever is left. */
const STEP_ORDER: Record<DcStep['kind'], number> = { annuity: -1, crystallise: 0, ufpls: 1, drawdown: 2, small_pot: 3 }; // not-config(not a tax figure): sort order

/** The steps a pot's plans make in a year, in the order they're taken. */
export function dcStepsForYear(schedules: readonly DcPlanSchedule[], year: number, rates: RateLookup): DcStep[] {
  const steps: { step: DcStep; order: [number, number] }[] = [];
  const sorted = [...schedules].sort((a, b) => EVENT_ORDER[a.plan.eventType] - EVENT_ORDER[b.plan.eventType] || a.plan.sortOrder - b.plan.sortOrder || a.plan.id.localeCompare(b.plan.id));
  sorted.forEach((s, i) => {
    if (s.firstYear == null || year < s.firstYear || (s.lastYear != null && year > s.lastYear)) return;
    const p = s.plan;
    const add = (step: DcStep) => steps.push({ step, order: [STEP_ORDER[step.kind], i] });
    if (p.eventType === 'dc_small_pot') {
      add({ kind: 'small_pot', planId: p.id });
      return;
    }
    if (p.eventType !== 'dc_ufpls' && year === s.firstYear && s.crystallises && p.params.crystallise !== 'none') {
      add({ kind: 'crystallise', planId: p.id, amount: p.params.crystallise === 'all' ? 'all' : p.params.crystalliseAmount! });
    }
    if (p.eventType === 'dc_tfc_only') return;
    const amount = p.eventType === 'dc_ufpls' ? p.params.annualAmount : p.params.annualIncome;
    if (amount <= 0) return;
    const factor = escalationFactor({ escalationType: p.params.increase, escalationRate: p.params.increaseRate }, s.firstYear, year, rates);
    if (p.eventType === 'dc_ufpls') add({ kind: 'ufpls', planId: p.id, amount: amount * factor });
    else add({ kind: 'drawdown', planId: p.id, amount: amount * factor, firstYear: s.firstYear, factor });
  });
  return steps.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]).map((x) => x.step);
}

/** Whether a pot's type counts as an occupational scheme for small pots (no lifetime count). Unknown: not. */
export const isOccupationalPot = (pensionType: string | null | undefined) => (OCCUPATIONAL_DC_PENSION_TYPES as readonly string[]).includes(pensionType ?? '');

/**
 * Why a small pot can't be paid this year, or null if it can (FAT-160): the
 * pot must hold something and be no more than the limit setting on 6 April,
 * and a personal (non-occupational) pot needs one of the three left.
 */
export function smallPotBlock(
  value: number, cfg: Pick<YearConfig, 'year' | 'values'>, occupational: boolean, nonOccupationalTaken: number,
): { reason: 'empty' | 'over_limit' | 'none_left'; limit: number } | null {
  const limit = settingNumber(cfg, 'pensions.smallPotLimit');
  if (value <= 0) return { reason: 'empty', limit };
  if (value > limit) return { reason: 'over_limit', limit };
  if (!occupational && nonOccupationalTaken >= NON_OCCUPATIONAL_SMALL_POTS) return { reason: 'none_left', limit };
  return null;
}

/** What one step did. */
export interface DcStepResult {
  step: DcStep;
  /** Crystallise: the amount crystallised. UFPLS and drawdown: the amount paid out. */
  amount: number;
  /** What was asked for (crystallise 'all': what there was). */
  requested: number;
  taxFree: number;
  /** The tax-free cash due before the Lump Sum Allowance: `taxFree` is less when the allowance ran out (FAT-69). */
  taxFreeDue: number;
  taxable: number;
  /** Less than asked for, because the part ran out. */
  capped: boolean;
  /** An annuity (FAT-200): what leaves the pot to buy it (the amount used less the tax-free cash), and the most tax-free cash the money used could pay. */
  annuity?: { potValue: number; purchase: number; fromUncrystallised: number; fromCrystallised: number; taxFreeMax: number };
}

/** A pot's withdrawals for a year. */
export interface DcWithdrawalYear {
  flows: DcStartOfYearFlows;
  taxFree: number;
  taxable: number;
  steps: DcStepResult[];
}

/**
 * Takes a year's steps from a pot's opening parts. `tfcRate` is the tax-free
 * share of an amount crystallised for drawdown (null: the standard quarter).
 * `takeTaxFree` is asked for each tax-free amount due and returns how much of
 * it the person's Lump Sum Allowance still covers (FAT-69): crystallising
 * pays only that much as tax-free cash and moves the rest into drawdown; an
 * UFPLS is taxed on the rest.
 */
export function withdrawFromPot(
  opening: { crystallised: number; uncrystallised: number }, steps: readonly DcStep[], tfcRate: number | null,
  takeTaxFree: (due: number) => number = (due) => due,
): DcWithdrawalYear {
  let uncrystallised = opening.uncrystallised;
  let crystallised = opening.crystallised;
  const out: DcWithdrawalYear = { flows: { withdrawals: { crystallised: 0, uncrystallised: 0 }, crystallisedInYear: 0 }, taxFree: 0, taxable: 0, steps: [] };
  const pcls = tfcRate ?? DC_PCLS_FRACTION;
  for (const step of [...steps].sort((a, b) => STEP_ORDER[a.kind] - STEP_ORDER[b.kind])) {
    if (step.kind === 'annuity') {
      const total = uncrystallised + crystallised;
      const p = step.portion;
      const requested = p.kind === 'all' ? total : p.kind === 'amount' ? p.amount : total * p.share;
      const amount = Math.max(0, Math.min(requested, total));
      const fromU = Math.min(amount, uncrystallised);
      const fromC = amount - fromU;
      const taxFreeMax = fromU * pcls;
      const asked = step.taxFreeCash.kind === 'max' ? taxFreeMax : step.taxFreeCash.kind === 'amount' ? Math.min(step.taxFreeCash.amount, taxFreeMax) : 0;
      const taxFree = asked > 0 ? takeTaxFree(asked) : 0;
      uncrystallised -= fromU;
      crystallised -= fromC;
      // the tax-free cash is paid to the member; the rest goes to the annuity provider
      out.flows.withdrawals.uncrystallised += taxFree;
      const bought = out.flows.annuityPurchase ?? { crystallised: 0, uncrystallised: 0 };
      out.flows.annuityPurchase = { crystallised: bought.crystallised + fromC, uncrystallised: bought.uncrystallised + fromU - taxFree };
      out.taxFree += taxFree;
      out.steps.push({
        step, amount, requested, taxFree, taxFreeDue: asked, taxable: 0, capped: amount < requested,
        annuity: { potValue: total, purchase: amount - taxFree, fromUncrystallised: fromU, fromCrystallised: fromC, taxFreeMax },
      });
      continue;
    }
    if (step.kind === 'crystallise') {
      const requested = step.amount === 'all' ? uncrystallised : step.amount;
      const amount = Math.min(requested, uncrystallised);
      const taxFreeDue = amount * pcls;
      const taxFree = amount > 0 ? takeTaxFree(taxFreeDue) : 0;
      uncrystallised -= amount;
      crystallised += amount - taxFree;
      out.flows.withdrawals.uncrystallised += taxFree;
      out.flows.crystallisedInYear += amount - taxFree;
      out.taxFree += taxFree;
      out.steps.push({ step, amount, requested, taxFree, taxFreeDue, taxable: 0, capped: amount < requested });
    } else if (step.kind === 'ufpls') {
      const amount = Math.min(step.amount, uncrystallised);
      const taxFreeDue = amount * UFPLS_TAX_FREE_FRACTION;
      const taxFree = amount > 0 ? takeTaxFree(taxFreeDue) : 0;
      uncrystallised -= amount;
      out.flows.withdrawals.uncrystallised += amount;
      out.taxFree += taxFree;
      out.taxable += amount - taxFree;
      out.steps.push({ step, amount, requested: step.amount, taxFree, taxFreeDue, taxable: amount - taxFree, capped: amount < step.amount });
    } else if (step.kind === 'small_pot') {
      // the whole pot; a quarter of the uncrystallised part tax-free, with no Lump Sum Allowance used
      const amount = uncrystallised + crystallised;
      const taxFree = uncrystallised * SMALL_POT_TAX_FREE_FRACTION;
      out.flows.withdrawals.uncrystallised += uncrystallised;
      out.flows.withdrawals.crystallised += crystallised;
      uncrystallised = 0;
      crystallised = 0;
      out.taxFree += taxFree;
      out.taxable += amount - taxFree;
      out.steps.push({ step, amount, requested: amount, taxFree, taxFreeDue: taxFree, taxable: amount - taxFree, capped: false });
    } else {
      const amount = Math.min(step.amount, crystallised);
      crystallised -= amount;
      out.flows.withdrawals.crystallised += amount;
      out.taxable += amount;
      out.steps.push({ step, amount, requested: step.amount, taxFree: 0, taxFreeDue: 0, taxable: amount, capped: amount < step.amount });
    }
  }
  return out;
}
