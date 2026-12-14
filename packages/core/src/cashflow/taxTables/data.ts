// rUK tax tables by tax year (2026 = 2026/27). FAT-42.
//
// How to read an entry:
//   segments  each value applies FROM its tax year until the next segment,
//             and carries the status and source it was published with.
//   knownTo   the last tax year the government has covered (legislated,
//             announced, or explicitly frozen). After it, `projection` applies
//             and the value is marked "projected".
//   projection what happens after knownTo, by default following the law:
//             - index: uprated by an assumption (CPI, RPI, earnings, triple lock)
//             - sum:   kept equal to the sum of other keys (e.g. NI UEL = PA + BRL)
//             - flat:  unchanged (allowances the law does not index)
//             - rpiPlus: the assumed RPI for the year before, plus a margin
//               (student loan interest, set each September from the
//               previous March's RPI; FAT-87). Not built on last year's value.
//
// Rates are fractions (0.2 = 20%). Money is £ per year unless the unit says weekly.
// Adviser overrides (per year) come in Phase 1b and sit on top of this data.

import type { SourceId } from './sources.js';

export const FIRST_TAX_YEAR = 2026;

export type TaxUnit = 'gbp' | 'gbpWeekly' | 'rate' | 'age' | 'flag' | 'years' | 'months';
export type TaxValue = number | boolean | null;
export type PublishedStatus = 'legislated' | 'announced';
export type IndexBy = 'cpi' | 'rpi' | 'earnings' | 'tripleLock';
/** nearest1 and nearest0.01 are only used by adviser uprating rules on figures with no statutory rounding. */
export type TaxRounding = 'none' | 'up1' | 'up10' | 'up100' | 'up1000' | 'nearest5' | 'nearest0.05' | 'nearest1' | 'nearest0.01';

export type TaxProjection =
  | { kind: 'flat' }
  | { kind: 'index'; by: IndexBy; round: TaxRounding }
  | { kind: 'sum'; of: readonly string[] }
  | { kind: 'rpiPlus'; plus: number };

export interface TaxSegment {
  from: number;
  value: TaxValue;
  status: PublishedStatus;
  source: SourceId;
  note?: string;
}

export interface TaxKeyDef {
  group: string;
  label: string;
  unit: TaxUnit;
  knownTo: number;
  projection: TaxProjection;
  segments: readonly TaxSegment[];
}

const flat: TaxProjection = { kind: 'flat' };
const index = (by: IndexBy, round: TaxRounding): TaxProjection => ({ kind: 'index', by, round });
const sum = (...of: string[]): TaxProjection => ({ kind: 'sum', of });
const rpiPlus = (plus: number): TaxProjection => ({ kind: 'rpiPlus', plus });

const L = 'legislated' as const;
const A = 'announced' as const;
const seg = (from: number, value: TaxValue, status: PublishedStatus, source: SourceId, note?: string): TaxSegment =>
  note ? { from, value, status, source, note } : { from, value, status, source };

export const TAX_TABLE = {
  // ---------------------------------------------------------------- income tax
  'incomeTax.personalAllowance': {
    group: 'Income tax', label: 'Personal allowance', unit: 'gbp',
    knownTo: 2030, projection: index('cpi', 'up10'),
    segments: [seg(2026, 12570, L, 'thresholds2031', 'Frozen until 5 April 2031; CPI-indexed by default afterwards')],
  },
  'incomeTax.basicRateLimit': {
    group: 'Income tax', label: 'Basic rate band (above the personal allowance)', unit: 'gbp',
    knownTo: 2030, projection: index('cpi', 'up100'),
    segments: [seg(2026, 37700, L, 'thresholds2031', 'Frozen until 5 April 2031; higher rate starts at PA + this = £50,270')],
  },
  'incomeTax.additionalRateThreshold': {
    group: 'Income tax', label: 'Additional rate threshold (taxable income)', unit: 'gbp',
    knownTo: 2027, projection: flat,
    segments: [seg(2026, 125140, L, 'ootlar2026')],
  },
  'incomeTax.personalAllowanceIncomeLimit': {
    group: 'Income tax', label: 'Personal allowance taper starts (adjusted net income)', unit: 'gbp',
    knownTo: 2027, projection: flat,
    segments: [seg(2026, 100000, L, 'ootlar2026', '£1 of allowance lost per £2 above this')],
  },
  'incomeTax.basicRate': {
    group: 'Income tax', label: 'Basic rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.2, L, 'ootlar2026')],
  },
  'incomeTax.higherRate': {
    group: 'Income tax', label: 'Higher rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.4, L, 'ootlar2026')],
  },
  'incomeTax.additionalRate': {
    group: 'Income tax', label: 'Additional rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.45, L, 'ootlar2026')],
  },
  'incomeTax.allowancesAgainstOtherIncomeFirst': {
    group: 'Income tax', label: 'Allowances set against other income before savings and dividends', unit: 'flag',
    knownTo: 2027, projection: flat,
    segments: [
      seg(2026, false, L, 'ita2007s25', 'In whatever order gives the least tax (s25(2))'),
      seg(2027, true, L, 'ita2007s25', 'Against other income first, then savings and dividends in whatever order gives the least tax (s25(3A))'),
    ],
  },
  'incomeTax.marriageAllowance': {
    group: 'Income tax', label: 'Marriage allowance (transferable)', unit: 'gbp',
    knownTo: 2030, projection: index('cpi', 'up10'),
    segments: [seg(2026, 1260, L, 'ootlar2026', '10% of the personal allowance rounded up to £10, so frozen with it to 2030-31')],
  },
  'incomeTax.blindPersonsAllowance': {
    group: 'Income tax', label: "Blind person's allowance", unit: 'gbp',
    knownTo: 2027, projection: index('cpi', 'up10'),
    segments: [seg(2026, 3250, L, 'ootlar2026'), seg(2027, 3370, A, 'ootlar2026')],
  },

  // ---------------------------------------------------------------- savings income
  'savings.startingRateBand': {
    group: 'Savings income', label: 'Starting rate for savings band', unit: 'gbp',
    knownTo: 2030, projection: flat,
    segments: [seg(2026, 5000, L, 'ootlar2025', 'Kept at £5,000 to 2030-31; reduced £1 for £1 by non-savings income above the PA')],
  },
  'savings.startingRate': {
    group: 'Savings income', label: 'Starting rate for savings', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0, L, 'ootlar2026')],
  },
  'savings.basicRate': {
    group: 'Savings income', label: 'Savings basic rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.2, L, 'ootlar2026'), seg(2027, 0.24, A, 'ootlar2026', 'Budget 2025 +2pp and Budget 2026 +2pp from 2027-28')],
  },
  'savings.higherRate': {
    group: 'Savings income', label: 'Savings higher rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.4, L, 'ootlar2026'), seg(2027, 0.44, A, 'ootlar2026')],
  },
  'savings.additionalRate': {
    group: 'Savings income', label: 'Savings additional rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.45, L, 'ootlar2026'), seg(2027, 0.49, A, 'ootlar2026')],
  },
  'savings.personalSavingsAllowanceBasic': {
    group: 'Savings income', label: 'Personal savings allowance: basic rate taxpayer', unit: 'gbp',
    knownTo: 2027, projection: flat, segments: [seg(2026, 1000, L, 'ootlar2026')],
  },
  'savings.personalSavingsAllowanceHigher': {
    group: 'Savings income', label: 'Personal savings allowance: higher rate taxpayer', unit: 'gbp',
    knownTo: 2027, projection: flat, segments: [seg(2026, 500, L, 'ootlar2026')],
  },
  'savings.personalSavingsAllowanceAdditional': {
    group: 'Savings income', label: 'Personal savings allowance: additional rate taxpayer', unit: 'gbp',
    knownTo: 2027, projection: flat, segments: [seg(2026, 0, L, 'ootlar2026', 'No allowance for additional rate taxpayers')],
  },

  // ---------------------------------------------------------------- dividends
  'dividends.allowance': {
    group: 'Dividends', label: 'Dividend allowance', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 500, L, 'ootlar2026')],
  },
  'dividends.ordinaryRate': {
    group: 'Dividends', label: 'Dividend ordinary rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.1075, L, 'ootlar2026')],
  },
  'dividends.upperRate': {
    group: 'Dividends', label: 'Dividend upper rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.3575, L, 'ootlar2026')],
  },
  'dividends.additionalRate': {
    group: 'Dividends', label: 'Dividend additional rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.3935, L, 'ootlar2026')],
  },

  // ---------------------------------------------------------------- property income
  'property.basicRate': {
    group: 'Property income', label: 'Property basic rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [
      seg(2026, 0.2, L, 'ootlar2026', 'Main rates apply in 2026-27'),
      seg(2027, 0.24, A, 'ootlar2026', 'Separate property rates from 2027-28 (England, Wales, NI)'),
    ],
  },
  'property.higherRate': {
    group: 'Property income', label: 'Property higher rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.4, L, 'ootlar2026'), seg(2027, 0.44, A, 'ootlar2026')],
  },
  'property.additionalRate': {
    group: 'Property income', label: 'Property additional rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.45, L, 'ootlar2026'), seg(2027, 0.49, A, 'ootlar2026')],
  },
  'property.propertyAllowance': {
    group: 'Property income', label: 'Property allowance', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 1000, L, 'propertyTradingAllowances')],
  },
  'property.rentARoomLimit': {
    group: 'Property income', label: 'Rent a Room limit', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 7500, L, 'rentARoom', 'Halved to £3,750 if shared with someone else')],
  },

  // ---------------------------------------------------------------- trading
  'trading.tradingAllowance': {
    group: 'Trading income', label: 'Trading allowance', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [
      seg(2026, 1000, L, 'propertyTradingAllowances'),
      seg(2027, 3000, A, 'tradingAllowance', 'To be uprated with the full new State Pension to 2029-30; later figures not yet published'),
    ],
  },

  // ---------------------------------------------------------------- National Insurance
  'ni.primaryThreshold': {
    group: 'National Insurance', label: 'Class 1 primary threshold (employee)', unit: 'gbp',
    knownTo: 2030, projection: sum('incomeTax.personalAllowance'),
    segments: [seg(2026, 12570, L, 'thresholds2031', 'Aligned with the personal allowance')],
  },
  'ni.upperEarningsLimit': {
    group: 'National Insurance', label: 'Class 1 upper earnings limit', unit: 'gbp',
    knownTo: 2030, projection: sum('incomeTax.personalAllowance', 'incomeTax.basicRateLimit'),
    segments: [seg(2026, 50270, L, 'thresholds2031', 'Aligned with the higher rate threshold')],
  },
  'ni.lowerEarningsLimitWeekly': {
    group: 'National Insurance', label: 'Lower earnings limit (State Pension qualifying year)', unit: 'gbpWeekly',
    knownTo: 2027, projection: index('cpi', 'up1'),
    segments: [seg(2026, 129, L, 'ootlar2026'), seg(2027, 133, A, 'ootlar2026')],
  },
  'ni.employeeMainRate': {
    group: 'National Insurance', label: 'Employee rate (PT to UEL)', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.08, L, 'ootlar2026')],
  },
  'ni.employeeUpperRate': {
    group: 'National Insurance', label: 'Employee rate (above UEL)', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.02, L, 'ootlar2026')],
  },
  'ni.secondaryThreshold': {
    group: 'National Insurance', label: 'Employer secondary threshold', unit: 'gbp',
    knownTo: 2027, projection: index('cpi', 'up1'),
    segments: [seg(2026, 5000, L, 'employers2026')],
  },
  'ni.employerRate': {
    group: 'National Insurance', label: 'Employer rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.15, L, 'ootlar2026')],
  },
  'ni.class4LowerProfitsLimit': {
    group: 'National Insurance', label: 'Class 4 lower profits limit', unit: 'gbp',
    knownTo: 2030, projection: sum('incomeTax.personalAllowance'),
    segments: [seg(2026, 12570, L, 'thresholds2031')],
  },
  'ni.class4UpperProfitsLimit': {
    group: 'National Insurance', label: 'Class 4 upper profits limit', unit: 'gbp',
    knownTo: 2030, projection: sum('incomeTax.personalAllowance', 'incomeTax.basicRateLimit'),
    segments: [seg(2026, 50270, L, 'thresholds2031')],
  },
  'ni.class4MainRate': {
    group: 'National Insurance', label: 'Class 4 main rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.06, L, 'ootlar2026')],
  },
  'ni.class4UpperRate': {
    group: 'National Insurance', label: 'Class 4 rate above upper profits limit', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.02, L, 'ootlar2026')],
  },
  'ni.class2SmallProfitsThreshold': {
    group: 'National Insurance', label: 'Class 2 small profits threshold', unit: 'gbp',
    knownTo: 2027, projection: index('cpi', 'up1'),
    segments: [seg(2026, 7105, L, 'ootlar2026'), seg(2027, 7355, A, 'ootlar2026')],
  },
  'ni.class2VoluntaryWeekly': {
    group: 'National Insurance', label: 'Class 2 voluntary rate', unit: 'gbpWeekly',
    knownTo: 2027, projection: index('cpi', 'nearest0.05'),
    segments: [seg(2026, 3.65, L, 'ootlar2026'), seg(2027, 3.8, A, 'ootlar2026')],
  },
  'ni.class3Weekly': {
    group: 'National Insurance', label: 'Class 3 voluntary rate', unit: 'gbpWeekly',
    knownTo: 2027, projection: index('cpi', 'nearest0.05'),
    segments: [seg(2026, 18.4, L, 'ootlar2026'), seg(2027, 19.05, A, 'ootlar2026')],
  },
  'ni.salarySacrificeNicExemptCap': {
    group: 'National Insurance', label: 'Salary sacrifice pension contributions free of NI (cap)', unit: 'gbp',
    knownTo: 2029, projection: flat,
    segments: [
      seg(2026, null, L, 'salarySacrifice2029', 'No cap before 6 April 2029'),
      seg(2029, 2000, A, 'salarySacrifice2029', 'Employee and employer NI due above £2,000 a year'),
    ],
  },

  // ---------------------------------------------------------------- capital gains
  'cgt.annualExemptAmount': {
    group: 'Capital gains tax', label: 'Annual exempt amount', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 3000, L, 'ootlar2026')],
  },
  'cgt.basicRate': {
    group: 'Capital gains tax', label: 'Rate within the basic rate band', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.18, L, 'ootlar2026')],
  },
  'cgt.higherRate': {
    group: 'Capital gains tax', label: 'Rate above the basic rate band', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.24, L, 'ootlar2026')],
  },
  'cgt.badrRate': {
    group: 'Capital gains tax', label: 'Business Asset Disposal Relief rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.18, L, 'ootlar2026')],
  },
  'cgt.badrLifetimeLimit': {
    group: 'Capital gains tax', label: 'Business Asset Disposal Relief lifetime limit', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 1000000, L, 'ootlar2026'), seg(2027, 500000, A, 'ootlar2026', 'Reduced from 6 April 2027 (Budget 2026)')],
  },
  'cgt.investorsReliefRate': {
    group: 'Capital gains tax', label: "Investors' relief rate", unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.18, L, 'ootlar2026')],
  },
  'cgt.investorsReliefLifetimeLimit': {
    group: 'Capital gains tax', label: "Investors' relief lifetime limit", unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 1000000, L, 'ootlar2026')],
  },
  'cgt.foundersReliefRate': {
    group: 'Capital gains tax', label: "Founders' relief rate", unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, null, L, 'ootlar2026', 'Not available before 6 April 2027'), seg(2027, 0.1, A, 'ootlar2026')],
  },
  'cgt.prrFinalPeriodMonths': {
    group: 'Capital gains tax', label: 'Private residence relief: final period of ownership', unit: 'months', knownTo: 2027, projection: flat,
    segments: [seg(2026, 9, L, 'prrFinalPeriod', 'The last 9 months always count as lived in, if the home was ever the main residence (36 months for some disabled people and care home residents, not modelled)')],
  },
  'cgt.chattelsExemption': {
    group: 'Capital gains tax', label: 'Chattels exemption', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 6000, L, 'chattels', 'A chattel (art and collectables, FAT-107) sold for this or less has no gain; above it the gain is at most 5/3 of the excess (TCGA 1992 s262)')],
  },
  'cgt.foundersReliefLifetimeLimit': {
    group: 'Capital gains tax', label: "Founders' relief lifetime limit", unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [
      seg(2026, null, L, 'ootlar2026'),
      seg(2027, 10000000, A, 'ootlar2026', 'Reduced by BADR or investors\' relief claimed from 6 April 2027'),
    ],
  },

  // ---------------------------------------------------------------- inheritance tax
  'iht.nilRateBand': {
    group: 'Inheritance tax', label: 'Nil rate band', unit: 'gbp', knownTo: 2030, projection: index('cpi', 'up1000'),
    segments: [seg(2026, 325000, L, 'ootlar2025', 'Frozen until 5 April 2031; CPI-indexed by default afterwards')],
  },
  'iht.residenceNilRateBand': {
    group: 'Inheritance tax', label: 'Residence nil rate band', unit: 'gbp', knownTo: 2030, projection: index('cpi', 'up1000'),
    segments: [seg(2026, 175000, L, 'ootlar2025', 'Frozen until 5 April 2031')],
  },
  'iht.rnrbTaperThreshold': {
    group: 'Inheritance tax', label: 'Residence nil rate band taper starts (estate value)', unit: 'gbp',
    knownTo: 2030, projection: index('cpi', 'up1000'),
    segments: [seg(2026, 2000000, L, 'ootlar2025', '£1 of RNRB lost per £2 above this')],
  },
  'iht.rate': {
    group: 'Inheritance tax', label: 'Death rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.4, L, 'ootlar2026')],
  },
  'iht.charityRate': {
    group: 'Inheritance tax', label: 'Reduced rate (10%+ of net estate to charity)', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.36, L, 'ootlar2026')],
  },
  'iht.lifetimeRate': {
    group: 'Inheritance tax', label: 'Chargeable lifetime transfers rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.2, L, 'ootlar2026')],
  },
  'iht.aprBprAllowance': {
    group: 'Inheritance tax', label: '100% agricultural and business property relief allowance', unit: 'gbp',
    knownTo: 2030, projection: index('cpi', 'up1000'),
    segments: [
      seg(2026, 2500000, L, 'aprBpr', 'Combined APR/BPR at 100% up to this; unused amount transferable to a spouse. Fixed to 2030-31 (Budget 2025, raised from £1m Dec 2025); CPI after is an assumption'),
    ],
  },
  'iht.aprBprReliefAboveAllowance': {
    group: 'Inheritance tax', label: 'APR/BPR relief above the allowance', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.5, L, 'aprBpr')],
  },
  'iht.aimSharesRelief': {
    group: 'Inheritance tax', label: 'BPR on AIM and other unlisted-market shares', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.5, L, 'aprBpr')],
  },
  'iht.pensionsInEstate': {
    group: 'Inheritance tax', label: 'Unused pension funds and death benefits in the estate', unit: 'flag',
    knownTo: 2027, projection: flat,
    segments: [
      seg(2026, false, L, 'ihtPensions'),
      seg(2027, true, L, 'ihtPensions', 'Deaths on or after 6 April 2027 (Finance Act 2026); death-in-service benefits excluded'),
    ],
  },
  'iht.annualExemption': {
    group: 'Inheritance tax', label: 'Gifts: annual exemption', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 3000, L, 'ihtGifts', 'Unused amount carries forward one year')],
  },
  'iht.smallGiftsExemption': {
    group: 'Inheritance tax', label: 'Gifts: small gifts per person', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 250, L, 'ihtGifts')],
  },

  // ---------------------------------------------------------------- pensions
  'pensions.annualAllowance': {
    group: 'Pensions', label: 'Annual allowance', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 60000, L, 'ootlar2026')],
  },
  'pensions.moneyPurchaseAnnualAllowance': {
    group: 'Pensions', label: 'Money purchase annual allowance', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 10000, L, 'ootlar2026')],
  },
  'pensions.taperThresholdIncome': {
    group: 'Pensions', label: 'Tapered AA: threshold income', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 200000, L, 'pensionSchemeRates')],
  },
  'pensions.taperAdjustedIncome': {
    group: 'Pensions', label: 'Tapered AA: adjusted income', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 260000, L, 'ootlar2026', '£1 of AA lost per £2 above this')],
  },
  'pensions.taperMinimumAllowance': {
    group: 'Pensions', label: 'Tapered AA: minimum', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 10000, L, 'pensionSchemeRates')],
  },
  'pensions.lumpSumAllowance': {
    group: 'Pensions', label: 'Lump sum allowance (max tax-free cash)', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 268275, L, 'ootlar2026')],
  },
  'pensions.lumpSumDeathBenefitAllowance': {
    group: 'Pensions', label: 'Lump sum and death benefit allowance', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 1073100, L, 'ootlar2026')],
  },
  'pensions.smallPotLimit': {
    group: 'Pensions', label: 'Small pot lump sum: most a pot can be', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 10000, L, 'smallPots', 'Since 27 March 2014. The whole pot is paid out')],
  },
  'pensions.reliefBasicAmount': {
    group: 'Pensions', label: 'Gross contributions relievable with no earnings', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 3600, L, 'pensionTaxRelief', 'Relief-at-source schemes only (£2,880 net). Otherwise relief is capped at 100% of relevant UK earnings')],
  },
  'pensions.normalMinimumPensionAge': {
    group: 'Pensions', label: 'Normal minimum pension age', unit: 'age', knownTo: 2028, projection: flat,
    segments: [
      seg(2026, 55, L, 'minimumPensionAge'),
      seg(2028, 57, L, 'minimumPensionAge', 'From 6 April 2028; some members have a protected lower age'),
    ],
  },
  'pensions.deathBenefitTaxFreeAge': {
    group: 'Pensions', label: 'Age at death before which inherited pensions are paid free of income tax', unit: 'age', knownTo: 2027, projection: flat,
    segments: [seg(2026, 75, L, 'pensionDeathBenefits', 'Death before 75: drawdown and lump sums paid to beneficiaries tax-free (within the LSDBA); at 75 or over, taxed as their income')],
  },
  'pensions.pensionTaxAllowanceThreshold': {
    group: 'Pensions', label: 'Pension Tax Allowance: income up to which the full credit applies', unit: 'gbp',
    knownTo: 2030, projection: flat,
    segments: [
      seg(2026, null, L, 'pensionTaxAllowance', 'Not available before 2027-28'),
      seg(2027, 13037, A, 'pensionTaxAllowance', 'Over State Pension age; up to ~£94 credit, withdrawn £1 per £3 above. 2028-29 and 2029-30 to be uprated (not yet published)'),
      seg(2030, null, A, 'pensionTaxAllowance', 'Ends after 2029-30'),
    ],
  },
  'pensions.pensionTaxAllowanceTaperEnd': {
    group: 'Pensions', label: 'Pension Tax Allowance: income at which the credit is fully withdrawn', unit: 'gbp',
    knownTo: 2030, projection: flat,
    segments: [
      seg(2026, null, L, 'pensionTaxAllowance'),
      seg(2027, 13319, A, 'pensionTaxAllowance'),
      seg(2030, null, A, 'pensionTaxAllowance'),
    ],
  },

  // ---------------------------------------------------------------- State Pension
  'statePension.newFullWeekly': {
    group: 'State Pension', label: 'New State Pension (full rate)', unit: 'gbpWeekly',
    knownTo: 2027, projection: index('tripleLock', 'nearest0.05'),
    segments: [
      seg(2026, 241.3, L, 'newStatePension'),
      seg(2027, 250.7, A, 'benefitRates2027', 'Proposed rate (£13,036.40 a year)'),
    ],
  },
  'statePension.basicFullWeekly': {
    group: 'State Pension', label: 'Basic State Pension (full rate, pre-2016 pensioners)', unit: 'gbpWeekly',
    knownTo: 2026, projection: index('tripleLock', 'nearest0.05'),
    segments: [seg(2026, 184.9, L, 'benefitRates2026')],
  },
  'statePension.deferralIncreasePer9Weeks': {
    group: 'State Pension', label: 'Deferral increase for every 9 weeks put off (new State Pension)', unit: 'rate',
    knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.01, L, 'deferStatePension', 'About 5.8% for each year deferred; the extra rises with CPI')],
  },

  // ---------------------------------------------------------------- ISAs
  'isa.annualLimit': {
    group: 'ISAs', label: 'ISA subscription limit', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 20000, L, 'ootlar2026')],
  },
  'isa.cashLimitUnder65': {
    group: 'ISAs', label: 'Cash ISA limit (under 65)', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 20000, L, 'isaReporting', 'Planned cut to £12,000 from April 2027 was cancelled at Budget 2026')],
  },
  'isa.juniorLimit': {
    group: 'ISAs', label: 'Junior ISA limit', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 9000, L, 'ootlar2026')],
  },
  'isa.lifetimeLimit': {
    group: 'ISAs', label: 'Lifetime ISA limit (part of the ISA limit)', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 4000, L, 'lifetimeIsa', 'Can pay in until age 50')],
  },
  'isa.lifetimeBonusRate': {
    group: 'ISAs', label: 'Lifetime ISA government bonus', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.25, L, 'lifetimeIsa')],
  },
  'isa.lifetimeWithdrawalCharge': {
    group: 'ISAs', label: 'Lifetime ISA withdrawal charge (unauthorised)', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.25, L, 'lifetimeIsa', 'No charge from 60, for a first home, terminal illness or on death')],
  },
  'isa.lifetimeMinContributionAge': {
    group: 'ISAs', label: 'Lifetime ISA: youngest age to pay in', unit: 'age', knownTo: 2026, projection: flat,
    segments: [seg(2026, 18, L, 'lifetimeIsa', 'Age on 6 April in the projection')],
  },
  'isa.lifetimeMaxContributionAge': {
    group: 'ISAs', label: 'Lifetime ISA: no payments in from age', unit: 'age', knownTo: 2026, projection: flat,
    segments: [seg(2026, 50, L, 'lifetimeIsa', 'Age on 6 April in the projection')],
  },
  'isa.lifetimeChargeFreeAge': {
    group: 'ISAs', label: 'Lifetime ISA: withdrawals free of the charge from age', unit: 'age', knownTo: 2026, projection: flat,
    segments: [seg(2026, 60, L, 'lifetimeIsa', 'Age on 6 April in the projection')],
  },

  // ---------------------------------------------------------------- venture capital
  'ventureCapital.eisRate': {
    group: 'Venture capital schemes', label: 'EIS income tax relief', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.3, L, 'ventureCapital')],
  },
  'ventureCapital.eisLimit': {
    group: 'Venture capital schemes', label: 'EIS annual limit', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 1000000, L, 'ventureCapital', '£2m if the excess is in knowledge-intensive companies')],
  },
  'ventureCapital.eisLimitKnowledgeIntensive': {
    group: 'Venture capital schemes', label: 'EIS annual limit incl. knowledge-intensive', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 2000000, L, 'ventureCapital')],
  },
  'ventureCapital.seisRate': {
    group: 'Venture capital schemes', label: 'SEIS income tax relief', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.5, L, 'ventureCapital')],
  },
  'ventureCapital.seisLimit': {
    group: 'Venture capital schemes', label: 'SEIS annual limit', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 200000, L, 'ventureCapital')],
  },
  'ventureCapital.vctRate': {
    group: 'Venture capital schemes', label: 'VCT income tax relief', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.2, L, 'ventureCapital', 'Cut from 30% for shares issued from 6 April 2026')],
  },
  'ventureCapital.vctLimit': {
    group: 'Venture capital schemes', label: 'VCT annual limit', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 200000, L, 'ventureCapital')],
  },
  'ventureCapital.vctHoldingYears': {
    group: 'Venture capital schemes', label: 'VCT minimum holding period', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 5, L, 'ventureCapital', 'Relief is withdrawn on shares sold sooner')],
  },
  'ventureCapital.eisHoldingYears': {
    group: 'Venture capital schemes', label: 'EIS minimum holding period', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 3, L, 'ventureCapital', 'Relief is withdrawn on shares sold sooner, and the gain is chargeable')],
  },
  'ventureCapital.seisHoldingYears': {
    group: 'Venture capital schemes', label: 'SEIS minimum holding period', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 3, L, 'ventureCapital', 'Relief is withdrawn on shares sold sooner, and the gain is chargeable')],
  },

  // ---------------------------------------------------------------- investment bonds (FAT-93)
  'bonds.allowanceRate': {
    group: 'Investment bonds', label: 'Withdrawal allowance a policy year, as a share of each premium', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.05, L, 'ittoia507', 'Built up each insurance year, from the year the premium is paid; unused allowance carries forward')],
  },
  'bonds.allowanceYears': {
    group: 'Investment bonds', label: 'Withdrawal allowance runs for', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 20, L, 'ittoia507', 'Insurance years, counted per premium from the year it is paid')],
  },

  // ---------------------------------------------------------------- student loans
  'studentLoans.plan1Threshold': {
    group: 'Student loans', label: 'Plan 1 repayment threshold', unit: 'gbp', knownTo: 2027, projection: index('rpi', 'nearest5'),
    segments: [seg(2026, 26900, L, 'employers2026'), seg(2027, 28005, A, 'studentLoans2027')],
  },
  'studentLoans.plan2Threshold': {
    group: 'Student loans', label: 'Plan 2 repayment threshold', unit: 'gbp', knownTo: 2029, projection: index('rpi', 'nearest5'),
    segments: [
      seg(2026, 29385, L, 'employers2026'),
      seg(2027, 29385, A, 'studentLoans2027'),
      seg(2028, 29385, A, 'budget2025', 'Maintained to 2029-30 (Budget 2025); RPI from April 2030'),
    ],
  },
  'studentLoans.plan4Threshold': {
    group: 'Student loans', label: 'Plan 4 repayment threshold', unit: 'gbp', knownTo: 2026, projection: index('rpi', 'nearest5'),
    segments: [seg(2026, 33795, L, 'employers2026', '2027-28 figure not yet found')],
  },
  'studentLoans.plan5Threshold': {
    group: 'Student loans', label: 'Plan 5 repayment threshold', unit: 'gbp', knownTo: 2027, projection: index('rpi', 'nearest5'),
    segments: [seg(2026, 25000, L, 'employers2026'), seg(2027, 26025, A, 'studentLoans2027')],
  },
  'studentLoans.postgraduateThreshold': {
    group: 'Student loans', label: 'Postgraduate loan repayment threshold', unit: 'gbp', knownTo: 2027, projection: flat,
    segments: [seg(2026, 21000, L, 'employers2026')],
  },
  'studentLoans.repaymentRate': {
    group: 'Student loans', label: 'Repayment rate (plans 1, 2, 4, 5)', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.09, L, 'employers2026')],
  },
  'studentLoans.postgraduateRepaymentRate': {
    group: 'Student loans', label: 'Postgraduate repayment rate', unit: 'rate', knownTo: 2027, projection: flat,
    segments: [seg(2026, 0.06, L, 'employers2026')],
  },
  'studentLoans.unearnedIncomeThreshold': {
    group: 'Student loans', label: 'Unearned income ignored unless over', unit: 'gbp', knownTo: 2026, projection: flat,
    segments: [seg(2026, 2000, L, 'studentLoanRepayment', 'If over £2,000, ALL unearned income counts, not just the excess (HMRC CSLM16035)')],
  },

  // Interest (FAT-87). Each rate is the one set on 1 September in that tax year (2026 = from
  // 1 September 2026), from the previous March's RPI. A tax year's interest blends the rate set
  // the September before (5/12) with this one (7/12), so the 2025 rates are here for 2026/27.
  // After the published years: the assumed RPI for the year before (the March it's set from),
  // plus any margin. Government caps aren't assumed to continue.
  'studentLoans.plan1InterestRate': {
    group: 'Student loans', label: 'Plan 1 interest rate (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0),
    segments: [
      seg(2025, 0.032, A, 'slcInterestPlan1'),
      seg(2026, 0.041, A, 'studentLoans2027', 'RPI (4.1%), lower than Bank Rate + 1% (4.75%); after 2026/27 Bank Rate isn’t modelled'),
    ],
  },
  'studentLoans.plan2InterestRateMin': {
    group: 'Student loans', label: 'Plan 2 interest rate: lowest, on income at or below the threshold (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0),
    segments: [seg(2025, 0.032, A, 'slcInterestPlan2'), seg(2026, 0.041, A, 'studentLoans2027', 'RPI')],
  },
  'studentLoans.plan2InterestRateMax': {
    group: 'Student loans', label: 'Plan 2 interest rate: highest, while studying and on the highest incomes (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0.03),
    segments: [
      seg(2025, 0.062, A, 'slcInterestPlan2', 'RPI + 3%'),
      seg(2026, 0.06, A, 'studentLoans2027', 'RPI + 3% (7.1%), capped at 6% from 1 September 2026 to 31 August 2027'),
    ],
  },
  'studentLoans.plan2InterestMargin': {
    group: 'Student loans', label: 'Plan 2 interest: most added to the lowest rate, on a sliding scale by income', unit: 'rate', knownTo: 2026, projection: flat,
    segments: [seg(2026, 0.03, A, 'slcInterestPlan2')],
  },
  'studentLoans.plan2InterestUpperThreshold': {
    group: 'Student loans', label: 'Plan 2 interest: income from which the most is added', unit: 'gbp', knownTo: 2026, projection: index('rpi', 'nearest5'),
    segments: [seg(2026, 52885, A, 'slcInterestPlan2', 'Later years not yet announced; assumed to rise with RPI')],
  },
  'studentLoans.plan4InterestRate': {
    group: 'Student loans', label: 'Plan 4 interest rate (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0),
    segments: [
      seg(2025, 0.032, A, 'slcInterestPlan4'),
      seg(2026, 0.041, A, 'repayingWhatYouPay', 'Same rule as Plan 1: RPI or Bank Rate + 1%, whichever is lower'),
    ],
  },
  'studentLoans.plan5InterestRate': {
    group: 'Student loans', label: 'Plan 5 interest rate (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0),
    segments: [seg(2025, 0.032, A, 'slcInterestPlan5'), seg(2026, 0.041, A, 'studentLoans2027', 'RPI')],
  },
  'studentLoans.postgraduateInterestRate': {
    group: 'Student loans', label: 'Postgraduate Loan interest rate (set each 1 September)', unit: 'rate', knownTo: 2026, projection: rpiPlus(0.03),
    segments: [
      seg(2025, 0.062, A, 'slcInterestPostgraduate', 'RPI + 3%'),
      seg(2026, 0.06, A, 'studentLoans2027', 'RPI + 3% (7.1%), capped at 6% from 1 September 2026 to 31 August 2027'),
    ],
  },
  // Write-off (FAT-87), counted from the April repayments were first due
  'studentLoans.plan1WriteOffYears': {
    group: 'Student loans', label: 'Plan 1 written off after (first loan on or after 1 September 2006)', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 25, L, 'studentLoanWriteOff')],
  },
  'studentLoans.plan2WriteOffYears': {
    group: 'Student loans', label: 'Plan 2 written off after', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 30, L, 'studentLoanWriteOff')],
  },
  'studentLoans.plan4WriteOffYears': {
    group: 'Student loans', label: 'Plan 4 written off after', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 30, L, 'studentLoanWriteOff', 'Also at 65 if the first loan was before 1 August 2007, whichever is sooner')],
  },
  'studentLoans.plan5WriteOffYears': {
    group: 'Student loans', label: 'Plan 5 written off after', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 40, L, 'studentLoanWriteOff')],
  },
  'studentLoans.postgraduateWriteOffYears': {
    group: 'Student loans', label: 'Postgraduate Loan written off after', unit: 'years', knownTo: 2026, projection: flat,
    segments: [seg(2026, 30, L, 'studentLoanWriteOff')],
  },
  'studentLoans.writeOffAge': {
    group: 'Student loans', label: 'Older Plan 1 and Plan 4 loans written off at age', unit: 'age', knownTo: 2026, projection: flat,
    segments: [seg(2026, 65, L, 'studentLoanWriteOff', 'Plan 1 first loan before 1 September 2006; Plan 4 before 1 August 2007')],
  },
} as const satisfies Record<string, TaxKeyDef>;

export type TaxKey = keyof typeof TAX_TABLE;
export const TAX_KEYS = Object.keys(TAX_TABLE) as TaxKey[];
