// Calculators that golden fixtures can name. Each adapts real engine code to
// "input object in, named £ lines out". Phase 2+ adds the cash flow engine's
// modules here (income tax, NI, savings, ... and full projections).

import { z } from 'zod';
import { computeTax, DEFAULT_CONFIG } from '@calc/core';
import {
  cashReserveId, DB_INDEXATION_TYPES, ESCALATION_TYPES, FREQUENCIES, INCOME_TYPES, incomeTax, incomeTaxSettings, project, resolveYearConfig, SEXES,
  TAX_FREE_CASH_CHOICES, TAX_RESIDENCIES, type ScenarioChoice,
} from '@calc/core/cashflow';
import type { GoldenCalculator } from './harness';

function configFor(taxYear: number) {
  // The existing calculators' config holds 2026/27 only. Phase 2's income tax
  // module will read the multi-year tax tables (resolveTaxYear) instead.
  if (taxYear !== 2026) throw new Error(`computeTax fixtures support 2026/27 only (got ${taxYear})`);
  return DEFAULT_CONFIG;
}

const ComputeTaxInput = z.object({
  /** Non-savings and savings income (after any PSA exemption), £ a year. */
  nonDividendIncome: z.number().min(0),
  dividendIncome: z.number().min(0).default(0),
});

const CashFlowIncomeTaxInput = z.object({
  /** Taxable non-savings income, £ a year. */
  nonSavingsIncome: z.number().min(0),
  /** Defaults to the non-savings income. */
  adjustedNetIncome: z.number().optional(),
  taxResidency: z.enum(TAX_RESIDENCIES).default('ruk'),
});

const ProjectionYearInput = z.object({
  /** First projected tax year; defaults to the fixture's tax year. */
  startTaxYear: z.number().int().optional(),
  /** Clients, each with a short key used in the output lines (e.g. "ann"). */
  people: z.array(z.object({
    key: z.string().regex(/^[a-z]+$/),
    dateOfBirth: z.iso.date().nullable().default(null),
    /** Needed for the State Pension of people born between 6 April 1951 and 5 April 1953. */
    sex: z.enum(SEXES).nullable().default(null),
    /** Kept late so no one dies inside a fixture's year. */
    ageAtDeath: z.number().int().default(95),
  })).min(1),
  incomes: z.array(z.object({
    person: z.string(),
    type: z.enum(INCOME_TYPES),
    /** £ per `frequency`, in the first projected year's money. */
    amount: z.number().min(0),
    frequency: z.enum(FREQUENCIES).default('annual'),
    bonus: z.number().min(0).default(0),
    usesTradingAllowance: z.boolean().default(false),
    escalation: z.enum(ESCALATION_TYPES).default('none'),
    escalationRate: z.number().nullable().default(null),
  })),
  /** State Pension records (FAT-63), at most one a person. */
  statePensions: z.array(z.object({
    person: z.string(),
    forecastWeekly: z.number().nullable().default(null),
    basicWeekly: z.number().nullable().default(null),
    additionalWeekly: z.number().nullable().default(null),
    weeklyAsAt: z.iso.date().nullable().default(null),
    qualifyingYears: z.number().int().nullable().default(null),
    qualifyingYearsAsAt: z.iso.date().nullable().default(null),
    continueAccruing: z.boolean().default(false),
    deferralYears: z.number().int().default(0),
  })).default([]),
  /** Defined benefit pensions (FAT-64); `id` names the scheme for scenario choices. */
  dbPensions: z.array(z.object({
    id: z.string(),
    person: z.string(),
    annualPension: z.number(),
    pensionAsAt: z.iso.date(),
    inPayment: z.boolean().default(false),
    normalRetirementAge: z.number().int(),
    startAgeYears: z.number().int().nullable().default(null),
    startAgeMonths: z.number().int().default(0),
    revaluationType: z.enum(DB_INDEXATION_TYPES).default('none'),
    revaluationRate: z.number().nullable().default(null),
    revaluationCap: z.number().nullable().default(null),
    increaseType: z.enum(DB_INDEXATION_TYPES).default('none'),
    increaseRate: z.number().nullable().default(null),
    increaseCap: z.number().nullable().default(null),
    earlyRetirementFactor: z.number().default(0),
    lateRetirementFactor: z.number().default(0),
    commutationFactor: z.number().nullable().default(null),
    taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES).default('none'),
    taxFreeCashAmount: z.number().nullable().default(null),
  })).default([]),
  /** Annuities being paid (FAT-65). */
  annuities: z.array(z.object({
    id: z.string(),
    person: z.string(),
    annualAmount: z.number(),
    amountAsAt: z.iso.date(),
    increaseType: z.enum(DB_INDEXATION_TYPES).default('none'),
    increaseRate: z.number().nullable().default(null),
    increaseCap: z.number().nullable().default(null),
    endDate: z.iso.date().nullable().default(null),
  })).default([]),
  /** The scenario's pension choices (FAT-159); with any, the scenario isn't the base. */
  scenarioChoices: z.array(z.discriminatedUnion('type', [
    z.object({ type: z.literal('defer_state_pension'), person: z.string(), deferralYears: z.number().int() }),
    z.object({
      type: z.literal('take_db_pension'), dbPension: z.string(), startAgeYears: z.number().int().nullable(), startAgeMonths: z.number().int().default(0),
      taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES).default('none'), taxFreeCashAmount: z.number().nullable().default(null),
    }),
  ])).default([]),
});

export const CALCULATORS: Record<string, GoldenCalculator> = {
  /**
   * The whole projection engine (FAT-62): runs project() on a case built from
   * the input with the shipped settings, and reports the fixture's tax year,
   * per person ("<key>.<line>") and for the household.
   */
  'projection.year': (input, taxYear) => {
    const v = ProjectionYearInput.parse(input);
    const start = v.startTaxYear ?? taxYear;
    const people = v.people.map((p) => ({
      id: p.key, firstName: p.key, lastName: 'Golden', dateOfBirth: p.dateOfBirth, sex: p.sex, taxResidency: 'ruk' as const,
      isClient: true, dateOfDeath: null, archivedAt: null,
    }));
    const incomes = v.incomes.map((i, n) => {
      if (!people.some((p) => p.id === i.person)) throw new Error(`Income ${n + 1} belongs to unknown person "${i.person}"`);
      return {
        id: `income-${n + 1}`, personId: i.person, incomeType: i.type, description: null, amount: i.amount, frequency: i.frequency,
        startTaxYear: null, endTaxYear: null, escalationType: i.escalation, escalationRate: i.escalationRate,
        employment: i.type === 'employment' ? { bonusAmount: i.bonus } : null,
        selfEmployment: i.type === 'self_employment' ? { usesTradingAllowance: i.usesTradingAllowance } : null,
      };
    });
    const known = (what: string, person: string) => {
      if (!people.some((p) => p.id === person)) throw new Error(`${what} belongs to unknown person "${person}"`);
      return person;
    };
    const statePensions = v.statePensions.map(({ person, ...sp }) => ({ ...sp, id: `sp-${person}`, personId: known('A State Pension', person) }));
    const dbPensions = v.dbPensions.map(({ person, ...d }) => ({ ...d, schemeName: d.id, personId: known(`Scheme ${d.id}`, person) }));
    const annuities = v.annuities.map(({ person, ...a }) => ({ ...a, provider: a.id, personId: known(`Annuity ${a.id}`, person) }));
    const events: ScenarioChoice[] = v.scenarioChoices.map((c, n) => {
      if (c.type === 'defer_state_pension') {
        if (!statePensions.some((sp) => sp.personId === c.person)) throw new Error(`Choice ${n + 1}: "${c.person}" has no State Pension`);
        return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: `sp-${c.person}`, dbPensionId: null, params: { deferralYears: c.deferralYears } };
      }
      if (!dbPensions.some((d) => d.id === c.dbPension)) throw new Error(`Choice ${n + 1}: no scheme "${c.dbPension}"`);
      const { type, dbPension, ...params } = c;
      return { id: `choice-${n + 1}`, eventType: type, statePensionId: null, dbPensionId: dbPension, params };
    });
    const projection = project(
      {
        caseRecord: { id: 'case', startTaxYear: start, valuationDate: `${start}-06-01` }, people, profiles: v.people.map((p) => ({ personId: p.key, ageAtDeath: p.ageAtDeath })), incomes,
        statePensions, dbPensions, annuities,
      },
      { id: 'scenario', caseId: 'case', isBase: events.length === 0, events },
      { overrides: [] },
    );
    const unread = projection.warnings.filter((w) => /scenario pension choice couldn’t be read/.test(w));
    if (unread.length) throw new Error(unread.join(' '));
    const y = projection.years.find((x) => x.year === taxYear);
    if (!y) throw new Error(`${taxYear} isn’t in the projection`);

    /** A person's income of one kind in the year (audit line ids `<year>:income:<kind>:<id>`). */
    const income = (person: string, kind: string) =>
      y.lines.filter((l) => l.personId === person && l.id.startsWith(`${taxYear}:income:${kind}:`)).reduce((t, l) => t + l.amount, 0);
    const out: Record<string, number> = {};
    for (const p of y.people) {
      const k = p.personId;
      const it = p.taxDetail?.incomeTax;
      const ni = p.taxDetail?.nationalInsurance;
      const band = (name: string) => it?.bands.find((b) => b.band === name)?.tax ?? 0;
      Object.assign(out, {
        [`${k}.grossIncome`]: p.grossIncome,
        [`${k}.tradingAllowance`]: y.lines.find((l) => l.personId === k && l.label === 'Trading allowance')?.amount ?? 0,
        [`${k}.personalAllowance`]: it?.personalAllowance ?? 0,
        [`${k}.taxableIncome`]: it?.taxableIncome ?? 0,
        [`${k}.basicRateTax`]: band('basic'),
        [`${k}.higherRateTax`]: band('higher'),
        [`${k}.additionalRateTax`]: band('additional'),
        [`${k}.incomeTax`]: it?.tax ?? 0,
        [`${k}.class1`]: ni?.class1.total ?? 0,
        [`${k}.class1AnnualMaximumReduction`]: ni?.class1.annualMaximumReduction ?? 0,
        [`${k}.class4`]: ni?.class4.total ?? 0,
        [`${k}.class4AnnualMaximumReduction`]: ni?.class4.annualMaximumReduction ?? 0,
        [`${k}.nationalInsurance`]: ni?.total ?? 0,
        [`${k}.totalTax`]: p.tax,
        [`${k}.netIncome`]: p.netIncome,
        [`${k}.statePension`]: income(k, 'state-pension'),
        [`${k}.dbPension`]: income(k, 'db-pension'),
        [`${k}.taxFreeCash`]: income(k, 'db-tax-free-cash'),
        [`${k}.annuity`]: income(k, 'annuity'),
        [`${k}.cashReserve`]: y.assets.find((a) => a.assetId === cashReserveId(k))?.closing ?? 0,
      });
    }
    out['household.externalIncome'] = y.household.externalIncome;
    out['household.tax'] = y.household.tax;
    out['household.netIncome'] = y.people.reduce((t, p) => t + p.netIncome, 0);
    out['household.cashReserves'] = y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.closing, 0);
    return out;
  },

  /** Cash flow income tax (FAT-57), with the year's shipped settings from the multi-year tables. */
  'incomeTax.cashflow': (input, taxYear) => {
    const v = CashFlowIncomeTaxInput.parse(input);
    const r = incomeTax(v, incomeTaxSettings(resolveYearConfig(taxYear, { overrides: [] })));
    const band = (name: string) => r.bands.find((b) => b.band === name)!;
    return {
      personalAllowance: r.personalAllowance,
      taxableIncome: r.taxableIncome,
      basicRateAmount: band('basic').amount,
      basicRateTax: band('basic').tax,
      higherRateAmount: band('higher').amount,
      higherRateTax: band('higher').tax,
      additionalRateAmount: band('additional').amount,
      additionalRateTax: band('additional').tax,
      totalTax: r.tax,
    };
  },

  /** Existing income tax engine (packages/core/src/taxEngine.ts). */
  'incomeTax.computeTax': (input, taxYear) => {
    const { nonDividendIncome, dividendIncome } = ComputeTaxInput.parse(input);
    const r = computeTax(configFor(taxYear), nonDividendIncome, dividendIncome);
    const band = (label: string) => r.nonDivBands.find((b) => b.label === label)!;
    return {
      personalAllowance: r.taperedPA,
      basicRateAmount: band('Basic rate').amount,
      basicRateTax: band('Basic rate').tax,
      higherRateAmount: band('Higher rate').amount,
      higherRateTax: band('Higher rate').tax,
      additionalRateAmount: band('Additional rate').amount,
      additionalRateTax: band('Additional rate').tax,
      dividendTax: r.divTax,
      totalTax: r.nonDivTax + r.divTax,
    };
  },
};
