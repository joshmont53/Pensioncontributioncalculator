// Words for the shortfall funding screens (FAT-113): Settings › Shortfall funding and each scenario's Draw order
// page. Strategies and their steps come from the engine (docs/cashflow/shortfall-rules.md §2); every figure in
// the words comes from the settings for the year shown.

import {
  FUNDING_STRATEGIES, FUNDING_STRATEGY_LABELS, strategySteps,
  type ConfigKey, type ConfigValue, type FundingKey, type FundingLimit, type FundingPlanKind, type FundingStrategy, type YearConfig,
} from '@calc/core/cashflow';

export const drawOrderPath = (caseId: string, scenarioId: string) => `/cash-flow/cases/${caseId}/scenarios/${scenarioId}/draw-order`;

/** One line under each strategy's name (the Settings board). */
export const STRATEGY_SHORT: Record<FundingStrategy, string> = {
  tax_efficient: 'The least tax each year, step by step.',
  isa_first: 'ISAs before anything taxed.',
  pension_first: 'Pensions as soon as they can be drawn.',
  preserve_pension: 'Pensions last, as long as possible.',
  natural_yield: 'Live on the income, keep the capital.',
  equalised: 'Even out the couple’s taxable income.',
  custom: 'Your own order, plan by plan, on each scenario’s Draw order page.',
};

/** The strategies in the setting's order, with their names. */
export const STRATEGY_CHOICES = FUNDING_STRATEGIES.map((id) => ({ id, label: FUNDING_STRATEGY_LABELS[id] }));

const KIND_NAMES: Record<FundingPlanKind, string> = {
  cash: 'Cash', pension: 'Pensions', gia: 'General accounts', isa: 'ISAs', bond: 'Bonds',
};

const num = (v: ConfigValue | undefined) => (typeof v === 'number' ? v : 0);
const pounds = (n: number) => `£${Math.round(n).toLocaleString('en-GB')}`;
const percent = (r: number) => `${Number((r * 100).toFixed(2))}%`;

/** A setting's value in a year. */
export const valueOf = (year: YearConfig, key: ConfigKey) => year.values[key];

/** What a step takes, in words: "up to the £3,000 CGT exempt amount: no CGT". */
function howText(kind: FundingPlanKind, limit: FundingLimit, earlier: boolean, year: YearConfig): string {
  switch (limit) {
    case 'personalAllowance': return 'up to each person’s personal allowance left: no income tax';
    case 'basicRate': return 'within each person’s basic rate band';
    case 'cgtExempt': return `up to the ${pounds(num(valueOf(year, 'cgt.annualExemptAmount')))} CGT exempt amount: no CGT`;
    case 'bondAllowance': return `up to the ${percent(num(valueOf(year, 'bonds.allowanceRate')))} allowance: tax-deferred`;
    case 'naturalIncome': return 'natural income only: this year’s yield, paid out instead of reinvested, leaving the capital';
    case 'all':
      switch (kind) {
        case 'cash': return 'above what each account and reserve keeps';
        case 'isa': return 'tax-free';
        case 'gia': return earlier ? 'the rest: the gain part pays CGT' : 'all of them: the gain part pays CGT';
        case 'bond': return earlier ? 'the rest: gains taxed as income, with top-slicing relief' : 'all of them: gains taxed as income, with top-slicing relief';
        case 'pension': return earlier ? 'the rest, at higher rates' : 'all, from minimum pension age';
      }
  }
}

export interface StepText { what: string; how: string }

/** A strategy's order by type of plan, in words. */
export function strategyStepText(strategy: FundingStrategy, year: YearConfig): StepText[] {
  if (strategy === 'custom') {
    return [{ what: 'Your order', how: 'plan by plan, set on each scenario’s Draw order page. Each starts from every plan the clients can draw on, in the Standard order.' }];
  }
  const steps = strategySteps(strategy);
  return steps.map((s, i) => {
    const earlier = steps.slice(0, i).some((p) => p.kind === s.kind);
    let how = howText(s.kind, s.limit, earlier, year);
    if (strategy === 'equalised' && s.kind === 'pension') how += ', shared so the couple’s taxable incomes are as even as possible';
    return { what: KIND_NAMES[s.kind], how };
  });
}

/** "Up to the £3,000 CGT exempt amount" for a line of the order (the Draw order page). */
export function limitLabel(limit: FundingLimit, year: YearConfig): string {
  switch (limit) {
    case 'all': return 'All of it';
    case 'personalAllowance': return 'Up to the personal allowance left';
    case 'basicRate': return 'Within the basic rate band';
    case 'cgtExempt': return `Up to the ${pounds(num(valueOf(year, 'cgt.annualExemptAmount')))} CGT exempt amount`;
    case 'bondAllowance': return `Up to the ${percent(num(valueOf(year, 'bonds.allowanceRate')))} allowance`;
    case 'naturalIncome': return 'Its natural income only';
  }
}

export interface HoldText { key: FundingKey | null; title: string; why: string }

/** The held-back rules (§7): the four that can be switched off, then the two that always apply. */
export function holdBackText(year: YearConfig): HoldText[] {
  const vct = num(valueOf(year, 'ventureCapital.vctHoldingYears'));
  const eis = num(valueOf(year, 'ventureCapital.eisHoldingYears'));
  const seis = num(valueOf(year, 'ventureCapital.seisHoldingYears'));
  const others = eis === seis ? `${eis} for EIS and SEIS` : `${eis} for EIS, ${seis} for SEIS`;
  const lisaAge = num(valueOf(year, 'isa.lifetimeChargeFreeAge'));
  const charge = num(valueOf(year, 'isa.lifetimeWithdrawalCharge'));
  return [
    {
      key: 'funding.holdBackVentureCapital', title: 'VCT, EIS and SEIS inside their holding period',
      why: `Selling early pays back the income tax relief (${vct} years for a VCT, ${others}). Afterwards they follow the general accounts.`,
    },
    { key: 'funding.holdBackLisa', title: `Lifetime ISAs before ${lisaAge}`, why: `A withdrawal before ${lisaAge} pays the ${percent(charge)} withdrawal charge.` },
    { key: 'funding.holdBackFixedTerm', title: 'Fixed-term deposits until they end', why: 'Uses each account’s end date, on the account in Assets.' },
    { key: 'funding.holdBackBondSurrender', title: 'A bond with a surrender planned', why: 'Kept for the planned surrender; drawn on after it, if anything is left.' },
    { key: null, title: 'Property, business, cars, art and other assets', why: 'Never drawn: only a sale planned in the scenario.' },
    { key: null, title: 'Pensions before minimum pension age', why: 'The law doesn’t allow it.' },
  ];
}

/**
 * "57 from 6 April 2028": the normal minimum pension age in the year shown, and any later change in the years
 * resolved.
 */
export function minimumPensionAgeText(years: readonly YearConfig[]): string {
  const key: ConfigKey = 'pensions.normalMinimumPensionAge';
  const first = years[0];
  const now = num(valueOf(first, key));
  const change = years.find((y) => num(valueOf(y, key)) !== now);
  return change ? `${now}, then ${num(valueOf(change, key))} from 6 April ${change.year}` : String(now);
}
