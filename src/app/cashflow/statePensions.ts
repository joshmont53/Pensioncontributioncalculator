// State Pension helpers for the Pensions section (FAT-63). No components here, so Vite can hot-reload.

import {
  longDate, statePensionAge, statePensionScheme, taxYearLabel, taxYearOf,
  type Person, type StatePension, type StatePensionScheme,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';

/** Which State Pension a person gets and when, in words, for the form and the list. */
export interface StatePensionTiming {
  scheme: StatePensionScheme | null;
  /** "1 January 2029 (67)"; "before October 2020"; null without a date of birth. */
  spaText: string | null;
  /** Why the scheme can't be told, if it can't. */
  problem: string | null;
}

export function statePensionTiming(person: Pick<Person, 'dateOfBirth' | 'sex' | 'firstName'>): StatePensionTiming {
  const scheme = statePensionScheme(person.dateOfBirth, person.sex);
  if (!person.dateOfBirth) return { scheme, spaText: null, problem: `Add ${person.firstName}’s date of birth under People: State Pension depends on it.` };
  if (!scheme) return { scheme, spaText: null, problem: `Add ${person.firstName}’s sex under People: it decides whether they get the new State Pension.` };
  if (scheme === 'pre2016') return { scheme, spaText: 'before 6 April 2016', problem: null };
  const spa = statePensionAge(person.dateOfBirth);
  return { scheme, spaText: spa.date ? `${longDate(spa.date)} (${spa.description})` : 'before October 2020', problem: null };
}

/** One line for the list: "DWP forecast £221.20 a week (1 November 2026) · from 1 January 2029 (67)". */
export function statePensionSummary(sp: StatePension, person: Pick<Person, 'dateOfBirth' | 'sex' | 'firstName'>): string {
  const t = statePensionTiming(person);
  const basis = (() => {
    if (t.scheme === 'pre2016') {
      const parts = [
        sp.basicWeekly != null ? `basic ${formatMoney(sp.basicWeekly)}` : null,
        sp.additionalWeekly != null ? `additional ${formatMoney(sp.additionalWeekly)}` : null,
      ].filter(Boolean);
      return parts.length ? `Being paid: ${parts.join(' + ')} a week (${longDate(sp.weeklyAsAt!)})` : 'Needs the amounts being paid';
    }
    if (sp.forecastWeekly != null) return `Forecast ${formatMoney(sp.forecastWeekly)} a week (${longDate(sp.weeklyAsAt!)})`;
    if (sp.qualifyingYears != null) {
      return `${sp.qualifyingYears} qualifying year${sp.qualifyingYears === 1 ? '' : 's'} to ${longDate(sp.qualifyingYearsAsAt!)}${sp.continueAccruing ? ', a year added every year' : ', more from earnings'}`;
    }
    return 'Needs a forecast or qualifying years';
  })();
  const when = t.scheme === 'new' && t.spaText ? `from ${t.spaText}` : null;
  const deferral = t.scheme === 'new' && sp.deferralYears > 0 ? `deferred ${sp.deferralYears} year${sp.deferralYears === 1 ? '' : 's'}` : null;
  return [basis, when, deferral].filter(Boolean).join(' · ');
}

/** "From 2028/29" for the Income section's generated rows. */
export function statePensionFirstYear(person: Pick<Person, 'dateOfBirth' | 'sex' | 'firstName'>, deferralYears: number, caseStartTaxYear: number): string {
  const t = statePensionTiming(person);
  if (t.scheme !== 'new' || !person.dateOfBirth) return 'Being paid';
  const spa = statePensionAge(person.dateOfBirth);
  if (!spa.date) return 'Being paid';
  const first = taxYearOf(spa.date) + deferralYears;
  return first <= caseStartTaxYear ? 'Being paid' : `From ${taxYearLabel(first)}`;
}
