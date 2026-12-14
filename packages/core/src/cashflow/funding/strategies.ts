// Shortfall funding strategies (FAT-113), as signed off by the adviser on 14 December 2026
// (docs/cashflow/shortfall-rules.md §2). A strategy is a list of steps; each step names a type of plan and how much
// that step can take. The engine works through the steps in order, and within a step through the plans of that type
// in the tie-break order (§3), until the shortfall is paid.

/** The strategies, in the order of the funding.strategy setting's choices (its value is the index). */
export const FUNDING_STRATEGIES = ['tax_efficient', 'isa_first', 'pension_first', 'preserve_pension', 'natural_yield', 'equalised', 'custom'] as const;
export type FundingStrategy = (typeof FUNDING_STRATEGIES)[number];

export const FUNDING_STRATEGY_LABELS: Record<FundingStrategy, string> = {
  tax_efficient: 'Standard order',
  isa_first: 'ISA First',
  pension_first: 'Pension First',
  preserve_pension: 'Preserve Pension',
  natural_yield: 'Natural Yield',
  equalised: 'Equalised',
  custom: 'Custom',
};

/**
 * The types of plan a step can draw from:
 *   cash     each client's cash reserve above its floor, cash accounts above "Keep at least" and Premium Bonds
 *   pension  defined contribution pots: crystallised money first, then uncrystallised as an UFPLS (§6)
 *   gia      general investment accounts, and VCT, EIS and SEIS holdings once held back no longer (§7)
 *   isa      stocks and shares ISAs, cash ISAs, and Lifetime ISAs from the charge-free age
 *   bond     onshore and offshore investment bonds
 */
export const FUNDING_PLAN_KINDS = ['cash', 'pension', 'gia', 'isa', 'bond'] as const;
export type FundingPlanKind = (typeof FUNDING_PLAN_KINDS)[number];

/**
 * How much a step can take from a plan (§4), worked out for the plan's owner from the rest of their year:
 *   all                everything above the plan's floor
 *   personalAllowance  taxable pension income up to the personal allowance left (after the taper)
 *   basicRate          taxable pension income up to the top of the basic rate band
 *   cgtExempt          a sale whose gain uses up the annual exempt amount left
 *   bondAllowance      a withdrawal within the 5% allowance still unused
 *   naturalIncome      this year's yield, paid out instead of reinvested
 */
export const FUNDING_LIMITS = ['all', 'personalAllowance', 'basicRate', 'cgtExempt', 'bondAllowance', 'naturalIncome'] as const;
export type FundingLimit = (typeof FUNDING_LIMITS)[number];

export const FUNDING_LIMIT_LABELS: Record<FundingLimit, string> = {
  all: 'All of it',
  personalAllowance: 'Up to the personal allowance left',
  basicRate: 'Within the basic rate band',
  cgtExempt: 'Up to the CGT exempt amount',
  bondAllowance: 'Up to the 5% allowance',
  naturalIncome: 'Natural income only',
};

/** The limits each type of plan can have. */
export const LIMITS_FOR_KIND: Record<FundingPlanKind, readonly FundingLimit[]> = {
  cash: ['all'],
  pension: ['all', 'personalAllowance', 'basicRate'],
  gia: ['all', 'cgtExempt', 'naturalIncome'],
  isa: ['all', 'naturalIncome'],
  bond: ['all', 'bondAllowance'],
};

export interface FundingStep {
  kind: FundingPlanKind;
  limit: FundingLimit;
}

const step = (kind: FundingPlanKind, limit: FundingLimit = 'all'): FundingStep => ({ kind, limit });

/** The Standard order (§2), the default: each year's allowances first, then tax-free money, then taxed money. */
const TAX_EFFICIENT: readonly FundingStep[] = [
  step('cash'),
  step('pension', 'personalAllowance'),
  step('gia', 'cgtExempt'),
  step('isa'),
  step('gia'),
  step('pension', 'basicRate'),
  step('bond', 'bondAllowance'),
  step('bond'),
  step('pension'),
];

const STEPS: Record<Exclude<FundingStrategy, 'custom'>, readonly FundingStep[]> = {
  tax_efficient: TAX_EFFICIENT,
  isa_first: [step('cash'), step('isa'), step('gia'), step('bond', 'bondAllowance'), step('bond'), step('pension')],
  pension_first: [step('cash'), step('pension'), step('gia'), step('bond', 'bondAllowance'), step('bond'), step('isa')],
  preserve_pension: [
    step('cash'), step('gia', 'cgtExempt'), step('isa'), step('gia'), step('bond', 'bondAllowance'), step('bond'),
    step('pension', 'personalAllowance'), step('pension', 'basicRate'), step('pension'),
  ],
  // cash, then this year's yield instead of reinvesting it, then the Standard order from its step 2
  natural_yield: [step('cash'), step('gia', 'naturalIncome'), step('isa', 'naturalIncome'), ...TAX_EFFICIENT.slice(1)],
  // the Standard order; its pension steps are shared between a couple (see equalisesPensions)
  equalised: TAX_EFFICIENT,
};

/** A strategy's steps. Custom has none of its own: its list is the scenario's, plan by plan. */
export function strategySteps(strategy: Exclude<FundingStrategy, 'custom'>): readonly FundingStep[] {
  return STEPS[strategy];
}

/** Whether a strategy shares its pension steps between a couple so their taxable incomes are as even as possible. */
export const equalisesPensions = (strategy: FundingStrategy) => strategy === 'equalised';

/** The strategy a funding.strategy setting's value names. */
export function strategyFromSetting(value: number): FundingStrategy {
  const s = FUNDING_STRATEGIES[value];
  if (!Number.isInteger(value) || !s) throw new Error(`The shortfall funding strategy setting is ${value}, which isn’t a strategy`);
  return s;
}

/** The funding.strategy setting's value for a strategy. */
export const strategySettingValue = (strategy: FundingStrategy) => FUNDING_STRATEGIES.indexOf(strategy);
