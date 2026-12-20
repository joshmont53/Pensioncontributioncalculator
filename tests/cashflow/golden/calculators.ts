// Calculators that golden fixtures can name. Each adapts real engine code to
// "input object in, named £ lines out". Phase 2+ adds the cash flow engine's
// modules here (income tax, NI, savings, ... and full projections).

import { z } from 'zod';
import { computeTax, DEFAULT_CONFIG } from '@calc/core';
import {
  bondAssetId, bondGainsTax, BOND_WRAPPERS, INVESTMENT_WRAPPERS, isOneOwnerWrapper, isVentureWrapper, mainRatesAsPropertyRates, stackedIncomeTax, CASH_ACCOUNT_TYPES, cashAccountAssetId, investmentAssetId, propertyAssetId, CONTRIBUTION_BASES, CONTRIBUTION_FREQUENCIES, CONTRIBUTION_METHODS, cashReserveId, DB_INDEXATION_TYPES, DC_PENSION_TYPES, DC_WITHDRAWAL_TYPES, dcPensionAssetId, ESCALATION_TYPES, PROPERTY_USES, FREQUENCIES, INCOME_TYPES, incomeTax, incomeTaxSettings, OTHER_ASSET_KINDS, otherAssetId, project, resolveYearConfig, SEXES, STUDENT_LOAN_PLANS,
  REPAYMENT_TYPES, TAX_FREE_CASH_CHOICES, TAX_RESIDENCIES, taxYearLabel, type Outgoing, type ScenarioChoice,
  FUNDING_LIMITS, FUNDING_STRATEGIES, strategySettingValue, type ScenarioFunding,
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

const Rate = z.number().min(0).max(1);
const BondGainsTaxInput = z.object({
  settings: z.object({
    incomeTax: z.object({ personalAllowance: z.number(), personalAllowanceIncomeLimit: z.number(), basicRateLimit: z.number(), additionalRateThreshold: z.number(), basicRate: Rate, higherRate: Rate, additionalRate: Rate }),
    savings: z.object({ startingRateLimit: z.number(), startingRate: Rate, basicRate: Rate, higherRate: Rate, additionalRate: Rate, allowanceBasic: z.number(), allowanceHigher: z.number(), allowanceAdditional: z.number() }),
    dividends: z.object({ allowance: z.number(), ordinaryRate: Rate, upperRate: Rate, additionalRate: Rate }),
  }),
  nonSavingsIncome: z.number().min(0).default(0),
  savingsIncome: z.number().min(0).default(0),
  dividendIncome: z.number().min(0).default(0),
  gains: z.array(z.object({ gain: z.number().min(0), years: z.number().int().min(1), onshore: z.boolean().default(true) })).min(1),
  deficiency: z.number().min(0).default(0),
});

const ProjectionYearInput = z.object({
  /** First projected tax year; defaults to the fixture's tax year. */
  startTaxYear: z.number().int().optional(),
  /** Settings changed for every year of the case, by key: e.g. { "economic.cashReturn": 0 } so the cash reserves earn nothing (FAT-109). */
  settings: z.record(z.string(), z.number()).default({}),
  /** Clients, each with a short key used in the output lines (e.g. "ann"). */
  people: z.array(z.object({
    key: z.string().regex(/^[a-z]+$/),
    dateOfBirth: z.iso.date().nullable().default(null),
    /** Needed for the State Pension of people born between 6 April 1951 and 5 April 1953. */
    sex: z.enum(SEXES).nullable().default(null),
    /** Kept late so no one dies inside a fixture's year. */
    ageAtDeath: z.number().int().default(95),
    /** Pension allowances before the projection (FAT-69, FAT-70, FAT-160). */
    lsaUsed: z.number().min(0).default(0),
    lsdbaUsed: z.number().min(0).default(0),
    mpaaTriggeredOn: z.iso.date().nullable().default(null),
    smallPotsTaken: z.number().int().min(0).default(0),
    /** Section 24 finance costs brought forward from before the projection (FAT-80). */
    section24FinanceCostsBf: z.number().min(0).default(0),
    /** Capital losses brought forward from before the projection (FAT-91). */
    capitalLossesBf: z.number().min(0).default(0),
    /** Unused annual allowance from the 3 years before (FAT-103): 1 is the year before, 3 the earliest; null if not a member. */
    unusedAa1: z.number().min(0).nullable().default(null),
    unusedAa2: z.number().min(0).nullable().default(null),
    unusedAa3: z.number().min(0).nullable().default(null),
  })).min(1),
  incomes: z.array(z.object({
    /** Names an employment for workplace pension contributions (FAT-82). */
    id: z.string().regex(/^[a-z]+$/).nullable().default(null),
    person: z.string(),
    type: z.enum(INCOME_TYPES),
    /** £ per `frequency`, in the first projected year's money. */
    amount: z.number().min(0),
    frequency: z.enum(FREQUENCIES).default('annual'),
    bonus: z.number().min(0).default(0),
    usesTradingAllowance: z.boolean().default(false),
    escalation: z.enum(ESCALATION_TYPES).default('none'),
    escalationRate: z.number().nullable().default(null),
    /** Rental income (FAT-78): the property it comes from (by `id`), its void months, expenses (£ a year) and whether it's rent-a-room. */
    property: z.string().nullable().default(null),
    voidMonths: z.number().min(0).default(0),
    expenses: z.number().min(0).default(0),
    rentARoom: z.boolean().default(false),
    /** Ends at the person's retirement in the scenario (FAT-199): the last tax year paid follows `retirementAges`. */
    endsAtRetirement: z.boolean().default(false),
  })),
  /** Properties (FAT-78); `id` names the property for rental incomes. Owners' shares total 1. */
  properties: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    use: z.enum(PROPERTY_USES),
    value: z.number().min(0),
    /** Defaults to the case's valuation date (1 June of the first year). */
    valueAsAt: z.iso.date().nullable().default(null),
    /** Null: the property growth setting. */
    growthRate: z.number().nullable().default(null),
    jointTenancy: z.boolean().default(false),
    owners: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
    /** For capital gains tax on a sale (FAT-90): the purchase, its costs, improvements and the periods lived in as the main home. */
    purchasePrice: z.number().min(0).nullable().default(null),
    purchaseDate: z.iso.date().nullable().default(null),
    purchaseCosts: z.number().min(0).nullable().default(null),
    capitalImprovements: z.number().min(0).nullable().default(null),
    residencePeriods: z.array(z.object({ fromDate: z.iso.date(), toDate: z.iso.date().nullable().default(null) })).default([]),
  })).default([]),
  /** General investment accounts (FAT-89) and stocks and shares ISAs (FAT-167); `id` names the account for sales. */
  investments: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    wrapper: z.enum(INVESTMENT_WRAPPERS).default('gia'),
    value: z.number().min(0),
    valueAsAt: z.iso.date().nullable().default(null),
    /** Required for a GIA; an ISA's is 0. */
    baseCost: z.number().min(0).nullable().default(null),
    /** Null: the investment return setting. */
    growthRate: z.number().nullable().default(null),
    annualCharge: z.number().nullable().default(null),
    yieldRate: z.number().min(0).default(0),
    incomeTreatment: z.enum(['reinvest', 'distribute']).default('reinvest'),
    owners: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
    /** A plan the scenario creates (FAT-172): it belongs to the golden's scenario. */
    scenarioPlan: z.boolean().default(false),
  })).default([]),
  /** Existing VCT, EIS and SEIS subscriptions (FAT-98), on an investment of that wrapper. */
  subscriptionLots: z.array(z.object({
    investment: z.string(), subscriptionDate: z.iso.date(), amount: z.number().gt(0), reliefRate: z.number().nullable().default(null),
    reliefAmount: z.number().nullable().default(null), claimTaxYear: z.number().int().nullable().default(null),
  })).default([]),
  /** Investment bonds (FAT-93 to FAT-95); `id` names the bond for withdrawals and output lines ("<id>.gain"). */
  bonds: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    wrapper: z.enum(BOND_WRAPPERS).default('onshore_bond'),
    value: z.number().min(0),
    valueAsAt: z.iso.date().nullable().default(null),
    /** Null: the investment return setting. */
    growthRate: z.number().nullable().default(null),
    annualCharge: z.number().nullable().default(null),
    /** At least one, unless it's a bond the scenario creates (FAT-172), which starts with none. */
    premiums: z.array(z.object({ date: z.iso.date(), amount: z.number().gt(0), segments: z.number().int().min(1).default(1) })),
    withdrawalsToDate: z.number().min(0).default(0),
    gainsTaxed: z.number().min(0).default(0),
    /** The provider's figure; null: worked out from the premiums. */
    allowanceAvailable: z.number().min(0).nullable().default(null),
    owners: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
    /** A plan the scenario creates (FAT-172): it belongs to the golden's scenario. */
    scenarioPlan: z.boolean().default(false),
  }).refine((b) => b.scenarioPlan || b.premiums.length > 0, 'a bond needs a premium, unless the scenario creates it')).default([]),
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
  /** Defined contribution pensions (FAT-67); `id` names the pot for withdrawal plans and output lines ("<id>.closing"). */
  dcPensions: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    person: z.string(),
    pensionType: z.enum(DC_PENSION_TYPES).default('personal'),
    fundValue: z.number(),
    /** Defaults to the case's valuation date (1 June of the first year). */
    valueAsAt: z.iso.date().nullable().default(null),
    crystallisedValue: z.number().default(0),
    /** Null: the pension return setting. */
    growthRate: z.number().nullable().default(null),
    annualCharge: z.number().nullable().default(null),
    protectedPensionAge: z.number().int().nullable().default(null),
    tfcRate: z.number().nullable().default(null),
    hasGuaranteedAnnuityRate: z.boolean().default(false),
    /** A plan the scenario creates (FAT-172): it belongs to the golden's scenario. */
    scenarioPlan: z.boolean().default(false),
  })).default([]),
  /** Cash accounts (FAT-73); `id` names the account in output lines ("<id>.interest"). Owners' shares total 1; a cash ISA has one owner. */
  cashAccounts: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    owners: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
    accountType: z.enum(CASH_ACCOUNT_TYPES).default('easy_access'),
    balance: z.number().min(0),
    /** Defaults to the case's valuation date (1 June of the first year). */
    valueAsAt: z.iso.date().nullable().default(null),
    /** Null: the cash interest setting. */
    interestRate: z.number().nullable().default(null),
    isCashIsa: z.boolean().default(false),
    /** "Keep at least this much here" (FAT-113): a shortfall draws only above it. */
    keepAtLeast: z.number().min(0).nullable().default(null),
    /** A fixed term's end (FAT-113): held back from a shortfall until then. */
    endDate: z.iso.date().nullable().default(null),
  })).default([]),
  /**
   * Pension contributions (FAT-82) and Gift Aid donations (FAT-83). `pot` names a DC pension (none for Gift Aid);
   * `employment` names the income a workplace contribution (salary sacrifice, net pay) is paid through. `value` is £ per
   * `frequency`, or a fraction of salary with `basis: "percent"`; a relief at source or Gift Aid amount is what the client pays (`net`).
   */
  contributions: z.array(z.object({
    person: z.string(),
    method: z.enum(CONTRIBUTION_METHODS),
    pot: z.string().nullable().default(null),
    employment: z.string().nullable().default(null),
    charity: z.string().nullable().default(null),
    basis: z.enum(CONTRIBUTION_BASES).nullable().default(null),
    value: z.number().min(0).nullable().default(null),
    net: z.boolean().default(false),
    employerBasis: z.enum(CONTRIBUTION_BASES).nullable().default(null),
    employerValue: z.number().min(0).nullable().default(null),
    frequency: z.enum(CONTRIBUTION_FREQUENCIES).default('annual'),
  })).default([]),
  /** Student loans (FAT-86 to FAT-88): the balance is the balance at the start of the first year. */
  studentLoans: z.array(z.object({
    id: z.string(),
    person: z.string(),
    plan: z.enum(STUDENT_LOAN_PLANS),
    balance: z.number().min(0),
    firstRepaymentTaxYear: z.number().int(),
    firstLoanBeforeCutoff: z.boolean().default(false),
  })).default([]),
  /**
   * Mortgages (FAT-101, FAT-102), on a property (by `id`). The interest on them is a let property's finance costs. The
   * balance is at the start of the first year; interest only (the default) pays balance × rate a year.
   */
  mortgages: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    property: z.string(),
    balance: z.number().gt(0),
    interestRate: z.number().min(0),
    repaymentType: z.enum(REPAYMENT_TYPES).default('interest_only'),
    termEnd: z.iso.date(),
    /** A fixed rate until this date (FAT-101), then the base rate setting plus `reversionMargin`, or `reversionRate`. */
    fixedUntil: z.iso.date().nullable().default(null),
    reversion: z.enum(['base', 'set']).nullable().default(null),
    reversionMargin: z.number().nullable().default(null),
    reversionRate: z.number().nullable().default(null),
    borrowers: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
  })).default([]),
  /**
   * Spending (FAT-100, FAT-112): regular household spending from now on, £ a year in the first year's money, paid from
   * the clients' cash; level unless it rises with CPI.
   */
  outgoings: z.array(z.object({
    amount: z.number().gt(0),
    escalation: z.enum(['none', 'cpi']).default('none'),
    /** Discretionary spending is left unpaid before essential when savings run out (FAT-195). */
    essential: z.boolean().default(true),
  })).default([]),
  /** The shortfall funding strategy (FAT-113): sets the funding.strategy setting for the case. Null: the Standard order. */
  strategy: z.enum(FUNDING_STRATEGIES).nullable().default(null),
  /**
   * The scenario's draw order choices (FAT-113): plans left out, held-back plans put back, a cash account's floor for
   * this scenario, and the Custom order, plan by plan with each line's limit.
   */
  funding: z.object({
    plans: z.array(z.object({
      plan: z.string(), excluded: z.boolean().default(false), putBack: z.boolean().default(false), keepAtLeast: z.number().min(0).nullable().default(null),
    })).default([]),
    custom: z.array(z.object({ plan: z.string(), limit: z.enum(FUNDING_LIMITS) })).nullable().default(null),
  }).nullable().default(null),
  /**
   * A business, car, art or other asset (FAT-107, FAT-112); `id` names it in output lines ("<id>.closing"). Held at its
   * value unless `projectValue`: then it grows at `growthRate` (negative for things that lose value).
   */
  otherAssets: z.array(z.object({
    id: z.string().regex(/^[a-z]+$/),
    kind: z.enum(OTHER_ASSET_KINDS),
    value: z.number().min(0),
    valueAsAt: z.iso.date().nullable().default(null),
    projectValue: z.boolean().default(true),
    growthRate: z.number().nullable().default(null),
    baseCost: z.number().min(0).nullable().default(null),
    isWasting: z.boolean().default(false),
    owners: z.array(z.object({ person: z.string(), share: z.number().gt(0).max(1) })).min(1),
  })).default([]),
  /** The scenario's pension choices (FAT-159, FAT-68, FAT-160); with any, the scenario isn't the base. */
  /** Also run the case with no scenario choices (the base) and report every figure again as `base.<key>` (FAT-176). */
  compareBase: z.boolean().default(false),
  /** Retirement age per person (by key) in the scenario, and in the base (FAT-199); the base's apply where the scenario has none. */
  retirementAges: z.record(z.string(), z.number().int()).default({}),
  baseRetirementAges: z.record(z.string(), z.number().int()).default({}),
  scenarioChoices: z.array(z.discriminatedUnion('type', [
    z.object({ type: z.literal('defer_state_pension'), person: z.string(), deferralYears: z.number().int() }),
    z.object({
      type: z.literal('take_db_pension'), dbPension: z.string(), startAgeYears: z.number().int().nullable(), startAgeMonths: z.number().int().default(0),
      taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES).default('none'), taxFreeCashAmount: z.number().nullable().default(null),
    }),
    // a DC withdrawal plan from an age; params as the plan type's schema (the engine reads them)
    ...DC_WITHDRAWAL_TYPES.map((t) => z.object({ type: z.literal(t), dcPension: z.string(), age: z.number().int(), params: z.record(z.string(), z.unknown()).default({}) })),
    // buying an annuity from a DC pot (FAT-200) at an age or in a tax year; params as DcAnnuityParamsSchema, over the defaults below
    z.object({ type: z.literal('dc_annuity'), pot: z.string(), age: z.number().int().nullable().default(null), year: z.number().int().nullable().default(null), params: z.record(z.string(), z.unknown()).default({}) }),
    // a sale from an investment (FAT-89) from a tax year; params as InvestmentSaleParamsSchema
    z.object({ type: z.literal('investment_sale'), investment: z.string(), year: z.number().int(), params: z.record(z.string(), z.unknown()) }),
    // a new VCT, EIS or SEIS subscription (FAT-98) from a tax year; params as InvestmentSubscriptionParamsSchema
    z.object({ type: z.literal('investment_subscription'), investment: z.string(), year: z.number().int(), params: z.record(z.string(), z.unknown()) }),
    // a bond withdrawal plan (FAT-93, FAT-94) from a tax year; params as BondWithdrawalParamsSchema
    z.object({ type: z.literal('bond_withdrawal'), bond: z.string(), year: z.number().int(), params: z.record(z.string(), z.unknown()) }),
    // a transfer between DC pensions (FAT-173) in a tax year; params as TransferParamsSchema
    z.object({ type: z.literal('transfer'), from: z.string(), to: z.string(), year: z.number().int(), params: z.record(z.string(), z.unknown()) }),
    // a payment into an ISA, general or cash account (FAT-103) from a tax year; params as AccountPaymentParamsSchema
    z.object({ type: z.literal('account_payment'), account: z.string(), year: z.number().int(), params: z.record(z.string(), z.unknown()) }),
    // a property's sale (FAT-90) in a tax year
    z.object({ type: z.literal('property_sale'), property: z.string(), year: z.number().int(), price: z.number().nullable().default(null), saleCostsRate: z.number().nullable().default(null) }),
  ])).default([]),
});

export const CALCULATORS: Record<string, GoldenCalculator> = {
  /**
   * The whole projection engine (FAT-62): runs project() on a case built from
   * the input with the shipped settings, and reports the fixture's tax year,
   * per person ("<key>.<line>") and for the household.
   */
  'projection.year': (input, taxYear) => projectionYear(input, taxYear, false),

  /**
   * Income tax on bond gains with top-slicing relief (FAT-95), with the settings given in the input: HMRC's worked
   * examples (IPTM3850) are for 2022/23, before the projection's first year, so their figures come with the fixture.
   */
  'bondGains.tax': (input) => {
    const v = BondGainsTaxInput.parse(input);
    const { incomeTax: S, savings: SS, dividends: DS } = v.settings;
    const other = (gains: number) => stackedIncomeTax(
      { nonSavingsIncome: v.nonSavingsIncome, savingsIncome: v.savingsIncome, dividendIncome: v.dividendIncome, adjustedNetIncome: v.nonSavingsIncome + v.savingsIncome + v.dividendIncome + gains, incomeAbove: gains },
      S, SS, DS, { allowancesAgainstOtherIncomeFirst: false },
    );
    const total = v.gains.reduce((t, g) => t + g.gain, 0);
    const stacked = other(total);
    const r = bondGainsTax({
      gains: v.gains, deficiency: v.deficiency, actual: { stacked, settings: S, property: mainRatesAsPropertyRates(S), charged: stacked.tax },
      forRelief: (g) => ({ stacked: other(g), settings: S }), savings: SS, dividends: DS,
    });
    return {
      gains: r.gains,
      taxOnGains: r.topSlicing.taxOnGains,
      totalLiability: r.topSlicing.totalLiability,
      annualEquivalent: r.topSlicing.annualEquivalent,
      sliceTax: r.topSlicing.slice.tax,
      relievedLiability: r.topSlicing.relievedLiability,
      topSlicingRelief: r.topSlicing.relief,
      deficiencyRelief: r.deficiency?.relief ?? 0,
      taxTreatedAsPaid: r.taxTreatedAsPaid.amount,
      taxTreatedAsPaidUsed: r.taxTreatedAsPaid.used,
      otherIncomeTax: r.otherIncomeTax,
      totalIncomeTax: r.totalIncomeTax,
    };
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

/**
 * The whole projection engine (FAT-62) for one golden: the scenario, or with `asBase` the same case with no scenario
 * choices and without the plans the scenario creates. With `compareBase`, the scenario's figures also carry the base's,
 * as `base.<key>` (FAT-176).
 */
/** An annuity purchase's params (FAT-200) unless the golden says otherwise: all of the pot, the most tax-free cash, level, the Settings rate, monthly in advance. */
const ANNUITY_DEFAULTS = {
  portion: 'all', portionAmount: null, portionPercent: null, taxFreeCash: 'max', taxFreeCashAmount: null, increase: 'none', increaseRate: null, rate: null,
  provider: null, frequency: 'monthly', timing: 'advance', guaranteeYears: 0, jointLifePersonId: null, jointLifeRate: null, charge: 'none', chargeAmount: null, chargePercent: null,
};

function projectionYear(input: unknown, taxYear: number, asBase: boolean): Record<string, number> {
  const v = ProjectionYearInput.parse(input);

  const start = v.startTaxYear ?? taxYear;
  const people = v.people.map((p) => ({
    id: p.key, firstName: p.key, lastName: 'Golden', dateOfBirth: p.dateOfBirth, sex: p.sex, taxResidency: 'ruk' as const,
    isClient: true, dateOfDeath: null, archivedAt: null,
  }));
  const properties = v.properties.map(({ owners, use, ...pr }) => ({
    ...pr, name: pr.id, propertyUse: use, valueAsAt: pr.valueAsAt ?? `${start}-06-01`,
    owners: owners.map((o) => {
      if (!people.some((p) => p.id === o.person)) throw new Error(`Property ${pr.id} belongs to unknown person "${o.person}"`);
      return { personId: o.person, share: o.share };
    }),
  }));
  const incomes = v.incomes.map((i, n) => {
    if (i.type === 'rental') {
      if (!properties.some((pr) => pr.id === i.property)) throw new Error(`Rental income ${n + 1}: no property "${i.property}"`);
      return {
        id: `income-${n + 1}`, personId: null, incomeType: i.type, description: null, amount: i.amount, frequency: i.frequency,
        startTaxYear: null, endTaxYear: null, escalationType: i.escalation, escalationRate: i.escalationRate, employment: null, selfEmployment: null,
        rental: { propertyAssetId: i.property!, voidMonths: i.voidMonths, annualExpenses: i.expenses, rentARoom: i.rentARoom },
      };
    }
    if (!people.some((p) => p.id === i.person)) throw new Error(`Income ${n + 1} belongs to unknown person "${i.person}"`);
    return {
      id: i.id ?? `income-${n + 1}`, personId: i.person, incomeType: i.type, description: null, amount: i.amount, frequency: i.frequency,
      startTaxYear: null, endTaxYear: null, escalationType: i.escalation, escalationRate: i.escalationRate,
      employment: i.type === 'employment' ? { bonusAmount: i.bonus } : null,
      selfEmployment: i.type === 'self_employment' ? { usesTradingAllowance: i.usesTradingAllowance } : null,
      endAtRetirement: i.endsAtRetirement,
    };
  });
  const known = (what: string, person: string) => {
    if (!people.some((p) => p.id === person)) throw new Error(`${what} belongs to unknown person "${person}"`);
    return person;
  };
  const statePensions = v.statePensions.map(({ person, ...sp }) => ({ ...sp, id: `sp-${person}`, personId: known('A State Pension', person) }));
  const dbPensions = v.dbPensions.map(({ person, ...d }) => ({ ...d, schemeName: d.id, personId: known(`Scheme ${d.id}`, person) }));
  const annuities = v.annuities.map(({ person, ...a }) => ({ ...a, provider: a.id, personId: known(`Annuity ${a.id}`, person) }));
  const dcPensions = v.dcPensions.map(({ person, scenarioPlan, ...d }) => ({ ...d, scenarioId: scenarioPlan ? 'scenario' : null, provider: d.id, valueAsAt: d.valueAsAt ?? `${start}-06-01`, personId: known(`Pot ${d.id}`, person) }));
  const cashAccounts = v.cashAccounts.map(({ owners, ...c }) => ({
    ...c, name: c.id, valueAsAt: c.valueAsAt ?? `${start}-06-01`, owners: owners.map((o) => ({ personId: known(`Account ${c.id}`, o.person), share: o.share })),
  }));
  const contributions = v.contributions.map((c, n) => {
    // a pension pot, or (personal_no_relief, FAT-97) a Lifetime ISA
    if (c.pot !== null && !dcPensions.some((d) => d.id === c.pot) && !v.investments.some((i) => i.id === c.pot && i.wrapper === 'lisa')) throw new Error(`Contribution ${n + 1}: no pot or Lifetime ISA "${c.pot}"`);
    if (c.employment !== null && !incomes.some((i) => i.id === c.employment)) throw new Error(`Contribution ${n + 1}: no income "${c.employment}"`);
    return {
      id: `contribution-${n + 1}`, personId: known(`Contribution ${n + 1}`, c.person), assetId: c.pot, employmentIncomeId: c.employment, method: c.method,
      charityName: c.charity, employeeBasis: c.basis, employeeValue: c.value, employeeAmountIsNet: c.net, employerBasis: c.employerBasis,
      employerValue: c.employerValue, frequency: c.frequency, startTaxYear: null, endTaxYear: null, escalationType: 'none' as const, escalationRate: null,
    };
  });
  const investments = v.investments.map(({ owners, scenarioPlan, ...i }) => {
    if (i.wrapper === 'gia' && i.baseCost === null) throw new Error(`Investment ${i.id}: a GIA needs a baseCost`);
    if (isOneOwnerWrapper(i.wrapper) && owners.length !== 1) throw new Error(`Investment ${i.id}: an ISA, VCT, EIS or SEIS holding has one owner`);
    return {
      ...i, name: i.id, baseCost: i.baseCost ?? 0, valueAsAt: i.valueAsAt ?? `${start}-06-01`, scenarioId: scenarioPlan ? 'scenario' : null,
      owners: owners.map((o) => ({ personId: known(`Investment ${i.id}`, o.person), share: o.share })),
    };
  });
  const bonds = v.bonds.map(({ owners, scenarioPlan, ...b }) => ({
    ...b, name: b.id, valueAsAt: b.valueAsAt ?? `${start}-06-01`, scenarioId: scenarioPlan ? 'scenario' : null,
    owners: owners.map((o) => ({ personId: known(`Bond ${b.id}`, o.person), share: o.share })),
  }));
  const liabilities = v.mortgages.map((m) => {
    if (!properties.some((pr) => pr.id === m.property)) throw new Error(`Mortgage ${m.id}: no property "${m.property}"`);
    return {
      id: m.id, category: 'mortgage' as const, name: m.id, balance: m.balance, balanceAsAt: `${start}-04-06`, interestRate: m.interestRate,
      securedOnAssetId: m.property, repaymentType: m.repaymentType, interestOnlyPart: null, termEnd: m.termEnd, fixedUntil: m.fixedUntil, reversion: m.reversion,
      reversionMargin: m.reversionMargin, reversionRate: m.reversionRate, monthlyPayment: null, overpayYearly: null, ercRate: null, offsetAssetId: null, clearedMonthly: false,
      owners: m.borrowers.map((o) => ({ personId: known(`Mortgage ${m.id}`, o.person), share: o.share })),
    };
  });
  const outgoings: Outgoing[] = v.outgoings.map((o, n) => ({
    id: `outgoing-${n + 1}`, ownerId: 'golden', caseId: 'case', clientId: 'case', kind: 'regular', description: `Spending ${n + 1}`, category: 'living_costs',
    isEssential: o.essential, personId: null, amount: o.amount, frequency: 'annual', everyYears: null, startKind: 'now', startTaxYear: null, startAge: null,
    startAgePersonId: null, endKind: 'never', endTaxYear: null, endAge: null, endAgePersonId: null, escalationType: o.escalation, escalationRate: null,
    survivorShare: null, gift: null, steps: [], createdAt: `${start}-04-06T00:00:00Z`, updatedAt: `${start}-04-06T00:00:00Z`,
  }));
  const otherAssets = v.otherAssets.map(({ owners, ...o }) => ({
    ...o, name: o.id, valueAsAt: o.valueAsAt ?? `${start}-06-01`, businessRelief: false,
    owners: owners.map((x) => ({ personId: known(`Asset ${o.id}`, x.person), share: x.share })),
  }));
  const studentLoans = v.studentLoans.map(({ person, ...l }) => ({ ...l, personId: known(`Student loan ${l.id}`, person), balanceAsAt: `${start}-04-05` }));
  const subscriptionLots = v.subscriptionLots.map((l, n) => {
    if (!investments.some((i) => i.id === l.investment && isVentureWrapper(i.wrapper))) throw new Error(`Subscription ${n + 1}: no VCT, EIS or SEIS holding "${l.investment}"`);
    const { investment, ...rest } = l;
    return { id: `lot-${n + 1}`, assetId: investment, ...rest };
  });
  const events: ScenarioChoice[] = v.scenarioChoices.map((c, n) => {
    if (c.type === 'investment_sale' || c.type === 'investment_subscription') {
      if (!investments.some((i) => i.id === c.investment)) throw new Error(`Choice ${n + 1}: no investment "${c.investment}"`);
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, investmentId: c.investment, triggerKind: 'tax_year', triggerValue: c.year, sortOrder: n, params: c.params };
    }
    if (c.type === 'bond_withdrawal') {
      if (!bonds.some((b) => b.id === c.bond)) throw new Error(`Choice ${n + 1}: no bond "${c.bond}"`);
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, bondId: c.bond, triggerKind: 'tax_year', triggerValue: c.year, sortOrder: n, params: c.params };
    }
    if (c.type === 'transfer') {
      // a DC pension (FAT-173), an investment or a cash account (FAT-174), or a bond (FAT-175)
      for (const plan of [c.from, c.to]) {
        if (![...dcPensions, ...investments, ...cashAccounts, ...bonds].some((d) => d.id === plan)) throw new Error(`Choice ${n + 1}: no plan "${plan}"`);
      }
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, assetId: c.from, targetAssetId: c.to, triggerKind: 'tax_year', triggerValue: c.year, sortOrder: n, params: c.params };
    }
    if (c.type === 'account_payment') {
      if (![...investments, ...cashAccounts].some((a) => a.id === c.account)) throw new Error(`Choice ${n + 1}: no account "${c.account}"`);
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, targetAssetId: c.account, personId: null, triggerKind: 'tax_year', triggerValue: c.year, sortOrder: n, params: c.params };
    }
    if (c.type === 'property_sale') {
      if (!properties.some((pr) => pr.id === c.property)) throw new Error(`Choice ${n + 1}: no property "${c.property}"`);
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, propertyId: c.property, triggerKind: 'tax_year', triggerValue: c.year, sortOrder: n, params: { price: c.price, saleCostsRate: c.saleCostsRate } };
    }
    if (c.type === 'dc_annuity') {
      if (!dcPensions.some((d) => d.id === c.pot)) throw new Error(`Choice ${n + 1}: no pot "${c.pot}"`);
      if ((c.age == null) === (c.year == null)) throw new Error(`Choice ${n + 1}: give an age or a year`);
      return {
        id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, dcPensionId: c.pot,
        triggerKind: c.age != null ? 'age' : 'tax_year', triggerValue: (c.age ?? c.year)!, sortOrder: n, params: { ...ANNUITY_DEFAULTS, ...c.params },
      };
    }
    if ('dcPension' in c) {
      if (!dcPensions.some((d) => d.id === c.dcPension)) throw new Error(`Choice ${n + 1}: no pot "${c.dcPension}"`);
      return {
        id: `choice-${n + 1}`, eventType: c.type, statePensionId: null, dbPensionId: null, dcPensionId: c.dcPension,
        triggerKind: 'age', triggerValue: c.age, sortOrder: n, params: c.params,
      };
    }
    if (c.type === 'defer_state_pension') {
      if (!statePensions.some((sp) => sp.personId === c.person)) throw new Error(`Choice ${n + 1}: "${c.person}" has no State Pension`);
      return { id: `choice-${n + 1}`, eventType: c.type, statePensionId: `sp-${c.person}`, dbPensionId: null, params: { deferralYears: c.deferralYears } };
    }
    if (!dbPensions.some((d) => d.id === c.dbPension)) throw new Error(`Choice ${n + 1}: no scheme "${c.dbPension}"`);
    const { type, dbPension, ...params } = c;
    return { id: `choice-${n + 1}`, eventType: type, statePensionId: null, dbPensionId: dbPension, params };
  });
  const planIds = [...dcPensions, ...cashAccounts, ...investments, ...bonds].map((x) => x.id);
  const plan = (what: string, id: string) => {
    if (!planIds.includes(id)) throw new Error(`${what}: no plan "${id}"`);
    return id;
  };
  const funding: ScenarioFunding | undefined = v.funding ? {
    plans: v.funding.plans.map((x) => ({ planId: plan('Funding choice', x.plan), excluded: x.excluded, putBack: x.putBack, keepAtLeast: x.keepAtLeast })),
    ...(v.funding.custom ? { custom: v.funding.custom.map((x) => ({ planId: plan('Custom order', x.plan), limit: x.limit })) } : {}),
  } : undefined;
  const settings: Record<string, number> = { ...(v.strategy ? { 'funding.strategy': strategySettingValue(v.strategy) } : {}), ...v.settings };
  const projection = project(
    {
      caseRecord: { id: 'case', startTaxYear: start, valuationDate: `${start}-06-01` }, people, profiles: v.people.map((p) => ({
        personId: p.key, ageAtDeath: p.ageAtDeath, lsaUsed: p.lsaUsed, lsdbaUsed: p.lsdbaUsed, mpaaTriggeredOn: p.mpaaTriggeredOn, smallPotsTaken: p.smallPotsTaken,
        section24FinanceCostsBf: p.section24FinanceCostsBf, capitalLossesBf: p.capitalLossesBf, unusedAa1: p.unusedAa1, unusedAa2: p.unusedAa2, unusedAa3: p.unusedAa3,
      })), incomes,
      statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, subscriptionLots, bonds, contributions, studentLoans, liabilities,
      outgoings, otherAssets,
    },
    // the base has none of the scenario's choices, and none of the plans it creates (theirs is 'scenario')
    asBase
      ? { id: 'base', caseId: 'case', isBase: true, events: [], retirementAges: v.baseRetirementAges }
      : { id: 'scenario', caseId: 'case', isBase: events.length === 0, events, ...(funding ? { funding } : {}), retirementAges: { ...v.baseRetirementAges, ...v.retirementAges } },
    {
      overrides: Object.entries(settings).map(([key, value]) => ({
        id: `setting-${key}`, scope: 'case' as const, caseId: 'case', scenarioId: null, key, value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
      })),
    },
  );
  const unread = projection.warnings.filter((w) => /couldn’t be read/.test(w));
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
    const cgt = p.taxDetail?.capitalGainsTax;
    const band = (name: string) => it?.bands.find((b) => b.band === name)?.tax ?? 0;
    const st = p.taxDetail?.savingsTax;
    const savingsBand = (name: string) => st?.bands.find((b) => b.band === name)?.tax ?? 0;
    const dt = p.taxDetail?.dividendTax;
    const dividendBand = (name: string) => dt?.bands.find((b) => b.band === name)?.tax ?? 0;
    const pt = p.taxDetail?.propertyTax;
    const propertyBand = (name: string) => pt?.bands.find((b) => b.band === name)?.tax ?? 0;
    const s24 = p.taxDetail?.section24;
    const relief = p.taxDetail?.relief;
    const note = (name: string) => y.lines.find((l) => l.id === `${taxYear}:note:${k}:${name}`)?.amount ?? 0;
    const aa = p.annualAllowance;
    Object.assign(out, {
      [`${k}.grossIncome`]: p.grossIncome,
      [`${k}.tradingAllowance`]: y.lines.find((l) => l.personId === k && l.label === 'Trading allowance')?.amount ?? 0,
      [`${k}.personalAllowance`]: it?.personalAllowance ?? 0,
      [`${k}.taxableIncome`]: it?.taxableIncome ?? 0,
      [`${k}.basicRateTax`]: band('basic'),
      [`${k}.higherRateTax`]: band('higher'),
      [`${k}.additionalRateTax`]: band('additional'),
      /** Income tax on non-savings income only; savings tax is `savingsTax` (FAT-72, FAT-73), dividend tax `dividendTax` (FAT-76). */
      [`${k}.incomeTax`]: it?.tax ?? 0,
      [`${k}.savingsInterest`]: income(k, 'savings-interest'),
      [`${k}.cashIsaInterest`]: income(k, 'cash-isa-interest'),
      /** Personal allowance set against savings (what's left after non-savings income, unless ITA 2007 s25 sets it elsewhere). */
      [`${k}.savingsPersonalAllowance`]: st?.personalAllowanceUsed ?? 0,
      [`${k}.startingRateAvailable`]: st?.startingRate.available ?? 0,
      [`${k}.startingRateAmount`]: st?.startingRate.amount ?? 0,
      [`${k}.personalSavingsAllowance`]: st?.personalSavingsAllowance.allowance ?? 0,
      [`${k}.personalSavingsAllowanceUsed`]: st?.personalSavingsAllowance.amount ?? 0,
      [`${k}.savingsBasicRateTax`]: savingsBand('basic'),
      [`${k}.savingsHigherRateTax`]: savingsBand('higher'),
      [`${k}.savingsAdditionalRateTax`]: savingsBand('additional'),
      [`${k}.savingsTax`]: st?.tax ?? 0,
      // dividends (FAT-76): above savings; the bands are named for the main rates (basic = ordinary, higher = upper)
      [`${k}.dividends`]: dt?.dividendIncome ?? 0,
      /** Personal allowance set against dividends. */
      [`${k}.dividendPersonalAllowance`]: dt?.personalAllowanceUsed ?? 0,
      [`${k}.dividendAllowanceUsed`]: dt?.dividendAllowance.amount ?? 0,
      [`${k}.dividendOrdinaryRateTax`]: dividendBand('basic'),
      [`${k}.dividendUpperRateTax`]: dividendBand('higher'),
      [`${k}.dividendAdditionalRateTax`]: dividendBand('additional'),
      [`${k}.dividendTax`]: dt?.tax ?? 0,
      // property (FAT-78, FAT-79, FAT-80): profit is rent less voids and expenses (not finance costs on a dwelling), the owner's share
      [`${k}.rentalProfit`]: income(k, 'rental'),
      /** Profit the property allowance or rent-a-room relief took away. */
      [`${k}.propertyAllowance`]: note('property-allowance'),
      [`${k}.rentARoomRelief`]: note('rent-a-room'),
      /** Taxable property income, after the reliefs and losses. */
      [`${k}.propertyIncome`]: pt?.propertyIncome ?? 0,
      [`${k}.propertyPersonalAllowance`]: pt?.personalAllowanceUsed ?? 0,
      [`${k}.propertyBasicRateTax`]: propertyBand('basic'),
      [`${k}.propertyHigherRateTax`]: propertyBand('higher'),
      [`${k}.propertyAdditionalRateTax`]: propertyBand('additional'),
      /** Before the Section 24 reduction. */
      [`${k}.propertyTax`]: pt?.tax ?? 0,
      [`${k}.financeCosts`]: s24?.financeCosts ?? 0,
      [`${k}.section24BroughtForward`]: s24?.broughtForward ?? 0,
      [`${k}.section24Relieved`]: s24?.relieved ?? 0,
      /** The reduction given, after capping at the tax due. */
      [`${k}.section24Reduction`]: s24?.applied ?? 0,
      [`${k}.section24CarriedForward`]: s24?.carriedForward ?? 0,
      // contributions (FAT-82 to FAT-84): the relief each gives, already in the tax above
      [`${k}.adjustedNetIncome`]: it?.adjustedNetIncome ?? 0,
      [`${k}.basicRateBandExtension`]: p.taxDetail?.bandExtension?.total ?? 0,
      [`${k}.salarySacrificed`]: relief?.salarySacrifice?.amount ?? 0,
      [`${k}.salarySacrificeIncomeTaxSaved`]: relief?.salarySacrifice?.incomeTax ?? 0,
      [`${k}.salarySacrificeNiSaved`]: relief?.salarySacrifice?.ni ?? 0,
      [`${k}.netPayContributions`]: relief?.netPay?.amount ?? 0,
      [`${k}.netPayIncomeTaxSaved`]: relief?.netPay?.incomeTax ?? 0,
      [`${k}.reliefAtSourcePaid`]: relief?.reliefAtSource?.paid ?? 0,
      [`${k}.reliefAtSourceTopUp`]: relief?.reliefAtSource?.basicRateAdded ?? 0,
      [`${k}.reliefAtSourceGross`]: relief?.reliefAtSource?.gross ?? 0,
      /** Relief beyond the basic rate, claimed through self-assessment (any personal allowance restored included). */
      [`${k}.reliefAtSourceHigherRateRelief`]: relief?.reliefAtSource?.higherRate ?? 0,
      [`${k}.giftAidPaid`]: relief?.giftAid?.paid ?? 0,
      [`${k}.giftAidGross`]: relief?.giftAid?.gross ?? 0,
      [`${k}.giftAidClaimedByCharity`]: relief?.giftAid?.claimedByCharity ?? 0,
      [`${k}.giftAidHigherRateRelief`]: relief?.giftAid?.higherRate ?? 0,
      [`${k}.giftAidCharge`]: p.taxDetail?.giftAid?.charge ?? 0,
      // student loans (FAT-86 to FAT-88): the year's repayments (capped), the income repaid on and the basis
      [`${k}.studentLoanRepayments`]: p.taxDetail?.studentLoan?.total ?? 0,
      [`${k}.studentLoanIncome`]: p.taxDetail?.studentLoan?.income ?? 0,
      /** 1 if repaid through self-assessment, 0 through PAYE (or no loan). */
      [`${k}.studentLoanSelfAssessment`]: p.taxDetail?.studentLoan?.basis === 'self_assessment' ? 1 : 0,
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
      [`${k}.dcTaxFreeCash`]: income(k, 'dc-tax-free-cash'),
      [`${k}.dcPension`]: income(k, 'dc-pension'),
      /** Tax-free cash the Lump Sum Allowance covered this year (FAT-69). */
      [`${k}.lumpSumAllowanceUsed`]: y.lines.find((l) => l.id === `${taxYear}:note:${k}:lump-sum-allowance`)?.amount ?? 0,
      /** 1 from the tax year the MPAA is triggered (FAT-70). */
      [`${k}.mpaaTriggered`]: p.mpaa ? 1 : 0,
      [`${k}.cashReserve`]: y.assets.find((a) => a.assetId === cashReserveId(k))?.closing ?? 0,
      [`${k}.cashReserveOpening`]: y.assets.find((a) => a.assetId === cashReserveId(k))?.opening ?? 0,
      /** Capital gains tax (FAT-91): their share of the sales, the gains and losses, and how they were taxed. */
      [`${k}.saleProceeds`]: (p.capitalGains ?? []).reduce((t, g) => t + g.proceeds, 0),
      /** Stocks and shares ISA (FAT-167): sales make no gain, the yield is tax-free income. */
      [`${k}.isaSaleProceeds`]: (p.isaSales ?? []).reduce((t, x) => t + x.amount, 0),
      [`${k}.isaIncome`]: income(k, 'isa-income'),
      /** Lifetime ISAs (FAT-97): paid in from net income, the bonus, and the charge on withdrawals (kept apart from tax). */
      [`${k}.lisaPaid`]: (p.lisaPayments ?? []).reduce((t, x) => t + x.paid, 0),
      [`${k}.lisaBonus`]: (p.lisaPayments ?? []).reduce((t, x) => t + x.bonus, 0),
      [`${k}.lisaWithdrawalCharge`]: p.lisaWithdrawalCharge ?? 0,
      /** VCT, EIS and SEIS (FAT-98): the relief this year took off income tax, and the relief withdrawn on early sales (in income tax). */
      [`${k}.ventureRelief`]: p.taxDetail?.ventureCapital?.applied ?? 0,
      [`${k}.ventureReliefWithdrawn`]: p.ventureReliefWithdrawn ?? 0,
      /** Gifts, inheritances and protection payouts received (FAT-99): not income, paid into the cash reserve. */
      [`${k}.capitalInflows`]: (p.capitalInflows ?? []).reduce((t, x) => t + x.amount, 0),
      [`${k}.capitalGains`]: cgt?.gains ?? 0,
      [`${k}.capitalLosses`]: cgt?.losses ?? 0,
      [`${k}.capitalLossesBroughtForwardUsed`]: cgt?.broughtForwardUsed ?? 0,
      [`${k}.annualExemptAmountUsed`]: cgt?.exemptUsed ?? 0,
      [`${k}.taxableGains`]: cgt?.taxableGains ?? 0,
      [`${k}.cgtBasicRateBandLeft`]: cgt?.basicRateBandLeft ?? 0,
      [`${k}.cgtBasicRateTax`]: cgt?.basic.tax ?? 0,
      [`${k}.cgtHigherRateTax`]: cgt?.higher.tax ?? 0,
      [`${k}.capitalGainsTax`]: p.capitalGainsTax ?? 0,
      [`${k}.capitalLossesCarriedForward`]: cgt?.lossesCarriedForward ?? 0,
      // the pension annual allowance (FAT-103): the year's input, the taper, carry forward, the MPAA and the charge (in `.totalTax`)
      [`${k}.pensionInput`]: aa?.input ?? 0,
      [`${k}.thresholdIncome`]: aa?.thresholdIncome ?? 0,
      [`${k}.aaAdjustedIncome`]: aa?.adjustedIncome ?? 0,
      [`${k}.annualAllowance`]: aa?.allowance ?? 0,
      [`${k}.taperReduction`]: aa?.taperReduction ?? 0,
      /** 1 if the input is over the money purchase annual allowance (FAT-70). */
      [`${k}.mpaaExceeded`]: aa?.mpaaExceeded ? 1 : 0,
      [`${k}.carryForwardAvailable`]: aa?.carryForwardAvailable ?? 0,
      [`${k}.carryForwardUsed`]: (aa?.carryForwardUsed ?? []).reduce((t, c) => t + c.unused, 0),
      [`${k}.annualAllowanceExcess`]: aa?.excess ?? 0,
      [`${k}.annualAllowanceUnused`]: aa?.unused ?? 0,
      [`${k}.annualAllowanceCharge`]: aa?.charge ?? 0,
      /** 1 if the projection's warning that this person is over the annual allowance (given once) names this year. */
      [`${k}.annualAllowanceWarning`]: projection.warnings.includes(`${k} Golden’s pension contributions are over the annual allowance in ${taxYearLabel(taxYear)}, so the annual allowance charge applies: see that year’s notes.`) ? 1 : 0,
      // payments into accounts (FAT-103): paid into ISAs, what wasn't paid in, and the warning when the allowance stops one
      [`${k}.isaPayments`]: p.isaPayments ?? 0,
      [`${k}.accountPaymentsNotPaidIn`]: (p.accountPayments ?? []).reduce((t, x) => t + x.requested - x.paid, 0),
      [`${k}.isaAllowanceWarning`]: projection.warnings.some((w) => w.startsWith(`Some of ${k} Golden’s payments into ISAs are over the allowance from ${taxYearLabel(taxYear)},`)) ? 1 : 0,
    });
    // investment bond gains (FAT-95), in a year with any
    const bg = p.taxDetail?.bondGains;
    if (bg) {
      const slice = (name: string) => bg.slice.bands.find((b) => b.band === name)?.tax ?? 0;
      Object.assign(out, {
        [`${k}.bondGains`]: bg.gains,
        [`${k}.bondGainsPersonalAllowance`]: bg.slice.personalAllowanceUsed,
        [`${k}.bondGainsStartingRate`]: bg.slice.startingRate.amount,
        [`${k}.bondGainsPersonalSavingsAllowance`]: bg.slice.personalSavingsAllowance.amount,
        [`${k}.bondGainsBasicRateTax`]: slice('basic'),
        [`${k}.bondGainsHigherRateTax`]: slice('higher'),
        [`${k}.bondGainsAdditionalRateTax`]: slice('additional'),
        [`${k}.bondGainsTaxBeforeRelief`]: bg.slice.tax,
        [`${k}.topSlicingTotalLiability`]: bg.topSlicing.totalLiability,
        [`${k}.topSlicingAnnualEquivalent`]: bg.topSlicing.annualEquivalent,
        [`${k}.topSlicingSliceTax`]: bg.topSlicing.slice.tax,
        [`${k}.topSlicingRelievedLiability`]: bg.topSlicing.relievedLiability,
        [`${k}.topSlicingRelief`]: bg.topSlicing.relief,
        [`${k}.bondDeficiencyRelief`]: bg.deficiency?.relief ?? 0,
        [`${k}.bondTaxTreatedAsPaid`]: bg.taxTreatedAsPaid.amount,
        [`${k}.bondTaxTreatedAsPaidUsed`]: bg.taxTreatedAsPaid.used,
        /** Income tax on other income, with the gains in adjusted net income; then the year's total after the gains. */
        [`${k}.otherIncomeTax`]: bg.otherIncomeTax,
        [`${k}.totalIncomeTax`]: bg.totalIncomeTax,
        /** What the gains add to the year's income tax (in `.totalTax`). */
        [`${k}.bondGainsTax`]: bg.tax,
      });
    }
  }
  for (const l of studentLoans) {
    const b = y.people.find((p) => p.personId === l.personId)?.studentLoans?.find((x) => x.loanId === l.id);
    Object.assign(out, {
      [`${l.id}.opening`]: b?.opening ?? 0,
      /** The year's rate, as a percentage (5/12 of the rate set the September before, 7/12 of this September's). */
      [`${l.id}.interestRatePercent`]: (b?.interestRate.rate ?? 0) * 100,
      [`${l.id}.interest`]: b?.interest ?? 0,
      /** What the income would repay before the cap. */
      [`${l.id}.repaymentBeforeCap`]: b?.beforeCap ?? 0,
      [`${l.id}.repayment`]: b?.repayment ?? 0,
      [`${l.id}.writtenOff`]: b?.writtenOff ?? 0,
      [`${l.id}.closing`]: b?.closing ?? 0,
      /** 1 if repaid in full this year, written off, or cancelled on death. */
      [`${l.id}.repaidInFull`]: b?.event === 'repaid' ? 1 : 0,
      [`${l.id}.writtenOffThisYear`]: b?.event === 'written_off' ? 1 : 0,
    });
  }
  for (const d of dcPensions) {
    const a = y.assets.find((x) => x.assetId === dcPensionAssetId(d.id));
    const line = (kind: string) => y.lines.find((l) => l.id === `${taxYear}:income:${kind}:${d.id}`)?.amount ?? 0;
    Object.assign(out, {
      [`${d.id}.opening`]: a?.opening ?? 0,
      /** Paid in this year (FAT-82): by the client, the employer (salary sacrifice included) and the provider's top-up. */
      [`${d.id}.contributions`]: a?.contributions ?? 0,
      [`${d.id}.withdrawals`]: a?.withdrawals ?? 0,
      /** Moved in from and out to other pots this year (FAT-173), before charges and fees for out. */
      [`${d.id}.transfersIn`]: a?.transfersIn ?? 0,
      [`${d.id}.transfersOut`]: a?.transfersOut ?? 0,
      [`${d.id}.taxFreeCash`]: line('dc-tax-free-cash'),
      [`${d.id}.taxable`]: line('dc-pension'),
      [`${d.id}.crystallisedInYear`]: a?.dcPension?.crystallisedInYear ?? 0,
      [`${d.id}.growth`]: a?.growth ?? 0,
      [`${d.id}.charges`]: a?.charges ?? 0,
      [`${d.id}.crystallised`]: a?.dcPension?.crystallised.closing ?? 0,
      [`${d.id}.uncrystallised`]: a?.dcPension?.uncrystallised.closing ?? 0,
      [`${d.id}.closing`]: a?.closing ?? 0,
    });
  }
  for (const c of cashAccounts) {
    const a = y.assets.find((x) => x.assetId === cashAccountAssetId(c.id));
    Object.assign(out, { [`${c.id}.opening`]: a?.opening ?? 0, [`${c.id}.interest`]: a?.growth ?? 0, [`${c.id}.closing`]: a?.closing ?? 0 });
  }
  for (const i of investments) {
    const a = y.assets.find((x) => x.assetId === investmentAssetId(i.id));
    const sales = a?.investment?.sales ?? [];
    Object.assign(out, {
      [`${i.id}.opening`]: a?.opening ?? 0,
      [`${i.id}.sold`]: sales.reduce((t, x) => t + x.sold, 0),
      /** The section 104 pool's cost the sales took, and their gain (FAT-89). */
      [`${i.id}.costOfSales`]: sales.reduce((t, x) => t + x.cost, 0),
      [`${i.id}.gain`]: sales.reduce((t, x) => t + x.gain, 0),
      [`${i.id}.growth`]: a?.growth ?? 0,
      [`${i.id}.closing`]: a?.closing ?? 0,
      [`${i.id}.baseCost`]: a?.investment?.closingCost ?? 0,
      /** A Lifetime ISA's (FAT-97): paid in at the end of the year, and the bonus on it. */
      [`${i.id}.paidIn`]: a?.investment?.paidIn ?? 0,
      [`${i.id}.bonus`]: a?.investment?.bonus ?? 0,
      /** A VCT, EIS or SEIS holding's new subscriptions this year (FAT-98). */
      [`${i.id}.subscribed`]: a?.investment?.subscribed ?? 0,
      /** Paid in this year (FAT-103 payments, Lifetime ISA payments and their bonus). */
      [`${i.id}.contributions`]: a?.contributions ?? 0,
    });
  }
  for (const pr of properties) {
    const sale = y.assets.find((x) => x.assetId === propertyAssetId(pr.id))?.property?.sale;
    if (!sale) continue;
    Object.assign(out, {
      [`${pr.id}.salePrice`]: sale.price,
      [`${pr.id}.saleCosts`]: sale.saleCosts,
      [`${pr.id}.netProceeds`]: sale.netProceeds,
      [`${pr.id}.baseCost`]: sale.cost ?? 0,
      [`${pr.id}.gainBeforeRelief`]: sale.gainBeforeRelief ?? 0,
      /** Private residence relief (FAT-90): the share of the gain relieved, as a percentage, and the relief. */
      [`${pr.id}.prrPercent`]: sale.prr.fraction * 100,
      [`${pr.id}.privateResidenceRelief`]: sale.relief,
      [`${pr.id}.gain`]: sale.gain ?? 0,
    });
  }
  for (const b of bonds) {
    const a = y.assets.find((x) => x.assetId === bondAssetId(b.id));
    const events = a?.bond?.events ?? [];
    const shares = y.people.flatMap((p) => p.bondGains ?? []).filter((g) => g.bondId === b.id);
    Object.assign(out, {
      [`${b.id}.opening`]: a?.opening ?? 0,
      [`${b.id}.withdrawn`]: (a?.bond?.withdrawals ?? []).reduce((t, w) => t + w.taken, 0),
      [`${b.id}.allowanceAvailable`]: a?.bond?.allowance.available ?? 0,
      [`${b.id}.excess`]: a?.bond?.allowance.excess ?? 0,
      /** Chargeable event gains this year, and N for top-slicing (the first event's). */
      [`${b.id}.gain`]: events.reduce((t, e) => t + e.gain, 0),
      [`${b.id}.years`]: shares[0]?.years ?? 0,
      [`${b.id}.growth`]: a?.growth ?? 0,
      /** Moved by a transfer between bonds (FAT-175): the surrender value out, the new premium in. */
      [`${b.id}.transfersIn`]: a?.transfersIn ?? 0,
      [`${b.id}.transfersOut`]: a?.transfersOut ?? 0,
      [`${b.id}.closing`]: a?.closing ?? 0,
    });
  }
  for (const m of liabilities) {
    const l = y.liabilities.find((x) => x.liabilityId === m.id);
    Object.assign(out, {
      [`${m.id}.opening`]: l?.opening ?? 0,
      [`${m.id}.interest`]: l?.interest ?? 0,
      /** The monthly payments (interest and capital), the balance repaid at the term end, and everything paid. */
      [`${m.id}.monthlyPayments`]: l?.detail?.regular ?? 0,
      [`${m.id}.finalPayment`]: l?.detail?.finalPayment ?? 0,
      [`${m.id}.repayments`]: l?.repayments ?? 0,
      [`${m.id}.closing`]: l?.closing ?? 0,
      /** The monthly payment at the end of the year (or when it was cleared). */
      [`${m.id}.monthlyPayment`]: l?.detail?.payment ?? 0,
    });
  }
  for (const o of otherAssets) {
    const a = y.assets.find((x) => x.assetId === otherAssetId(o.id));
    Object.assign(out, { [`${o.id}.opening`]: a?.opening ?? 0, [`${o.id}.growth`]: a?.growth ?? 0, [`${o.id}.closing`]: a?.closing ?? 0 });
  }
  // the balance sheet at the end of the year (FAT-112): everything owned, everything owed (debts and student loans), and net worth
  const owned = y.assets.reduce((t, a) => t + a.closing, 0);
  const owed = y.liabilities.reduce((t, l) => t + l.closing, 0) + y.people.flatMap((p) => p.studentLoans ?? []).reduce((t, l) => t + l.closing, 0);
  out['household.assets'] = owned;
  out['household.owed'] = owed;
  out['household.netWorth'] = owned - owed;
  out['household.capitalGainsTax'] = y.household.capitalGainsTax;
  out['household.unfundedShortfall'] = y.household.unfundedShortfall;
  out['household.lisaWithdrawalCharge'] = y.household.lisaWithdrawalCharge;
  out['household.externalIncome'] = y.household.externalIncome;
  out['household.tax'] = y.household.tax;
  /** Spending from household cash; Gift Aid donations are part of it (FAT-83). */
  out['household.outgoings'] = y.household.outgoings;
  out['household.transferCharges'] = y.household.transferCharges;
  out['household.adviserFees'] = y.household.adviserFees;
  out['household.adviserFeesFromCash'] = y.household.adviserFeesFromCash;
  out['household.netIncome'] = y.people.reduce((t, p) => t + p.netIncome, 0);
  out['household.cashReserves'] = y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.closing, 0);
  // shortfall funding (FAT-115, FAT-195): each plan's automatic draws, gross and what they raised after tax; the
  // reserves' floors; and the spending left unpaid, discretionary first
  const f = y.household.funding;
  for (const id of planIds) {
    out[`${id}.autoDrawn`] = (f?.draws ?? []).filter((d) => d.planId === id).reduce((t, d) => t + d.gross, 0);
    out[`${id}.autoDrawnNet`] = (f?.steps ?? []).filter((d) => d.planId === id).reduce((t, d) => t + d.net, 0);
    /** 1 if a rule held the plan back from this year's shortfall (§7). */
    out[`${id}.heldBack`] = (f?.heldBack ?? []).some((h) => h.planId === id) ? 1 : 0;
    /** A cash account's draw from below what it keeps (§8). */
    out[`${id}.belowFloor`] = (f?.draws ?? []).find((d) => d.planId === id)?.belowFloor ?? 0;
    // each line of the order that drew on the plan, by its limit (FAT-116): e.g. "sipp.personalAllowance.gross"; the
    // yield a Natural Yield line paid out is its gross
    for (const st of (f?.steps ?? []).filter((x) => x.planId === id)) {
      const key = `${id}.${st.limit}`;
      out[`${key}.gross`] = (out[`${key}.gross`] ?? 0) + (st.limit === 'naturalIncome' ? st.yieldTaken ?? 0 : st.gross);
      out[`${key}.net`] = (out[`${key}.net`] ?? 0) + st.net;
    }
  }
  for (const p of people) {
    out[`${p.id}.reserveFloor`] = f?.reserveFloors.find((x) => x.personId === p.id)?.floor ?? 0;
  }
  // annuities bought from a pot (FAT-200), whichever year: "<pot>.bought.<figure>"
  for (const b of projection.boughtAnnuities ?? []) {
    const k = `${b.dcPensionId}.bought`;
    Object.assign(out, {
      [`${k}.taxYear`]: b.taxYear, [`${k}.used`]: b.used, [`${k}.taxFreeCash`]: b.taxFreeCash, [`${k}.charge`]: b.charge, [`${k}.purchasePrice`]: b.purchasePrice,
      [`${k}.rate`]: b.rate, [`${k}.annualAmount`]: b.annualAmount, [`${k}.firstYearAmount`]: b.firstYearAmount,
    });
  }
  out['household.autoDrawn'] = (f?.draws ?? []).reduce((t, d) => t + d.gross, 0);
  out['household.unpaidDiscretionary'] = f?.unpaidDiscretionary ?? 0;
  out['household.unpaidEssential'] = f?.unpaidEssential ?? 0;
  /** 1 if the cash reserves' floors were given up: nothing else could pay, cash accounts below what they keep included (§8). */
  out['household.floorsGivenUp'] = f?.floorsGivenUp ? 1 : 0;
  if (v.compareBase && !asBase) {
    for (const [k, x] of Object.entries(projectionYear(input, taxYear, true))) out[`base.${k}`] = x;
  }
  return out;
}
