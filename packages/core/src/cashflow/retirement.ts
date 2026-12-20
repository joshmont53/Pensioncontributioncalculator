// FAT-199: incomes that end "at retirement". In each scenario an income set to end at retirement gets a last tax year
// from its recipient's retirement age there (the base scenario's unless the scenario sets its own): ages are taken on
// 6 April, so it's the tax year before the first one they're that age on 6 April. Everything that follows the job
// (pension contributions through it, protection through it, spending "at retirement") reads that last year.

import { firstYearAged } from './dcPension/withdrawals.js';
import type { IncomeType } from './schemas/incomes.js';
import { taxYearLabel } from './taxYear.js';

/** What the step needs of an income. */
export interface RetiringIncome {
  personId: string | null;
  incomeType: IncomeType;
  description: string | null;
  startTaxYear: number | null;
  endTaxYear: number | null;
  endAtRetirement?: boolean;
}

/** What the step needs of a person. */
export interface RetiringPerson {
  id: string;
  firstName: string;
  lastName?: string | null;
  dateOfBirth: string | null;
}

/** The last tax year someone works if they retire at `age`: the one before the first they're that age on 6 April. */
export const lastWorkingYear = (dateOfBirth: string, age: number) => firstYearAged(dateOfBirth, age) - 1;

/**
 * The incomes with each "at retirement" end worked out for this scenario. One that can't be (no retirement age, no
 * date of birth) keeps running, with a warning; one whose end falls before its first tax year isn't paid, with a
 * warning.
 */
export function withRetirementEnds<I extends RetiringIncome>(
  incomes: readonly I[], people: readonly RetiringPerson[], ages: Readonly<Record<string, number>>, firstProjected: number, warnings: string[],
): I[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  return incomes.map((income) => {
    if (!income.endAtRetirement) return income;
    const person = income.personId ? byId.get(income.personId) : undefined;
    const name = person?.firstName ?? 'Someone';
    const what = income.description ? `“${income.description}”` : 'an income';
    const age = income.personId ? ages[income.personId] : undefined;
    if (age == null) {
      warnings.push(`${what} ends at retirement, but ${name} has no retirement age in this scenario, so it keeps running. Set one on People.`);
      return { ...income, endTaxYear: null };
    }
    if (!person?.dateOfBirth) {
      warnings.push(`${what} ends at retirement, but ${name} has no date of birth, so it keeps running.`);
      return { ...income, endTaxYear: null };
    }
    const last = lastWorkingYear(person.dateOfBirth, age);
    const first = income.startTaxYear ?? firstProjected;
    if (last < first) {
      warnings.push(`${what} ends at ${name}’s retirement at ${age} (last tax year ${taxYearLabel(last)}), before its first tax year, ${taxYearLabel(first)}, so it isn’t paid.`);
    }
    return { ...income, endTaxYear: last };
  });
}
