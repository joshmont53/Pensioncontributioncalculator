// The projection engine (FAT-54): project(caseFacts, scenario, settings).
//
// Pure: the same input always gives the same output, nothing is read from
// outside (no clock, no database) and the input isn't changed. Everything
// numeric comes from the resolved settings for the case and scenario.
//
// Years run from the case's first tax year to the last client's final year
// (the timeline, FAT-48). Each year, in order:
//   1. opening   each client's cash reserve opens at last year's closing
//   2. withdrawals  the scenario's DC pension withdrawal plans (FAT-68) take
//                crystallisations, UFPLS and drawdown income from each pot at
//                the start of the year; the scenario's investment sales
//                (FAT-89) come out of general investment accounts, taking
//                their share of the base cost, and the proceeds go to the
//                owners' cash reserves
//   3. growth    defined contribution pensions grow at their rate on what's
//                left, less charges (FAT-67); cash accounts earn interest on
//                their opening balance, which stays in the account (FAT-73);
//                investments grow at a total return on what's left, their
//                yield taxed as dividends and reinvested or paid out (FAT-89);
//                other assets from Phase 5
//   4. flows     incomes, annualised and escalated (FAT-55), State Pension
//                (FAT-63), defined benefit pensions (FAT-64), annuities
//                (FAT-65) and DC withdrawals: pensions and annuities are taxed
//                as non-savings income with no NI; tax-free cash isn't taxed
//   5. tax       income tax on non-savings income (FAT-57) and on savings
//                interest (FAT-72), and National Insurance (FAT-58), per person
//                Pension contributions (FAT-82): salary sacrifice lowers pay for
//                tax and NI, net pay lowers it for income tax. Gross relief at
//                source contributions and Gift Aid extend the basic and higher
//                rate limits and come off adjusted net income; a Gift Aid
//                charge makes the tax up to what the charities claim (FAT-83)
//   6. surplus   net income less outgoings (Gift Aid donations (FAT-83),
//                spending (FAT-100) and mortgage, loan and credit repayments
//                (FAT-101); premiums later in Phase 4), less interest
//                left in cash accounts, less the client's own pension
//                contributions (net pay, relief at source), goes into the
//                person's cash reserve; a shortfall comes out of it, and what
//                it can't cover is shown as unfunded
//   7. closing   pension contributions go into the pots at the end of the
//                year (FAT-82), with the employer's and the provider's top-up;
//                and, in a client's final year, their reserve and DC pensions
//                pass to the surviving client, and their share of a cash
//                account to the other owners or the survivor (estate rules, the tax on
//                inherited pensions and IHT from Phase 8)
// Every figure gets an audit line saying where it came from.
//
// A client's final year (the tax year they reach their age at death) is
// modelled as a full year.

import { resolveConfig, type OverrideRow } from '../config/resolve.js';
import { cpiDeflator, escalationFactor, incomeInYear, ratesFromConfig, type RateLookup } from '../escalation.js';
import { onsAgeAtDeath } from '../lifeExpectancy/index.js';
import { formatMoney } from '../money.js';
import { giftAidCharge, giftAidYear, type GiftAidFacts, type GiftAidYear } from '../contributions/giftAid.js';
import { lisaContributionsYear, lisaSettings, lisaWithdrawalCharge, type LisaYear } from '../contributions/lisa.js';
import { annualAllowanceCharge, annualAllowanceSettings, annualAllowanceYear, CARRY_FORWARD_YEARS, type AnnualAllowanceCharge, type AnnualAllowanceYear, type CarriedYear } from '../contributions/annualAllowance.js';
import { accountPaymentDue, allocatePayments, bondTopUpDue, CASH_ISA_LIMIT_AGE, type AccountPaymentFacts, type BondTopUpFacts, type PaymentClaim, type PaymentPaid } from '../contributions/accountPayments.js';
import { studentLoanSettings, studentLoanText, type StudentLoanFacts, type StudentLoanIncome } from '../studentLoans/repayment.js';
import { STUDENT_LOAN_PLAN_LABELS } from '../schemas/studentLoans.js';
import { initialStudentLoanStates, studentLoanBalanceSettings, studentLoanBalanceText, studentLoansForYear, type StudentLoanBalanceSettings, type StudentLoanStates, type StudentLoanState } from '../studentLoans/balance.js';
import { pensionContributionsYear, type ContributionFacts, type ContributionYear, type EmploymentPay, type PensionContributionsYear } from '../contributions/pension.js';
import type { Case } from '../schemas/cases.js';
import type { EmploymentDetails, IncomeType, IncomeWithDetails, RentalDetails, SelfEmploymentDetails } from '../schemas/incomes.js';
import { isCapitalInflow } from '../schemas/incomes.js';
import type { Person } from '../schemas/people.js';
import type { CasePersonProfile } from '../schemas/profiles.js';
import type { Scenario } from '../schemas/scenarios.js';
import { longDate, statePensionAge, type StatePensionAge } from '../statePension/index.js';
import {
  canAccrueIn, planStatePension, qualifiesForYear, statePensionInYear, statePensionScheme, type SettingLookup, type StatePensionFacts, type StatePensionPlan,
} from '../statePension/income.js';
import { mpaaTrigger, type MpaaStatus } from '../dcPension/mpaa.js';
import { FULL_RATE_YEARS, WEEKS_IN_A_YEAR } from '../statePension/rules.js';
import { ageOn } from '../household.js';
import { AllowanceAccount, NO_ALLOWANCE_FACTS, ufplsBarred, type AllowanceFacts } from '../lumpSumAllowance/index.js';
import { UFPLS_PROTECTED_LUMP_SUM_LIMIT } from '../lumpSumAllowance/rules.js';
import { dbPensionInYear, planDbPension, type DbPensionFacts, type DbPensionPlan } from '../dbPension/income.js';
import { annuityInYear, annuityIsProjected, type AnnuityFacts } from '../annuity/income.js';
import { annuityFirstYearShare, annuityPaymentText, chargeText, priceAnnuity } from '../annuity/purchase.js';
import type { FundingBasis, FundingDrawYear, FundingHeldBack, FundingStepTaken, HouseholdFundingYear, ScenarioFunding } from '../funding/types.js';
import { allocate, orderFor, orderForCustom, tieBreak, type FundingCandidate, type FundingDraw, type FundingPerson } from '../funding/allocate.js';
import { fundingBands } from '../funding/bands.js';
import { strategyFromSetting, type FundingStrategy } from '../funding/strategies.js';
import type { FundingKey } from '../funding/settings.js';
import { addYears, dcGrowthRate, dcPotTotals, growDcPot, pensionAccessFrom, type DcPensionFacts, type DcPotParts, type PensionAccess } from '../dcPension/fund.js';
import { bondTransferKind, bondTransfersForYear, type BondTransferPlan } from '../transfers/bondTransfers.js';
import { investmentTransfersForYear, transferKind, transferOwnersOk, type InvestmentTransferFacts, type InvestmentTransferPlan, type InvestmentTransfersYear, type InvestmentTransferYear, type TransferPlanWrapper } from '../transfers/investmentTransfers.js';
import { dcTransfersForYear, redirectedPot, transferChecks, type DcTransferFacts, type DcTransfersYear } from '../transfers/pensionTransfers.js';
import { firstYearAged, dcStepsForYear, isOccupationalPot, scheduleDcPlan, smallPotBlock, withdrawFromPot, type DcPlanFacts, type DcPlanSchedule, type DcStep, type DcWithdrawalYear } from '../dcPension/withdrawals.js';
import {
  DC_PCLS_FRACTION, NON_OCCUPATIONAL_SMALL_POTS, SMALL_POT_TAX_FREE_FRACTION, UFPLS_TAX_FREE_FRACTION,
} from '../dcPension/rules.js';
import { eventParams, isDcAnnuity, type DcAnnuityParams, isAccountPayment, isAssetSale, isBondTopUp, isBondWithdrawal, isDcWithdrawal, isInvestmentSale, isInvestmentSubscription, isPropertySale, isTransfer, type BondWithdrawalParams, type TransferParams, type InvestmentSaleParams, type InvestmentSubscriptionParams, type PropertySaleParams, type AccountPaymentParams, type BondTopUpParams, type AssetSaleParams } from '../schemas/scenarioEvents.js';
import { disposalDate, privateResidenceRelief, propertyBaseCost, propertySale, type PropertySaleFacts } from '../property/sale.js';
import { applyScenarioChoices, type ScenarioChoice } from './choices.js';
import { FIRST_TAX_YEAR } from '../taxTables/data.js';
import { incomeTaxSettings, SCOTTISH_TAX_WARNING, type IncomeTaxResult, type IncomeTaxSettings } from '../tax/incomeTax.js';
import { savingsTaxSettings, type SavingsTaxResult } from '../tax/savings.js';
import { dividendTaxSettings, type DividendTaxResult } from '../tax/dividends.js';
import { stackedIncomeTax, type AllowanceSplit } from '../tax/stacked.js';
import { capitalGainsTax, cgtSettings, type CgtResult } from '../tax/cgt.js';
import { bondGainsTax, type BondGainsTaxResult } from '../tax/bonds.js';
import { mainRatesAsPropertyRates, propertyTaxSettings, type PropertyTaxResult } from '../tax/property.js';
import { propertyReliefs, type PropertyReliefResult } from '../property/reliefs.js';
import { cashInterest, cashInterestRate, passShare, type CashAccountFacts } from '../cash/accounts.js';
import { propertyBusinessYear, propertyGrowthRate, rentalInYear, type PropertyFacts } from '../property/rental.js';
import type { PropertyOwner, PropertyUse } from '../schemas/properties.js';
import { section24Relief, type Section24Result } from '../property/section24.js';
import { otherAssetGrowth, otherAssetSale, type OtherAssetFacts } from '../other/assets.js';
import { OTHER_ASSET_KIND_LABELS } from '../schemas/otherAssets.js';
import type { CashOwner } from '../schemas/cashAccounts.js';
import { investmentGrowthRate, investmentYear, rebaseOnDeath, salesDue, type InvestmentFacts, type InvestmentSaleFacts } from '../investments/gia.js';
import { isTaxFreeWrapper, isVentureWrapper, type InvestmentOwner } from '../schemas/investments.js';
import type { SubscriptionLot } from '../schemas/subscriptionLots.js';
import { VENTURE_SCHEMES, newSubscriptionLots, rebaseLotsOnDeath, reliefForYear, sellFromLots, ventureSettings, type InvestmentSubscriptionFacts, type VentureLot, type VentureReliefYear, type VentureSalePart, type VentureSettings } from '../investments/ventureCapital.js';
import { addPremium, bondStart, bondWithdrawalsDue, bondYear, initialAllowance, surrenderGain, topSlicingYears, BOND_WRAPPER_NAMES, type BondAllowanceState, type BondChargeableEvent, type BondFacts, type BondSegmentState, type BondWithdrawalFacts } from '../investments/bonds.js';
import type { BondOwner } from '../schemas/bonds.js';
import { nationalInsurance, nationalInsuranceSettings } from '../tax/nationalInsurance.js';
import { settingFlag, settingNumber, settingNumberOrNull } from '../tax/settings.js';
import { tradingProfit } from '../tax/tradingAllowance.js';
import { taxYearLabel, taxYearOf } from '../taxYear.js';
import { buildTimeline, type Timeline } from '../timeline.js';
import { withRetirementEnds } from '../retirement.js';
import { DEFAULT_RISK_LEVEL } from '../risk.js';
import type { Outgoing } from '../schemas/outgoings.js';
import { liabilityRepayments, liabilityYear, startLiability, type LiabilityInput, type LiabilityLumpSum, type LiabilityState } from '../liabilities/schedule.js';
import { LIABILITY_CATEGORY_LABELS } from '../schemas/liabilities.js';
import { premiumInYear, dateAtAge, type InForce, type PolicyFacts } from '../protection/premiums.js';
import { policyTitle, POLICY_TYPE_LABELS, PREMIUM_BASIS_LABELS } from '../schemas/protection.js';
import type { LiabilityChangeParams } from '../schemas/scenarioEvents.js';
import { spendingSchedule, type SpendingChangeFacts, type SpendingItemYear } from '../spending/spending.js';
import type { AssetYear, AuditLine, BoughtAnnuity, DcPensionAssetDetail, LiabilityYear, ProtectionYear, PropertyAssetDetail, CapitalInflowYear, BondGainShare, BondWithdrawalShare, IsaSaleShare, CapitalGainYear, PersonTaxDetail, PersonYear, Projection, ProjectionYear, VentureSaleYear, VentureSubscriptionYear } from './types.js';

export type ProjectPerson = Pick<Person, 'id' | 'firstName' | 'lastName' | 'dateOfBirth' | 'sex' | 'taxResidency' | 'isClient' | 'dateOfDeath' | 'archivedAt'>;

export type ProjectIncome = Pick<
  IncomeWithDetails,
  'id' | 'personId' | 'incomeType' | 'description' | 'amount' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate'
> & {
  employment: Pick<EmploymentDetails, 'bonusAmount'> | null;
  selfEmployment: Pick<SelfEmploymentDetails, 'usesTradingAllowance'> | null;
  /** A rental income's property, void months and expenses (FAT-78). */
  rental?: (Pick<RentalDetails, 'propertyAssetId' | 'voidMonths' | 'annualExpenses'> & Partial<Pick<RentalDetails, 'rentARoom' | 'grossYield'>>) | null;
  /** Ends at the recipient's retirement age in the scenario (FAT-199), in place of endTaxYear. */
  endAtRetirement?: boolean;
};

/** An existing VCT, EIS or SEIS subscription (FAT-98); `assetId` is the investment's id. */
export type SubscriptionLotFacts = Pick<SubscriptionLot, 'id' | 'assetId' | 'subscriptionDate' | 'amount' | 'reliefRate' | 'reliefAmount' | 'claimTaxYear'>;

/** The case's facts, as the repository loads them. */
export interface CaseFacts {
  caseRecord: Pick<Case, 'id' | 'startTaxYear' | 'valuationDate'>;
  people: readonly ProjectPerson[];
  /** Each person's case profile; the lump sum allowance facts (FAT-69) default to none used and no protection. */
  profiles: readonly (Pick<CasePersonProfile, 'personId' | 'ageAtDeath'> & Partial<AllowanceFacts> & Partial<Pick<CasePersonProfile, 'mpaaTriggeredOn' | 'smallPotsTaken' | 'section24FinanceCostsBf' | 'capitalLossesBf' | 'unusedAa1' | 'unusedAa2' | 'unusedAa3'>>)[];
  incomes: readonly ProjectIncome[];
  /** State Pension records (FAT-63); none if left out. */
  statePensions?: readonly StatePensionFacts[];
  /** Defined benefit pensions (FAT-64); none if left out. */
  dbPensions?: readonly DbPensionFacts[];
  /** Annuities already being paid (FAT-65); none if left out. */
  annuities?: readonly AnnuityFacts[];
  /** Defined contribution pensions (FAT-67); none if left out. */
  dcPensions?: readonly DcPensionFacts[];
  /** Cash accounts (FAT-73); none if left out. */
  cashAccounts?: readonly CashAccountFacts[];
  /** Properties (FAT-78); none if left out. Their rental incomes are in `incomes`. */
  properties?: readonly PropertyFacts[];
  /** Investments (FAT-89: general investment accounts); none if left out. Their sales are scenario events. */
  investments?: readonly InvestmentFacts[];
  /** Existing VCT, EIS and SEIS subscriptions (FAT-98), each with its own holding clock; none if left out. New ones are scenario events. */
  subscriptionLots?: readonly SubscriptionLotFacts[];
  /** Investment bonds (FAT-93); none if left out. Their withdrawals are scenario events. */
  bonds?: readonly BondFacts[];
  /** Pension contributions into DC pensions (FAT-82) and Gift Aid donations (FAT-83); none if left out. */
  contributions?: readonly GiftAidFacts[];
  /** Student loans (FAT-86); none if left out. */
  studentLoans?: readonly StudentLoanFacts[];
  /** Spending (FAT-100); none if left out. What a scenario changes is a scenario event. */
  outgoings?: readonly Outgoing[];
  /** Mortgages, loans and credit (FAT-101); none if left out. What a scenario changes is a scenario event. */
  liabilities?: readonly LiabilityInput[];
  /** Protection policies (FAT-104); none if left out. What a scenario changes is a scenario event. */
  protectionPolicies?: readonly PolicyFacts[];
  /** A business, car, art and collectables or something else (FAT-107); none if left out. A sale is a scenario event. */
  otherAssets?: readonly OtherAssetFacts[];
}

/**
 * The scenario's decisions: its identity (for its settings) and its pension
 * choices (FAT-159), which the base scenario never uses. More events and
 * strategies come in later phases.
 */
export type ScenarioDecisions = Pick<Scenario, 'id' | 'caseId'> & {
  isBase?: boolean; events?: readonly ScenarioChoice[]; funding?: ScenarioFunding;
  /** Each person's retirement age in this scenario (FAT-199): its own, else the base scenario's. Person id → age. */
  retirementAges?: Readonly<Record<string, number>>;
};

export interface ProjectionSettings {
  /** Every settings override the case can see (adviser, case and its scenarios); the engine picks the ones for this scenario. */
  overrides: readonly OverrideRow[];
}

/** The id prefix of an automatic draw to cover a shortfall (FAT-115): the sale, withdrawal or pension step it makes. */
export const AUTO_DRAW = 'auto:';

/** The id of a client's cash reserve in the projection's assets. */
const CASH_RESERVE_PREFIX = 'cash-reserve:';
export const cashReserveId = (personId: string) => `${CASH_RESERVE_PREFIX}${personId}`;
/** The id of a cash account in the projection's assets (FAT-73). */
export const cashAccountAssetId = (cashAccountId: string) => `cash-account:${cashAccountId}`;
/** The id of a property in the projection's assets (FAT-78). */
export const propertyAssetId = (propertyId: string) => `property:${propertyId}`;
/** The id of an investment in the projection's assets (FAT-89). */
export const investmentAssetId = (investmentId: string) => `investment:${investmentId}`;
/** The id of a business, car, art or other asset in the projection's assets (FAT-107). */
export const otherAssetId = (id: string) => `other-asset:${id}`;
/** The id of an investment bond in the projection's assets (FAT-93). */
export const bondAssetId = (bondId: string) => `bond:${bondId}`;

/** The working of a chargeable event gain, for the audit trail (FAT-94). */
function bondEventText(e: BondChargeableEvent, wrapperName: string): string {
  if (e.kind === 'excess') {
    return `An excess event at the end of the policy year, ${longDate(e.date)}: ${formatMoney(e.proceeds)} withdrawn across the segments, with ${formatMoney(e.allowance ?? 0)} of allowance available, so a gain of ${formatMoney(e.gain)} (ITTOIA 2005 s507).`;
  }
  const what = e.kind === 'death' ? `The last life assured’s death ends the ${wrapperName} (s484), on its value at the end of the year,`
    : e.kind === 'surrender' ? `Surrendering the ${wrapperName} on ${longDate(e.date)}`
      : `Cashing in ${e.segments} of ${e.segmentsOf} segments on ${longDate(e.date)} (each an equal share of the bond)`;
  const working = `${formatMoney(e.proceeds)} paid out + ${formatMoney(e.withdrawalsBefore)} withdrawn before − ${formatMoney(e.premiums)} premiums − ${formatMoney(e.gainsBefore)} earlier gains`;
  return `${what} gives a gain of ${formatMoney(e.gain)}: ${working} (s491)${e.deficiency > 0 ? `; a loss, with ${formatMoney(e.deficiency)} of it up to the earlier gains (deficiency relief, s539)` : ''}.`;
}
/** The id of a DC pension in the projection's assets; an inherited one adds who inherited it. */
export const dcPensionAssetId = (dcPensionId: string, inheritedBy?: string) => `dc-pension:${dcPensionId}${inheritedBy ? `:inherited-by:${inheritedBy}` : ''}`;

/** How a sale from a VCT, EIS or SEIS holding was worked out, lot by lot (FAT-98). */
function ventureSaleText(parts: readonly VentureSalePart[], scheme: keyof typeof VENTURE_NAMES): string {
  const name = VENTURE_NAMES[scheme];
  const early = parts.filter((q) => q.inPeriod);
  const withdrawn = parts.reduce((t, q) => t + q.withdrawn, 0);
  const cost = parts.reduce((t, q) => t + q.cost, 0);
  const gainText = scheme === 'vct' ? 'A VCT’s gains and losses are exempt (TCGA 1992 s151A).'
    : parts.every((q) => !q.chargeable) ? `The gain is exempt: held for the holding period with the relief kept (TCGA 1992 ${scheme === 'seis' ? 's150E' : 's150A'}).`
      : 'The gain is chargeable to capital gains tax.';
  return `Sold from the oldest subscriptions first (${parts.length} of them), which cost ${formatMoney(cost)}. `
    + (early.length > 0 ? `${early.length === parts.length ? 'All' : `${early.length}`} sold inside the ${name} holding period: ${formatMoney(withdrawn)} of relief withdrawn. ` : '')
    + `${gainText} `;
}

/** What a VCT, EIS or SEIS holding's lots cost (FAT-98), for its base cost; a lot of unknown cost counts as none. */
const lotsCost = (lots: readonly VentureLot[]) => lots.reduce((t, l) => t + (l.costUnknown ? 0 : l.cost * l.held), 0);

/** 0.045 → "4.5%". */
const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`; // not-config: rate as a percentage, to 2 decimal places

const fullName = (p: ProjectPerson) => [p.firstName, p.lastName].filter(Boolean).join(' ');

const FREQUENCY_WORDS: Record<ProjectIncome['frequency'], string> = {
  weekly: 'a week', monthly: 'a month', quarterly: 'a quarter', semi_annual: 'every six months', annual: 'a year', one_off: 'one-off',
};
const ESCALATION_WORDS: Record<ProjectIncome['escalationType'], string> = {
  none: 'level', cpi: 'rising with CPI', rpi: 'rising with RPI', earnings: 'rising with average earnings', salary: 'rising with salary growth', rental: 'rising with rental growth', fixed: 'rising at a fixed rate',
};
const INCOME_WORDS: Record<IncomeType, string> = {
  employment: 'Employment', self_employment: 'Self-employment', partnership: 'Partnership share', company_dividend: 'Company dividends',
  rental: 'Rental income', other_taxable: 'Other taxable income', other_tax_free: 'Tax-free income', gift_received: 'Gift received',
  inheritance_received: 'Inheritance received', protection_payout: 'Protection payout',
};
/** Taxed as non-savings income. Company dividends are taxed as dividends (FAT-76); rental profit is added per owner (FAT-78). */
const NON_SAVINGS: readonly IncomeType[] = ['employment', 'self_employment', 'partnership', 'other_taxable'];

interface PersonPlan {
  person: ProjectPerson;
  ageAtDeath: { age: number; source: 'adviser' | 'ons' } | null;
  spa: StatePensionAge | null;
  incomes: ProjectIncome[];
  /** Gifts, inheritances and protection payouts received (FAT-99): capital, not income. */
  inflows: ProjectIncome[];
  statePension: StatePensionPlan | null;
  dbPensions: DbPensionPlan[];
  annuities: AnnuityFacts[];
  dcPensions: DcPensionFacts[];
  /** Pension contributions into their own DC pensions (FAT-82). */
  contributions: ContributionFacts[];
  /** Gift Aid donations (FAT-83). */
  giftAid: GiftAidFacts[];
  /** Payments into their own Lifetime ISAs (FAT-97). */
  lisaContributions: ContributionFacts[];
  /** Student loans (FAT-86). */
  studentLoans: StudentLoanFacts[];
}

/** A property as the projection runs: its value and owners at the end of last year, and its rental incomes (FAT-78). */
interface PropertyState {
  facts: PropertyFacts;
  assetId: string;
  value: number;
  owners: PropertyOwner[];
  rentals: ProjectIncome[];
  /** The base cost for capital gains tax (null: no purchase price), rebased on a death (FAT-90). */
  cost: number | null;
  /** This scenario's sale of it, if any (FAT-90); once sold, it's gone from later years. */
  sale: PropertySaleFacts | null;
  sold: boolean;
}

/** A business, car, art or other asset as the projection runs: its value, owners and base cost at the end of last year, and its sale (FAT-107). */
interface OtherAssetState {
  facts: OtherAssetFacts;
  assetId: string;
  value: number;
  owners: { personId: string; share: number }[];
  /** The base cost for capital gains tax (null: none entered), rebased on a death. */
  cost: number | null;
  sale: { id: string; year: number; params: AssetSaleParams } | null;
  sold: boolean;
}

/** An investment as the projection runs: its value, base cost and owners at the end of last year, and its sales (FAT-89). */
interface InvestmentState {
  facts: InvestmentFacts;
  /** A Lifetime ISA's holder (FAT-97): once it has passed to someone else on their death, it's no longer a LISA, so no charge. */
  holder: string | null;
  assetId: string;
  value: number;
  cost: number;
  owners: InvestmentOwner[];
  sales: InvestmentSaleFacts[];
  /** A VCT, EIS or SEIS holding's lots (FAT-98): those subscribed so far, and the new subscriptions still to come. */
  lots: VentureLot[];
  pending: VentureLot[];
}

/** An investment bond as the projection runs (FAT-93): its value, owners and allowance at the end of last year, and its withdrawals. */
interface BondState {
  facts: BondFacts;
  assetId: string;
  value: number;
  owners: BondOwner[];
  allowance: BondAllowanceState;
  withdrawals: BondWithdrawalFacts[];
  /** The segments still held, their premiums and their share of all the segments bought (FAT-94). */
  seg: BondSegmentState;
  ended: boolean;
  /** A bond a scenario creates, with no premium until a transfer pays one in (FAT-175): not projected until then. */
  dormant: boolean;
  /** Its premiums came from a transfer, not the case's facts. */
  funded: boolean;
}

/**
 * A person's rental profit for a year (FAT-78): what they receive (rent less voids and expenses), what's taxed as property
 * income, how much less the property allowance or rent-a-room relief made it (FAT-79), the losses set against it, and its lines.
 */
interface RentalIncome {
  profit: number; taxable: number; relief: number; lossUsed: number;
  /** Losses to carry forward if this way of working out the profit is the one used. */
  lossCarriedForward: number;
  /** This year's residential finance costs for Section 24 (FAT-80): nil where the property allowance was used instead of expenses. */
  financeCosts: number;
  lines: AuditLine[];
}
const NO_RENTAL: RentalIncome = { profit: 0, taxable: 0, relief: 0, lossUsed: 0, lossCarriedForward: 0, financeCosts: 0, lines: [] };

/** Tolerance when comparing two ways of working out a person's tax (£). */
const TAX_EPSILON = 1e-7; // not-config: floating point tolerance, not a tax figure
const TAX_SALE_ROUNDS = 50; // not-config(not a tax figure): a Bed and ISA's sale for its tax settles in a handful of rounds
const PENNY = 0.005; // not-config: half a penny, for money comparisons

/** Property uses whose finance costs aren't restricted by Section 24 (only dwellings are, ITTOIA 2005 s272A): an ordinary expense. */
const UNRESTRICTED_USES: readonly PropertyUse[] = ['commercial', 'land']; // not-config(not a tax figure): what the law restricts

const RENT_A_ROOM_WORDS = { full: 'full relief: the rent and its expenses are left out', alternative: 'the alternative method: the rent less the limit, with no expenses' } as const;
const ALLOWANCE_WORDS = { full: 'full relief: the rent and its expenses are left out', partial: 'partial relief: the rent less the allowance, with no expenses' } as const;

/** Notes saying where the property allowance or rent-a-room relief was used, and why (FAT-79). */
function reliefLines(year: number, personId: string, r: PropertyReliefResult): AuditLine[] {
  const lines: AuditLine[] = [];
  const room = r.rentARoom;
  if (room && room.method !== 'expenses') {
    lines.push({
      id: `${year}:note:${personId}:rent-a-room`, category: 'note', personId, amount: room.receipts - room.expenses - room.profit, label: 'Rent-a-room relief',
      explanation: `${formatMoney(room.receipts)} of rent from a room in the home, with ${formatMoney(room.expenses)} of expenses. The limit is ${formatMoney(room.limit)}${room.shared ? ' (halved, as another owner has the rent too)' : ''}; ${RENT_A_ROOM_WORDS[room.method]}, as that gives less profit (ITTOIA 2005 ${room.method === 'full' ? 's793' : 's797'}). Taxable: ${formatMoney(room.profit)}.`,
    });
  }
  const pa = r.propertyAllowance;
  if (pa && pa.method !== 'expenses') {
    lines.push({
      id: `${year}:note:${personId}:property-allowance`, category: 'note', personId, amount: pa.receipts - pa.expenses - pa.profit, label: 'Property allowance',
      explanation: `${formatMoney(pa.receipts)} of rent with ${formatMoney(pa.expenses)} of expenses. The ${formatMoney(pa.allowance)} property allowance gives ${ALLOWANCE_WORDS[pa.method]}, as that's more than the expenses (ITTOIA 2005 ${pa.method === 'full' ? 's783BF' : 's783BH'}). Taxable: ${formatMoney(pa.profit)}.`,
    });
  }
  return lines;
}

const CONTRIBUTION_METHOD_WORDS: Record<ContributionYear['method'], string> = {
  salary_sacrifice: 'salary sacrifice', net_pay: 'net pay', relief_at_source: 'relief at source', employer_only: 'employer only', gift_aid: 'Gift Aid', personal_no_relief: 'personal, no tax relief',
};

/** How a pension contribution was made up (FAT-82). */
function contributionText(c: ContributionYear): string {
  const parts: string[] = [];
  if (c.sacrificed > 0) parts.push(`${formatMoney(c.sacrificed)} of salary given up, paid in by the employer`);
  if (c.method === 'net_pay' && c.employee > 0) parts.push(`${formatMoney(c.employee)} from pay before income tax`);
  if (c.method === 'relief_at_source' && c.employee > 0) {
    parts.push(`${formatMoney(c.clientPays)} paid by the client${c.topUp > 0 ? ` plus ${formatMoney(c.topUp)} of basic rate tax added by the provider` : ''}`);
  }
  const employer = c.employer - c.sacrificed;
  if (employer > 0) parts.push(`${formatMoney(employer)} from the employer`);
  const unrelieved = c.method !== 'salary_sacrifice' && c.unrelieved > 0 ? ` ${formatMoney(c.unrelieved)} of it is over the tax relief limit, so gets no relief.` : '';
  return `${CONTRIBUTION_METHOD_WORDS[c.method][0].toUpperCase()}${CONTRIBUTION_METHOD_WORDS[c.method].slice(1)}: ${parts.join('; ')}. Paid in at the end of the year.${unrelieved}`;
}

/** Notes on a person's pension contributions for the year: net pay relief, NI on salary sacrifice over the cap, and the relief limit (FAT-82). */
function contributionNotes(year: number, person: ProjectPerson, cy: PensionContributionsYear): AuditLine[] {
  const personId = person.id;
  const lines: AuditLine[] = [];
  if (cy.netPayRelief > 0) {
    lines.push({
      id: `${year}:note:${personId}:net-pay`, category: 'note', personId, amount: cy.netPayRelief, label: 'Net pay pension contributions',
      explanation: `Taken off pay before income tax (FA 2004 s193), so relieved at the highest rate paid. National Insurance is still on the full pay.`,
    });
  }
  const overCap = [...cy.payForNi].reduce((t, [job, ni]) => t + ni - (cy.payForTax.get(job) ?? 0), 0);
  if (overCap > 0) {
    lines.push({
      id: `${year}:note:${personId}:salary-sacrifice-ni`, category: 'note', personId, amount: overCap, label: 'Salary sacrifice over the NI cap',
      explanation: `From 6 April 2029 only the first part of salary sacrifice each year is free of National Insurance (the cap setting, per job); ${formatMoney(overCap)} is charged NI as pay. Income tax is still on the lower pay.`,
    });
  }
  if (cy.reliefAtSourceGross > 0) {
    lines.push({
      id: `${year}:note:${personId}:relief-at-source`, category: 'note', personId, amount: cy.reliefAtSourceGross, label: 'Relief at source pension contributions',
      explanation: `${formatMoney(cy.reliefAtSourceGross)} gross given basic rate relief by the provider (FA 2004 s192). Higher and additional rate relief comes from the basic and higher rate limits being extended by the gross amount (s192(4)), and it comes off adjusted net income for the personal allowance taper (ITA 2007 s58).`,
    });
  }
  cy.warnings.forEach((text, k) => lines.push({ id: `${year}:note:${personId}:contribution-limit:${k}`, category: 'note', personId, amount: 0, label: 'Pension contribution relief limit', explanation: text }));
  return lines;
}

const SECTION24_LIMITS = { costs: 'the finance costs', profits: 'the property profits', income: 'adjusted total income' } as const;

/** How the Section 24 reduction was worked out (FAT-80). */
function section24Text(r: Section24Result, applied: number): string {
  const costs = r.broughtForward > 0
    ? `${formatMoney(r.financeCosts)} of finance costs this year and ${formatMoney(r.broughtForward)} brought forward`
    : `${formatMoney(r.financeCosts)} of finance costs`;
  const capped = applied < r.reduction ? ` Only ${formatMoney(applied)} is given, as that is all the income tax due; the rest is lost.` : '';
  const cf = r.carriedForward > 0 ? ` ${formatMoney(r.carriedForward)} of finance costs is carried forward to next year.` : '';
  return `${percent(r.rate)} of the lowest of ${costs} (${formatMoney(r.relievable)}), the property profits (${formatMoney(Math.max(0, r.adjustedProfits))}) `
    + `and adjusted total income (${formatMoney(Math.max(0, r.adjustedTotalIncome))}): ${SECTION24_LIMITS[r.limitedBy]}, so ${formatMoney(r.relieved)} × ${percent(r.rate)} = ${formatMoney(r.reduction)} (ITTOIA 2005 s274AA).${capped}${cf}`;
}

/** How the tax on property income was worked out (FAT-79). */
function propertyText(pt: PropertyTaxResult, separateRates: boolean): string {
  const parts: string[] = [];
  if (pt.personalAllowanceUsed > 0) parts.push(`${formatMoney(pt.personalAllowanceUsed)} covered by the personal allowance`);
  for (const b of pt.bands) if (b.amount > 0) parts.push(`${formatMoney(b.amount)} at ${percent(b.rate)}`);
  const rates = separateRates
    ? 'at the property rates (ITA 2007 s11CA), after other income and before savings and dividends (s16A)'
    : 'at the main rates, after other income';
  return `On ${formatMoney(pt.propertyIncome)} of property income, ${rates}: ${parts.join('; ') || 'nothing to tax'}. No National Insurance on property income.`;
}

/** A cash account as the projection runs: its balance and owners at the end of last year (FAT-73). */
interface CashState {
  facts: CashAccountFacts;
  assetId: string;
  balance: number;
  owners: CashOwner[];
}

/** A DC pension as the projection runs: who holds it and its parts at the end of last year. */
interface PotState {
  assetId: string;
  facts: DcPensionFacts;
  holder: PersonPlan;
  /** The person it was inherited from, if it was. */
  inheritedFrom: PersonPlan | null;
  access: PensionAccess;
  /** The scenario's withdrawal plans for it (FAT-68); none once inherited. */
  plans: DcPlanSchedule[];
  crystallised: number;
  uncrystallised: number;
  /** Tax-free cash taken from it so far in the projection (FAT-110). */
  taxFreeToDate?: { amount: number; firstYear: number; lastYear: number };
  /** The scenario's annuity bought from it (FAT-200), and the tax year it's bought; none once inherited. */
  annuity?: { plan: AnnuityPurchaseFacts; year: number } | null;
}

/** Buying an annuity from a DC pension (FAT-200), as the engine reads it. */
interface AnnuityPurchaseFacts { id: string; dcPensionId: string; trigger: { kind: 'age' | 'tax_year'; value: number }; params: DcAnnuityParams }

function bandsText(r: IncomeTaxResult): string {
  const used = r.bands.filter((b) => b.amount > 0).map((b) => `${formatMoney(b.amount)} at ${percent(b.rate)}`);
  const allowance = r.personalAllowanceLost > 0
    ? `Personal allowance ${formatMoney(r.personalAllowance)} (${formatMoney(r.personalAllowanceLost)} lost to the taper)`
    : `Personal allowance ${formatMoney(r.personalAllowance)}`;
  return used.length ? `${allowance}; ${used.join(', ')}` : `${allowance}; nothing taxable`;
}

function incomeText(i: ProjectIncome, year: number, base: number, rates: RateLookup): string {
  const factor = escalationFactor(i, base, year, rates);
  const how = i.escalationType === 'fixed' ? `rising ${percent(i.escalationRate!)} a year` : ESCALATION_WORDS[i.escalationType];
  const bonus = i.employment && i.employment.bonusAmount > 0 ? ` plus a ${formatMoney(i.employment.bonusAmount)} bonus` : '';
  const escalated = year > base && i.escalationType !== 'none' ? `, × ${factor.toFixed(4)} since ${taxYearLabel(base)}` : ''; // not-config: decimal places shown
  return `${formatMoney(i.amount)} ${FREQUENCY_WORDS[i.frequency]}${bonus} in ${taxYearLabel(base)} money, ${how}${escalated}`;
}

/** Plans each living person: life expectancy, State Pension age and incomes. Data that can't be projected becomes a warning. */
function plan(facts: CaseFacts, warnings: string[]): PersonPlan[] {
  const c = facts.caseRecord;
  // living people, clients first (as on the client page)
  const living = facts.people.filter((p) => !p.archivedAt && !p.dateOfDeath).sort((a, b) => Number(b.isClient) - Number(a.isClient));
  const plans = living.map((person): PersonPlan => {
    const override = facts.profiles.find((pr) => pr.personId === person.id)?.ageAtDeath ?? null;
    const ons = person.dateOfBirth && person.sex ? onsAgeAtDeath(person.dateOfBirth, person.sex, c.valuationDate) : null;
    const ageAtDeath = !person.dateOfBirth ? null : override != null ? { age: override, source: 'adviser' as const } : ons ? { age: ons.ageAtDeath, source: 'ons' as const } : null;
    return { person, ageAtDeath, spa: person.dateOfBirth ? statePensionAge(person.dateOfBirth) : null, incomes: [], inflows: [], statePension: null, dbPensions: [], annuities: [], dcPensions: [], contributions: [], giftAid: [], lisaContributions: [], studentLoans: [] };
  });

  const byId = new Map(plans.map((p) => [p.person.id, p]));
  for (const income of facts.incomes) {
    const label = income.description ? `“${income.description}”` : INCOME_WORDS[income.incomeType].toLowerCase();
    const owner = income.personId ? byId.get(income.personId) : undefined;
    if (income.incomeType === 'rental') {
      continue; // split by its property's owners (FAT-78), in project()
    } else if (!owner) {
      warnings.push(`An income (${label}) belongs to someone who has died or been archived, so it isn’t projected.`);
    } else if (!owner.person.isClient) {
      warnings.push(`An income (${label}) belongs to ${fullName(owner.person)}, who isn’t a client, so it isn’t projected.`);
    } else if (isCapitalInflow(income.incomeType)) {
      owner.inflows.push(income);
    } else {
      owner.incomes.push(income);
    }
  }

  for (const sp of facts.statePensions ?? []) {
    const owner = byId.get(sp.personId);
    if (!owner) {
      warnings.push('A State Pension belongs to someone who has died or been archived, so it isn’t projected.');
    } else if (!owner.person.isClient) {
      warnings.push(`The State Pension of ${fullName(owner.person)}, who isn’t a client, isn’t projected.`);
    } else {
      const scheme = statePensionScheme(owner.person.dateOfBirth, owner.person.sex);
      if (!scheme) {
        warnings.push(`${fullName(owner.person)}’s State Pension isn’t projected: it needs their ${owner.person.dateOfBirth ? 'sex' : 'date of birth'} to tell whether they get the new State Pension.`);
      } else {
        owner.statePension = planStatePension(sp, scheme, owner.spa, c.startTaxYear, fullName(owner.person), warnings);
      }
    }
  }

  for (const db of facts.dbPensions ?? []) {
    const owner = byId.get(db.personId);
    if (!owner) {
      warnings.push(`A defined benefit pension (${db.schemeName}) belongs to someone who has died or been archived, so it isn’t projected.`);
    } else if (!owner.person.isClient) {
      warnings.push(`The ${db.schemeName} pension of ${fullName(owner.person)}, who isn’t a client, isn’t projected.`);
    } else {
      const planned = planDbPension(db, owner.person.dateOfBirth, c.startTaxYear, fullName(owner.person), warnings);
      if (planned) owner.dbPensions.push(planned);
    }
  }

  for (const a of facts.annuities ?? []) {
    const owner = byId.get(a.personId);
    if (!owner) {
      warnings.push(`An annuity (${a.provider}) belongs to someone who has died or been archived, so it isn’t projected.`);
    } else if (!owner.person.isClient) {
      warnings.push(`The ${a.provider} annuity of ${fullName(owner.person)}, who isn’t a client, isn’t projected.`);
    } else if (annuityIsProjected(a, c.startTaxYear, fullName(owner.person), warnings)) {
      owner.annuities.push(a);
    }
  }

  for (const d of facts.dcPensions ?? []) {
    const owner = byId.get(d.personId);
    if (!owner) {
      warnings.push(`A defined contribution pension (${d.provider}) belongs to someone who has died or been archived, so it isn’t projected.`);
    } else if (!owner.person.isClient) {
      warnings.push(`The ${d.provider} pension of ${fullName(owner.person)}, who isn’t a client, isn’t projected.`);
    } else {
      if (taxYearOf(d.valueAsAt) !== c.startTaxYear) {
        warnings.push(`${fullName(owner.person)}’s ${d.provider} pension value is at ${longDate(d.valueAsAt)}, outside ${taxYearLabel(c.startTaxYear)}; it’s used as the value on 6 April ${c.startTaxYear}, so update it if it has changed.`);
      }
      owner.dcPensions.push(d);
    }
  }

  // pension contributions (FAT-82): into a client's own projected pot; Gift Aid donations (FAT-83): a client's;
  // Lifetime ISA payments (FAT-97): into a client's own projected LISA
  for (const c of facts.contributions ?? []) {
    const owner = byId.get(c.personId);
    const what = c.method === 'gift_aid' ? 'A Gift Aid donation' : c.method === 'personal_no_relief' ? 'A Lifetime ISA contribution' : 'A pension contribution';
    if (!owner || !owner.person.isClient) {
      warnings.push(`${what} belongs to someone who isn’t a client, has died or has been archived, so it isn’t projected.`);
    } else if (c.method === 'gift_aid') {
      owner.giftAid.push(c);
    } else if (c.method === 'personal_no_relief') {
      const into = (facts.investments ?? []).find((i) => i.id === c.assetId);
      if (!into || into.wrapper !== 'lisa' || into.owners.length !== 1 || into.owners[0].personId !== c.personId) {
        warnings.push(`A Lifetime ISA contribution of ${fullName(owner.person)}’s goes into a Lifetime ISA that isn’t projected, so it’s left out.`);
      } else {
        owner.lisaContributions.push(c);
      }
    } else if (!owner.dcPensions.some((d) => d.id === c.assetId)) {
      warnings.push(`A pension contribution of ${fullName(owner.person)}’s goes into a pension that isn’t projected, so it’s left out.`);
    } else {
      owner.contributions.push(c);
    }
  }

  // student loans (FAT-86): a client's
  for (const l of facts.studentLoans ?? []) {
    const owner = byId.get(l.personId);
    if (!owner || !owner.person.isClient) warnings.push('A student loan belongs to someone who isn’t a client, has died or has been archived, so it isn’t projected.');
    else owner.studentLoans.push(l);
  }

  for (const p of plans.filter((x) => x.person.isClient)) {
    if (!p.person.dateOfBirth) {
      warnings.push(`${fullName(p.person)} has no date of birth, so their life expectancy and State Pension age aren’t known: they are modelled to the end of the projection and National Insurance is charged every year.`);
    } else if (!p.ageAtDeath) {
      warnings.push(`${fullName(p.person)} has no sex recorded and no age at death set, so their life expectancy isn’t known: they are modelled to the end of the projection.`);
    }
  }
  return plans;
}

interface Earnings { employment: number; selfEmployedProfits: number }
const NO_EARNINGS: Earnings = { employment: 0, selfEmployedProfits: 0 };

/** One person's incomes and tax for a year, and their earnings (for State Pension qualifying years). */
/** A person's gifts, inheritances and protection payouts this year (FAT-99), with an audit line for each. */
function capitalInflowsYear(p: PersonPlan, year: number, base: number, rates: RateLookup, lines: AuditLine[]): CapitalInflowYear[] {
  const out: CapitalInflowYear[] = [];
  for (const income of p.inflows) {
    if (!isCapitalInflow(income.incomeType)) continue;
    const amount = incomeInYear(income, year, base, rates).total;
    if (amount <= 0) continue;
    out.push({ incomeId: income.id, incomeType: income.incomeType, description: income.description, amount });
    lines.push({
      id: `${year}:inflow:${income.id}`, category: 'income', personId: p.person.id, incomeId: income.id, amount,
      label: `${INCOME_WORDS[income.incomeType]}${income.description ? `: ${income.description}` : ''}`,
      explanation: `${incomeText(income, year, base, rates)}. Not income, so not taxed: paid into the cash reserve.`,
    });
  }
  return out;
}

/** What the annual allowance check needs from earlier years and the case (FAT-103). */
interface AnnualAllowanceContext {
  /** Unused allowance carried in, oldest first. */
  carriedIn: CarriedYear[];
  /** A member of a registered pension scheme this year (ruling 2). */
  member: boolean;
  mpaaApplies: boolean;
  /** They have a defined benefit scheme, whose accrual isn't modelled (ruling 1). */
  dbNote: boolean;
}

function annualAllowanceText(a: AnnualAllowanceYear, dbNote: boolean): string {
  const taper = a.taperReduction > 0
    ? ` Tapered by ${formatMoney(a.taperReduction)} to ${formatMoney(a.allowance)}: threshold income ${formatMoney(a.thresholdIncome)} and adjusted income ${formatMoney(a.adjustedIncome)} (FA 2004 s228ZA).`
    : '';
  const cf = a.carryForwardUsed.length > 0
    ? ` ${formatMoney(a.carryForwardUsed.reduce((t, c) => t + c.unused, 0))} of unused allowance carried forward from ${a.carryForwardUsed.map((c) => `${taxYearLabel(c.year)} (${formatMoney(c.unused)})`).join(', ')} covers the rest (FA 2004 s228A).`
    : '';
  const mpaa = a.mpaaExceeded
    ? ` The money purchase annual allowance applies and ${formatMoney(a.input)} is over it, so ${formatMoney(a.input - a.limit)} is excess, which carry forward can’t cover; ${formatMoney(a.unused)} of the alternative annual allowance is unused (FA 2004 s227ZA).`
    : a.mpaaApplies ? ` The money purchase annual allowance of ${formatMoney(a.limit)} applies, and isn’t exceeded.` : '';
  const left = a.excess > 0 ? ` ${formatMoney(a.excess)} is over the allowance: the annual allowance charge is on it.` : ` Within the allowance${a.unused > 0 ? `, with ${formatMoney(a.unused)} unused` : ''}.`;
  const db = dbNote ? ' Defined benefit accrual isn’t modelled, so it adds nothing to the pension input.' : '';
  return `Pension input of ${formatMoney(a.input)} against an annual allowance of ${formatMoney(a.allowance)}.${taper}${mpaa}${cf}${left}${db}`;
}

function annualAllowanceChargeText(excess: number, c: AnnualAllowanceCharge, s: IncomeTaxSettings): string {
  const parts = [
    c.bands.basic > 0 ? `${formatMoney(c.bands.basic)} at ${percent(s.basicRate)}` : '',
    c.bands.higher > 0 ? `${formatMoney(c.bands.higher)} at ${percent(s.higherRate)}` : '',
    c.bands.additional > 0 ? `${formatMoney(c.bands.additional)} at ${percent(s.additionalRate)}` : '',
  ].filter(Boolean).join(', ');
  return `On the ${formatMoney(excess)} over the annual allowance, as the top slice of taxable income (FA 2004 s227): ${parts}. Paid by the client from cash; scheme pays isn’t modelled.`;
}

/** A person's pension contributions for the year (FAT-82), from each employment's pay and their trading profits. */
function contributionsFor(p: PersonPlan, year: number, base: number, rates: RateLookup, cfg: Parameters<typeof incomeTaxSettings>[0]): PensionContributionsYear {
  const inYear = p.incomes.map((income) => ({ income, amount: incomeInYear(income, year, base, rates) }));
  const amounts = inYear.map(({ income, amount }) => ({ income, total: amount.total })).filter((a) => a.total > 0);
  const jobPay = new Map<string, EmploymentPay>(
    inYear.filter(({ income }) => income.incomeType === 'employment').map(({ income, amount }) => [income.id, { salary: amount.regular, bonus: amount.bonus }]),
  );
  const tradingIncomes = amounts.filter((a) => a.income.incomeType === 'self_employment').map((a) => ({ amount: a.total, usesTradingAllowance: a.income.selfEmployment?.usesTradingAllowance ?? false }));
  const tradingAllowance = settingNumber(cfg, 'trading.tradingAllowance');
  return pensionContributionsYear(
    p.contributions, year, base, rates, jobPay,
    tradingProfit(tradingIncomes, tradingAllowance).profit + amounts.filter((a) => a.income.incomeType === 'partnership').reduce((t, a) => t + a.total, 0),
    {
      basicRate: settingNumber(cfg, 'incomeTax.basicRate'),
      reliefBasicAmount: settingNumber(cfg, 'pensions.reliefBasicAmount'),
      salarySacrificeNiCap: settingNumberOrNull(cfg, 'ni.salarySacrificeNicExemptCap'),
    },
  );
}

function personYear(
  p: PersonPlan, year: number, age: number | null, base: number, rates: RateLookup, cfg: Parameters<typeof incomeTaxSettings>[0], lines: AuditLine[],
  pensions: PensionIncome, savings: SavingsIncome, rental: RentalIncome = NO_RENTAL, section24Bf = 0, loans: StudentLoanContext = NO_LOANS,
  capital: CapitalContext = NO_CAPITAL, aa: AnnualAllowanceContext | null = null,
): { py: PersonYear; earnings: Earnings; section24CarriedForward: number; contributions: PensionContributionsYear; giftAid: GiftAidYear; studentLoanStates: StudentLoanStates; capitalLossesCarriedForward: number; annualAllowanceCarriedOut: CarriedYear[] } {
  const personId = p.person.id;
  const aaSettings = aa ? annualAllowanceSettings(cfg) : null;
  /** The annual allowance this year (FAT-103), with this year's pension input and the income tests for the taper. */
  const aaFor = (input: number, thresholdIncome: number, adjustedIncome: number): AnnualAllowanceYear | null => (aa && aaSettings
    ? annualAllowanceYear({ year, input, thresholdIncome, adjustedIncome, mpaaApplies: aa.mpaaApplies, member: aa.member, carriedIn: aa.carriedIn }, aaSettings)
    : null);
  // student loans (FAT-86, FAT-87): repayments capped at what's owed, interest, write-off
  const loansFor = (income: StudentLoanIncome) => loans.balance && p.studentLoans.length > 0
    ? studentLoansForYear({ loans: p.studentLoans, states: loans.states, year, dateOfBirth: p.person.dateOfBirth ?? null, income, repayment: studentLoanSettings(cfg), balance: loans.balance, finalYear: loans.finalYear })
    : null;
  const balanceLines = (sl: ReturnType<typeof loansFor>) => (sl?.balances ?? []).map((b): AuditLine => ({
    id: `${year}:note:${personId}:student-loan:${b.loanId}`, category: 'note', personId, amount: b.closing,
    label: `${STUDENT_LOAN_PLAN_LABELS[b.plan]} balance`, explanation: studentLoanBalanceText(b, year),
  }));
  const withLoans = (py: PersonYear, sl: ReturnType<typeof loansFor>): PersonYear => (sl && sl.balances.length > 0 ? { ...py, studentLoans: sl.balances } : py);
  const inYear = p.incomes.map((income) => ({ income, amount: incomeInYear(income, year, base, rates) }));
  const amounts = inYear.map(({ income, amount }) => ({ income, total: amount.total })).filter((a) => a.total > 0);
  const contrib = contributionsFor(p, year, base, rates, cfg);
  const tradingIncomes = amounts.filter((a) => a.income.incomeType === 'self_employment').map((a) => ({ amount: a.total, usesTradingAllowance: a.income.selfEmployment?.usesTradingAllowance ?? false }));
  const tradingAllowance = settingNumber(cfg, 'trading.tradingAllowance');
  // Gift Aid donations (FAT-83)
  const giftAid = giftAidYear(p.giftAid, year, base, rates, settingNumber(cfg, 'incomeTax.basicRate'));
  const sacrificed = (incomeId: string) => contrib.contributions.filter((c) => c.employmentIncomeId === incomeId).reduce((t, c) => t + c.sacrificed, 0);
  if (amounts.length === 0 && contrib.contributions.length === 0 && pensions.taxable <= 0 && pensions.taxFree <= 0 && savings.taxable <= 0 && savings.taxFree <= 0 && (savings.dividends ?? 0) <= 0 && (savings.isaIncome ?? 0) <= 0 && rental.profit <= 0 && giftAid.paid <= 0 && capital.gains.length === 0 && (capital.bondGains ?? []).length === 0) {
    lines.push(...pensions.lines, ...savings.lines, ...rental.lines);
    // no income, so nothing is repaid, but interest is still added
    const sl = loansFor({ jobs: [], earned: 0, unearned: 0, reliefAtSourceGross: 0, hasTradingOrPropertyIncome: { trading: false, property: false }, higherRateReliefToClaim: false });
    lines.push(...balanceLines(sl));
    // no profits or income: any finance costs wait for a later year (FAT-80)
    // no input and no income: the allowance is all unused (carried forward if a member)
    const aaYear = aaFor(0, 0, 0);
    return {
      py: withLoans({ personId, age, alive: true, grossIncome: 0, tax: 0, netIncome: 0, fundingBasis: noIncomeFundingBasis(cfg) }, sl), earnings: NO_EARNINGS,
      section24CarriedForward: section24Bf + rental.financeCosts, contributions: contrib, giftAid, studentLoanStates: sl?.states ?? loans.states,
      capitalLossesCarriedForward: capital.lossesBroughtForward, annualAllowanceCarriedOut: aaYear?.carriedOut ?? aa?.carriedIn.filter((c) => c.year > year - CARRY_FORWARD_YEARS) ?? [],
    };
  }

  for (const { income, total } of amounts) {
    const given = income.incomeType === 'employment' ? sacrificed(income.id) : 0;
    lines.push({
      id: `${year}:income:${income.id}`, category: 'income', personId, incomeId: income.id, amount: total - given,
      label: `${INCOME_WORDS[income.incomeType]}${income.description ? `: ${income.description}` : ''}`,
      explanation: incomeText(income, year, base, rates) + (given > 0 ? `, less ${formatMoney(given)} given up by salary sacrifice for a pension contribution: ${formatMoney(total - given)}` : ''),
    });
  }
  lines.push(...pensions.lines, ...savings.lines, ...rental.lines);
  const sum = (types: readonly IncomeType[]) => amounts.filter((a) => types.includes(a.income.incomeType)).reduce((t, a) => t + a.total, 0);
  // employment pay after salary sacrifice (FAT-82); NI is on it plus any sacrifice over the NI cap, job by job
  const jobs = amounts.filter((a) => a.income.incomeType === 'employment');
  const employment = jobs.map((a) => contrib.payForTax.get(a.income.id) ?? a.total);
  const employmentForNi = jobs.map((a) => contrib.payForNi.get(a.income.id) ?? a.total);
  const trading = tradingProfit(tradingIncomes, tradingAllowance);
  const partnership = sum(['partnership']);
  // rental profit is property income, taxed after other non-savings income (FAT-79); a loss adds nothing (it's carried forward)
  // net pay contributions come off employment income before income tax (FA 2004 s193)
  const nonSavingsIncome = employment.reduce((t, e) => t + e, 0) - contrib.netPayRelief + trading.profit + partnership + sum(['other_taxable']) + pensions.taxable;
  const grossIncome = amounts.reduce((t, a) => t + a.total, 0) - jobs.reduce((t, a) => t + sacrificed(a.income.id), 0) + pensions.taxable + pensions.taxFree + savings.taxable + savings.taxFree + (savings.dividends ?? 0) + (savings.isaIncome ?? 0) + Math.max(0, rental.profit);

  // company dividends (FAT-76) and investment income (FAT-89)
  const dividends = sum(['company_dividend']) + (savings.dividends ?? 0);
  // relief at source pension contributions (gross, within the relief limit) and grossed up Gift Aid extend the basic and
  // higher rate limits (FA 2004 s192(4), ITA 2007 s414(2)(b)), for property, savings and dividends too, and come off
  // adjusted net income for the allowance taper (ITA 2007 s58 steps 2 and 3) (FAT-83)
  const bandExtension = { reliefAtSource: contrib.reliefAtSourceGross, giftAid: giftAid.gross, total: contrib.reliefAtSourceGross + giftAid.gross };
  const usualSettings = incomeTaxSettings(cfg);
  const stSettings = savingsTaxSettings(cfg);
  const dtSettings = dividendTaxSettings(cfg);
  const rules = { allowancesAgainstOtherIncomeFirst: settingFlag(cfg, 'incomeTax.allowancesAgainstOtherIncomeFirst') };
  /**
   * Income tax on this year's income with `nonSavings` of other non-savings income and the bands extended by `extension`
   * (which also comes off adjusted net income), after any Section 24 reduction. The year's figures use the actual
   * income and extension; the relief figures (FAT-84) compare them with the tax without each contribution.
   */
  // bond chargeable event gains (FAT-95): savings income, the highest part, counted in adjusted net income in full
  const bondGains = capital.bondGains ?? [];
  const totalBondGains = bondGains.reduce((t, g) => t + g.gain, 0);
  const incomeTaxFor = (nonSavings: number, extension: number, gainsInIncome = totalBondGains) => {
    const settings = extension > 0
      ? { ...usualSettings, basicRateLimit: usualSettings.basicRateLimit + extension, additionalRateThreshold: usualSettings.additionalRateThreshold + extension }
      : usualSettings;
    // Scottish taxpayers pay the Scottish rates on property income (ITA 2007 s11A); until Scottish tax is calculated (FAT-36), the main rates
    const property = p.person.taxResidency === 'scotland' ? mainRatesAsPropertyRates(settings) : propertyTaxSettings(cfg);
    // all four kinds of income together (FAT-75, FAT-79): property above other non-savings income, savings above that,
    // dividends on top, the allowance set against them as the law asks; adjusted net income (for the taper) counts them all
    const ani = nonSavings + rental.taxable + savings.taxable + dividends + gainsInIncome - extension;
    const stacked = stackedIncomeTax(
      { nonSavingsIncome: nonSavings, propertyIncome: rental.taxable, savingsIncome: savings.taxable, dividendIncome: dividends, adjustedNetIncome: ani, taxResidency: p.person.taxResidency, incomeAbove: gainsInIncome },
      settings, stSettings, dtSettings, rules, property,
    );
    // Section 24 (FAT-80): a tax reduction on residential finance costs, at the basic rate (the property basic rate from
    // 2027/28), on the lowest of the costs, the property profits and adjusted total income; never more than the tax due
    let s24: Section24Result | null = null;
    let s24Applied = 0;
    if (rental.financeCosts > 0 || section24Bf > 0) {
      const a = stacked.personalAllowance;
      s24 = section24Relief({
        financeCosts: rental.financeCosts, broughtForward: section24Bf, adjustedProfits: rental.taxable,
        // net income less savings and dividends, less the allowances deducted (ITTOIA 2005 s274AA(6))
        adjustedTotalIncome: nonSavings + rental.taxable - (a.nonSavings + a.property + a.savings + a.dividends),
        rate: property.basicRate,
      });
      s24Applied = Math.min(s24.reduction, stacked.tax);
    }
    return { settings, property, ani, stacked, s24, s24Applied, charged: stacked.tax - s24Applied };
  };
  const actual = incomeTaxFor(nonSavingsIncome, bandExtension.total);
  const { settings: itSettings, property: ptSettings, ani: adjustedNetIncome, stacked, s24, s24Applied } = actual;
  const it = stacked.incomeTax;
  const pt = stacked.propertyTax;
  const st = stacked.savingsTax;
  const dt = stacked.dividendTax;
  const niSettings = nationalInsuranceSettings(cfg);
  const ni = nationalInsurance({ taxYear: year, employmentEarnings: employmentForNi, class4Profits: trading.profit + partnership, statePensionAge: p.spa }, niSettings);
  // income tax on the bond gains on top (FAT-95): top-slicing relief ignores Gift Aid (ITTOIA 2005 s535(7))
  const bond: BondGainsTaxResult | null = bondGains.length > 0
    ? bondGainsTax({
      gains: bondGains.map((g) => ({ gain: g.gain, years: g.years, onshore: g.wrapper === 'onshore_bond' })),
      deficiency: bondGains.reduce((t, g) => t + g.deficiency, 0),
      actual: { stacked, settings: itSettings, property: ptSettings, charged: actual.charged },
      forRelief: (g) => { const x = incomeTaxFor(nonSavingsIncome, bandExtension.reliefAtSource, g); return { stacked: x.stacked, settings: x.settings }; },
      savings: stSettings, dividends: dtSettings,
    })
    : null;
  // VCT, EIS and SEIS relief (FAT-98): a Step 6 reduction, after top-slicing and deficiency relief and before the
  // tax treated as paid on onshore bond gains (ITA 2007 s27), never more than the tax; and relief withdrawn on early sales
  const vc = capital.venture;
  let venture: VentureReliefYear | null = null;
  let ventureApplied = 0;
  if (vc && vc.claims.length > 0) {
    venture = reliefForYear(vc.claims, bond ? bond.afterBondReliefs : actual.charged, vc.settings);
    if (bond && venture.reduction > 0) {
      const after = bondGainsTax({
        gains: bondGains.map((g) => ({ gain: g.gain, years: g.years, onshore: g.wrapper === 'onshore_bond' })),
        deficiency: bondGains.reduce((t, g) => t + g.deficiency, 0),
        actual: { stacked, settings: itSettings, property: ptSettings, charged: actual.charged },
        forRelief: (g) => { const x = incomeTaxFor(nonSavingsIncome, bandExtension.reliefAtSource, g); return { stacked: x.stacked, settings: x.settings }; },
        savings: stSettings, dividends: dtSettings, otherReductions: venture.reduction,
      });
      ventureApplied = bond.totalIncomeTax - after.totalIncomeTax;
    } else ventureApplied = venture.reduction;
  }
  const ventureWithdrawn = vc?.withdrawn ?? 0;
  const incomeTaxCharged = actual.charged + (bond?.tax ?? 0) - ventureApplied + ventureWithdrawn;
  // capital gains tax (FAT-91): gains use the basic rate band left after all taxable income (the allowance isn't set
  // against gains; income in the 0% savings, savings allowance and dividend allowance bands still uses up the band)
  const split = stacked.personalAllowance;
  const taxableIncome = Math.max(0, nonSavingsIncome + rental.taxable + savings.taxable + dividends - (split.nonSavings + split.property + split.savings + split.dividends)) + (bond?.slice.taxable ?? 0);
  const cgtS = capital.gains.length > 0 ? cgtSettings(cfg) : null;
  const cgt: CgtResult | null = cgtS
    ? capitalGainsTax({ gains: capital.gains.map((g) => g.gain), lossesBroughtForward: capital.lossesBroughtForward, taxableIncome, basicRateLimit: itSettings.basicRateLimit }, cgtS)
    : null;
  // Gift Aid: the income tax and CGT paid must be at least the basic rate tax the charities claim (ITA 2007 ss423, 424)
  const giftAidChargeAmount = giftAidCharge(giftAid.taxTreatedAsDeducted, incomeTaxCharged + (cgt?.tax ?? 0));

  // The relief each kind of contribution gives (FAT-84): the tax with and without it, taking them in the order they
  // apply. Salary sacrifice and net pay come off pay first; then relief at source, then Gift Aid, extend the bands.
  // Already in the figures above: this says how much of them is relief. The extra relief on relief at source and Gift
  // Aid is what a higher or additional rate taxpayer claims through self-assessment (or a tax code change).
  const sacrificedTotal = jobs.reduce((t, a) => t + sacrificed(a.income.id), 0);
  let relief: PersonTaxDetail['relief'];
  if (sacrificedTotal > 0 || contrib.netPayRelief > 0 || bandExtension.total > 0) {
    const t2 = incomeTaxFor(nonSavingsIncome, 0).charged;
    const t1 = contrib.netPayRelief > 0 ? incomeTaxFor(nonSavingsIncome + contrib.netPayRelief, 0).charged : t2;
    const t0 = sacrificedTotal > 0 ? incomeTaxFor(nonSavingsIncome + contrib.netPayRelief + sacrificedTotal, 0).charged : t1;
    const t3 = bandExtension.giftAid > 0 ? incomeTaxFor(nonSavingsIncome, bandExtension.reliefAtSource).charged : actual.charged;
    const rasYears = contrib.contributions.filter((c) => c.method === 'relief_at_source');
    relief = {
      ...(sacrificedTotal > 0 ? {
        salarySacrifice: {
          amount: sacrificedTotal, incomeTax: t0 - t1,
          ni: nationalInsurance({ taxYear: year, employmentEarnings: jobs.map((a) => a.total), class4Profits: trading.profit + partnership, statePensionAge: p.spa }, niSettings).total - ni.total,
        },
      } : {}),
      ...(contrib.netPayRelief > 0 ? { netPay: { amount: contrib.netPayRelief, incomeTax: t1 - t2 } } : {}),
      ...(bandExtension.reliefAtSource > 0 ? {
        reliefAtSource: {
          paid: rasYears.reduce((t, c) => t + c.clientPays, 0), gross: bandExtension.reliefAtSource,
          basicRateAdded: rasYears.reduce((t, c) => t + c.topUp, 0), higherRate: t2 - t3,
        },
      } : {}),
      ...(bandExtension.giftAid > 0 ? {
        giftAid: { paid: giftAid.paid, gross: giftAid.gross, claimedByCharity: giftAid.taxTreatedAsDeducted, higherRate: t3 - actual.charged },
      } : {}),
    };
  }
  // student loan repayments (FAT-86): through self-assessment when a return is needed, otherwise PAYE job by job
  const sl = loansFor({
    jobs: jobs.map((a, k) => ({ incomeId: a.income.id, label: a.income.description ?? 'a job', pay: employmentForNi[k] })),
    // employment, pension and trading income is earned (reg 29(5)); net pay contributions come off employment income
    earned: employment.reduce((t, e) => t + e, 0) - contrib.netPayRelief + pensions.taxable + trading.profit + partnership,
    unearned: rental.taxable + savings.taxable + dividends + sum(['other_taxable']),
    reliefAtSourceGross: contrib.reliefAtSourceGross,
    hasTradingOrPropertyIncome: { trading: trading.profit + partnership > 0, property: rental.taxable > 0 },
    // a penny or more of higher rate relief (the with-and-without figures can differ by a rounding error)
    higherRateReliefToClaim: (relief?.reliefAtSource?.higherRate ?? 0) >= 0.01 || (relief?.giftAid?.higherRate ?? 0) >= 0.01, // not-config(not a tax figure): a penny
  });
  const studentLoan = sl?.repayments ?? null;
  // the pension annual allowance (FAT-103): input is the gross money purchase contributions; threshold income is net
  // income less gross relief at source contributions plus salary sacrifice (FA 2004 s228ZA); adjusted income is net
  // income plus net pay contributions and employer contributions, salary sacrifice included (s228ZB). Net income is
  // adjusted net income with the gross relief at source contributions and Gift Aid added back (ITA 2007 s58)
  const pensionInput = contrib.contributions.reduce((t, c) => t + c.total, 0);
  const netIncomeForAa = adjustedNetIncome + bandExtension.total;
  const aaYear = aaFor(
    pensionInput,
    netIncomeForAa - contrib.reliefAtSourceGross + sacrificedTotal,
    netIncomeForAa + contrib.netPayRelief + contrib.contributions.reduce((t, c) => t + c.employer, 0),
  );
  const aaCharge: AnnualAllowanceCharge | null = aaYear && aaYear.excess > 0
    ? annualAllowanceCharge(aaYear.excess, {
      taxableIncome, basicRateLimit: itSettings.basicRateLimit, additionalRateThreshold: itSettings.additionalRateThreshold,
      basicRate: itSettings.basicRate, higherRate: itSettings.higherRate, additionalRate: itSettings.additionalRate,
    })
    : null;
  const tax = incomeTaxCharged + giftAidChargeAmount + ni.total + (studentLoan?.total ?? 0) + (aaCharge?.charge ?? 0);
  if (aaYear && (pensionInput > 0 || aaYear.carryForwardAvailable > 0)) {
    lines.push({ id: `${year}:note:${personId}:annual-allowance`, category: 'note', personId, amount: pensionInput, label: aaYear.limitedBy === 'mpaa' ? 'Pension annual allowance (MPAA)' : 'Pension annual allowance', explanation: annualAllowanceText(aaYear, aa!.dbNote) });
  }
  if (aaCharge && aaYear) {
    lines.push({ id: `${year}:tax:${personId}:annual-allowance-charge`, category: 'tax', personId, amount: aaCharge.charge, label: 'Annual allowance charge', explanation: annualAllowanceChargeText(aaYear.excess, aaCharge, itSettings) });
  }

  if (trading.allowanceUsed > 0) {
    lines.push({ id: `${year}:note:${personId}:trading-allowance`, category: 'note', personId, amount: trading.allowanceUsed, label: 'Trading allowance', explanation: `Taken off self-employment receipts marked “no expenses claimed”, leaving taxable profit of ${formatMoney(trading.profit)}.` });
  }
  const others = [pt ? 'property income' : '', st ? 'savings interest' : '', dt ? 'dividends' : ''].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  lines.push({ id: `${year}:tax:${personId}:income-tax`, category: 'tax', personId, amount: it.tax, label: 'Income tax', explanation: `On ${formatMoney(nonSavingsIncome)} of taxable income${others ? ` other than ${others}` : ''}. ${bandsText(it)}.${allowanceSplitText(stacked.personalAllowance, nonSavingsIncome, rental.taxable, it.personalAllowance)}` });
  if (pt) {
    const separate = ptSettings.basicRate !== itSettings.basicRate || ptSettings.higherRate !== itSettings.higherRate || ptSettings.additionalRate !== itSettings.additionalRate;
    lines.push({ id: `${year}:tax:${personId}:property-tax`, category: 'tax', personId, amount: pt.tax, label: 'Income tax on property income', explanation: propertyText(pt, separate) });
  }
  if (st) lines.push({ id: `${year}:tax:${personId}:savings-tax`, category: 'tax', personId, amount: st.tax, label: 'Income tax on savings', explanation: savingsText(st) });
  if (dt) lines.push({ id: `${year}:tax:${personId}:dividend-tax`, category: 'tax', personId, amount: dt.tax, label: 'Income tax on dividends', explanation: dividendText(dt) });
  if (s24) lines.push({ id: `${year}:tax:${personId}:finance-cost-relief`, category: 'tax', personId, amount: -s24Applied, label: 'Finance cost relief (Section 24)', explanation: section24Text(s24, s24Applied) });
  if (bond) lines.push({ id: `${year}:tax:${personId}:bond-gains-tax`, category: 'tax', personId, amount: bond.tax, label: 'Income tax on bond gains', explanation: bondGainsTaxText(bond) });
  if (venture && venture.byLot.length > 0) {
    const schemes = VENTURE_SCHEMES.filter((k) => vc!.claims.some((c) => c.scheme === k));
    const text = schemes.map((k) => `${VENTURE_NAMES[k]}: ${formatMoney(venture!.byScheme[k].due)} due, ${formatMoney(venture!.byScheme[k].given)} given`).join('; ');
    const lost = venture.byLot.reduce((t, l) => t + l.due - l.given, 0);
    lines.push({
      id: `${year}:tax:${personId}:venture-relief`, category: 'tax', personId, amount: -ventureApplied, label: 'Venture capital relief',
      explanation: `${text}, at each subscription’s rate on up to the yearly limit (ITA 2007 ss158, 261, 257AB). It comes off income tax and can’t make it less than nil`
        + `${lost > 0.005 ? `, so ${formatMoney(lost)} is lost (it isn’t carried forward)` : ''}${bond && ventureApplied < venture.reduction - 0.005 ? `; it uses up tax the bond gains’ tax treated as paid would have covered, so it takes ${formatMoney(ventureApplied)} off` : ''}.`, // not-config: half a penny, a rounding tolerance
    });
    venture.warnings.forEach((w, k) => lines.push({ id: `${year}:note:${personId}:venture-relief:${k}`, category: 'note', personId, amount: 0, label: 'Venture capital relief', explanation: w }));
  }
  if (ventureWithdrawn > 0) {
    lines.push({
      id: `${year}:tax:${personId}:venture-relief-withdrawn`, category: 'tax', personId, amount: ventureWithdrawn, label: 'Venture capital relief withdrawn',
      explanation: `Shares sold inside their holding period: the relief given on them is withdrawn, up to the relief rate × what they were sold for (ITA 2007 ss209, 266, 257FA). Charged as income tax; HMRC assesses it for the year the relief was given, but it’s shown here, when the shares are sold.`,
    });
  }
  if (cgt) lines.push({ id: `${year}:tax:${personId}:capital-gains-tax`, category: 'tax', personId, amount: cgt.tax, label: 'Capital gains tax', explanation: cgtText(cgt) });
  if (giftAidChargeAmount > 0) {
    lines.push({
      id: `${year}:tax:${personId}:gift-aid-charge`, category: 'tax', personId, amount: giftAidChargeAmount, label: 'Gift Aid tax charge',
      explanation: `The charities claim ${formatMoney(giftAid.taxTreatedAsDeducted)} of basic rate tax on ${formatMoney(giftAid.gross)} of Gift Aid donations (grossed up), but only ${formatMoney(Math.max(0, incomeTaxCharged + (cgt?.tax ?? 0)))} of income tax${cgt ? ' and capital gains tax' : ''} is due: the difference is charged (ITA 2007 ss423, 424). Check the donations should be Gift Aided.`,
    });
  }
  if (ni.class1.total > 0) {
    const jobs = ni.class1.jobs.length;
    lines.push({
      id: `${year}:tax:${personId}:ni-class1`, category: 'tax', personId, amount: ni.class1.total, label: 'National Insurance (employee, Class 1)',
      explanation: `On ${jobs === 1 ? 'one job' : `${jobs} jobs`}${ni.class1.annualMaximumReduction > 0 ? `, reduced by ${formatMoney(ni.class1.annualMaximumReduction)} to the annual maximum for more than one job` : ''}.`,
    });
  }
  if (ni.class4.total > 0) {
    lines.push({
      id: `${year}:tax:${personId}:ni-class4`, category: 'tax', personId, amount: ni.class4.total, label: 'National Insurance (self-employed, Class 4)',
      explanation: `On profits of ${formatMoney(ni.class4.profits)}${ni.class4.annualMaximumReduction > 0 ? `, reduced by ${formatMoney(ni.class4.annualMaximumReduction)} because Class 1 was paid too (annual maximum)` : ''}.`,
    });
  }
  if (studentLoan) {
    lines.push({ id: `${year}:tax:${personId}:student-loan`, category: 'tax', personId, amount: studentLoan.total, label: 'Student loan repayments', explanation: studentLoanText(studentLoan) });
  }
  lines.push(...balanceLines(sl));
  if (giftAid.donations.length > 0) {
    lines.push({
      id: `${year}:note:${personId}:gift-aid`, category: 'note', personId, amount: giftAid.gross, label: 'Gift Aid donations',
      explanation: `${giftAid.donations.map((d) => `${formatMoney(d.paid)} to ${d.charityName ?? 'charity'}`).join(', ')}: ${formatMoney(giftAid.paid)} paid, ${formatMoney(giftAid.gross)} grossed up at the basic rate. The charities claim ${formatMoney(giftAid.taxTreatedAsDeducted)} (ITA 2007 s414).`,
    });
  }
  if (bandExtension.total > 0) {
    const why = [bandExtension.reliefAtSource > 0 ? `${formatMoney(bandExtension.reliefAtSource)} of relief at source pension contributions (FA 2004 s192(4))` : '', bandExtension.giftAid > 0 ? `${formatMoney(bandExtension.giftAid)} of Gift Aid (ITA 2007 s414(2)(b))` : ''].filter(Boolean).join(' and ');
    lines.push({
      id: `${year}:note:${personId}:band-extension`, category: 'note', personId, amount: bandExtension.total, label: 'Tax bands extended',
      explanation: `The basic rate band is ${formatMoney(itSettings.basicRateLimit)} (${formatMoney(usualSettings.basicRateLimit)} extended by ${formatMoney(bandExtension.total)}) and the additional rate starts at ${formatMoney(itSettings.additionalRateThreshold)}, for the gross ${why}: that gives the higher and additional rate relief. Adjusted net income for the personal allowance taper is ${formatMoney(adjustedNetIncome)}, after taking them off (ITA 2007 s58).`,
    });
  }
  const notes = [...it.warnings, ...trading.warnings, ...ni.notes];
  notes.forEach((text, k) => lines.push({ id: `${year}:note:${personId}:${k}`, category: 'note', personId, amount: 0, label: 'Note', explanation: text }));

  return {
    py: withLoans({
      personId, age, alive: true, grossIncome, tax, netIncome: grossIncome - tax,
      ...(aaYear && (pensionInput > 0 || aaYear.carryForwardAvailable > 0 || aaYear.mpaaApplies)
        ? { annualAllowance: { ...aaYear, charge: aaCharge?.charge ?? 0, chargeBands: aaCharge?.bands ?? { basic: 0, higher: 0, additional: 0 }, dbNote: aa!.dbNote } } : {}),
      ...(cgt ? { capitalGainsTax: cgt.tax } : {}),
      // for the shortfall funding limits and each draw's net per £1 (FAT-114)
      fundingBasis: (() => {
        const c = cgtS ?? cgtSettings(cfg);
        return {
          taxableIncome: nonSavingsIncome + rental.taxable + savings.taxable + dividends + totalBondGains,
          fromDraws: (pensions.autoTaxable ?? 0) + bondGains.reduce((t, g) => t + (g.fromDraws ?? 0), 0),
          personalAllowance: it.personalAllowance, fullPersonalAllowance: it.fullPersonalAllowance,
          personalAllowanceIncomeLimit: itSettings.personalAllowanceIncomeLimit, adjustedNetIncome,
          basicRateLimit: itSettings.basicRateLimit, additionalRateThreshold: itSettings.additionalRateThreshold,
          basicRate: itSettings.basicRate, higherRate: itSettings.higherRate, additionalRate: itSettings.additionalRate,
          gains: capital.gains.reduce((t, g) => t + g.gain, 0),
          gainsFromDraws: capital.gains.filter((g) => g.saleId.startsWith(AUTO_DRAW)).reduce((t, g) => t + g.gain, 0),
          annualExemptAmount: c.annualExemptAmount, cgtBasicRate: c.basicRate, cgtHigherRate: c.higherRate,
        };
      })(),
      taxDetail: {
        ...(cgt ? { capitalGainsTax: cgt, capitalGainsTaxSettings: cgtS! } : {}), incomeTax: it, incomeTaxSettings: itSettings, nationalInsurance: ni, nationalInsuranceSettings: niSettings, ...(st ? { savingsTax: st, savingsTaxSettings: stSettings } : {}),
        ...(dt ? { dividendTax: dt, dividendTaxSettings: dtSettings } : {}),
        ...(pt ? { propertyTax: pt, propertyTaxSettings: ptSettings } : {}),
        ...(s24 ? { section24: { ...s24, applied: s24Applied } } : {}),
        personalAllowanceSplit: stacked.personalAllowance,
        ...(bandExtension.total > 0 ? { bandExtension } : {}),
        ...(giftAid.donations.length > 0 ? { giftAid: { ...giftAid, charge: giftAidChargeAmount } } : {}),
        ...(relief ? { relief } : {}),
        ...(bond ? { bondGains: bond } : {}),
        ...(venture || ventureWithdrawn > 0 ? { ventureCapital: { ...(venture ?? noVentureRelief()), applied: ventureApplied, withdrawn: ventureWithdrawn } } : {}),
        ...(studentLoan ? { studentLoan } : {}),
      },
      ...(venture ? { ventureRelief: venture } : {}),
      ...(ventureWithdrawn > 0 ? { ventureReliefWithdrawn: ventureWithdrawn } : {}),
    }, sl),
    // earnings for State Pension qualifying years: what NI is charged on
    earnings: { employment: employmentForNi.reduce((t, e) => t + e, 0), selfEmployedProfits: trading.profit + partnership },
    annualAllowanceCarriedOut: aaYear?.carriedOut ?? aa?.carriedIn.filter((c) => c.year > year - CARRY_FORWARD_YEARS) ?? [],
    section24CarriedForward: s24?.carriedForward ?? 0,
    contributions: contrib,
    giftAid,
    studentLoanStates: sl?.states ?? loans.states,
    capitalLossesCarriedForward: cgt ? cgt.lossesCarriedForward : capital.lossesBroughtForward,
  };
}

/** A person's capital gains going into personYear (FAT-91): their share of each sale this year, and losses brought forward. */
interface CapitalContext {
  gains: readonly CapitalGainYear[]; lossesBroughtForward: number; bondGains?: readonly BondGainShare[];
  /** VCT, EIS and SEIS (FAT-98): the lots claimed this year, the relief withdrawn on this year's sales, and the settings. */
  venture?: { claims: readonly VentureLot[]; withdrawn: number; settings: VentureSettings };
}
const VENTURE_NAMES = { vct: 'VCT', eis: 'EIS', seis: 'SEIS' } as const;
const noVentureRelief = (): VentureReliefYear => ({ reduction: 0, byLot: [], byScheme: { vct: { due: 0, given: 0 }, eis: { due: 0, given: 0 }, seis: { due: 0, given: 0 } }, warnings: [] });
const NO_CAPITAL: CapitalContext = { gains: [], lossesBroughtForward: 0 };

/**
 * "£50,000 of bond gains as the highest part of income: £1,000 in the savings allowance, £49,000 at 40%. Top-slicing
 * relief £4,616 …; £10,000 treated as paid (20%, onshore) …"
 */
function bondGainsTaxText(b: BondGainsTaxResult): string {
  const s = b.slice;
  const parts = [
    s.personalAllowanceUsed > 0 ? `${formatMoney(s.personalAllowanceUsed)} in the personal allowance left` : '',
    s.startingRate.amount > 0 ? `${formatMoney(s.startingRate.amount)} at the ${percent(s.startingRate.rate)} starting rate for savings` : '',
    s.personalSavingsAllowance.amount > 0 ? `${formatMoney(s.personalSavingsAllowance.amount)} in the personal savings allowance` : '',
    ...s.bands.filter((x) => x.amount > 0).map((x) => `${formatMoney(x.amount)} at ${percent(x.rate)}`),
  ].filter(Boolean);
  const t = b.topSlicing;
  const text = [
    `${formatMoney(b.gains)} of chargeable event gains, savings income taxed as the highest part of income (ITTOIA 2005 s465A, ITA 2007 s1012)${parts.length > 0 ? `: ${parts.join(', ')}` : ''}, ${formatMoney(s.tax)} of tax.`,
    t.relief > 0
      ? `Top-slicing relief ${formatMoney(t.relief)} (ss535-537): the tax on the gains less ${percent(t.rate)} of them is ${formatMoney(t.totalLiability)}; on the annual equivalent of ${formatMoney(t.annualEquivalent)} (each gain over its complete years), ${formatMoney(t.slice.tax - t.rate * t.annualEquivalent)}, × ${formatMoney(b.gains)} ÷ ${formatMoney(t.annualEquivalent)} = ${formatMoney(t.relievedLiability)}`
        + `${t.relief < t.worked - 0.005 ? `; the difference, ${formatMoney(t.worked)}, is capped at the tax on the gains less the tax treated as paid on them, so it doesn’t reach the tax on other income` : ''}.` // not-config(not a tax figure): half a penny
      : t.worked > 0
        ? 'No top-slicing relief: the tax treated as paid already covers the tax on the gains, and the relief doesn’t reach the tax on other income.'
        : 'No top-slicing relief: the slice is taxed no lower than the whole.',
    b.deficiency && b.deficiency.relief > 0
      ? `Deficiency relief ${formatMoney(b.deficiency.relief)} (s539): ${b.deficiency.parts.map((x) => `${formatMoney(x.amount)} of ${x.what} at ${percent(x.to)} instead of ${percent(x.from)}`).join(', ')}.`
      : '',
    b.taxTreatedAsPaid.amount > 0
      ? `Tax at ${percent(b.taxTreatedAsPaid.rate)} is treated as paid on the ${formatMoney(b.onshoreGains)} of onshore gains (s530): ${formatMoney(b.taxTreatedAsPaid.amount)}, of which ${formatMoney(b.taxTreatedAsPaid.used)} is used${b.taxTreatedAsPaid.used < b.taxTreatedAsPaid.amount - 0.005 ? ' (the rest isn’t repayable)' : ''}.` // not-config(not a tax figure): half a penny
      : 'Offshore: no tax is treated as paid.',
    `Income tax for the year goes from ${formatMoney(b.otherIncomeTax)} to ${formatMoney(b.totalIncomeTax)}.`,
  ];
  return text.filter(Boolean).join(' ');
}

/** "£20,000 of gains less £3,000 annual exempt amount: £5,000 at 18% and £12,000 at 24%." */
function cgtText(c: CgtResult): string {
  const parts = [
    `${formatMoney(c.gains)} of gains`,
    c.losses > 0 ? `less ${formatMoney(Math.min(c.losses, c.gains))} of this year’s losses` : '',
    c.broughtForwardUsed > 0 ? `less ${formatMoney(c.broughtForwardUsed)} of losses brought forward` : '',
    c.exemptUsed > 0 ? `less ${formatMoney(c.exemptUsed)} of the ${formatMoney(c.annualExemptAmount)} annual exempt amount` : '',
  ].filter(Boolean).join(' ');
  const rates = [c.basic, c.higher].filter((x) => x.amount > 0).map((x) => `${formatMoney(x.amount)} at ${percent(x.rate)}`).join(' and ');
  const taxed = c.taxableGains > 0
    ? `: ${formatMoney(c.taxableGains)} taxable, ${rates} (${formatMoney(c.basicRateBandLeft)} of the basic rate band was left after income)`
    : ': nothing taxable';
  const cf = c.lossesCarriedForward > 0 ? ` ${formatMoney(c.lossesCarriedForward)} of losses carried forward.` : '';
  return `${parts}${taxed}.${cf}`;
}

/** A person's student loans going into personYear (FAT-87): each loan's state, the year's balance settings, and whether it's their last year. */
interface StudentLoanContext { states: StudentLoanStates; balance: StudentLoanBalanceSettings | null; finalYear: boolean }
const NO_LOANS: StudentLoanContext = { states: new Map<string, StudentLoanState>(), balance: null, finalYear: false };

/** A person's pension income for a year: taxable pensions, tax-free cash, and their lines. */
/** `autoTaxable`: of `taxable`, from this year's automatic draws to cover a shortfall (FAT-115). */
interface PensionIncome { taxable: number; taxFree: number; lines: AuditLine[]; autoTaxable?: number }

/**
 * A person's income from the household's own savings and investments for a year: savings interest (FAT-73), taxable
 * or tax-free (cash ISAs), and dividends from investments (FAT-89), with their lines.
 */
/** `taxFree` is cash ISA interest (it stays in the accounts); `isaIncome` a stocks and shares ISA's yield (FAT-167), paid out or reinvested. */
interface SavingsIncome { taxable: number; taxFree: number; dividends?: number; isaIncome?: number; lines: AuditLine[] }
const NO_SAVINGS: SavingsIncome = { taxable: 0, taxFree: 0, lines: [] };

/** How the tax on savings interest was worked out (FAT-72). */
function savingsText(st: SavingsTaxResult): string {
  const parts: string[] = [];
  if (st.personalAllowanceUsed > 0) parts.push(`${formatMoney(st.personalAllowanceUsed)} covered by the personal allowance`);
  if (st.startingRate.amount > 0) parts.push(`${formatMoney(st.startingRate.amount)} at the ${percent(st.startingRate.rate)} starting rate for savings`);
  const psa = st.personalSavingsAllowance;
  if (psa.amount > 0) parts.push(`${formatMoney(psa.amount)} in the ${formatMoney(psa.allowance)} personal savings allowance`);
  for (const b of st.bands) if (b.amount > 0) parts.push(`${formatMoney(b.amount)} at ${percent(b.rate)}`);
  const which = psa.tier === 'basic' ? 'no income reaches the higher rate' : psa.tier === 'higher' ? 'some income reaches the higher rate' : 'some income reaches the additional rate';
  return `On ${formatMoney(st.savingsIncome)} of savings interest, taxed after other income: ${parts.join('; ') || 'nothing to tax'}. The personal savings allowance is ${formatMoney(psa.allowance)} because ${which}.`;
}

/** How the tax on dividends was worked out (FAT-76). */
function dividendText(dt: DividendTaxResult): string {
  const parts: string[] = [];
  if (dt.personalAllowanceUsed > 0) parts.push(`${formatMoney(dt.personalAllowanceUsed)} covered by the personal allowance`);
  if (dt.dividendAllowance.amount > 0) parts.push(`${formatMoney(dt.dividendAllowance.amount)} in the ${formatMoney(dt.dividendAllowance.allowance)} dividend allowance (0%, but it uses up band)`);
  for (const b of dt.bands) if (b.amount > 0) parts.push(`${formatMoney(b.amount)} at ${percent(b.rate)}`);
  return `On ${formatMoney(dt.dividendIncome)} of dividends, taxed after all other income: ${parts.join('; ') || 'nothing to tax'}. No National Insurance on dividends.`;
}

/**
 * Said when the personal allowance isn't simply set against non-savings
 * income (other income, then property income) first: some goes against
 * savings or dividends because that gives less tax (ITA 2007 s25(2)). Empty
 * in the usual case.
 */
function allowanceSplitText(split: AllowanceSplit, nonSavingsIncome: number, propertyIncome: number, allowance: number): string {
  const usual = Math.min(allowance, nonSavingsIncome + propertyIncome);
  if (split.nonSavings + split.property >= usual - 0.005) return ''; // not-config: half a penny, a rounding tolerance
  const against = [split.savings > 0 ? `${formatMoney(split.savings)} against savings interest` : '', split.dividends > 0 ? `${formatMoney(split.dividends)} against dividends` : ''].filter(Boolean).join(' and ');
  const here = propertyIncome > 0 ? `${formatMoney(split.nonSavings)} of the allowance is set against this income and ${formatMoney(split.property)} against property income` : `${formatMoney(split.nonSavings)} of the allowance is set against this income`;
  return ` Only ${here}, with ${against}, as that gives less tax (ITA 2007 s25).`;
}

/** Defined benefit pensions paid in a year, and any tax-free cash as one starts. */
function dbPensionsYear(p: PersonPlan, year: number, settings: SettingLookup, rates: RateLookup, warnings: string[], allowance: AllowanceAccount): PensionIncome {
  const out: PensionIncome = { taxable: 0, taxFree: 0, lines: [] };
  const personId = p.person.id;
  // worked out in start date order, so tax-free cash uses up the Lump Sum Allowance in the order it's paid; listed as entered
  const paid = new Map<DbPensionPlan, ReturnType<typeof dbPensionInYear>>();
  for (const plan of [...p.dbPensions].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''))) {
    paid.set(plan, dbPensionInYear(plan, year, settings, rates, FIRST_TAX_YEAR, warnings, fullName(p.person), allowance));
  }
  for (const plan of p.dbPensions) {
    const r = paid.get(plan)!;
    const id = plan.facts.id;
    if (r.pension > 0) {
      out.taxable += r.pension;
      out.lines.push({ id: `${year}:income:db-pension:${id}`, category: 'income', personId, dbPensionId: id, amount: r.pension, label: `DB pension: ${plan.facts.schemeName}`, explanation: r.explanation });
    }
    if (r.lumpSum > 0) {
      out.taxFree += r.lumpSum;
      out.lines.push({ id: `${year}:income:db-tax-free-cash:${id}`, category: 'income', personId, dbPensionId: id, amount: r.lumpSum, label: `Tax-free cash: ${plan.facts.schemeName}`, explanation: r.lumpExplanation });
    }
  }
  return out;
}

/** Annuities paid in a year: taxable pension income. */
function annuitiesYear(p: PersonPlan, year: number, rates: RateLookup): PensionIncome {
  const out: PensionIncome = { taxable: 0, taxFree: 0, lines: [] };
  const personId = p.person.id;
  for (const a of p.annuities) {
    const r = annuityInYear(a, year, rates, FIRST_TAX_YEAR);
    if (r.amount > 0) {
      out.taxable += r.amount;
      out.lines.push({ id: `${year}:income:annuity:${a.id}`, category: 'income', personId, annuityId: a.id, amount: r.amount, label: `Annuity: ${a.provider}`, explanation: r.explanation });
    }
  }
  return out;
}

/** The State Pension paid in a year (its income line, or a note when nothing is paid for a reason). */
function statePensionYear(p: PersonPlan, year: number, settings: SettingLookup, rates: RateLookup): { amount: number; lines: AuditLine[] } {
  const lines: AuditLine[] = [];
  const sp = p.statePension;
  if (!sp) return { amount: 0, lines };
  const r = statePensionInYear(sp, year, settings, rates, FIRST_TAX_YEAR);
  const personId = p.person.id;
  if (r.amount > 0) {
    lines.push({ id: `${year}:income:state-pension:${personId}`, category: 'income', personId, statePensionId: sp.facts.id, amount: r.amount, label: 'State Pension', explanation: r.explanation });
  } else if (r.note && (sp.start == null || taxYearOf(sp.start) === year)) {
    lines.push({ id: `${year}:note:${personId}:state-pension`, category: 'note', personId, statePensionId: sp.facts.id, amount: 0, label: 'State Pension', explanation: r.note });
  }
  return { amount: r.amount, lines };
}

/** Adds a qualifying year for a year before State Pension age, from the year's earnings (or credits). */
function accrueStatePension(p: PersonPlan, year: number, earnings: Earnings, cfg: Parameters<typeof incomeTaxSettings>[0], lines: AuditLine[]) {
  const sp = p.statePension;
  if (!sp || sp.years == null || !canAccrueIn(sp, year)) return;
  const test = sp.facts.continueAccruing ? { qualifies: true, reason: 'National Insurance credits or voluntary contributions' } : qualifiesForYear(earnings, cfg);
  if (!test.qualifies) return;
  sp.years += 1;
  lines.push({
    id: `${year}:note:${p.person.id}:state-pension-year`, category: 'note', personId: p.person.id, statePensionId: sp.facts.id, amount: 0,
    label: 'State Pension qualifying year', explanation: `A qualifying year: ${test.reason}. ${sp.years} years so far.`,
  });
}

const PLAN_KINDS = { dc_drawdown: 'drawdown', dc_ufpls: 'UFPLS', dc_tfc_only: 'tax-free cash', dc_small_pot: 'small pot' } as const;

/** Said of tax-free cash cut back by the Lump Sum Allowance. */
const overAllowance = (r: { taxFree: number; taxFreeDue: number }) =>
  r.taxFree < r.taxFreeDue ? ` (of ${formatMoney(r.taxFreeDue)} due: all that was left of the Lump Sum Allowance)` : '';

/** "Ann Smith’s drawdown plan (from 60) for the Acme SIPP pension". */
/** How a bought annuity rises, in words (FAT-200). */
const INCREASE_WORDS: Record<DcAnnuityParams['increase'], (rate: number | null) => string> = {
  none: () => 'level', rpi: () => 'rising with RPI', cpi: () => 'rising with CPI', fixed: (r) => `rising ${percent(r ?? 0)} a year`,
};

/**
 * When an annuity is bought (FAT-200): the tax year given, or the first the member is the age given on 6 April; only
 * within the projection, and only once the pot can be drawn on (never moved later). Warnings say why it isn't.
 */
function scheduleAnnuityPurchase(
  plan: AnnuityPurchaseFacts | undefined, dateOfBirth: string | null, access: PensionAccess, firstProjected: number, lastProjected: number, what: string, warnings: string[],
): { plan: AnnuityPurchaseFacts; year: number } | null {
  if (!plan) return null;
  if (plan.trigger.kind === 'age' && !dateOfBirth) {
    warnings.push(`${what} isn’t bought: it’s at an age, and there’s no date of birth.`);
    return null;
  }
  const year = plan.trigger.kind === 'age' ? firstYearAged(dateOfBirth!, plan.trigger.value) : plan.trigger.value;
  if (year < firstProjected) {
    warnings.push(`${what} isn’t bought: ${taxYearLabel(year)} is before the projection. If it was bought, add it as an annuity in payment.`);
    return null;
  }
  if (year > lastProjected) return null;
  if (!access.from || `${year}-04-06` < access.from) {
    warnings.push(`${what} isn’t bought: the pension can’t be drawn on in ${taxYearLabel(year)}${access.from ? ` (only from ${longDate(access.from)})` : ''}. An annuity is bought when chosen or not at all.`);
    return null;
  }
  return { plan, year };
}

/** The pot step that buys an annuity (FAT-200). */
function annuityStep(plan: AnnuityPurchaseFacts): DcStep {
  const p = plan.params;
  return {
    kind: 'annuity', planId: plan.id,
    portion: p.portion === 'all' ? { kind: 'all' } : p.portion === 'amount' ? { kind: 'amount', amount: p.portionAmount! } : { kind: 'percent', share: p.portionPercent! },
    taxFreeCash: p.taxFreeCash === 'max' ? { kind: 'max' } : p.taxFreeCash === 'amount' ? { kind: 'amount', amount: p.taxFreeCashAmount! } : { kind: 'none' },
  };
}

function planName(plan: DcPlanFacts, person: string, provider: string): string {
  return `${person}’s ${PLAN_KINDS[plan.eventType]} plan (from ${plan.startAge}) for the ${provider} pension`;
}

/**
 * A pot's withdrawal lines for a year: what was crystallised (asset lines),
 * and its tax-free cash and taxable income (income lines, into `income`), with
 * a warning for each plan capped because the pot ran out.
 */
function dcWithdrawalLines(
  pot: PotState, w: DcWithdrawalYear, year: number, lines: AuditLine[], income: PensionIncome,
): { capped: { planId: string; warning: string }[] } {
  const f = pot.facts;
  const personId = pot.holder.person.id;
  const name = fullName(pot.holder.person);
  const capped: { planId: string; warning: string }[] = [];
  const taxFree: string[] = [];
  const taxable: string[] = [];
  const pcls = f.tfcRate ?? DC_PCLS_FRACTION;
  for (const r of w.steps) {
    if (r.step.kind === 'annuity') {
      if (r.taxFree > 0) taxFree.push(`buying an annuity with ${formatMoney(r.amount)}: ${formatMoney(r.taxFree)} (the most is ${percent(pcls)} of the ${formatMoney(r.annuity!.fromUncrystallised)} uncrystallised used, ${formatMoney(r.annuity!.taxFreeMax)})${overAllowance(r)}`);
      lines.push({
        id: `${year}:asset:${pot.assetId}:annuity:${r.step.planId}`, category: 'asset', personId, dcPensionId: f.id, assetId: pot.assetId, amount: r.amount,
        label: `Used to buy an annuity: ${f.provider}`,
        explanation: `${formatMoney(r.amount)} of the pot (${formatMoney(r.annuity!.fromUncrystallised)} uncrystallised, ${formatMoney(r.annuity!.fromCrystallised)} in drawdown): ${formatMoney(r.taxFree)} tax-free cash, ${formatMoney(r.annuity!.purchase)} to the annuity provider.`,
      });
      continue;
    }
    const plan = pot.plans.find((x) => x.plan.id === r.step.planId)?.plan;
    // an automatic draw to cover a shortfall (FAT-115) has no plan of its own
    const auto = r.step.planId.startsWith(AUTO_DRAW);
    const what = plan ? planName(plan, name, f.provider) : `${name}’s ${f.provider} pension, drawn to cover a shortfall`;
    if (r.step.kind === 'crystallise') {
      const short = r.capped ? ` (only ${formatMoney(r.amount)} of the ${formatMoney(r.requested)} asked for was left)` : '';
      const protectedRate = f.tfcRate != null ? ' (the pot’s protected rate)' : '';
      const cash = r.taxFree < r.taxFreeDue
        ? `${percent(pcls)} tax-free cash${protectedRate} would be ${formatMoney(r.taxFreeDue)}, but only ${formatMoney(r.taxFree)} of the Lump Sum Allowance was left, so ${r.taxFree > 0 ? 'that’s paid' : 'none is paid'}`
        : `${percent(pcls)} tax-free cash, ${formatMoney(r.taxFree)}${protectedRate}`;
      lines.push({
        id: `${year}:asset:${pot.assetId}:crystallised:${r.step.planId}`, category: 'asset', personId, dcPensionId: f.id, assetId: pot.assetId, amount: r.amount,
        label: `Crystallised: ${f.provider}`,
        explanation: `${formatMoney(r.amount)} crystallised${short}: ${cash}; ${formatMoney(r.amount - r.taxFree)} into drawdown.`,
      });
      if (r.taxFree > 0) taxFree.push(`${percent(pcls)} of ${formatMoney(r.amount)} crystallised, ${formatMoney(r.taxFree)}${overAllowance(r)}`);
      if (r.capped && !auto) capped.push({ planId: r.step.planId, warning: `${what}: only ${formatMoney(r.amount)} of the ${formatMoney(r.requested)} to crystallise was left in ${taxYearLabel(year)}.` });
      continue;
    }
    const short = r.capped ? `, capped at what was left (${formatMoney(r.requested)} planned)` : '';
    if (r.step.kind === 'small_pot') {
      if (r.amount > 0) {
        const uncrystallised = r.taxFree / SMALL_POT_TAX_FREE_FRACTION;
        const crystallised = r.amount - uncrystallised;
        if (r.taxFree > 0) taxFree.push(`small pot lump sum of ${formatMoney(r.amount)}: ${percent(SMALL_POT_TAX_FREE_FRACTION)} of the ${formatMoney(uncrystallised)} uncrystallised, ${formatMoney(r.taxFree)}, using none of the Lump Sum Allowance`);
        taxable.push(`small pot lump sum of ${formatMoney(r.amount)}, the whole pot: ${formatMoney(r.taxable)}, the taxable ${percent(1 - SMALL_POT_TAX_FREE_FRACTION)} of the uncrystallised part${crystallised > 0 ? ` and all ${formatMoney(crystallised)} crystallised` : ''}; it doesn’t trigger the money purchase annual allowance`);
      }
      continue;
    }
    if (r.step.kind === 'ufpls') {
      if (r.amount > 0) {
        if (r.taxFree > 0) taxFree.push(`UFPLS of ${formatMoney(r.amount)}${auto ? ' to cover the shortfall' : ''}${short}: ${percent(UFPLS_TAX_FREE_FRACTION)}, ${formatMoney(r.taxFree)}${overAllowance(r)}`);
        taxable.push(r.taxFree < r.taxFreeDue
          ? `UFPLS of ${formatMoney(r.amount)}${auto ? ' to cover the shortfall' : ''}${short}: ${formatMoney(r.taxable)}, the ${percent(1 - UFPLS_TAX_FREE_FRACTION)} plus the ${formatMoney(r.taxFreeDue - r.taxFree)} of its tax-free ${percent(UFPLS_TAX_FREE_FRACTION)} the Lump Sum Allowance didn’t cover`
          : `UFPLS of ${formatMoney(r.amount)}${auto ? ' to cover the shortfall' : ''}${short}: the taxable ${percent(1 - UFPLS_TAX_FREE_FRACTION)}, ${formatMoney(r.taxable)}`);
      }
    } else if (r.amount > 0) {
      const rises = r.step.factor !== 1 ? `, × ${Number(r.step.factor.toFixed(6))} with increases since ${taxYearLabel(r.step.firstYear)}` : '';
      taxable.push(`drawdown income of ${formatMoney(r.amount)}${auto ? ' to cover the shortfall' : ''}${rises}${short}`);
    }
    if (r.capped && !auto) {
      const from = r.step.kind === 'ufpls' ? 'uncrystallised' : 'in drawdown (crystallised)';
      capped.push({ planId: r.step.planId, warning: `${what} runs short in ${taxYearLabel(year)}: only ${formatMoney(r.amount)} of the ${formatMoney(r.requested)} planned was left ${from}. Each year after takes what’s left, if anything.` });
    }
  }
  const cap = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;
  if (w.taxFree > 0) {
    income.lines.push({
      id: `${year}:income:dc-tax-free-cash:${f.id}`, category: 'income', personId, dcPensionId: f.id, amount: w.taxFree, label: `Tax-free cash: ${f.provider}`,
      explanation: `${cap(taxFree.join('; '))}. Not taxed.`,
    });
  }
  if (w.taxable > 0) {
    income.lines.push({
      id: `${year}:income:dc-pension:${f.id}`, category: 'income', personId, dcPensionId: f.id, amount: w.taxable, label: `DC pension: ${f.provider}`,
      explanation: `${cap(taxable.join('; '))}. Taxed as pension income, with no National Insurance.`,
    });
  }
  return { capped };
}

/** What a pot's withdrawals took this year (FAT-110), gross, by kind. */
function drawnSummary(w: DcWithdrawalYear): NonNullable<DcPensionAssetDetail['drawn']> {
  const sum = (k: string) => w.steps.filter((r) => r.step.kind === k).reduce((t, r) => t + r.amount, 0);
  return { drawdown: sum('drawdown'), ufpls: sum('ufpls'), smallPot: sum('small_pot'), taxFree: w.taxFree, crystallised: sum('crystallise') };
}

/** Projects a case under one scenario, year by year. */
const SHARE_EPSILON = 0.000001; // not-config: an ownership share this small is none


/**
 * Contributions the clients choose to make (relief at source pension contributions, Lifetime ISA payments, VCT, EIS
 * and SEIS subscriptions, bond top-ups and payments into accounts from cash) are paid only from what's left after
 * spending and tax: income, then the cash reserves (FAT-105). A year whose spending and tax isn't all paid has its
 * contributions cut back, all in the same proportion, by what's unpaid; cutting them changes that year's tax relief and
 * bonuses, and what later years have, so the projection runs again until nothing moves. Net pay pension contributions
 * are taken by the employer, so they're never cut; payments into accounts from surplus already only use the surplus.
 */

export function project(facts: CaseFacts, scenario: ScenarioDecisions, settings: ProjectionSettings): Projection {
  let run = projectOnce(facts, scenario, settings, new Map());
  const settler = new Settler(scenario, run);
  for (let i = 1; i < SETTLE_RUNS; i++) {
    if (!settler.settle(run, i > SETTLE_RUNS * LATE_SHARE)) return withoutFundingInfo(run);
    run = projectOnce(facts, scenario, settings, settler.shares, settler.current());
  }
  const r = withoutFundingInfo(run);
  return { ...r, warnings: [...r.warnings, 'The shortfall funding and the contributions that can be paid didn’t settle, so some years may show a small shortfall, a little too much drawn or too much cut back.'] };
}

const withoutFundingInfo = ({ funding: _, ...rest }: ProjectionRun): Projection => rest;

/** At most this many runs to settle the shortfall funding and the contributions that can be paid; a run takes a few milliseconds. */
const SETTLE_RUNS = 80; // not-config(not a tax figure): a limit on the work, not a rate
/** The share of the runs after which a year that keeps swinging either side of covered keeps the draws that covered it. */
const LATE_SHARE = 0.75; // not-config(not a tax figure): a limit on the work, not a rate

/**
 * The tax position of someone with no income and no gains this year, for the shortfall funding limits (FAT-114): the
 * whole personal allowance, basic rate band and CGT exempt amount are there to use. Without it, a year with no income
 * would never sell to the exempt amount, as there'd be no gains until something was sold.
 */
function noIncomeFundingBasis(cfg: Parameters<typeof incomeTaxSettings>[0]): FundingBasis {
  const it = incomeTaxSettings(cfg);
  const c = cgtSettings(cfg);
  return {
    taxableIncome: 0, fromDraws: 0,
    personalAllowance: it.personalAllowance, fullPersonalAllowance: it.personalAllowance,
    personalAllowanceIncomeLimit: it.personalAllowanceIncomeLimit, adjustedNetIncome: 0,
    basicRateLimit: it.basicRateLimit, additionalRateThreshold: it.additionalRateThreshold,
    basicRate: it.basicRate, higherRate: it.higherRate, additionalRate: it.additionalRate,
    gains: 0, gainsFromDraws: 0,
    annualExemptAmount: c.annualExemptAmount, cgtBasicRate: c.basicRate, cgtHigherRate: c.higherRate,
  };
}

/**
 * Settles each year's automatic draws (FAT-114): the net still to find from the plans is corrected each run by what was
 * still short (or drawn too much), then shared between the plans by the strategy. What the plans can't pay comes from
 * cash below its floors, if the setting allows (§8), and the rest is left unpaid.
 */
/**
 * Settles, run by run, the draws to cover each year's shortfall (FAT-115) and the share of the chosen contributions each
 * year can pay (FAT-105). One pass over the years in order: money a change leaves in the reserves at the end of a year
 * is there at the start of the next, so each year allows for the changes before it, rather than every year correcting
 * for them again in the next run.
 */
class Settler {
  /** Of each year's chosen contributions, the share to pay: 1 when not in the map. */
  shares = new Map<number, number>();
  private readonly need = new Map<number, number>();
  /** Each year's last need and what it left short (less the carry), for the next run's secant step (FAT-117). */
  private readonly tried = new Map<number, { need: number; short: number }>();
  /** Of each year's need, what the plans could pay: what the draws add to the reserves. */
  private readonly met = new Map<number, number>();
  private draws = new Map<number, FundingDraw[]>();
  /** Each year's draws as the order's lines took them (FAT-116). */
  private steps = new Map<number, FundingStepTaken[]>();
  private giveUp = new Set<number>();
  /** Each person's shortfall before any automatic draw (the first run), for the tie-break (§3): stable as the draws settle. */
  private readonly firstShort = new Map<number, Map<string, number>>();

  constructor(private readonly scenario: ScenarioDecisions, first: ProjectionRun) {
    for (const [year, info] of first.funding) this.firstShort.set(year, new Map(info.people.map((p) => [p.personId, p.shortfall])));
  }

  current(): FundingRun {
    return { draws: this.draws, raised: new Map(this.met), giveUpFloors: this.giveUp, steps: this.steps };
  }

  /**
   * Works out the next run's draws and shares from this run; true if they moved. `late`: past three quarters of the runs, when a year
   * that's covered keeps the draws that covered it (FAT-117).
   */
  settle(run: ProjectionRun, late = false): boolean {
    const draws = new Map<number, FundingDraw[]>();
    const steps = new Map<number, FundingStepTaken[]>();
    const giveUp = new Set<number>();
    const shares = new Map(this.shares);
    let moved = false;
    // what this pass's changes to the years before are expected to add to the reserves (above their floors) this year
    let carry = 0;
    for (const y of run.years) {
      const info = run.funding.get(y.year);
      // the reserves above their floors at the end of the year, less what's still short: one or the other
      const f = y.household.funding;
      const floorOf = (id: string) => (f && !f.floorsGivenUp ? f.reserveFloors.find((x) => `${CASH_RESERVE_PREFIX}${x.personId}` === id)?.floor ?? 0 : 0);
      const spare = Math.max(0, y.assets.filter((a) => a.assetId.startsWith(CASH_RESERVE_PREFIX)).reduce((t, a) => t + a.closing - floorOf(a.assetId), 0));
      const slack = spare - y.household.unfundedShortfall;
      let added = carry;
      if (info) {
        const r = this.settleDraws(y.year, info, carry, draws, giveUp, steps, late);
        added += r.added;
        if (r.moved) moved = true;
      }
      // the chosen contributions: cut back when short, paid again from what's left over (never from drawing on plans,
      // which cover only the shortfall before them)
      let expected = slack + added;
      const chosen = y.household.chosenContributions;
      if (chosen && chosen.requested > PENNY) {
        const share = this.shares.get(y.year) ?? 1;
        let paid = chosen.paid;
        if (expected < -PENNY && paid > PENNY) paid = Math.max(0, paid + expected);
        else if (expected > TOP_UP_MIN && paid < chosen.requested - PENNY) paid = Math.min(chosen.requested, paid + expected);
        // nothing to do when the share is already that (what's paid can fall short of it, from what's in the reserves)
        if (Math.abs(paid - chosen.paid) > PENNY && Math.abs(paid - share * chosen.requested) > PENNY) {
          shares.set(y.year, paid / chosen.requested);
          expected -= paid - chosen.paid;
          moved = true;
        }
      }
      carry = Math.max(0, expected) - spare;
    }
    this.draws = draws;
    this.steps = steps;
    this.giveUp = giveUp;
    this.shares = shares;
    return moved;
  }

  /** One year's draws for the next run, given `carry` more in the reserves; and what they're expected to add. */
  private settleDraws(
    year: number, info: YearFundingInfo, carry: number, draws: Map<number, FundingDraw[]>, giveUp: Set<number>, steps: Map<number, FundingStepTaken[]>,
    late: boolean,
  ): { added: number; moved: boolean } {
    // the shortfall as if the reserves kept their floors: what the plans (and then the floors) must pay
    const short = info.short + (info.floorsGivenUp ? info.reserveFloors : 0);
    const before = this.need.get(year) ?? 0;
    const kept = this.draws.get(year);
    // late on, a year that has swung from short to covered, with no more than a sliver over, keeps its draws: the same
    // draws cover it again. Where a need's tax lands on a band's edge, or a cash account's draw moves the next year's,
    // no need leaves it short by nothing, and asking again swings either side of it without end (FAT-117)
    const swung = (this.tried.get(year)?.short ?? 0) > SETTLED;
    if (late && swung && kept && kept.length > 0 && short - carry < -SETTLED && carry - short <= KEPT_OVER * before) {
      draws.set(year, kept);
      steps.set(year, this.steps.get(year) ?? []);
      if (this.giveUp.has(year)) giveUp.add(year);
      return { added: 0, moved: false };
    }
    // each run corrects the need by what was still short (or drawn too much): right when each £1 more asked for raises
    // £1 more. Where it doesn't (a bond past its allowance, a pension into a higher band), the last two runs give the
    // slope, and a secant step gets there in a few runs rather than swinging either side for many (FAT-117)
    const gap = short - carry;
    let need = Math.max(0, before + gap);
    const tried = this.tried.get(year);
    if (tried && Math.abs(before - tried.need) > SETTLED) {
      const slope = (gap - tried.short) / (before - tried.need);
      if (slope < -SLOPE_MIN && slope > -SLOPE_MAX) need = Math.max(0, before - gap / slope);
    }
    this.tried.set(year, { need: before, short: gap });
    this.need.set(year, need);
    if (need <= SETTLED) {
      const added = -(this.met.get(year) ?? 0);
      this.met.set(year, 0);
      return { added, moved: (this.draws.get(year)?.length ?? 0) > 0 || this.giveUp.has(year) };
    }
    const first = this.firstShort.get(year);
    const people = info.people.map((p) => ({ ...p, shortfall: first?.get(p.personId) ?? p.shortfall }));
    const lines = info.strategy === 'custom'
      ? orderForCustom(this.scenario.funding?.custom ?? [], info.candidates, people)
      : orderFor(info.strategy, info.candidates, people);
    const r = allocate(need, lines, people, info.strategy);
    let yearDraws = r.draws;
    let left = r.left;
    const taken = [...r.steps];
    if (left > PENNY && info.useCashBelowFloors) {
      // cash accounts below what they keep, then the reserves below their floors (§8)
      for (const c of tieBreak(info.belowFloors, people)) {
        if (left <= PENNY) break;
        const take = Math.min(left, c.available);
        taken.push({ planId: c.planId, kind: c.kind, name: c.name, owners: c.owners.map((o) => o.personId), limit: 'belowFloor', gross: take, net: take });
        const d = yearDraws.find((x) => x.planId === c.planId);
        if (d) d.belowFloor += take;
        else yearDraws = [...yearDraws, { planId: c.planId, kind: c.kind, gross: 0, yieldTaken: 0, belowFloor: take }];
        left -= take;
      }
      if (left > PENNY) giveUp.add(year);
    }
    draws.set(year, yearDraws);
    steps.set(year, taken);
    const last = this.draws.get(year) ?? [];
    const same = sameDraws(yearDraws, last) && giveUp.has(year) === this.giveUp.has(year);
    // a year capped by what the plans hold has settled once its draws stop moving and it's still short; a year with
    // money over hasn't settled, however its draws look: it has drawn more than it needs
    const capped = left > PENNY;
    const moved = !same || short < -SETTLED || (short > SETTLED && !capped);
    // what the plans were asked for, less what they couldn't pay, against the same in this run
    const met = need - Math.max(0, left);
    // the need is never more than the plans could pay: asking for more, while the years before still draw on the same
    // plans, would build up a need that empties them once those years settle (the last year of a plan)
    if (capped) this.need.set(year, met);
    const added = met - (this.met.get(year) ?? 0);
    this.met.set(year, met);
    return { added, moved };
  }
}

/** A Natural Yield line as paid (FAT-117): the yield paid out, which the plan's capital draws in the same year can lower. */
function naturalIncomeAsPaid(st: FundingStepTaken, paidOut: ReadonlyMap<string, number>): FundingStepTaken {
  const paid = paidOut.get(st.planId);
  if (st.limit !== 'naturalIncome' || paid == null || st.yieldTaken == null || paid >= st.yieldTaken - PENNY) return { ...st };
  const { yieldTaken: _asked, ...rest } = st;
  return { ...rest, net: paid, ...(paid > PENNY ? { yieldTaken: paid } : {}) };
}

/**
 * Contributions cut back are paid again only from more than this left over: each top-up leaves a little less over, so
 * pennies would take many runs to settle.
 */
const TOP_UP_MIN = 1; // not-config(not a tax figure): a tolerance for settling the projection, not an assumption

/** A year's draws have settled when what's still short (or drawn too much) is within a penny. */
const SETTLED = 0.01; // not-config(not a tax figure): a penny, a rounding tolerance

/**
 * The secant step is used only for a slope between these: what's still short falls by between 5p and £20 for each £1
 * more asked for. Outside them (a plan running out, a band's edge) the plain step is safer.
 */
const SLOPE_MIN = 0.05; // not-config(not a tax figure): a limit on the settling, not an assumption
const SLOPE_MAX = 20; // not-config(not a tax figure): a limit on the settling, not an assumption
/** Late in the settling, the most over a year's need its draws may leave and still be kept: a sliver of it. */
const KEPT_OVER = 0.005; // not-config(not a tax figure): a limit on the settling, not an assumption

const sameDraws = (a: readonly FundingDraw[], b: readonly FundingDraw[]) => a.length === b.length
  && a.every((x) => { const y = b.find((z) => z.planId === x.planId); return !!y && Math.abs(x.gross - y.gross) <= SETTLED && Math.abs(x.yieldTaken - y.yieldTaken) <= SETTLED && Math.abs(x.belowFloor - y.belowFloor) <= SETTLED; });

/**
 * A run's automatic draws to cover shortfalls (FAT-115), by year, what they were planned to raise after tax, and the
 * years whose cash is used below its floors.
 */
interface FundingRun {
  draws: ReadonlyMap<number, readonly FundingDraw[]>;
  raised: ReadonlyMap<number, number>;
  giveUpFloors: ReadonlySet<number>;
  /** Each year's draws as the order's lines took them (FAT-116). */
  steps?: ReadonlyMap<number, readonly FundingStepTaken[]>;
}
const NO_FUNDING: FundingRun = { draws: new Map(), raised: new Map(), giveUpFloors: new Set() };

/** What the shortfall funding needs from a year of a run (FAT-114). */
interface YearFundingInfo {
  strategy: FundingStrategy;
  /** The plans that can be drawn, with what they can give before any automatic draw. */
  candidates: FundingCandidate[];
  /** Cash accounts' money below their floors (§8). */
  belowFloors: FundingCandidate[];
  people: FundingPerson[];
  /** Still to pay after the cash reserves above their floors (negative: spare above the floors), chosen contributions aside. */
  short: number;
  /** Whether the cash reserves were drawn below their floors this run. */
  floorsGivenUp: boolean;
  /** The setting: use cash below its floors before leaving spending unpaid (§8). */
  useCashBelowFloors: boolean;
  /** The reserves' floors in all: what giving them up can pay. */
  reserveFloors: number;
}

type ProjectionRun = Projection & { funding: Map<number, YearFundingInfo> };

function projectOnce(facts: CaseFacts, scenario: ScenarioDecisions, settings: ProjectionSettings, paidShare: ReadonlyMap<number, number>, funding: FundingRun = NO_FUNDING): ProjectionRun {
  const c = facts.caseRecord;
  if (scenario.caseId !== c.id) throw new Error('The scenario belongs to a different case');
  const base = c.startTaxYear;
  const warnings: string[] = [];
  const byPerson = new Map(facts.people.map((p) => [p.id, fullName(p)]));
  const choices = applyScenarioChoices(facts, scenario, (id) => byPerson.get(id) ?? 'Someone', warnings);
  // incomes that end at retirement end on this scenario's retirement ages (FAT-199)
  if (choices.facts.incomes.some((i) => i.endAtRetirement)) {
    choices.facts = { ...choices.facts, incomes: withRetirementEnds(choices.facts.incomes, facts.people, scenario.retirementAges ?? {}, base, warnings) };
  }
  const plans = plan(choices.facts, warnings);
  const clients = plans.filter((p) => p.person.isClient);
  // once for the case, with the chart (FAT-99); each year's tax notes say it too
  if (clients.some((p) => p.person.taxResidency === 'scotland')) warnings.push(SCOTTISH_TAX_WARNING);

  const timeline: Timeline = buildTimeline(base, plans.map((p) => ({
    id: p.person.id, dateOfBirth: p.person.dateOfBirth, isClient: p.person.isClient, ageAtDeath: p.ageAtDeath?.age ?? null,
  })));
  if (clients.length > 0 && Object.keys(timeline.finalYear).length === 0) {
    warnings.push(`No client has a known life expectancy, so only ${taxYearLabel(base)} is projected.`);
  }
  const end = timeline.years[timeline.years.length - 1].taxYear;
  const resolved = resolveConfig({ fromYear: base, toYear: end, overrides: settings.overrides, caseId: c.id, scenarioId: scenario.id });
  for (const i of resolved.ignored) warnings.push(`A settings override for ${i.key} isn’t used: ${i.reason}.`);
  // A pension or annuity amount dated before the case's first year rises from its own year's rates, so resolve those years too.
  const refYears = plans
    .flatMap((p) => [p.statePension?.facts.weeklyAsAt, ...p.dbPensions.map((d) => d.facts.pensionAsAt), ...p.annuities.map((a) => a.amountAsAt)])
    .filter((d): d is string => !!d)
    .map((d) => Math.max(FIRST_TAX_YEAR, taxYearOf(d)));
  // student loan interest in the first year blends with the rates set the September before (FAT-87)
  if (plans.some((p) => p.studentLoans.length > 0)) refYears.push(Math.max(FIRST_TAX_YEAR, base - 1));
  const earliest = Math.min(base, ...refYears);
  const earlier = earliest < base
    ? resolveConfig({ fromYear: earliest, toYear: base - 1, overrides: settings.overrides, caseId: c.id, scenarioId: scenario.id }).years
    : [];
  const allYears = [...earlier, ...resolved.years];
  const rates = ratesFromConfig(allYears);
  const settingsFor: SettingLookup = (year) => {
    const y = allYears[year - earliest];
    if (!y || y.year !== year) throw new Error(`No settings resolved for ${taxYearLabel(year)}`);
    return y;
  };

  /** Closing balance of each cash reserve, by asset id. */
  const reserves = new Map<string, number>();
  const minimumPensionAge = (y: number) => settingNumber(settingsFor(y), 'pensions.normalMinimumPensionAge');
  // the scenario's DC withdrawal plans (FAT-68): used in every scenario, the base included
  const dcPlans: DcPlanFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isDcWithdrawal(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.dcPensionId || e.triggerValue == null) {
      warnings.push(`A DC pension withdrawal plan couldn’t be read (${r.ok ? 'it has no pension or start age' : r.reason}), so it isn’t used.`);
      continue;
    }
    dcPlans.push({ id: e.id, dcPensionId: e.dcPensionId, startAge: e.triggerValue, sortOrder: e.sortOrder ?? 0, eventType: r.eventType, params: r.params } as DcPlanFacts);
  }
  // the scenario's annuity purchases (FAT-200): one per pot, used in every scenario, the base included
  const annuityPurchases: AnnuityPurchaseFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isDcAnnuity(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || r.eventType !== 'dc_annuity' || !e.dcPensionId || e.triggerKind == null || e.triggerValue == null) {
      warnings.push(`An annuity purchase couldn’t be read (${r.ok ? 'it has no pension or date' : r.reason}), so it isn’t used.`);
      continue;
    }
    if (annuityPurchases.some((x) => x.dcPensionId === e.dcPensionId)) {
      warnings.push('A DC pension has more than one annuity purchase in this scenario: only the first is used.');
      continue;
    }
    annuityPurchases.push({ id: e.id, dcPensionId: e.dcPensionId, trigger: { kind: e.triggerKind, value: e.triggerValue }, params: r.params });
  }
  // the scenario's transfers between DC pensions (FAT-173): used in every scenario, the base included
  const dcPotFacts = new Map((choices.facts.dcPensions ?? []).map((d) => [d.id, d]));
  const transferFacts: DcTransferFacts[] = [];
  const investmentTransferFacts: InvestmentTransferFacts[] = [];
  const bondTransferFacts: InvestmentTransferFacts[] = [];
  /** An investment or cash account as a transfer sees it (FAT-174). */
  function transferPlan(id: string): { name: string; wrapper: TransferPlanWrapper; owners: { personId: string; share: number }[] } | null {
    const i = (choices.facts.investments ?? []).find((x) => x.id === id);
    if (i) return { name: i.name, wrapper: i.wrapper, owners: i.owners };
    const c = (choices.facts.cashAccounts ?? []).find((x) => x.id === id);
    if (c) return { name: c.name, wrapper: c.isCashIsa ? 'cash_isa' : 'cash', owners: c.owners };
    // a DC pension: the target of a Bed and SIPP (FAT-177); between pensions is FAT-173's, below
    const d = dcPotFacts.get(id);
    return d ? { name: d.provider, wrapper: 'pension', owners: [{ personId: d.personId, share: 1 }] } : null;
  }
  for (const e of scenario.events ?? []) {
    if (!isTransfer(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.assetId || !e.targetAssetId || e.triggerValue == null) {
      warnings.push(`A transfer couldn’t be read (${r.ok ? 'it has no plan or tax year' : r.reason}), so it isn’t used.`);
      continue;
    }
    // between bonds (FAT-175): surrendered, or assigned to a spouse; always the whole bond
    const sb = (choices.facts.bonds ?? []).find((x) => x.id === e.assetId);
    const tb = (choices.facts.bonds ?? []).find((x) => x.id === e.targetAssetId);
    if (sb || tb) {
      const params = r.params as TransferParams;
      const kind = sb && tb ? bondTransferKind(params.method) : null;
      const sole = (b: BondFacts) => (b.owners.length === 1 ? b.owners[0].personId : null);
      if (!kind || !sb || !tb) {
        warnings.push(`A transfer from ${sb?.name ?? 'a plan'} isn’t used: these plans can’t be transferred between.`);
      } else if (params.amount !== 'all') {
        warnings.push(`The transfer from ${sb.name} to ${tb.name} isn’t used: a bond is transferred whole.`);
      } else if (kind === 'bond_surrender' ? !transferOwnersOk('gia_in_specie', sb.owners, tb.owners) : !sole(sb) || !sole(tb) || sole(sb) === sole(tb) || tb.premiums.length > 0) {
        warnings.push(`The transfer from ${sb.name} to ${tb.name} isn’t used: the plans’ owners don’t allow it.`);
      } else {
        bondTransferFacts.push({ id: e.id, sourceId: e.assetId, targetId: e.targetAssetId, year: e.triggerValue, sortOrder: e.sortOrder ?? 0, params });
      }
      continue;
    }
    const source = dcPotFacts.get(e.assetId);
    const target = dcPotFacts.get(e.targetAssetId);
    // between investments, or a cash ISA and an ISA (FAT-174)
    const s0 = transferPlan(e.assetId);
    const t0 = transferPlan(e.targetAssetId);
    if ((s0 || source) && (t0 || target) && !(source && target)) {
      const params = r.params as TransferParams;
      const kind = s0 && t0 ? transferKind(s0.wrapper, t0.wrapper, params.method) : null;
      const name = s0?.name ?? source?.provider ?? 'a plan';
      if (!kind || !s0 || !t0) {
        warnings.push(`A transfer from ${name} isn’t used: these plans can’t be transferred between.`);
      } else if (!transferOwnersOk(kind, s0.owners, t0.owners)) {
        warnings.push(`The transfer from ${s0.name} to ${t0.name} isn’t used: the plans’ owners don’t allow it.`);
      } else {
        investmentTransferFacts.push({ id: e.id, sourceId: e.assetId, targetId: e.targetAssetId, year: e.triggerValue, sortOrder: e.sortOrder ?? 0, params });
      }
      continue;
    }
    if (!source || !target) {
      warnings.push(`A transfer from ${source?.provider ?? 'a plan'} isn’t used: ${source ? 'its receiving plan' : 'the plan it’s from'} isn’t in this scenario.`);
      continue;
    }
    if (source.personId !== target.personId) {
      warnings.push(`The transfer from ${source.provider} to ${target.provider} isn’t used: a pension can only be transferred to another pension of the same person.`);
      continue;
    }
    transferFacts.push({ id: e.id, sourceId: source.id, targetId: target.id, year: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as TransferParams });
  }
  // what each transfer keeps and loses: a valid block transfer passes the source's protections to the receiver
  const blockFrom = new Map<string, DcPensionFacts>();
  for (const t of transferFacts) {
    const source = dcPotFacts.get(t.sourceId)!;
    const target = dcPotFacts.get(t.targetId)!;
    const holder = plans.find((p) => p.person.id === source.personId);
    const c = transferChecks(t, source, target, transferFacts, holder ? fullName(holder.person) : 'The client');
    warnings.push(...c.warnings);
    t.block = c.block;
    if (c.block) blockFrom.set(target.id, source);
  }
  // contributions to a pot fully transferred out follow the money, from the transfer's year
  const redirects = transferFacts
    .filter((t) => t.params.amount === 'all' && t.params.redirectContributions)
    .map((t) => ({ from: t.sourceId, to: t.targetId, year: t.year }));
  // each person's Lump Sum Allowance (FAT-69), used up across their pensions in date order
  const accounts = new Map(plans.map((p) => {
    const pr = choices.facts.profiles.find((x) => x.personId === p.person.id);
    const n = NO_ALLOWANCE_FACTS;
    return [p.person.id, new AllowanceAccount({
      lsaUsed: pr?.lsaUsed ?? n.lsaUsed, lsdbaUsed: pr?.lsdbaUsed ?? n.lsdbaUsed, pensionProtection: pr?.pensionProtection ?? n.pensionProtection,
      protectedAmount: pr?.protectedAmount ?? n.protectedAmount, protectedLsa: pr?.protectedLsa ?? n.protectedLsa, protectedLsdba: pr?.protectedLsdba ?? n.protectedLsdba,
    })];
  }));
  let pots: PotState[] = clients.flatMap((p) => p.dcPensions.map((own): PotState => {
    const blockSource = blockFrom.get(own.id);
    const facts = blockSource ? { ...own, tfcRate: blockSource.tfcRate, protectedPensionAge: blockSource.protectedPensionAge } : own;
    const access: PensionAccess = p.person.dateOfBirth
      ? pensionAccessFrom(p.person.dateOfBirth, facts.protectedPensionAge, minimumPensionAge, base, end)
      : { from: null, age: null, protected: facts.protectedPensionAge != null };
    const barred = ufplsBarred(accounts.get(p.person.id)!.facts);
    const plans = dcPlans
      .filter((x) => x.dcPensionId === facts.id)
      .filter((x) => {
        if (!barred || x.eventType !== 'dc_ufpls') return true;
        warnings.push(`${planName(x, fullName(p.person), facts.provider)} isn’t used: an UFPLS can’t be paid to someone with primary or enhanced protection whose protected lump sum is over ${formatMoney(UFPLS_PROTECTED_LUMP_SUM_LIMIT)}.`);
        return false;
      })
      .map((x) => scheduleDcPlan(x, p.person.dateOfBirth, access, base, end, planName(x, fullName(p.person), facts.provider), warnings));
    const annuity = scheduleAnnuityPurchase(annuityPurchases.find((x) => x.dcPensionId === facts.id), p.person.dateOfBirth, access, base, end, `${fullName(p.person)}’s annuity from the ${facts.provider} pension`, warnings);
    if (annuity && annuity.plan.params.portion === 'all') {
      // buying with all of it ends the pot's other withdrawals: the year before for those running, never for those after
      for (const s of plans) {
        if (s.firstYear == null) continue;
        const name = planName(s.plan, fullName(p.person), facts.provider);
        if (s.firstYear >= annuity.year) {
          warnings.push(`${name} isn’t used: the whole pot buys an annuity in ${taxYearLabel(annuity.year)}, before it starts.`);
          s.firstYear = null;
          s.lastYear = null;
        } else if (s.lastYear == null || s.lastYear >= annuity.year) {
          s.lastYear = annuity.year - 1;
        }
      }
    }
    return {
      assetId: dcPensionAssetId(facts.id), facts, holder: p, inheritedFrom: null, access, plans, annuity,
      crystallised: facts.crystallisedValue, uncrystallised: facts.fundValue - facts.crystallisedValue,
    };
  }));
  // cash accounts (FAT-73): balance and owners at the end of last year
  const clientsById = new Map(clients.map((p) => [p.person.id, p]));
  const cash: CashState[] = (choices.facts.cashAccounts ?? []).map((f) => {
    for (const o of f.owners) {
      const owner = plans.find((p) => p.person.id === o.personId);
      if (!owner || !owner.person.isClient) {
        warnings.push(`${owner ? `${fullName(owner.person)}, who isn’t a client,` : 'Someone who has died or been archived'} owns ${percent(o.share)} of the ${f.name} account: the interest on that share is added to the account but isn’t taxed in the projection.`);
      }
    }
    if (taxYearOf(f.valueAsAt) !== base) {
      warnings.push(`The ${f.name} balance is at ${longDate(f.valueAsAt)}, outside ${taxYearLabel(base)}; it’s used as the balance on 6 April ${base}, so update it if it has changed.`);
    }
    return { facts: f, assetId: cashAccountAssetId(f.id), balance: f.balance, owners: f.owners.map((o) => ({ ...o })) };
  });
  // property sales (FAT-90): at most one per property
  const propertySales = new Map<string, PropertySaleFacts>();
  for (const e of scenario.events ?? []) {
    if (!isPropertySale(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.propertyId || e.triggerValue == null) {
      warnings.push(`A property sale couldn’t be read (${r.ok ? 'it has no property or tax year' : r.reason}), so it isn’t used.`);
      continue;
    }
    if (propertySales.has(e.propertyId)) {
      warnings.push('A property has more than one sale in this scenario; only the first is used.');
      continue;
    }
    propertySales.set(e.propertyId, { id: e.id, propertyId: e.propertyId, year: e.triggerValue, params: r.params as PropertySaleParams });
  }
  // properties and their rental incomes (FAT-78): value and owners at the end of last year
  const properties: PropertyState[] = (choices.facts.properties ?? []).map((f) => {
    let nonClient = false;
    for (const o of f.owners) {
      const owner = plans.find((p) => p.person.id === o.personId);
      if (!owner || !owner.person.isClient) {
        nonClient = true;
        warnings.push(`${owner ? `${fullName(owner.person)}, who isn’t a client,` : 'Someone who has died or been archived'} owns ${percent(o.share)} of ${f.name}: any rent on that share isn’t projected.`);
      }
    }
    let sale = propertySales.get(f.id) ?? null;
    if (sale && nonClient) {
      warnings.push(`The sale of ${f.name} isn’t used: someone who isn’t a client owns part of it, and the projection only pays proceeds to clients.`);
      sale = null;
    } else if (sale && (sale.year < base || sale.year > end)) {
      warnings.push(`The sale of ${f.name} in ${taxYearLabel(sale.year)} is outside the projection (${taxYearLabel(base)} to ${taxYearLabel(end)}), so it isn’t used.`);
      sale = null;
    }
    if (taxYearOf(f.valueAsAt) !== base) {
      warnings.push(`The value of ${f.name} is at ${longDate(f.valueAsAt)}, outside ${taxYearLabel(base)}; it’s used as the value on 6 April ${base}, so update it if it has changed.`);
    }
    const cost = propertyBaseCost({ purchasePrice: f.purchasePrice ?? null, purchaseCosts: f.purchaseCosts ?? null, capitalImprovements: f.capitalImprovements ?? null });
    if (sale && cost == null) {
      warnings.push(`${f.name} is sold in ${taxYearLabel(sale.year)} but has no purchase price, so its gain isn’t worked out. Add the purchase price to the property.`);
    }
    return { facts: f, assetId: propertyAssetId(f.id), value: f.value, owners: f.owners.map((o) => ({ ...o })), rentals: [], cost, sale, sold: false };
  });
  // sales of other assets (FAT-107): at most one per asset
  const assetSales = new Map<string, { id: string; year: number; params: AssetSaleParams }>();
  for (const e of scenario.events ?? []) {
    if (!isAssetSale(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.assetId || e.triggerValue == null) {
      warnings.push(`A sale of an asset couldn’t be read (${r.ok ? 'it has no asset or tax year' : r.reason}), so it isn’t used.`);
      continue;
    }
    if (assetSales.has(e.assetId)) {
      warnings.push('An asset has more than one sale in this scenario; only the first is used.');
      continue;
    }
    assetSales.set(e.assetId, { id: e.id, year: e.triggerValue, params: r.params as AssetSaleParams });
  }
  // businesses, cars, art and other assets (FAT-107): value and owners at the end of last year
  const others: OtherAssetState[] = (choices.facts.otherAssets ?? []).map((f) => {
    let nonClient = false;
    for (const o of f.owners) {
      const owner = plans.find((p) => p.person.id === o.personId);
      if (!owner || !owner.person.isClient) {
        nonClient = true;
        warnings.push(`${owner ? `${fullName(owner.person)}, who isn’t a client,` : 'Someone who has died or been archived'} owns ${percent(o.share)} of ${f.name}.`);
      }
    }
    let sale = assetSales.get(f.id) ?? null;
    if (sale && nonClient) {
      warnings.push(`The sale of ${f.name} isn’t used: someone who isn’t a client owns part of it, and the projection only pays proceeds to clients.`);
      sale = null;
    } else if (sale && (sale.year < base || sale.year > end)) {
      warnings.push(`The sale of ${f.name} in ${taxYearLabel(sale.year)} is outside the projection (${taxYearLabel(base)} to ${taxYearLabel(end)}), so it isn’t used.`);
      sale = null;
    }
    if (taxYearOf(f.valueAsAt) !== base) {
      warnings.push(`The value of ${f.name} is at ${longDate(f.valueAsAt)}, outside ${taxYearLabel(base)}; it’s used as the value on 6 April ${base}, so update it if it has changed.`);
    }
    const exempt = f.kind === 'car' || f.isWasting;
    if (sale && f.baseCost == null && !exempt) {
      warnings.push(`${f.name} is sold in ${taxYearLabel(sale.year)} but has no base cost, so its gain isn’t worked out. Add the base cost to the asset.`);
    }
    return { facts: f, assetId: otherAssetId(f.id), value: f.value, owners: f.owners.map((o) => ({ ...o })), cost: f.baseCost, sale, sold: false };
  });
  // only one home can have private residence relief at a time for a person, or a married couple living together (TCGA 1992 s222(6))
  const homes = properties.filter((x) => x.facts.propertyUse === 'main_residence' && x.owners.some((o) => clientsById.has(o.personId)));
  if (homes.length > 1) {
    warnings.push(`${homes.map((x) => x.facts.name).join(' and ')} are both marked as a main residence. A person, or a married couple, can only have one main residence at a time for private residence relief (TCGA 1992 s222), so check which it is.`);
  }
  for (const income of choices.facts.incomes) {
    if (income.incomeType !== 'rental') continue;
    const what = income.description ? `“${income.description}”` : 'rental income';
    const prop = income.rental ? properties.find((x) => x.facts.id === income.rental!.propertyAssetId) : undefined;
    if (prop) prop.rentals.push(income);
    else warnings.push(`A rental income (${what}) has no property in the case, so it isn’t projected.`);
    if (prop && income.rental?.rentARoom && prop.facts.propertyUse !== 'main_residence') {
      warnings.push(`A rental income (${what}) is marked as a room in the owners’ home, but ${prop.facts.name} isn’t a main residence, so rent-a-room relief isn’t given.`);
    }
  }
  // investments and their sales (FAT-89): value, base cost and owners at the end of last year
  const saleFacts: InvestmentSaleFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isInvestmentSale(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.investmentId || e.triggerValue == null) {
      warnings.push(`An investment sale couldn’t be read (${r.ok ? 'it has no investment or first year' : r.reason}), so it isn’t used.`);
      continue;
    }
    saleFacts.push({ id: e.id, investmentId: e.investmentId, firstYear: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as InvestmentSaleParams });
  }
  // new VCT, EIS and SEIS subscriptions (FAT-98)
  const subscriptionFacts: InvestmentSubscriptionFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isInvestmentSubscription(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.investmentId || e.triggerValue == null) {
      warnings.push(`A new subscription couldn’t be read (${r.ok ? 'it has no holding or first year' : r.reason}), so it isn’t used.`);
      continue;
    }
    subscriptionFacts.push({ id: e.id, investmentId: e.investmentId, firstYear: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as InvestmentSubscriptionParams });
  }
  // payments into ISAs, general and cash accounts, and bond top-ups (FAT-103)
  const paymentFacts: AccountPaymentFacts[] = [];
  const topUpFacts: BondTopUpFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isAccountPayment(e.eventType) && !isBondTopUp(e.eventType)) continue;
    const r = eventParams(e);
    const what = isBondTopUp(e.eventType) ? 'A bond top-up' : 'A payment into an account';
    if (!r.ok || !e.targetAssetId || e.triggerValue == null) {
      warnings.push(`${what} couldn’t be read (${r.ok ? 'it has no plan or first year' : r.reason}), so it isn’t used.`);
      continue;
    }
    if (isBondTopUp(e.eventType)) topUpFacts.push({ id: e.id, bondId: e.targetAssetId, firstYear: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as BondTopUpParams });
    else paymentFacts.push({ id: e.id, targetId: e.targetAssetId, personId: e.personId ?? null, firstYear: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as AccountPaymentParams });
  }
  paymentFacts.sort((a, b) => a.sortOrder - b.sortOrder);
  topUpFacts.sort((a, b) => a.sortOrder - b.sortOrder);
  for (const x of [...paymentFacts, ...topUpFacts]) {
    const last = x.params.frequency === 'one_off' ? x.firstYear : x.params.endTaxYear;
    if (last != null && last < base) warnings.push(`${'targetId' in x ? 'A payment into an account' : 'A bond top-up'} ends in ${taxYearLabel(last)}, before ${taxYearLabel(base)}, the case’s first year, so it isn’t used.`);
  }
  const ventureSettingsFor = (y: number) => ventureSettings(settingsFor(y));
  const investments: InvestmentState[] = (choices.facts.investments ?? []).map((f) => {
    let nonClient = false;
    for (const o of f.owners) {
      const owner = plans.find((p) => p.person.id === o.personId);
      if (!owner || !owner.person.isClient) {
        nonClient = true;
        warnings.push(`${owner ? `${fullName(owner.person)}, who isn’t a client,` : 'Someone who has died or been archived'} owns ${percent(o.share)} of ${f.name}: the income on that share stays in the account and isn’t taxed in the projection.`);
      }
    }
    if (taxYearOf(f.valueAsAt) !== base) {
      warnings.push(`The value of ${f.name} is at ${longDate(f.valueAsAt)}, outside ${taxYearLabel(base)}; it’s used as the value on 6 April ${base}, so update it (and its base cost) if it has changed.`);
    }
    const sales: InvestmentSaleFacts[] = [];
    for (const sale of saleFacts.filter((x) => x.investmentId === f.id)) {
      const last = sale.params.endTaxYear ?? sale.firstYear;
      if (nonClient) {
        warnings.push(`A sale from ${f.name} isn’t used: someone who isn’t a client owns part of it, and the projection only pays proceeds to clients.`);
      } else if (last < base) {
        warnings.push(`A sale from ${f.name} in ${taxYearLabel(last)} is before ${taxYearLabel(base)}, the case’s first year, so it isn’t used.`);
      } else if (sale.firstYear < base) {
        warnings.push(`A sale from ${f.name} starts in ${taxYearLabel(sale.firstYear)}, before the case’s first year: it’s used from ${taxYearLabel(base)}, at the amount entered.`);
        sales.push({ ...sale, firstYear: base });
      } else {
        sales.push(sale);
      }
    }
    const venture = ventureLots(f, nonClient);
    return {
      facts: f, holder: f.wrapper === 'lisa' ? f.owners[0]?.personId ?? null : null, assetId: investmentAssetId(f.id), value: f.value,
      cost: venture ? lotsCost(venture.lots) : f.baseCost, owners: f.owners.map((o) => ({ ...o })), sales, lots: venture?.lots ?? [], pending: venture?.pending ?? [],
    };
  });
  /** A VCT, EIS or SEIS holding's lots (FAT-98): its existing subscriptions, and the new ones this scenario makes. */
  function ventureLots(f: InvestmentFacts, nonClient: boolean): { lots: VentureLot[]; pending: VentureLot[] } | null {
    if (!isVentureWrapper(f.wrapper)) {
      if (subscriptionFacts.some((x) => x.investmentId === f.id)) warnings.push(`A new subscription to ${f.name} isn’t used: only a VCT, EIS or SEIS holding takes subscriptions.`);
      return null;
    }
    const scheme = f.wrapper;
    const personId = f.owners[0]?.personId ?? '';
    const lots: VentureLot[] = (choices.facts.subscriptionLots ?? []).filter((l) => l.assetId === f.id).map((l) => {
      const reliefDue = l.reliefAmount ?? (l.reliefRate ?? 0) * l.amount;
      return {
        id: l.id, assetId: f.id, personId, scheme, date: l.subscriptionDate, cost: l.amount, held: 1, rate: l.reliefRate, claimYear: l.claimTaxYear, reliefDue,
        // relief claimed before the case's first year was given then; relief claimed in a projected year is worked out then
        reliefGiven: l.claimTaxYear == null || l.reliefRate == null ? 0 : l.claimTaxYear < base ? reliefDue : null, newInProjection: false,
      };
    });
    if (lots.length === 0 && f.value > 0) {
      warnings.push(`${f.name} has no subscriptions recorded, so its relief and holding period aren’t known: a sale is treated as having no cost and no relief to withdraw. Add its subscriptions.`);
      lots.push({
        id: `${f.id}:unknown`, assetId: f.id, personId, scheme, date: f.valueAsAt, cost: f.value, held: 1, rate: null, claimYear: null, reliefDue: 0, reliefGiven: 0,
        newInProjection: false, costUnknown: true,
      });
    }
    const pending: VentureLot[] = [];
    for (const sub of subscriptionFacts.filter((x) => x.investmentId === f.id).sort((a, b) => a.sortOrder - b.sortOrder)) {
      const last = sub.params.endTaxYear ?? sub.firstYear;
      if (nonClient || !personId) {
        warnings.push(`A new subscription to ${f.name} isn’t used: its owner isn’t a client.`);
      } else if (last < base) {
        warnings.push(`A new subscription to ${f.name} in ${taxYearLabel(last)} is before ${taxYearLabel(base)}, the case’s first year, so it isn’t used. Add it as an existing subscription instead.`);
      } else if (sub.firstYear > end) {
        warnings.push(`A new subscription to ${f.name} in ${taxYearLabel(sub.firstYear)} is after ${taxYearLabel(end)}, the projection’s last year, so it isn’t used.`);
      } else {
        if (sub.firstYear < base) warnings.push(`A new subscription to ${f.name} starts in ${taxYearLabel(sub.firstYear)}, before the case’s first year: it’s used from ${taxYearLabel(base)}, at the amount entered.`);
        // the years after the projection's last aren't modelled (FAT-108)
        const params = sub.params.endTaxYear != null && sub.params.endTaxYear > end ? { ...sub.params, endTaxYear: end } : sub.params;
        const made = newSubscriptionLots({ ...sub, params, firstYear: Math.max(base, sub.firstYear) }, scheme, personId, base, rates, ventureSettingsFor);
        pending.push(...made.lots);
        warnings.push(...made.warnings);
      }
    }
    return { lots, pending };
  }
  for (const sale of saleFacts) {
    if (!investments.some((x) => x.facts.id === sale.investmentId)) warnings.push('An investment sale names an investment that isn’t in the case, so it isn’t used.');
  }
  for (const sub of subscriptionFacts) {
    if (!investments.some((x) => x.facts.id === sub.investmentId)) warnings.push('A new subscription names a holding that isn’t in the case, so it isn’t used.');
  }
  // investment bonds and their withdrawals (FAT-93): value, owners and the 5% allowance at the end of last year
  const withdrawalFacts: BondWithdrawalFacts[] = [];
  for (const e of scenario.events ?? []) {
    if (!isBondWithdrawal(e.eventType)) continue;
    const r = eventParams(e);
    if (!r.ok || !e.bondId || e.triggerValue == null) {
      warnings.push(`A bond withdrawal couldn’t be read (${r.ok ? 'it has no bond or first year' : r.reason}), so it isn’t used.`);
      continue;
    }
    withdrawalFacts.push({ id: e.id, bondId: e.bondId, firstYear: e.triggerValue, sortOrder: e.sortOrder ?? 0, params: r.params as BondWithdrawalParams });
  }
  const baseCfg = resolved.years[0];
  // a bond a scenario creates has no premium until money is transferred into it (FAT-172, FAT-175): dormant until then
  const bonds: BondState[] = (choices.facts.bonds ?? []).map((f) => {
    const dormant = f.premiums.length === 0;
    let nonClient = false;
    for (const o of f.owners) {
      const owner = plans.find((p) => p.person.id === o.personId);
      if (!owner || !owner.person.isClient) {
        nonClient = true;
        warnings.push(`${owner ? `${fullName(owner.person)}, who isn’t a client,` : 'Someone who has died or been archived'} owns ${percent(o.share)} of ${f.name}.`);
      }
    }
    if (!dormant && taxYearOf(f.valueAsAt) !== base) {
      warnings.push(`The value of ${f.name} is at ${longDate(f.valueAsAt)}, outside ${taxYearLabel(base)}; it’s used as the value on 6 April ${base}, so update it (and its withdrawals to date and allowance) if they have changed.`);
    }
    const withdrawals: BondWithdrawalFacts[] = [];
    for (const w of withdrawalFacts.filter((x) => x.bondId === f.id)) {
      const last = w.params.endTaxYear ?? w.firstYear;
      if (nonClient) {
        warnings.push(`A withdrawal from ${f.name} isn’t used: someone who isn’t a client owns part of it, and the projection only pays withdrawals to clients.`);
      } else if (last < base) {
        warnings.push(`A withdrawal from ${f.name} in ${taxYearLabel(last)} is before ${taxYearLabel(base)}, the case’s first year, so it isn’t used.`);
      } else if (w.firstYear < base) {
        warnings.push(`A withdrawal from ${f.name} starts in ${taxYearLabel(w.firstYear)}, before the case’s first year: it’s used from ${taxYearLabel(base)}, at the amount entered.`);
        withdrawals.push({ ...w, firstYear: base });
      } else {
        withdrawals.push(w);
      }
    }
    const allowance = dormant ? { amount: 0 } : initialAllowance(f, { rate: settingNumber(baseCfg, 'bonds.allowanceRate'), years: settingNumber(baseCfg, 'bonds.allowanceYears') });
    return {
      facts: f, assetId: bondAssetId(f.id), value: dormant ? 0 : f.value, owners: f.owners.map((o) => ({ ...o })), withdrawals,
      allowance: { available: allowance.amount, asAt: f.valueAsAt, withdrawalsToDate: dormant ? 0 : f.withdrawalsToDate, gainsTaxed: dormant ? 0 : f.gainsTaxed },
      seg: { segments: f.premiums.reduce((t, p) => t + p.segments, 0), premiums: f.premiums.reduce((t, p) => t + p.amount, 0), share: 1 }, ended: false, dormant, funded: false,
    };
  });
  for (const w of withdrawalFacts) {
    if (!bonds.some((x) => x.facts.id === w.bondId)) warnings.push('A bond withdrawal names a bond that isn’t in the case, so it isn’t used.');
  }
  /** Withdrawals already warned about as running out (once each). */
  const withdrawalCapWarned = new Set<string>();
  /** Sales already warned about as running out (once each). */
  const saleCapWarned = new Set<string>();
  /** Each person's rental losses carried forward (ITA 2007 s118). */
  const rentalLosses = new Map<string, number>();
  // people already warned that their pension contributions go over the relief limit (FAT-82)
  const contributionWarned = new Set<string>();
  /** People already warned that some Lifetime ISA payments aren’t paid in (FAT-97). */
  const lisaWarned = new Set<string>();
  // unused pension annual allowance carried forward (FAT-103): from the profile for the 3 years before the case (an
  // amount entered means they were a member then), then year by year
  const aaCarry = new Map<string, CarriedYear[]>();
  for (const p of plans) {
    const pr = choices.facts.profiles.find((x) => x.personId === p.person.id);
    const before = [pr?.unusedAa3, pr?.unusedAa2, pr?.unusedAa1];
    aaCarry.set(p.person.id, before.flatMap((v, k) => (v != null && v > 0 ? [{ year: base - CARRY_FORWARD_YEARS + k, unused: v }] : [])));
  }
  /** Clients warned about payments into ISAs over the allowance (FAT-103). */
  const paymentWarned = new Set<string>();
  /** Clients warned about an annual allowance charge (FAT-103). */
  const aaWarned = new Set<string>();
  /** Each person's finance costs not yet relieved under Section 24 (ITTOIA 2005 s274AA(4)), from their profile at the start (FAT-80). */
  const section24Bf = new Map(plans.map((p) => [p.person.id, choices.facts.profiles.find((x) => x.personId === p.person.id)?.section24FinanceCostsBf ?? 0]));
  // capital losses brought forward from before the case (FAT-91), then carried year to year; they die with the person
  const capitalLossesBf = new Map(plans.map((p) => [p.person.id, choices.facts.profiles.find((x) => x.personId === p.person.id)?.capitalLossesBf ?? 0]));
  /** Each person's student loans between years (FAT-87): the balance entered is the balance at the start of the first year. */
  const studentLoanStates = new Map<string, StudentLoanStates>(plans.map((p) => [p.person.id, initialStudentLoanStates(p.studentLoans)]));
  const cappedPlans = new Set<string>();
  /** Annuities bought from DC pensions (FAT-200), in the order bought. */
  const boughtAnnuities: BoughtAnnuity[] = [];
  const allowanceWarned = new Set<string>();
  // small pot lump sums (FAT-160): non-occupational ones taken by each person, counting those before the case
  const smallPots = new Map(plans.map((p) => [p.person.id, choices.facts.profiles.find((x) => x.personId === p.person.id)?.smallPotsTaken ?? 0]));
  /** Whether a pot's small pot plan can be paid this year; if not, a warning says why and it isn't paid. Counts it if so. */
  const smallPotAllowed = (pot: PotState, planId: string, year: number, cfg: Parameters<typeof settingNumber>[0], value = pot.crystallised + pot.uncrystallised): boolean => {
    const plan = pot.plans.find((x) => x.plan.id === planId)!.plan;
    const what = planName(plan, fullName(pot.holder.person), pot.facts.provider);
    const personId = pot.holder.person.id;
    const occupational = isOccupationalPot(pot.facts.pensionType);
    const block = smallPotBlock(value, cfg, occupational, smallPots.get(personId)!);
    if (block?.reason === 'empty') warnings.push(`${what} isn’t used: the pot is empty by ${taxYearLabel(year)}.`);
    if (block?.reason === 'over_limit') {
      warnings.push(`${what} isn’t used: the pot is worth ${formatMoney(value)} on 6 April ${year}, more than the ${formatMoney(block.limit)} a small pot can be. Choose another withdrawal.`);
    }
    if (block?.reason === 'none_left') {
      warnings.push(`${what} isn’t used: ${fullName(pot.holder.person)} has already taken the ${NON_OCCUPATIONAL_SMALL_POTS} small pots allowed from personal pensions (counting any before the case). Choose another withdrawal.`);
    }
    if (block) return false;
    if (!occupational) smallPots.set(personId, smallPots.get(personId)! + 1);
    return true;
  };
  // the money purchase annual allowance (FAT-70): since when it applies to each person
  const mpaa = new Map<string, MpaaStatus>();
  for (const p of plans) {
    const on = choices.facts.profiles.find((x) => x.personId === p.person.id)?.mpaaTriggeredOn;
    if (on) mpaa.set(p.person.id, { triggeredOn: on, how: 'before the projection' });
  }
  const isAlive = (p: PersonPlan, year: number) => {
    const last = timeline.finalYear[p.person.id];
    if (last !== undefined && year > last) return false;
    return !p.person.dateOfBirth || p.person.dateOfBirth <= `${year + 1}-04-05`; // born by the end of the tax year
  };

  // spending (FAT-100): each item's cost in each year, after this scenario's changes, and who pays it
  const spendingByYear = new Map<number, SpendingItemYear[]>();
  let retirementYears: Record<string, number> | undefined;
  if ((facts.outgoings ?? []).length > 0 && clients.length > 0) {
    const changes: SpendingChangeFacts[] = [];
    for (const e of scenario.events ?? []) {
      if (e.eventType !== 'spending_change' || !e.outgoingId) continue;
      const r = eventParams(e);
      if (!r.ok || r.eventType !== 'spending_change') { warnings.push(`A change to spending isn’t used: ${r.ok ? 'it isn’t a spending change' : r.reason}.`); continue; }
      changes.push({ eventId: e.id, outgoingId: e.outgoingId, change: r.params.change, amount: r.params.amount, taxYear: e.triggerValue ?? null });
    }
    const ageIn = new Map(timeline.years.map((t) => [t.taxYear, t.ages]));
    const EARNINGS: readonly IncomeType[] = ['employment', 'self_employment', 'partnership'];
    const retired = new Map<string, number>();
    for (const p of clients) {
      const earnings = p.incomes.filter((i) => EARNINGS.includes(i.incomeType));
      if (earnings.length === 0) retired.set(p.person.id, base);
      else if (earnings.every((i) => i.endTaxYear != null)) retired.set(p.person.id, Math.max(base, ...earnings.map((i) => i.endTaxYear! + 1)));
      else {
        const spaYear = p.spa?.date ? taxYearOf(p.spa.date) : base;
        retired.set(p.person.id, Math.max(base, spaYear));
        if ((facts.outgoings ?? []).some((o) => o.startKind === 'retirement' || o.steps.some((st) => st.fromKind === 'retirement'))) {
          warnings.push(`${fullName(p.person)}’s earnings have no end year, so spending “at retirement” is taken from their State Pension age, ${taxYearLabel(Math.max(base, spaYear))}.`);
        }
      }
    }
    retirementYears = Object.fromEntries(retired);
    const ctx = {
      base, rates, clientIds: clients.map((p) => p.person.id),
      ageOf: (id: string, y: number) => ageIn.get(y)?.[id] ?? null,
      finalYear: (id: string) => timeline.finalYear[id] ?? null,
      retirementYear: (id: string) => retired.get(id) ?? base,
      alive: (id: string, y: number) => { const p = clients.find((x) => x.person.id === id); return !!p && isAlive(p, y); },
    };
    const allYears = timeline.years.map((t) => t.taxYear);
    for (const o of facts.outgoings ?? []) {
      if (o.startKind === 'age' || o.endKind === 'age') {
        const who = (o.startKind === 'age' ? o.startAgePersonId : o.endAgePersonId) ?? o.personId ?? ctx.clientIds[0];
        if (who && ctx.ageOf(who, base) == null) warnings.push(`“${o.description}” starts or ends at an age, but ${byPerson.get(who) ?? 'the person'} has no date of birth, so the age is left out.`);
      }
      for (const [y, item] of spendingSchedule(o, changes, allYears, ctx)) {
        const list = spendingByYear.get(y) ?? [];
        list.push(item);
        spendingByYear.set(y, list);
      }
    }
  }

  // mortgages, loans and credit (FAT-101): each one's schedule as it runs, and this scenario's changes to it. A credit card
  // cleared every month isn't projected.
  const debts: { facts: LiabilityInput; state: LiabilityState }[] = (facts.liabilities ?? [])
    .filter((f) => !f.clearedMonthly && f.balance > 0)
    .map((f) => ({ facts: f, state: startLiability(f) }));
  const debtChanges = new Map<string, { eventId: string; year: number; params: LiabilityChangeParams }[]>();
  for (const e of scenario.events ?? []) {
    if (e.eventType !== 'liability_change' || !e.liabilityId) continue;
    const r = eventParams(e);
    if (!r.ok || r.eventType !== 'liability_change' || e.triggerValue == null) { warnings.push(`A change to a mortgage or loan isn’t used: ${r.ok ? 'it has no tax year' : r.reason}.`); continue; }
    debtChanges.set(e.liabilityId, [...(debtChanges.get(e.liabilityId) ?? []), { eventId: e.id, year: e.triggerValue, params: r.params }]);
  }
  // protection policies (FAT-104): this scenario's changes (stop paying, take out), and the people each covers
  const policyChanges = new Map<string, { year: number; change: 'stop_paying' | 'take_out' }[]>();
  for (const e of scenario.events ?? []) {
    if (e.eventType !== 'protection_change' || !e.policyId) continue;
    const r = eventParams(e);
    if (!r.ok || r.eventType !== 'protection_change' || e.triggerValue == null) { warnings.push(`A change to a protection policy isn’t used: ${r.ok ? 'it has no tax year' : r.reason}.`); continue; }
    policyChanges.set(e.policyId, [...(policyChanges.get(e.policyId) ?? []), { year: e.triggerValue, change: r.params.change }]);
  }
  const policies = (facts.protectionPolicies ?? []).flatMap((f) => {
    const lives = f.lives.map((id) => clients.find((p) => p.person.id === id));
    const title = policyTitle(f, (id) => plans.find((p) => p.person.id === id)?.person.firstName ?? 'Someone');
    if (lives.some((x) => !x)) { warnings.push(`${title} covers someone who isn’t a client, so its premiums aren’t paid.`); return []; }
    const job = f.employmentIncomeId ? clients.flatMap((p) => p.incomes).find((i) => i.id === f.employmentIncomeId) : undefined;
    if (f.employmentIncomeId && !job) warnings.push(`${title} is through a job that isn’t in the case; its premiums are paid regardless.`);
    // in force from the start (life cover's) or a scenario's take-out, to the end, the age (income protection) or a stop
    const changes = policyChanges.get(f.id) ?? [];
    const takeOut = changes.filter((c) => c.change === 'take_out').map((c) => `${c.year}-04-06`).sort()[0];
    const stop = changes.filter((c) => c.change === 'stop_paying').map((c) => `${c.year}-04-06`).sort()[0];
    const dob = lives[0]!.person.dateOfBirth;
    const ends = [f.endDate, f.policyType === 'income_protection' && f.endAge != null && dob ? dateAtAge(dob, f.endAge) : null, stop ?? null].filter((d): d is string => d != null).sort();
    const starts = [f.startDate, takeOut ?? null].filter((d): d is string => d != null).sort();
    const inForce: InForce = { from: starts.at(-1) ?? null, to: ends[0] ?? null };
    return [{ facts: f, lives: lives as PersonPlan[], job, title, inForce }];
  });

  for (const d of debts) {
    const f = d.facts;
    if (taxYearOf(f.balanceAsAt) !== base) {
      warnings.push(`The ${f.name} balance is at ${longDate(f.balanceAsAt)}, outside ${taxYearLabel(base)}; it’s used as the balance on 6 April ${base}, so update it if it has changed.`);
    }
    if (f.category === 'mortgage' && (!f.securedOnAssetId || !properties.some((x) => x.facts.id === f.securedOnAssetId))) {
      warnings.push(`${f.name} isn’t secured on a property in the case, so a sale doesn’t repay it. Choose the property it’s on.`);
    }
    if (f.owners.some((o) => !clientsById.has(o.personId))) {
      warnings.push(`Someone who isn’t a client borrowed part of ${f.name}: the clients pay all of it.`);
    }
    for (const c of debtChanges.get(f.id) ?? []) {
      if (c.year < base || c.year > end) warnings.push(`A change to ${f.name} in ${taxYearLabel(c.year)} is outside the projection, so it isn’t used.`);
    }
  }

  let cutBackWarned = false;
  // shortfall funding (FAT-113): the scenario's choices for each plan, and its custom order
  const fundingChoices = new Map((scenario.funding?.plans ?? []).map((c) => [c.planId, c]));
  /** The tax year a planned surrender or full withdrawal ends a bond (§7): held back from a shortfall until then. */
  const bondSurrenderYear = new Map<string, number>();
  for (const t of bondTransferFacts) bondSurrenderYear.set(t.sourceId, Math.min(t.year, bondSurrenderYear.get(t.sourceId) ?? Number.POSITIVE_INFINITY));
  for (const w of withdrawalFacts) if (w.params.basis === 'all') bondSurrenderYear.set(w.bondId, Math.min(w.firstYear, bondSurrenderYear.get(w.bondId) ?? Number.POSITIVE_INFINITY));
  const fundingInfo = new Map<number, YearFundingInfo>();
  const years: ProjectionYear[] = timeline.years.map((ty) => {
    const year = ty.taxYear;
    const cfg = resolved.years[year - base];
    const lines: AuditLine[] = [];
    // the share of this year's chosen contributions that's paid (FAT-105, see project()), and each one, for the notes
    const share = paidShare.get(year) ?? 1;
    const optional: { personId: string; what: string; requested: number; paid: number }[] = [];
    // shortfall funding (FAT-115): this run's automatic draws for the year, the plans that could be drawn, and the draws taken
    const autoDraws = new Map((funding.draws.get(year) ?? []).map((d) => [d.planId, d]));
    const candidates: FundingCandidate[] = [];
    const belowFloors: FundingCandidate[] = [];
    const drawsTaken: FundingDrawYear[] = [];
    /** The plans a rule keeps out of this year's shortfall funding (§7), for the Draw order page. */
    const heldBack: FundingHeldBack[] = [];
    /** Each client's income from this year's automatic draws (pension draws, yield paid out): drawn, so never kept by a floor. */
    const drawIncome = new Map<string, number>();
    const noteDrawIncome = (personId: string, amount: number) => drawIncome.set(personId, (drawIncome.get(personId) ?? 0) + amount);
    /** Money drawn from cash accounts into each owner's cash reserve. */
    const drawnToReserve = new Map<string, number>();
    /** Proceeds of the automatic sales and bond withdrawals in each owner's cash reserve: drawn, so not kept by its floor. */
    const autoProceeds = new Map<string, number>();
    const noteAuto = (id: string, personId: string, amount: number) => {
      if (id.startsWith(AUTO_DRAW)) autoProceeds.set(personId, (autoProceeds.get(personId) ?? 0) + amount);
    };
    const holdBack = (key: FundingKey, planId: string) => settingFlag(cfg, key) && !fundingChoices.get(planId)?.putBack;
    /** A client's plan with their relief at source pension contributions and Lifetime ISA payments cut back. */
    const cutBack = (q: PersonPlan): PersonPlan => (share >= 1 ? q : {
      ...q,
      contributions: q.contributions.map((x) => (x.method === 'relief_at_source' && x.employeeValue != null ? { ...x, employeeValue: x.employeeValue * share } : x)),
      lisaContributions: q.lisaContributions.map((x) => (x.employeeValue != null ? { ...x, employeeValue: x.employeeValue * share } : x)),
    });

    // events
    for (const p of plans) {
      if (p.spa?.date && taxYearOf(p.spa.date) === year && isAlive(p, year)) {
        lines.push({ id: `${year}:event:${p.person.id}:spa`, category: 'event', personId: p.person.id, amount: 0, label: 'Reaches State Pension age', explanation: `${fullName(p.person)} reaches State Pension age (${p.spa.description}) on ${longDate(p.spa.date)}.` });
      }
      const start = p.statePension?.start;
      if (start && p.statePension!.deferredWeeks > 0 && taxYearOf(start) === year && isAlive(p, year)) {
        lines.push({ id: `${year}:event:${p.person.id}:state-pension-claimed`, category: 'event', personId: p.person.id, amount: 0, label: 'Claims State Pension', explanation: `${fullName(p.person)} claims their State Pension on ${longDate(start)}, ${p.statePension!.facts.deferralYears} year${p.statePension!.facts.deferralYears === 1 ? '' : 's'} after State Pension age.` });
      }
      for (const d of p.dbPensions) {
        if (d.start && taxYearOf(d.start) === year && isAlive(p, year)) {
          lines.push({ id: `${year}:event:${p.person.id}:db-start:${d.facts.id}`, category: 'event', personId: p.person.id, dbPensionId: d.facts.id, amount: 0, label: 'Takes DB pension', explanation: `${fullName(p.person)} takes their ${d.facts.schemeName} pension on ${longDate(d.start)}.` });
        }
      }
      for (const pot of pots.filter((x) => x.holder === p && !x.inheritedFrom)) {
        const from = pot.access.from;
        if (from && from > `${base}-04-06` && taxYearOf(from) === year && isAlive(p, year)) {
          lines.push({
            id: `${year}:event:${p.person.id}:dc-access:${pot.facts.id}`, category: 'event', personId: p.person.id, dcPensionId: pot.facts.id, amount: 0,
            label: 'Can draw on DC pension',
            explanation: `${fullName(p.person)} can take money from their ${pot.facts.provider} pension from ${longDate(from)}, at ${pot.access.age} (${pot.access.protected ? 'its protected pension age' : 'the normal minimum pension age'}).`,
          });
        }
      }
      if (year === base) {
        for (const u of choices.used.filter((x) => x.personId === p.person.id)) {
          lines.push({ id: `${year}:note:${p.person.id}:choice:${u.id}`, category: 'note', personId: p.person.id, amount: 0, label: 'Scenario choice', explanation: u.text });
        }
      }
      if (timeline.finalYear[p.person.id] === year) {
        // survivor and joint-life pensions are paid from Phase 8 (FAT-124); say so, rather than leave it silent
        for (const a of p.annuities.filter((x) => x.jointLifeRate != null && x.jointLifePersonId)) {
          lines.push({
            id: `${year}:note:${p.person.id}:joint-life:${a.id}`, category: 'note', personId: p.person.id, annuityId: a.id, amount: 0, label: 'Joint-life annuity',
            explanation: `${fullName(p.person)}’s ${a.provider} annuity would pay ${percent(a.jointLifeRate!)} on to ${byPerson.get(a.jointLifePersonId!) ?? 'someone no longer in the household'} after their death; survivor income is modelled from Phase 8.`,
          });
        }
        for (const d of p.dbPensions.filter((x) => (x.facts.survivorRate ?? 0) > 0)) {
          lines.push({
            id: `${year}:note:${p.person.id}:survivor:${d.facts.id}`, category: 'note', personId: p.person.id, dbPensionId: d.facts.id, amount: 0, label: 'Survivor’s pension',
            explanation: `${fullName(p.person)}’s ${d.facts.schemeName} pension would pay a survivor’s pension of ${percent(d.facts.survivorRate!)} after their death; survivor income is modelled from Phase 8.`,
          });
        }
      }
      if (timeline.finalYear[p.person.id] === year && p.ageAtDeath) {
        lines.push({
          id: `${year}:event:${p.person.id}:final-year`, category: 'event', personId: p.person.id, amount: 0, label: 'Final modelled year',
          explanation: `${fullName(p.person)} reaches ${p.ageAtDeath.age}, the age at death used (${p.ageAtDeath.source === 'adviser' ? 'set by the adviser' : 'ONS cohort life expectancy'}).`,
        });
      }
    }

    // transfers between DC pensions, at the start of the year before the withdrawals (FAT-173): living holders' own pots
    const movable = pots.filter((x) => !x.inheritedFrom && isAlive(x.holder, year));
    const movableIds = new Set(movable.map((x) => x.facts.id));
    const yearTransfers = transferFacts.filter((t) => {
      if (t.year !== year || (movableIds.has(t.sourceId) && movableIds.has(t.targetId))) return true;
      warnings.push(`A transfer from ${dcPotFacts.get(t.sourceId)!.provider} in ${taxYearLabel(year)} isn’t used: inherited pensions can’t be transferred yet.`);
      return false;
    });
    const moves: DcTransfersYear = dcTransfersForYear(year, yearTransfers, movable.map((x) => ({
      id: x.facts.id, assetId: x.assetId, label: x.facts.provider, personId: x.holder.person.id, opening: { crystallised: x.crystallised, uncrystallised: x.uncrystallised },
    })));
    warnings.push(...moves.warnings);
    // a pot transferred out in full: its withdrawal plans stop
    for (const t of yearTransfers) {
      if (t.year !== year || t.params.amount !== 'all' || !(moves.entries.get(t.sourceId) ?? []).some((e) => e.eventId === t.id && e.direction === 'out')) continue;
      const pot = movable.find((x) => x.facts.id === t.sourceId)!;
      if (pot.plans.length === 0) continue;
      pot.plans = [];
      lines.push({
        id: `${year}:note:${pot.holder.person.id}:transfer-stop:${t.id}`, category: 'note', personId: pot.holder.person.id, dcPensionId: pot.facts.id, amount: 0, label: 'Withdrawals stop',
        explanation: `${pot.facts.provider}’s withdrawal plans stop: everything was transferred to ${dcPotFacts.get(t.targetId)!.provider} in ${taxYearLabel(year)}.`,
      });
    }
    /** A pot's parts after this year's transfers. */
    const afterTransfers = (pot: PotState) => {
      const f = pot.inheritedFrom ? undefined : moves.flows.get(pot.facts.id);
      return {
        crystallised: pot.crystallised + (f ? f.in.crystallised - f.out.crystallised : 0),
        uncrystallised: pot.uncrystallised + (f ? f.in.uncrystallised - f.out.uncrystallised : 0),
      };
    };
    const feesFromCash = new Map<string, number>();
    for (const fee of moves.fees) if (fee.fromCash > 0) feesFromCash.set(fee.personId, (feesFromCash.get(fee.personId) ?? 0) + fee.fromCash);

    // DC pension withdrawals, at the start of the year (FAT-68)
    const draws = new Map<string, DcWithdrawalYear>();
    const dcIncome = new Map<string, PensionIncome>();
    for (const pot of pots) {
      if (pot.inheritedFrom || !isAlive(pot.holder, year)) continue;
      const personId = pot.holder.person.id;
      const now = afterTransfers(pot);
      const buying = pot.annuity && pot.annuity.year === year ? pot.annuity.plan : null;
      const planned = [
        ...(buying ? [annuityStep(buying)] : []),
        ...(pot.plans.length === 0 ? [] : dcStepsForYear(pot.plans, year, rates).filter((step) => step.kind !== 'small_pot' || smallPotAllowed(pot, step.planId, year, cfg, now.crystallised + now.uncrystallised))),
      ];
      const account = accounts.get(personId)!;
      let steps = planned;
      // shortfall funding (FAT-115): from the year the pot can be drawn on, 6 April, what the scenario's own withdrawals
      // leave can be drawn too: crystallised money first, then uncrystallised as an UFPLS (an inherited pot comes in Phase 8)
      if (pot.access.from == null || `${year}-04-06` < pot.access.from) heldBack.push({ planId: pot.facts.id, rule: 'pensionAge' });
      if (pot.access.from != null && `${year}-04-06` >= pot.access.from) {
        const dry = withdrawFromPot(now, planned, pot.facts.tfcRate ?? null, (due) => Math.min(due, account.left(cfg)));
        const leftC = Math.max(0, now.crystallised + dry.flows.crystallisedInYear - dry.flows.withdrawals.crystallised - (dry.flows.annuityPurchase?.crystallised ?? 0));
        const leftU = Math.max(0, now.uncrystallised - dry.flows.withdrawals.uncrystallised - (dry.flows.annuityPurchase?.uncrystallised ?? 0));
        if (!fundingChoices.get(pot.facts.id)?.excluded && clientsById.has(personId) && leftC + leftU > PENNY) {
          candidates.push({
            planId: pot.facts.id, kind: 'pension', name: pot.facts.provider, owners: [{ personId, share: 1 }], available: leftC + leftU,
            pension: { crystallised: leftC, uncrystallised: leftU, taxFreeShare: account.left(cfg) - dry.taxFree > PENNY ? UFPLS_TAX_FREE_FRACTION : 0 },
          });
        }
        const auto = autoDraws.get(pot.facts.id);
        if (auto && auto.gross > PENNY) {
          noteDrawIncome(personId, auto.gross);
          const id = `${AUTO_DRAW}${pot.facts.id}`;
          const c = Math.min(auto.gross, leftC);
          const u = Math.min(auto.gross - c, leftU);
          const extra: DcStep[] = [];
          if (u > PENNY && ufplsBarred(account.facts)) {
            // no UFPLS with this protection: crystallise what's needed and draw it, the tax-free cash paid with it
            extra.push({ kind: 'crystallise', planId: id, amount: u });
            extra.push({ kind: 'drawdown', planId: id, amount: c + u * (1 - (pot.facts.tfcRate ?? DC_PCLS_FRACTION)), firstYear: year, factor: 1 });
          } else {
            if (c > PENNY) extra.push({ kind: 'drawdown', planId: id, amount: c, firstYear: year, factor: 1 });
            if (u > PENNY) extra.push({ kind: 'ufpls', planId: id, amount: u });
          }
          if (extra.length > 0) {
            steps = [...planned, ...extra];
            drawsTaken.push({ planId: pot.facts.id, kind: 'pension', name: `${pot.facts.provider}`, gross: c + u });
          }
        }
      }
      if (steps.length === 0) continue;
      const w = withdrawFromPot(now, steps, pot.facts.tfcRate ?? null, (due) => account.take(cfg, year, due));
      draws.set(pot.assetId, w);
      if (w.taxFree > 0) {
        const t = pot.taxFreeToDate;
        pot.taxFreeToDate = { amount: (t?.amount ?? 0) + w.taxFree, firstYear: t?.firstYear ?? year, lastYear: year };
      }
      const income = dcIncome.get(personId) ?? { taxable: 0, taxFree: 0, lines: [] };
      dcIncome.set(personId, income);
      const d = dcWithdrawalLines(pot, w, year, lines, income);
      const bought = buying ? w.steps.find((r) => r.step.kind === 'annuity') : undefined;
      if (buying && bought?.annuity) {
        const holder = pot.holder;
        const age = ty.ages[personId] ?? null;
        const price = priceAnnuity(bought.annuity.purchase, buying.params, age ?? 0, year, rates);
        const bp = buying.params;
        const facts: AnnuityFacts = {
          id: `bought:${buying.id}`, personId, provider: bp.provider || pot.facts.provider, annualAmount: price.annualAmount, amountAsAt: `${year}-04-06`,
          increaseType: bp.increase, increaseRate: bp.increaseRate, increaseCap: null, endDate: null,
          jointLifePersonId: bp.jointLifePersonId, jointLifeRate: bp.jointLifeRate,
          bought: { taxYear: year, firstYearShare: annuityFirstYearShare(bp.frequency, bp.timing), payment: annuityPaymentText(bp.frequency, bp.timing) },
        };
        if (price.price > 0) holder.annuities.push(facts);
        boughtAnnuities.push({
          id: facts.id, eventId: buying.id, dcPensionId: pot.facts.id, personId, provider: facts.provider, taxYear: year, ageAtPurchase: age, potValue: bought.annuity.potValue,
          used: bought.amount, taxFreeCash: bought.taxFree, charge: price.charge, purchasePrice: price.price, rate: price.rate, rateText: price.rateText,
          annualAmount: price.annualAmount, firstYearAmount: price.firstYearAmount, increaseType: bp.increase, increaseRate: bp.increaseRate,
          frequency: bp.frequency, timing: bp.timing, guaranteeYears: bp.guaranteeYears, jointLifePersonId: bp.jointLifePersonId, jointLifeRate: bp.jointLifeRate,
        });
        const capped = bought.capped ? ` (only ${formatMoney(bought.amount)} of the ${formatMoney(bought.requested)} asked for was in the pot)` : '';
        const tfcLimited = bought.taxFree < bought.taxFreeDue ? `, all the Lump Sum Allowance left would pay of the ${formatMoney(bought.taxFreeDue)} asked for` : '';
        const tfcCut = bp.taxFreeCash === 'amount' && bp.taxFreeCashAmount! > bought.annuity.taxFreeMax ? ` (the most this money can pay; ${formatMoney(bp.taxFreeCashAmount!)} was asked for)` : '';
        const tfc = bp.taxFreeCash === 'none' ? 'no tax-free cash' : `tax-free cash ${formatMoney(bought.taxFree)}${tfcLimited}${tfcCut}, to ${fullName(holder.person)}’s cash`;
        const charge = chargeText(price, bp);
        lines.push({
          id: `${year}:event:${personId}:annuity:${buying.id}`, category: 'event', personId, dcPensionId: pot.facts.id, annuityId: facts.id, amount: price.price,
          label: `Buys an annuity: ${pot.facts.provider}`,
          explanation: `${fullName(holder.person)} buys an annuity${bp.provider ? ` from ${bp.provider}` : ''} with the ${pot.facts.provider} pension on 6 April ${year}${age != null ? `, at ${age}` : ''}: ${formatMoney(bought.amount)} of the pot used${capped}; ${tfc}; ${charge ? `a charge of ${charge}; ` : ''}purchase price ${formatMoney(price.price)} at ${percent(price.rate)} (${price.rateText}) buys ${formatMoney(price.annualAmount)} a year, ${INCREASE_WORDS[bp.increase](bp.increaseRate)}, paid ${annuityPaymentText(bp.frequency, bp.timing)}; ${formatMoney(price.firstYearAmount)} this year. Taxed as pension income through PAYE; a lifetime annuity doesn’t trigger the money purchase annual allowance.${bp.guaranteeYears > 0 ? ` Guaranteed for ${bp.guaranteeYears} years.` : ''}`,
        });
        if (bought.capped && bp.portion === 'amount') warnings.push(`${fullName(holder.person)}’s annuity from the ${pot.facts.provider} pension: only ${formatMoney(bought.amount)} of the ${formatMoney(bought.requested)} to use was in the pot in ${taxYearLabel(year)}.`);
        if (tfcCut) warnings.push(`${fullName(holder.person)}’s annuity from the ${pot.facts.provider} pension: the tax-free cash is ${formatMoney(bought.taxFree)}, the most the money used can pay, not the ${formatMoney(bp.taxFreeCashAmount!)} asked for.`);
        if (bp.portion === 'all') pot.plans = [];
      }
      income.taxable += w.taxable;
      income.taxFree += w.taxFree;
      const autoTaxable = w.steps.filter((r) => r.step.planId.startsWith(AUTO_DRAW)).reduce((t, r) => t + r.taxable, 0);
      if (autoTaxable > 0) income.autoTaxable = (income.autoTaxable ?? 0) + autoTaxable;
      for (const c of d.capped) {
        if (cappedPlans.has(c.planId)) continue;
        cappedPlans.add(c.planId);
        warnings.push(c.warning);
      }
      const trigger = mpaaTrigger(w);
      if (trigger && !mpaa.has(personId)) {
        const plan = pot.plans.find((x) => x.plan.id === trigger.planId)?.plan;
        const what = `${trigger.kind === 'drawdown' ? `drawdown income from ${pot.facts.provider}` : `UFPLS from ${pot.facts.provider}`}${plan ? '' : ', drawn to cover a shortfall'}`;
        const status: MpaaStatus = { triggeredOn: `${year}-04-06`, how: `the first ${what}` };
        mpaa.set(personId, status);
        lines.push({
          id: `${year}:event:${personId}:mpaa`, category: 'event', personId, dcPensionId: pot.facts.id, amount: 0, label: 'Triggers the MPAA',
          explanation: `${fullName(pot.holder.person)}’s first ${what}, on ${longDate(status.triggeredOn)}, triggers the money purchase annual allowance: from ${taxYearLabel(year)}, their money purchase pension contributions are limited to it (checked from Phase 4).`,
        });
        warnings.push(`${plan ? planName(plan, fullName(pot.holder.person), pot.facts.provider) : `Drawing ${fullName(pot.holder.person)}’s ${pot.facts.provider} pension to cover a shortfall`} triggers the money purchase annual allowance in ${taxYearLabel(year)}: pension contributions from then are limited to it.`);
      }
      if (w.steps.some((r) => r.taxFree < r.taxFreeDue) && !allowanceWarned.has(personId)) {
        allowanceWarned.add(personId);
        warnings.push(`${fullName(pot.holder.person)}’s Lump Sum Allowance runs out in ${taxYearLabel(year)}: from then, crystallising a DC pension pays tax-free cash only up to what’s left (the rest goes into drawdown), and an UFPLS is taxed on the part it doesn’t cover.`);
      }
    }

    // an MPAA triggered before the projection: said once, in the first year
    if (year === base) {
      for (const p of plans) {
        const m = mpaa.get(p.person.id);
        if (m?.how !== 'before the projection') continue;
        lines.push({
          id: `${year}:note:${p.person.id}:mpaa`, category: 'note', personId: p.person.id, amount: 0, label: 'Money purchase annual allowance',
          explanation: `Triggered on ${longDate(m.triggeredOn)}, before the projection: ${taxYearOf(m.triggeredOn) <= year ? 'it applies' : `it applies from ${taxYearLabel(taxYearOf(m.triggeredOn))}`} to their money purchase pension contributions (checked from Phase 4).`,
        });
      }
    }

    /** Each living client's Lifetime ISA payments this year (FAT-97): from their net income, at the end of the year. */
    const lisaYears = new Map<string, LisaYear>();
    const lisaS = lisaSettings(cfg);
    for (const p of clients) {
      if (p.lisaContributions.length === 0 || !isAlive(p, year)) continue;
      const full = lisaContributionsYear(p.lisaContributions, year, base, rates, ty.ages[p.person.id] ?? null, lisaS);
      const ly = share < 1 ? lisaContributionsYear(cutBack(p).lisaContributions, year, base, rates, ty.ages[p.person.id] ?? null, lisaS) : full;
      if (full.paid > 0) optional.push({ personId: p.person.id, what: 'Lifetime ISA payments', requested: full.paid, paid: ly.paid });
      if (ly.payments.length === 0) continue;
      lisaYears.set(p.person.id, { ...ly, payments: ly.payments.map((x) => ({ ...x, assetId: investmentAssetId(x.assetId) })) });
      if (ly.warnings.length > 0) {
        lines.push({ id: `${year}:note:${p.person.id}:lisa-not-paid-in`, category: 'note', personId: p.person.id, amount: ly.payments.reduce((t, x) => t + x.requested - x.paid, 0), label: 'Lifetime ISA payments not paid in', explanation: ly.warnings.join(' ') });
        if (!lisaWarned.has(p.person.id)) {
          lisaWarned.add(p.person.id);
          warnings.push(`Some of ${fullName(p.person)}’s Lifetime ISA payments aren’t paid in from ${taxYearLabel(year)}: see that year’s notes.`);
        }
      }
    }
    // transfers between investments, and a cash ISA and an ISA (FAT-174), at the start of the year: each living client's ISA
    // allowance less their Lifetime ISA payments is what a Bed and ISA can subscribe
    const allowanceLeft = new Map<string, number>();
    for (const p of clients) if (isAlive(p, year)) allowanceLeft.set(p.person.id, settingNumber(cfg, 'isa.annualLimit') - (lisaYears.get(p.person.id)?.paid ?? 0));
    const ownersLiving = (owners: readonly { personId: string }[]) => owners.every((o) => { const q = clientsById.get(o.personId); return !!q && isAlive(q, year); });
    const movablePlans: InvestmentTransferPlan[] = [
      ...investments.filter((x) => ownersLiving(x.owners)).map((x): InvestmentTransferPlan => ({
        // a Lifetime ISA that passed on a death is no longer one (FAT-97): it moves as an ISA
        id: x.facts.id, assetId: x.assetId, label: x.facts.name, wrapper: x.facts.wrapper === 'lisa' && x.holder !== x.owners[0]?.personId ? 'isa' : x.facts.wrapper,
        owners: x.owners.map((o) => ({ ...o })), value: x.value, cost: isTaxFreeWrapper(x.facts.wrapper) ? 0 : x.cost,
      })),
      ...cash.filter((x) => ownersLiving(x.owners)).map((x): InvestmentTransferPlan => ({
        id: x.facts.id, assetId: x.assetId, label: x.facts.name, wrapper: x.facts.isCashIsa ? 'cash_isa' : 'cash', owners: x.owners.map((o) => ({ ...o })), value: x.balance, cost: 0,
      })),
    ];
    // a DC pension a living client holds, that takes contributions: a Bed and SIPP goes into it (FAT-177)
    for (const pot of pots) {
      if (pot.inheritedFrom || !isAlive(pot.holder, year)) continue;
      movablePlans.push({ id: pot.facts.id, assetId: pot.assetId, label: pot.facts.provider, wrapper: 'pension', owners: [{ personId: pot.holder.person.id, share: 1 }], value: 0, cost: 0 });
    }
    // the net contribution each living client can still make with basic rate relief: the relief limit (the higher of
    // relevant UK earnings and the basic amount, FA 2004 s190) less their other relieved contributions, net of basic rate
    const pensionRoom = new Map<string, number>();
    const basicRate = settingNumber(cfg, 'incomeTax.basicRate');
    for (const p of clients) {
      if (!isAlive(p, year)) continue;
      const cy = contributionsFor(cutBack(p), year, base, rates, cfg);
      const limit = Math.max(cy.relevantEarnings, settingNumber(cfg, 'pensions.reliefBasicAmount'));
      pensionRoom.set(p.person.id, Math.max(0, limit - cy.netPayRelief - cy.reliefAtSourceGross) * (1 - basicRate));
    }
    const movablePlanIds = new Set(movablePlans.map((x) => x.id));
    const investmentTransfersNow = investmentTransferFacts.filter((t) => {
      if (t.year !== year || (movablePlanIds.has(t.sourceId) && movablePlanIds.has(t.targetId))) return true;
      warnings.push(`A transfer from ${transferPlan(t.sourceId)?.name ?? 'a plan'} in ${taxYearLabel(year)} isn’t used: not every owner is a living client that year.`);
      return false;
    });
    const invMoves: InvestmentTransfersYear = investmentTransfersForYear(year, investmentTransfersNow, movablePlans, {
      allowanceLeft,
      lisaCharge: (amount, personId) => lisaWithdrawalCharge(amount, { age: ty.ages[personId] ?? null, reason: 'other', dying: timeline.finalYear[personId] === year }, lisaS),
      holderName: (personId) => { const q = clientsById.get(personId); return q ? fullName(q.person) : 'The client'; },
      pensionRoom,
    });
    warnings.push(...invMoves.warnings);
    // each Bed and SIPP (FAT-177) is a one-off relief at source contribution of what the sale pays in, net
    const bedAndSipp = new Map<string, ContributionFacts[]>();
    /** Each Bed and SIPP contribution's GIA, by contribution id, to name it. */
    const bedAndSippFrom = new Map<string, string>();
    for (const [personId, made] of invMoves.pensionContributions) {
      bedAndSipp.set(personId, made.filter((c) => c.net > 0).map((c): ContributionFacts => ({
        id: `bed-and-sipp:${c.eventId}`, personId, assetId: c.potId, employmentIncomeId: null, method: 'relief_at_source',
        employeeBasis: 'amount', employeeValue: c.net, employeeAmountIsNet: true, employerBasis: null, employerValue: null,
        frequency: 'one_off', startTaxYear: year, endTaxYear: year, escalationType: 'none', escalationRate: null,
      })));
      for (const c of made) {
        if (c.net <= 0) continue;
        bedAndSippFrom.set(`bed-and-sipp:${c.eventId}`, c.fromLabel);
        const sold = [...invMoves.entries.values()].flat().find((e) => e.eventId === c.eventId && e.direction === 'out')?.gross ?? c.net;
        lines.push({
          id: `${year}:note:${personId}:bed-and-sipp:${c.eventId}`, category: 'note', personId, amount: c.net, label: 'Bed and SIPP',
          explanation: `Bed and SIPP: ${formatMoney(sold)} of ${c.fromLabel} sold to pay ${formatMoney(c.net)} net into ${transferPlan(c.potId)?.name ?? 'the pension'}, which the provider grosses up to ${formatMoney(c.net / (1 - basicRate))}.`,
        });
      }
    }
    const allFees = [...moves.fees, ...invMoves.fees];
    for (const fee of invMoves.fees) if (fee.fromCash > 0) feesFromCash.set(fee.personId, (feesFromCash.get(fee.personId) ?? 0) + fee.fromCash);
    /** The ISA allowance a client used this year (FAT-174, FAT-103): written after the payments into accounts. */
    const isaAllowanceNote = (personId: string, paymentsIn: number) => {
      const used = invMoves.isaUsed.get(personId);
      if (used == null && paymentsIn <= 0) return;
      const bedAndIsa = used ?? 0;
      const lisaPaid = lisaYears.get(personId)?.paid ?? 0;
      const fromCash = invMoves.cashIntoIsa.get(personId) ?? 0;
      const parts = [
        lisaPaid > 0 ? `${formatMoney(lisaPaid)} by Lifetime ISA payments` : '',
        bedAndIsa - fromCash > PENNY ? `${formatMoney(bedAndIsa - fromCash)} by Bed and ISA` : '',
        fromCash > 0 ? `${formatMoney(fromCash)} paid in from cash` : '',
        paymentsIn > 0 ? `${formatMoney(paymentsIn)} by payments in at the end of the year` : '',
      ].filter(Boolean);
      const total = bedAndIsa + lisaPaid + paymentsIn;
      lines.push({
        id: `${year}:note:${personId}:isa-allowance`, category: 'note', personId, amount: total, label: 'ISA allowance',
        explanation: `${formatMoney(total)} of the ${formatMoney(settingNumber(cfg, 'isa.annualLimit'))} ISA allowance used: ${parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ')}.`,
      });
    };
    for (const [planId, entries] of invMoves.entries) {
      for (const e of entries) {
        if (e.direction !== 'out' || e.kind !== 'bed_and_isa' || !e.ownerId || (investments.find((x) => x.facts.id === planId)?.owners.length ?? 0) < 2) continue;
        const owner = clientsById.get(e.ownerId);
        lines.push({
          id: `${year}:note:${e.ownerId}:bed-and-isa-share:${e.eventId}`, category: 'note', personId: e.ownerId, amount: e.gross, label: 'Bed and ISA from a joint account',
          explanation: `Only ${owner ? fullName(owner.person) : 'the ISA owner'}’s share of ${transferPlan(planId)?.name ?? 'the account'} is sold: the ISA is theirs alone.`,
        });
      }
    }

    // cash accounts: a year's interest on the balance at 6 April, which stays in the account; each owner's share is their savings income
    const savingsIncome = new Map<string, SavingsIncome>();
    const cashYears: AssetYear[] = [];
    const cashAtApril = new Map<string, number>();
    for (const acct of cash) {
      const f = acct.facts;
      const rate = cashInterestRate(f, year, rates);
      const source = f.interestRate == null ? 'the cash interest setting' : 'the account’s own rate';
      // this year's transfers (FAT-174) go first; money out of the market earns nothing
      const opening = acct.balance;
      cashAtApril.set(f.id, opening);
      const tf = invMoves.flows.get(f.id);
      if (tf) acct.balance = acct.balance - tf.outValue + tf.inValue;
      // after cash paid into one owner's ISA from a joint account (FAT-175), the owners' new shares
      const reshared = invMoves.owners.get(f.id);
      if (reshared) acct.owners = reshared.filter((o) => o.share > SHARE_EPSILON);
      // shortfall funding (FAT-115): what's above "Keep at least" can be drawn on 6 April, before interest, into the owners'
      // cash reserves by their shares; a cash ISA is drawn with the ISAs (§2). Held back: a fixed-term account until it ends
      const choice = fundingChoices.get(f.id);
      const keep = Math.max(0, choice?.keepAtLeast ?? f.keepAtLeast ?? 0);
      const locked = f.accountType === 'fixed_term' && f.endDate != null && f.endDate > `${year}-04-06` && holdBack('funding.holdBackFixedTerm', f.id);
      const cashOwnersLiving = acct.owners.length > 0 && acct.owners.every((o) => { const q = clientsById.get(o.personId); return !!q && isAlive(q, year); });
      if (locked) heldBack.push({ planId: f.id, rule: 'fixedTerm' });
      if (!choice?.excluded && !locked && cashOwnersLiving) {
        const owners = acct.owners.map((o) => ({ personId: o.personId, share: o.share }));
        const above = Math.max(0, acct.balance - keep);
        if (above > PENNY) candidates.push({ planId: f.id, kind: f.isCashIsa ? 'isa' : 'cash', name: f.name, owners, available: above });
        const below = Math.min(keep, Math.max(0, acct.balance));
        if (below > PENNY) belowFloors.push({ planId: f.id, kind: f.isCashIsa ? 'isa' : 'cash', name: f.name, owners, available: below });
      }
      const autoCash = autoDraws.get(f.id);
      const cashDrawn = autoCash && cashOwnersLiving ? Math.max(0, Math.min(acct.balance, autoCash.gross + autoCash.belowFloor)) : 0;
      if (cashDrawn > PENNY) {
        acct.balance -= cashDrawn;
        for (const o of acct.owners) drawnToReserve.set(o.personId, (drawnToReserve.get(o.personId) ?? 0) + cashDrawn * o.share);
        drawsTaken.push({ planId: f.id, kind: f.isCashIsa ? 'isa' : 'cash', name: f.name, gross: cashDrawn, ...(autoCash!.belowFloor > PENNY ? { belowFloor: autoCash!.belowFloor } : {}) });
        lines.push({
          id: `${year}:asset:${acct.assetId}:shortfall-draw`, category: 'asset', cashAccountId: f.id, assetId: acct.assetId, amount: cashDrawn, label: `Drawn to cover the shortfall: ${f.name}`,
          ...(acct.owners.length === 1 ? { personId: acct.owners[0].personId } : {}),
          explanation: `${formatMoney(cashDrawn)} taken on 6 April into ${acct.owners.length > 1 ? 'the owners’ cash reserves by their shares' : 'the cash reserve'}, to cover this year’s shortfall`
            + `${autoCash!.belowFloor > PENNY ? `, ${formatMoney(autoCash!.belowFloor)} of it below the ${formatMoney(keep)} the account keeps, as nothing else could pay` : keep > 0 ? `; it keeps ${formatMoney(keep)}` : ''}.`,
        });
      }
      const { interest, shares } = cashInterest(Math.max(0, acct.balance - (tf?.outOfMarket ?? 0)), rate, acct.owners);
      const joint = acct.owners.length > 1;
      for (const sh of shares) {
        const owner = clientsById.get(sh.personId);
        if (!owner || !isAlive(owner, year) || sh.amount <= 0) continue;
        const inc = savingsIncome.get(sh.personId) ?? { taxable: 0, taxFree: 0, lines: [] };
        savingsIncome.set(sh.personId, inc);
        // Premium Bonds' prizes are tax-free (ITTOIA 2005 s693), at the prize rate entered (FAT-107)
        const pb = Boolean(f.isPremiumBonds);
        if (f.isCashIsa || pb) inc.taxFree += sh.amount;
        else inc.taxable += sh.amount;
        const share = acct.owners.find((o) => o.personId === sh.personId)!.share;
        inc.lines.push({
          id: `${year}:income:${f.isCashIsa ? 'cash-isa-interest' : pb ? 'premium-bonds-prizes' : 'savings-interest'}:${f.id}:${sh.personId}`, category: 'income', personId: sh.personId,
          cashAccountId: f.id, assetId: acct.assetId, amount: sh.amount, label: `${f.isCashIsa ? 'Cash ISA interest' : pb ? 'Premium Bonds prizes' : 'Savings interest'}: ${f.name}`,
          explanation: `${percent(rate)} (${pb ? 'the prize rate entered' : source}) on ${formatMoney(acct.balance)}, the balance on 6 April${joint ? `: ${fullName(owner.person)}’s ${percent(share)} share of ${formatMoney(interest)}` : ''}. `
            + `It stays in the account. ${f.isCashIsa ? 'Tax-free (cash ISA).' : pb ? 'Tax-free (Premium Bonds prizes).' : 'Taxed as savings income.'}`,
        });
      }
      const label = f.name;
      cashYears.push({
        assetId: acct.assetId, liquid: true, opening, growth: interest, charges: 0, contributions: 0, withdrawals: 0, transfersIn: tf?.inValue ?? 0, transfersOut: (tf?.outValue ?? 0) + cashDrawn,
        closing: acct.balance + interest, personId: joint ? undefined : acct.owners[0]?.personId, label,
        cashAccount: {
          cashAccountId: f.id, accountType: f.accountType, isCashIsa: f.isCashIsa, ...(f.isPremiumBonds ? { isPremiumBonds: true } : {}), interestRate: rate, rateSource: f.interestRate == null ? 'setting' : 'own', owners: acct.owners.map((o) => ({ ...o })),
          ...(invMoves.entries.has(f.id) ? { transfers: invMoves.entries.get(f.id) } : {}),
        },
      });
      if (year === base) {
        lines.push({
          id: `${year}:note:cash-value:${f.id}`, category: 'note', cashAccountId: f.id, assetId: acct.assetId, amount: 0, label: `Cash account: ${f.name}`,
          explanation: `The balance of ${formatMoney(f.balance)} (${longDate(f.valueAsAt)}) is taken as the balance on 6 April ${base}.`,
        });
      }
      lines.push({
        id: `${year}:asset:${acct.assetId}:interest`, category: 'asset', cashAccountId: f.id, assetId: acct.assetId, amount: interest, label: `Interest: ${label}`,
        explanation: `${percent(rate)} (${source}) on the balance of ${formatMoney(acct.balance)}. Added to the account.`,
      });
    }

    // the cash reserves (FAT-109): a year's interest on the balance at 6 April at the cash interest setting, taxed as the
    // client's savings income and added to the reserve, as a cash account's is
    const reserveInterest = new Map<string, number>();
    for (const p of clients) {
      if (!isAlive(p, year)) continue;
      const opening = reserves.get(cashReserveId(p.person.id)) ?? 0;
      const rate = rates('economic.cashReturn', year);
      const interest = opening * rate;
      if (interest <= 0) continue;
      reserveInterest.set(p.person.id, interest);
      const inc = savingsIncome.get(p.person.id) ?? { taxable: 0, taxFree: 0, lines: [] };
      savingsIncome.set(p.person.id, inc);
      inc.taxable += interest;
      inc.lines.push({
        id: `${year}:income:savings-interest:cash-reserve:${p.person.id}`, category: 'income', personId: p.person.id, assetId: cashReserveId(p.person.id), amount: interest,
        label: 'Savings interest: cash reserve',
        explanation: `${percent(rate)} (the cash interest setting) on ${formatMoney(opening)}, the cash reserve on 6 April. It stays in the reserve. Taxed as savings income.`,
      });
    }

    // mortgages, loans and credit (FAT-101): lump sums at the start of the year (a change, or the property sold), then the
    // monthly payments; paid by the borrowers by their shares, a borrower who has died by the surviving client
    const liabilityYears: LiabilityYear[] = [];
    const debtByPerson = new Map<string, number>();
    let payoffFromPlans = 0;
    const living = clients.filter((p) => isAlive(p, year));
    // protection premiums (FAT-104): paid monthly while in force, by the living lives in equal shares; a single life's or
    // joint first death policy stops after a death, joint second death after both; through a job, only while it pays, and
    // not at all when the employer pays (FAT-198)
    const premiumByPerson = new Map<string, number>();
    const protectionYears: ProtectionYear[] = [];
    for (const pol of policies) {
      const f = pol.facts;
      const alive = pol.lives.filter((p) => isAlive(p, year));
      if (alive.length === 0 || (f.basis !== 'joint_second' && alive.length < pol.lives.length)) continue;
      if (pol.job && incomeInYear(pol.job, year, base, rates).total <= 0) continue;
      // paid by the employer (FAT-198): it costs the household nothing, so no premium goes into spending
      if (f.premiumPaidBy === 'employer') continue;
      const { months, premium } = premiumInYear(f, year, base, rates, pol.inForce);
      if (months === 0) continue;
      const payers = alive.map((p) => ({ personId: p.person.id, share: 1 / alive.length }));
      for (const x of payers) premiumByPerson.set(x.personId, (premiumByPerson.get(x.personId) ?? 0) + premium * x.share);
      protectionYears.push({ policyId: f.id, title: pol.title, months, premium, payers });
      lines.push({
        id: `${year}:outgoing:protection:${f.id}`, category: 'outgoing', ...(payers.length === 1 ? { personId: payers[0].personId } : {}), amount: premium,
        label: `Premium: ${pol.title}`,
        explanation: `${POLICY_TYPE_LABELS[f.policyType]}: ${formatMoney(f.premiumAmount ?? 0)} ${f.premiumFrequency === 'monthly' ? 'a month' : 'a year'}, ${PREMIUM_BASIS_LABELS[f.premiumBasis].toLowerCase()}`
          + `${f.premiumBasis === 'indexed' && year > base ? ', risen with RPI' : ''}; ${months === 12 ? 'all year' : `${months} month${months === 1 ? '' : 's'} in force`}`
          + `${payers.length > 1 ? ', paid half each' : ''}. From the cash reserve.`,
      });
    }
    for (const d of debts) {
      const f = d.facts;
      if (d.state.closed || living.length === 0) continue;
      const changes = (debtChanges.get(f.id) ?? []).filter((c) => c.year === year);
      const remortgage = changes.find((c) => c.params.change === 'remortgage');
      const sold = f.category === 'mortgage' ? properties.find((x) => x.facts.id === f.securedOnAssetId && x.sale?.year === year) : undefined;
      const moves = (debtChanges.get(f.id) ?? []).some((c) => c.params.change === 'move_with_home' && c.year <= year);
      let lumpSum: LiabilityLumpSum | undefined;
      const overpay = changes.filter((c) => c.params.change === 'overpay').reduce((t, c) => t + (c.params.amount ?? 0), 0);
      if (changes.some((c) => c.params.change === 'pay_off')) lumpSum = { kind: 'pay_off', reason: 'change' };
      else if (sold && !moves) lumpSum = { kind: 'pay_off', reason: 'sale' };
      else if (overpay > 0) lumpSum = { kind: 'overpay', amount: overpay };
      const offset = f.offsetAssetId ? cashAtApril.get(f.offsetAssetId) ?? 0 : 0;
      const detail = liabilityYear(f, d.state, {
        year, baseRate: rates('economic.baseRate', year), offset, lumpSum,
        ...(remortgage ? { remortgageRate: remortgage.params.rate! } : {}),
      });
      // who pays: the living borrowers by their shares, or else the surviving clients equally
      const borrowers = f.owners.filter((o) => living.some((p) => p.person.id === o.personId));
      const total = borrowers.reduce((t, o) => t + o.share, 0);
      const payers = total > 0 ? borrowers.map((o) => ({ personId: o.personId, share: o.share / total })) : living.map((p) => ({ personId: p.person.id, share: 1 / living.length }));
      const paid = liabilityRepayments(detail) + detail.earlyRepaymentCharge;
      for (const x of payers) debtByPerson.set(x.personId, (debtByPerson.get(x.personId) ?? 0) + paid * x.share);
      // a payoff or overpayment paid from investments by the draw order (FAT-113 §9): the plans pay it, not the reserves
      if (lumpSum && !(sold && !moves) && changes.some((c) => (c.params.change === 'pay_off' || c.params.change === 'overpay') && c.params.paidFrom === 'investments')) {
        payoffFromPlans += detail.lumpSum + detail.earlyRepaymentCharge;
      }
      liabilityYears.push({
        liabilityId: f.id, name: f.name, category: f.category, securedOnAssetId: f.securedOnAssetId, payers, detail,
        opening: detail.opening, interest: detail.interest, repayments: liabilityRepayments(detail), newBorrowing: 0, closing: detail.closing,
      });
      const who = payers.length === 1 ? { personId: payers[0].personId } : {};
      const rateText = detail.rates.map((r) => percent(r)).join(', then ');
      lines.push({
        id: `${year}:liability:${f.id}:repayments`, category: 'liability', ...who, amount: liabilityRepayments(detail), label: `Repayments: ${f.name}`,
        explanation: `${LIABILITY_CATEGORY_LABELS[f.category]}: ${formatMoney(detail.regular)} of monthly payments at ${rateText}${offset > 0 ? `, with ${formatMoney(offset)} of savings offset` : ''}, `
          + `of which ${formatMoney(detail.interest)} is interest`
          + `${detail.overpaid > 0 ? `; ${formatMoney(detail.overpaid)} overpaid` : ''}`
          + `${detail.lumpSum > 0 ? `; ${formatMoney(detail.lumpSum)} ${lumpSum?.kind === 'pay_off' ? (lumpSum.reason === 'sale' ? 'repaid when the property is sold' : 'to pay it off') : 'overpaid'} at the start of the year` : ''}`
          + `${detail.finalPayment > 0 ? `; ${formatMoney(detail.finalPayment)} repaid at the end of the term` : ''}. `
          + `Owed ${formatMoney(detail.opening)} at the start of the year and ${formatMoney(detail.closing)} at the end. Paid from ${payers.length > 1 ? 'the borrowers’ cash reserves' : 'the cash reserve'}.`,
      });
      if (detail.earlyRepaymentCharge > 0) {
        lines.push({
          id: `${year}:liability:${f.id}:erc`, category: 'liability', ...who, amount: detail.earlyRepaymentCharge, label: `Early repayment charge: ${f.name}`,
          explanation: `${percent(f.ercRate ?? 0)} of what’s repaid or remortgaged inside the fixed period, to ${f.fixedUntil ? longDate(f.fixedUntil) : 'its end'}.`,
        });
      }
      if (detail.growing) warnings.push(`In ${taxYearLabel(year)} the payment on ${f.name} is less than its interest, so the debt grows.`);
    }

    // investments (FAT-89): sales at the start of the year, then income and growth on what's left
    const investmentYears: AssetYear[] = [];
    /** Each owner's sale proceeds this year, into their cash reserve. */
    const saleProceeds = new Map<string, number>();
    // a Bed and SIPP's proceeds go to the cash reserve, from which the contribution is paid (FAT-177)
    for (const [personId, made] of invMoves.pensionContributions) for (const c of made) saleProceeds.set(personId, (saleProceeds.get(personId) ?? 0) + c.net);
    /** Each owner's investment income that stays in the accounts (reinvested). */
    const reinvestedIncome = new Map<string, number>();
    /** Yield Natural Yield paid out of each reinvesting account this year, as paid (FAT-117). */
    const yieldPaidOut = new Map<string, number>();
    /** Each owner's share of this year's sales, with the gains (taxed from FAT-91). */
    const capitalGains = new Map<string, CapitalGainYear[]>([...invMoves.gains].map(([k, v]) => [k, [...v]]));
    /** Each owner's share of this year's ISA sales (FAT-167): tax-free, no gain; a Lifetime ISA's with any charge (FAT-97). */
    const isaSales = new Map<string, IsaSaleShare[]>();
    /** Each person's Lifetime ISA withdrawal charges this year (FAT-97), paid from their cash reserve. */
    const lisaCharges = new Map<string, number>();
    /** VCT, EIS and SEIS (FAT-98): each person's new subscriptions, relief withdrawn and sales this year. */
    const ventureSubs = new Map<string, VentureSubscriptionYear[]>();
    const ventureWithdrawn = new Map<string, number>();
    const ventureSales = new Map<string, VentureSaleYear[]>();
    for (const inv of investments) {
      const f = inv.facts;
      // this year's transfers (FAT-174) go first, before the sales: the value and base cost moved, and after a Bed and
      // ISA from a joint account, the owners' new shares
      const openingValue = inv.value;
      const tf = invMoves.flows.get(f.id);
      if (tf) {
        inv.value += tf.inValue - tf.outValue;
        inv.cost = (inv.cost ?? 0) + tf.inCost - tf.outCost;
      }
      const reshared = invMoves.owners.get(f.id);
      if (reshared) inv.owners = reshared.filter((o) => o.share > SHARE_EPSILON);
      const living = (personId: string) => { const q = clientsById.get(personId); return !!q && isAlive(q, year); };
      const rate = investmentGrowthRate(f, year, rates);
      const charge = f.annualCharge ?? 0;

      let due = inv.sales.length > 0 ? salesDue(inv.sales, year, rates) : [];
      if (due.length > 0 && !inv.owners.every((o) => living(o.personId))) {
        warnings.push(`The sales from ${f.name} in ${taxYearLabel(year)} aren’t used: not every owner is a living client that year.`);
        due = [];
      }
      const livingShare = inv.owners.filter((o) => living(o.personId)).reduce((t, o) => t + o.share, 0);
      const reinvest = f.incomeTreatment === 'reinvest';
      // shortfall funding (FAT-115): what the scenario's own sales leave can be sold on 6 April too, after them, and this
      // year's yield paid out instead of reinvested (Natural Yield). ISAs and Lifetime ISAs are drawn as ISAs, the rest
      // with the general accounts (§2). Held back (§7): a Lifetime ISA before the charge-free age; a VCT, EIS or SEIS
      // holding's subscriptions still in their holding period (sales take the oldest first)
      {
        const plannedSales = investmentYear({ value: inv.value, cost: inv.cost ?? 0 }, due, { growth: 0, charge: 0, yield: 0 }, 0);
        const valueLeft = plannedSales.closing;
        const costLeft = isVentureWrapper(f.wrapper) ? 0 : Math.max(0, (inv.cost ?? 0) - plannedSales.sales.reduce((t, x) => t + x.cost, 0));
        const allLiving = inv.owners.length > 0 && inv.owners.every((o) => living(o.personId));
        const holderAge = inv.owners.length === 1 ? ty.ages[inv.owners[0].personId] ?? null : null;
        const lisaHeld = f.wrapper === 'lisa' && (holderAge == null || holderAge < settingNumber(cfg, 'isa.lifetimeChargeFreeAge')) && holdBack('funding.holdBackLisa', f.id);
        let free = valueLeft;
        if (isVentureWrapper(f.wrapper) && holdBack('funding.holdBackVentureCapital', f.id)) {
          const vs = ventureSettings(cfg);
          const held = inv.lots.reduce((t, l) => t + l.cost * l.held, 0);
          const past = inv.lots.filter((l) => addYears(l.date, vs.holdingYears[l.scheme]) <= `${year}-04-06`).reduce((t, l) => t + l.cost * l.held, 0);
          free = held > 0 ? valueLeft * (past / held) : 0;
          if (free < valueLeft - PENNY) heldBack.push({ planId: f.id, rule: 'ventureCapital' });
        }
        if (lisaHeld) heldBack.push({ planId: f.id, rule: 'lisa' });
        if (!fundingChoices.get(f.id)?.excluded && allLiving && !lisaHeld && (free > PENNY || (reinvest && f.yieldRate > 0))) {
          const isaKind = isTaxFreeWrapper(f.wrapper);
          candidates.push({
            planId: f.id, kind: isaKind ? 'isa' : 'gia', name: f.name, owners: inv.owners.map((o) => ({ personId: o.personId, share: o.share })), available: free,
            ...(isaKind || isVentureWrapper(f.wrapper) ? {} : { gainShare: valueLeft > 0 ? Math.max(0, 1 - costLeft / valueLeft) : 0 }),
            yieldIncome: reinvest ? valueLeft * f.yieldRate : 0,
          });
        }
      }
      const autoInv = autoDraws.get(f.id);
      if (autoInv && autoInv.gross > PENNY && inv.owners.every((o) => living(o.personId))) {
        due = [...due, { saleId: `${AUTO_DRAW}${f.id}`, all: false, amount: autoInv.gross }];
        drawsTaken.push({ planId: f.id, kind: isTaxFreeWrapper(f.wrapper) ? 'isa' : 'gia', name: f.name, gross: autoInv.gross, ...(autoInv.yieldTaken > PENNY ? { yieldTaken: autoInv.yieldTaken } : {}) });
      } else if (autoInv && autoInv.yieldTaken > PENNY) {
        drawsTaken.push({ planId: f.id, kind: isTaxFreeWrapper(f.wrapper) ? 'isa' : 'gia', name: f.name, gross: 0, yieldTaken: autoInv.yieldTaken });
      }
      /** The share of the yield paid out: all of it if the account pays it out; with Natural Yield, what's needed of it. */
      const yieldBefore = Math.max(0, inv.value - due.reduce((t, d) => t + (d.all ? inv.value : d.amount), 0)) * f.yieldRate;
      const paidOutShare = !reinvest ? livingShare : autoInv && autoInv.yieldTaken > PENNY && yieldBefore > 0 ? Math.min(livingShare, autoInv.yieldTaken / yieldBefore) : 0;
      // a stocks and shares ISA (FAT-167) or Lifetime ISA (FAT-97): no tax on the income, no capital gain on a sale
      const isa = isTaxFreeWrapper(f.wrapper);
      const lisa = f.wrapper === 'lisa';
      const wrapperName = lisa ? 'Lifetime ISA' : 'stocks and shares ISA';
      // a VCT, EIS or SEIS holding (FAT-98): sold lot by lot, oldest first, then this year's new subscriptions go in
      const venture = isVentureWrapper(f.wrapper) ? f.wrapper : null;
      const ventureParts = new Map<string, VentureSalePart[]>();
      let subscribed = 0;
      let fresh: VentureLot[] = [];
      let r: ReturnType<typeof investmentYear>;
      if (venture) {
        const vs = ventureSettings(cfg);
        const pre = investmentYear({ value: inv.value, cost: 0 }, due, { growth: 0, charge: 0, yield: 0 }, 0);
        const openingCost = lotsCost(inv.lots);
        // relief on a lot claimed this year isn't worked out until the tax is: what's due is taken as given
        let lots: VentureLot[] = inv.lots.map((l) => ({ ...l, reliefGiven: l.reliefGiven ?? (l.claimYear != null && l.claimYear >= year ? l.reliefDue : 0) }));
        let left = inv.value;
        for (const x of pre.sales) {
          if (x.sold <= 0) continue;
          const res = sellFromLots(lots, left, x.sold, `${year}-04-06`, vs); // not-config: 6 April, the start of the tax year
          lots = res.lots;
          left -= x.sold;
          ventureParts.set(x.saleId, res.parts);
        }
        const costLeft = lotsCost(lots);
        fresh = inv.pending.filter((l) => Number(l.date.slice(0, 4)) === year && living(l.personId)); // not-config: the year in an ISO date
        for (const l of fresh) optional.push({ personId: l.personId, what: `${VENTURE_NAMES[l.scheme]} subscription to ${f.name}`, requested: l.cost, paid: l.cost * share });
        // cut back (FAT-105): a smaller subscription, with its relief in proportion
        if (share < 1) fresh = fresh.map((l) => ({ ...l, cost: l.cost * share, reliefDue: l.reliefDue * share })).filter((l) => l.cost > PENNY);
        subscribed = fresh.reduce((t, l) => t + l.cost, 0);
        for (const l of fresh) ventureSubs.set(l.personId, [...(ventureSubs.get(l.personId) ?? []), { lotId: l.id, assetId: inv.assetId, scheme: l.scheme, amount: l.cost }]);
        inv.lots = [...lots, ...fresh];
        inv.pending = inv.pending.filter((l) => Number(l.date.slice(0, 4)) > year); // not-config: the year in an ISO date
        const after = investmentYear({ value: left + subscribed, cost: costLeft + subscribed }, [], { growth: rate, charge, yield: f.yieldRate }, paidOutShare);
        const sales = pre.sales.map((x) => {
          const cost = (ventureParts.get(x.saleId) ?? []).reduce((t, q) => t + q.cost, 0);
          return { ...x, cost, gain: x.sold - cost };
        });
        r = { ...after, opening: inv.value, openingCost, sales };
      } else {
        r = investmentYear({ value: inv.value, cost: inv.cost }, due, { growth: rate, charge, yield: f.yieldRate }, paidOutShare, tf?.outOfMarket ?? 0);
      }
      /** Each venture sale's relief withdrawn and whether its gain is exempt, for the year record. */
      const ventureSaleInfo = new Map<string, { withdrawn: number; exempt: boolean }>();
      const sold = r.sales.reduce((t, x) => t + x.sold, 0);
      const joint = inv.owners.length > 1;
      const ownerNames = inv.owners.map((o) => fullName(clientsById.get(o.personId)?.person ?? { firstName: 'Someone', lastName: null } as ProjectPerson));
      if (year === base) {
        lines.push({
          id: `${year}:note:investment-value:${f.id}`, category: 'note', investmentId: f.id, assetId: inv.assetId, amount: 0, label: `Investment: ${f.name}`,
          explanation: `The value of ${formatMoney(f.value)} (${longDate(f.valueAsAt)}) is taken as the value on 6 April ${base}${isa ? `. A ${wrapperName}: its income and sales are tax-free, so there’s no base cost.`
            : venture ? `. A ${VENTURE_NAMES[venture]} holding: its cost is what its ${inv.lots.length} subscription${inv.lots.length === 1 ? '' : 's'} cost, ${formatMoney(r.openingCost)}, and each has its own holding period.` : `, with a base cost of ${formatMoney(f.baseCost)}.`}`,
        });
      }
      // sales, each taking its share of the pool's cost
      let costBefore = r.openingCost;
      let valueBefore = r.opening;
      /** A Lifetime ISA's withdrawal charge on each sale (FAT-97), for the year record. */
      const saleCharges = new Map<string, number>();
      for (const x of r.sales) {
        // a draw to cover the shortfall is recorded as what was sold, not what was asked for
        if (x.saleId === `${AUTO_DRAW}${f.id}`) {
          const d = drawsTaken.find((t) => t.planId === f.id);
          if (d) d.gross = x.sold;
        }
        if (x.capped && !saleCapWarned.has(x.saleId)) {
          saleCapWarned.add(x.saleId);
          warnings.push(`A sale from ${f.name} asks for ${formatMoney(x.requested)} in ${taxYearLabel(year)}, but only ${formatMoney(x.sold)} is left${x.sold > 0 ? ', so that’s sold' : ''}.`);
        }
        if (x.sold > 0) {
          lines.push({
            id: `${year}:asset:${inv.assetId}:sale:${x.saleId}`, category: 'asset', investmentId: f.id, assetId: inv.assetId, amount: x.sold, label: `Sale: ${f.name}`,
            explanation: `${formatMoney(x.sold)} sold at the start of the year${x.capped ? ` (${formatMoney(x.requested)} was asked for, but that’s all there was)` : ''}, out of ${formatMoney(valueBefore)}. `
              + (isa ? `Tax-free (${wrapperName}): no capital gain. ` : venture ? ventureSaleText(ventureParts.get(x.saleId) ?? [], venture) : `Its cost is ${formatMoney(x.cost)}: the ${formatMoney(costBefore)} base cost × ${formatMoney(x.sold)} ÷ ${formatMoney(valueBefore)} (TCGA 1992 s42), a ${x.gain >= 0 ? 'gain' : 'loss'} of ${formatMoney(Math.abs(x.gain))}. `)
              + `The proceeds go to ${joint ? `the owners’ cash reserves by their shares (${inv.owners.map((o, k) => `${ownerNames[k]} ${percent(o.share)}`).join(', ')})` : `${ownerNames[0]}’s cash reserve`}.`,
          });
        }
        costBefore -= x.cost;
        valueBefore -= x.sold;
        if (x.sold <= 0) continue;
        if (isa) {
          for (const o of inv.owners) {
            const amount = x.sold * o.share;
            saleProceeds.set(o.personId, (saleProceeds.get(o.personId) ?? 0) + amount);
            noteAuto(x.saleId, o.personId, amount);
            let share: IsaSaleShare = { investmentId: f.id, assetId: inv.assetId, saleId: x.saleId, amount, charge: 0 };
            if (lisa) {
              // the charge (FAT-97): not once it has passed to someone else on the holder's death, when it's no longer a LISA
              const reason = inv.sales.find((z) => z.id === x.saleId)?.params.reason ?? 'other';
              const age = ty.ages[o.personId] ?? null;
              const dying = timeline.finalYear[o.personId] === year;
              const inherited = inv.holder !== o.personId;
              const charge = inherited ? 0 : lisaWithdrawalCharge(amount, { age, reason, dying }, lisaS);
              share = { ...share, charge, reason };
              saleCharges.set(x.saleId, (saleCharges.get(x.saleId) ?? 0) + charge);
              if (charge > 0) {
                lisaCharges.set(o.personId, (lisaCharges.get(o.personId) ?? 0) + charge);
                lines.push({
                  id: `${year}:note:${o.personId}:lisa-charge:${x.saleId}`, category: 'note', personId: o.personId, investmentId: f.id, assetId: inv.assetId, amount: charge,
                  label: `Lifetime ISA withdrawal charge: ${f.name}`,
                  explanation: `${percent(lisaS.chargeRate)} of the ${formatMoney(amount)} withdrawn, which isn’t for a first home or terminal illness, before age ${lisaS.chargeFreeAge} (${age == null ? 'the date of birth isn’t known' : `${age} on 6 April`}). Paid from the cash reserve the proceeds went into.`, // not-config(not a tax figure): the date in words
                });
              } else {
                const why = inherited ? 'it passed on a death, so it’s no longer a Lifetime ISA'
                  : dying ? 'the holder dies this year'
                  : reason === 'first_home' ? 'it’s for a first home' : reason === 'terminal_illness' ? 'it’s for terminal illness'
                  : `the holder is ${age} on 6 April, ${lisaS.chargeFreeAge} or over`;
                lines.push({
                  id: `${year}:note:${o.personId}:lisa-no-charge:${x.saleId}`, category: 'note', personId: o.personId, investmentId: f.id, assetId: inv.assetId, amount: 0,
                  label: `No Lifetime ISA withdrawal charge: ${f.name}`, explanation: `No charge on the ${formatMoney(amount)} withdrawn: ${why}.`,
                });
              }
            }
            isaSales.set(o.personId, [...(isaSales.get(o.personId) ?? []), share]);
          }
          continue;
        }
        if (venture) {
          // one owner: the proceeds, any relief withdrawn, and the gain on the lots it's chargeable on
          const o = inv.owners[0];
          const parts = ventureParts.get(x.saleId) ?? [];
          saleProceeds.set(o.personId, (saleProceeds.get(o.personId) ?? 0) + x.sold);
          noteAuto(x.saleId, o.personId, x.sold);
          const withdrawn = parts.reduce((t, q) => t + q.withdrawn, 0);
          if (withdrawn > 0) ventureWithdrawn.set(o.personId, (ventureWithdrawn.get(o.personId) ?? 0) + withdrawn);
          const charged = parts.filter((q) => q.chargeable);
          const exempt = charged.length === 0;
          ventureSaleInfo.set(x.saleId, { withdrawn, exempt });
          ventureSales.set(o.personId, [...(ventureSales.get(o.personId) ?? []), { assetId: inv.assetId, saleId: x.saleId, proceeds: x.sold, withdrawn, exempt }]);
          if (!exempt) {
            const proceeds = charged.reduce((t, q) => t + q.proceeds, 0);
            const gain = charged.reduce((t, q) => t + (q.gain >= 0 ? q.gain : q.allowableLoss), 0);
            const g: CapitalGainYear = { investmentId: f.id, assetId: inv.assetId, saleId: x.saleId, proceeds, cost: proceeds - gain, gain };
            capitalGains.set(o.personId, [...(capitalGains.get(o.personId) ?? []), g]);
            lines.push({
              id: `${year}:note:${o.personId}:capital-gain:${x.saleId}`, category: 'note', personId: o.personId, investmentId: f.id, assetId: inv.assetId, amount: gain,
              label: `Capital ${gain >= 0 ? 'gain' : 'loss'}: ${f.name}`,
              explanation: `Proceeds of ${formatMoney(proceeds)} less ${formatMoney(proceeds - gain)} of cost${charged.length < parts.length ? ', on the shares whose gain isn’t exempt' : ''}${charged.some((q) => q.gain < 0) ? ' (a loss is on the cost less any relief kept, TCGA 1992 s150A(2))' : ''}.`,
            });
          }
          continue;
        }
        for (const [k, o] of inv.owners.entries()) {
          saleProceeds.set(o.personId, (saleProceeds.get(o.personId) ?? 0) + x.sold * o.share);
          noteAuto(x.saleId, o.personId, x.sold * o.share);
          const g: CapitalGainYear = { investmentId: f.id, assetId: inv.assetId, saleId: x.saleId, proceeds: x.sold * o.share, cost: x.cost * o.share, gain: x.gain * o.share };
          capitalGains.set(o.personId, [...(capitalGains.get(o.personId) ?? []), g]);
          lines.push({
            id: `${year}:note:${o.personId}:capital-gain:${x.saleId}`, category: 'note', personId: o.personId, investmentId: f.id, assetId: inv.assetId, amount: g.gain,
            label: `Capital ${g.gain >= 0 ? 'gain' : 'loss'}: ${f.name}`,
            explanation: `${joint ? `${ownerNames[k]}’s ${percent(o.share)} share: ` : ''}proceeds of ${formatMoney(g.proceeds)} less ${formatMoney(g.cost)} of base cost. Capital gains tax on it is worked out from FAT-91.`,
          });
        }
      }
      // Natural Yield (FAT-117): the yield is worked out on what's left after this year's sales, the automatic ones
      // included, so what's paid out can be less than the draw asked for; the year records what was paid out
      if (reinvest && autoInv && autoInv.yieldTaken > PENNY) {
        for (const o of inv.owners) noteDrawIncome(o.personId, r.paidOut * o.share);
        const d = drawsTaken.find((t) => t.planId === f.id);
        if (d) d.yieldTaken = r.paidOut;
        yieldPaidOut.set(f.id, r.paidOut);
      }
      // income: each living owner's share is their dividend income (in an ISA, tax-free income)
      if (r.income > 0) {
        for (const [k, o] of inv.owners.entries()) {
          if (!living(o.personId)) continue;
          const amount = r.income * o.share;
          const inc = savingsIncome.get(o.personId) ?? { taxable: 0, taxFree: 0, lines: [] };
          savingsIncome.set(o.personId, inc);
          // VCT dividends are tax-free too (ITTOIA 2005 s709); EIS and SEIS dividends are taxed
          if (isa || venture === 'vct') inc.isaIncome = (inc.isaIncome ?? 0) + amount;
          else inc.dividends = (inc.dividends ?? 0) + amount;
          // what Natural Yield paid out of a reinvesting account comes to the owners; only the rest stays in it
          if (reinvest) reinvestedIncome.set(o.personId, (reinvestedIncome.get(o.personId) ?? 0) + r.reinvested * o.share);
          inc.lines.push({
            id: `${year}:income:${isa ? 'isa-income' : 'investment-income'}:${f.id}:${o.personId}`, category: 'income', personId: o.personId, investmentId: f.id, assetId: inv.assetId,
            amount, label: `${isa ? 'ISA income' : venture === 'vct' ? 'Tax-free dividends' : 'Dividends'}: ${f.name}`,
            explanation: `${percent(f.yieldRate)} yield on ${formatMoney(r.invested)}, the value on 6 April${sold > 0 ? ' after the sales' : ''}${joint ? `: ${ownerNames[k]}’s ${percent(o.share)} share of ${formatMoney(r.income)}` : ''}. `
              + (isa
                ? `${reinvest ? 'Reinvested: it stays in the account.' : 'Paid out of the account.'} Tax-free (${wrapperName}).`
                : venture === 'vct' ? `${reinvest ? 'Reinvested: it stays in the holding.' : 'Paid out of the holding.'} Tax-free (VCT dividends, ITTOIA 2005 s709).`
                : `${reinvest ? 'Reinvested: it stays in the account and adds to the base cost (HMRC CG57707).' : 'Paid out of the account.'} Taxed as dividends.`),
          });
        }
      }
      const source = f.growthRate == null ? `the risk ${f.riskLevel ?? DEFAULT_RISK_LEVEL} setting` : 'the investment’s own rate';
      lines.push({
        id: `${year}:asset:${inv.assetId}:growth`, category: 'asset', investmentId: f.id, assetId: inv.assetId, amount: r.growth, label: `Growth: ${f.name}`,
        explanation: `${percent(rate)} (${source}) on ${formatMoney(r.invested)}, ${sold > 0 ? `the value after ${formatMoney(sold)} sold at the start of the year` : 'the value on 6 April'}. A total return: the ${percent(f.yieldRate)} yield is part of it.`,
      });
      if (r.charges > 0) {
        lines.push({
          id: `${year}:asset:${inv.assetId}:charges`, category: 'asset', investmentId: f.id, assetId: inv.assetId, amount: r.charges, label: `Charges: ${f.name}`,
          explanation: `${percent(charge)} a year on the value after growth, ${formatMoney(r.invested + r.growth)}.`,
        });
      }
      if (r.paidOut > 0) {
        lines.push({
          id: `${year}:asset:${inv.assetId}:income-paid-out`, category: 'asset', investmentId: f.id, assetId: inv.assetId, amount: r.paidOut, label: `Income paid out: ${f.name}`,
          explanation: isa ? 'The yield, paid out to the owner, tax-free (ISA).' : 'The yield, paid out to the owners as dividends.',
        });
      }
      // Lifetime ISA payments and the bonus (FAT-97): in at the end of the year, so no growth on them this year
      const pays = lisa ? [...lisaYears.values()].flatMap((ly) => ly.payments).filter((x) => x.assetId === inv.assetId && x.paid > 0) : [];
      const paidIn = pays.reduce((t, x) => t + x.paid, 0);
      const bonus = pays.reduce((t, x) => t + x.bonus, 0);
      if (paidIn > 0) {
        const holder = clientsById.get(inv.owners[0].personId)?.person;
        lines.push({
          id: `${year}:asset:${inv.assetId}:lisa-paid-in`, category: 'asset', personId: holder?.id, investmentId: f.id, assetId: inv.assetId, amount: paidIn, label: `Paid in: ${f.name}`,
          explanation: `Paid in by ${holder ? fullName(holder) : 'the holder'} from their income at the end of the year, so no growth on it this year. No tax relief.`,
        });
        lines.push({
          id: `${year}:asset:${inv.assetId}:lisa-bonus`, category: 'asset', investmentId: f.id, assetId: inv.assetId, amount: bonus, label: `Government bonus: ${f.name}`,
          explanation: `${percent(lisaS.bonusRate)} of the ${formatMoney(paidIn)} paid in (on up to ${formatMoney(lisaS.limit)} a year). Added to the account; not income.`,
        });
      }
      for (const l of fresh) {
        const who = clientsById.get(l.personId)?.person;
        lines.push({
          id: `${year}:asset:${inv.assetId}:subscription:${l.id}`, category: 'asset', personId: l.personId, investmentId: f.id, assetId: inv.assetId, amount: l.cost, label: `Subscribed: ${f.name}`,
          explanation: `A new ${VENTURE_NAMES[l.scheme]} subscription by ${who ? fullName(who) : 'the holder'} on 6 April${sold > 0 ? ', after the sales' : ''}, paid from their income. Relief at ${percent(l.rate ?? 0)}, claimed in ${l.claimYear == null ? 'no year' : taxYearLabel(l.claimYear)}; held for ${ventureSettings(cfg).holdingYears[l.scheme]} years to keep it.`,
        });
      }
      investmentYears.push({
        assetId: inv.assetId, liquid: true, opening: openingValue, growth: r.growth, charges: r.charges, contributions: paidIn + bonus + subscribed, withdrawals: r.paidOut,
        transfersIn: tf?.inValue ?? 0, transfersOut: sold + (tf?.outValue ?? 0),
        closing: r.closing + paidIn + bonus, personId: joint ? undefined : inv.owners[0]?.personId, label: f.name,
        investment: {
          investmentId: f.id, wrapper: f.wrapper, growthRate: rate, rateSource: f.growthRate == null ? 'setting' : 'own', riskLevel: f.riskLevel ?? DEFAULT_RISK_LEVEL, chargeRate: charge, yieldRate: f.yieldRate,
          // an ISA has no base cost and its sales no gain (FAT-167): the pool arithmetic doesn't apply to it
          incomeTreatment: f.incomeTreatment, openingCost: isa ? 0 : r.openingCost, closingCost: isa ? 0 : r.closingCost,
          sales: isa ? r.sales.map((x) => ({ ...x, cost: 0, gain: 0, ...(lisa ? { charge: saleCharges.get(x.saleId) ?? 0 } : {}) }))
            : venture ? r.sales.map((x) => ({ ...x, ...(ventureSaleInfo.get(x.saleId) ?? { withdrawn: 0, exempt: false }) })) : r.sales,
          income: r.income, paidOut: r.paidOut, reinvested: r.reinvested, paidIn, bonus, ...(venture ? { subscribed } : {}), owners: inv.owners.map((o) => ({ ...o })),
          ...(invMoves.entries.has(f.id) ? { transfers: invMoves.entries.get(f.id) } : {}),
        },
      });
    }

    // investment bonds (FAT-93): on 6 April the allowance and the withdrawals, then growth less charges on what's left
    const bondYears: AssetYear[] = [];
    /** Each owner's share of this year's bond withdrawals (capital, into their cash reserve). */
    const bondShares = new Map<string, BondWithdrawalShare[]>();
    /** Each owner's share of this year's chargeable event gains (FAT-94), taxed in FAT-95. */
    const bondGainShares = new Map<string, BondGainShare[]>();
    const allowanceSettings = { rate: settingNumber(cfg, 'bonds.allowanceRate'), years: settingNumber(cfg, 'bonds.allowanceYears') };
    // transfers between bonds (FAT-175), on 6 April: worked out from the values then, and the bonds they leave run first
    const bondPlans: BondTransferPlan[] = bonds.filter((b) => !b.ended && ownersLiving(b.owners)).map((b) => ({
      id: b.facts.id, assetId: b.assetId, label: b.facts.name, owners: b.owners.map((o) => ({ ...o })), value: b.value, segments: b.seg.segments,
    }));
    const bondPlanIds = new Set(bondPlans.map((b) => b.id));
    const bondTransfersNow = bondTransferFacts.filter((t) => {
      if (t.year !== year) return false;
      if (bondPlanIds.has(t.sourceId) && bondPlanIds.has(t.targetId)) return true;
      warnings.push(`A transfer from ${bonds.find((b) => b.facts.id === t.sourceId)?.facts.name ?? 'a bond'} in ${taxYearLabel(year)} isn’t used: not every owner is a living client that year.`);
      return false;
    });
    const nameOf = (personId: string) => { const q = clientsById.get(personId); return q ? fullName(q.person) : 'The client'; };
    const bondMoves = bondTransfersForYear(year, bondTransfersNow, bondPlans, { holderName: nameOf });
    warnings.push(...bondMoves.warnings);
    allFees.push(...bondMoves.fees);
    for (const fee of bondMoves.fees) if (fee.fromCash > 0) feesFromCash.set(fee.personId, (feesFromCash.get(fee.personId) ?? 0) + fee.fromCash);
    const assignedIn = new Map<string, number>();
    /** Each owner's share of this year's bond top-ups (FAT-103), paid from their cash on 6 April. */
    const topUpsFromCash = new Map<string, number>();
    for (const t of topUpFacts) {
      if (bondTopUpDue(t, year) <= 0) continue;
      const bd = bonds.find((b) => b.facts.id === t.bondId);
      if (!bd) warnings.push(`A bond top-up in ${taxYearLabel(year)} isn’t used: its bond isn’t in the case.`);
      else if (bd.ended) warnings.push(`A top-up of ${bd.facts.name} in ${taxYearLabel(year)} isn’t used: the bond has ended.`);
      else if (!ownersLiving(bd.owners)) warnings.push(`A top-up of ${bd.facts.name} in ${taxYearLabel(year)} isn’t used: not every owner is a living client that year.`);
      else for (const o of bd.owners) optional.push({ personId: o.personId, what: `top-up of ${bd.facts.name}`, requested: bondTopUpDue(t, year) * o.share, paid: bondTopUpDue(t, year) * o.share * share });
    }
    const leaving = (b: BondState) => bondMoves.surrenders.has(b.facts.id) || bondMoves.assignments.has(b.facts.id);
    for (const bd of [...bonds].sort((x, y) => Number(leaving(y)) - Number(leaving(x)))) {
      if (bd.ended) continue;
      // money paid in by a surrender into this bond (FAT-175): new premiums on 6 April. A bond surrendered the same year
      // takes them after its own surrender, as a new policy
      // its value on 6 April, before money comes in (what an assignment brings, it brings before then)
      const before = bd.value - (assignedIn.get(bd.facts.id) ?? 0);
      let paidIn = 0;
      let toppedUp = 0;
      let outOfMarket = 0;
      const payIn = () => {
        // top-ups (FAT-103): new premiums on 6 April, from the owners' cash in their shares
        for (const t of topUpFacts) {
          const amount = bondTopUpDue(t, year) * share;
          if (t.bondId !== bd.facts.id || amount <= PENNY || !ownersLiving(bd.owners)) continue;
          const added = addPremium(bd.facts, { value: bd.value, allowance: bd.allowance, segments: bd.seg }, { date: `${year}-04-06`, amount, segments: t.params.segments }, allowanceSettings);
          bd.facts = { ...bd.facts, premiums: added.premiums };
          bd.value = added.value;
          bd.allowance = added.allowance;
          bd.seg = added.segments;
          bd.funded ||= bd.dormant;
          bd.dormant = false;
          toppedUp += amount;
          for (const o of bd.owners) topUpsFromCash.set(o.personId, (topUpsFromCash.get(o.personId) ?? 0) + amount * o.share);
          const names = bd.owners.map((o) => `${nameOf(o.personId)}${bd.owners.length > 1 ? ` ${percent(o.share)}` : ''}`).join(', ');
          lines.push({
            id: `${year}:asset:${bd.assetId}:top-up:${t.id}`, category: 'asset', bondId: bd.facts.id, assetId: bd.assetId, amount, label: `Top-up: ${bd.facts.name}`,
            ...(bd.owners.length === 1 ? { personId: bd.owners[0].personId } : {}),
            explanation: `${formatMoney(amount)} paid in on 6 April from cash (${names}): a new premium of ${t.params.segments} segment${t.params.segments === 1 ? '' : 's'}, with its own ${percent(allowanceSettings.rate)} allowance from this policy year.`,
          });
        }
        for (const pr of bondMoves.premiums.get(bd.facts.id) ?? []) {
        const added = addPremium(bd.facts, { value: bd.value, allowance: bd.allowance, segments: bd.seg }, { date: `${year}-04-06`, amount: pr.amount, segments: pr.segments }, allowanceSettings);
        bd.facts = { ...bd.facts, premiums: added.premiums };
        bd.value = added.value;
        bd.allowance = added.allowance;
        bd.seg = added.segments;
        bd.funded ||= bd.dormant;
        bd.dormant = false;
        paidIn += pr.amount;
        outOfMarket += (pr.amount * pr.months) / 12; // not-config: months in a year
        const from = bonds.find((b) => b.facts.id === pr.from)?.facts.name ?? 'a bond';
        lines.push({
          id: `${year}:asset:${bd.assetId}:premium:${pr.eventId}`, category: 'asset', bondId: bd.facts.id, assetId: bd.assetId, amount: pr.amount, label: `Premium from ${from}: ${bd.facts.name}`,
          explanation: `${formatMoney(pr.amount)} from surrendering ${from}, paid in on 6 April: ${pr.segments} segment${pr.segments === 1 ? '' : 's'}, with its own ${percent(allowanceSettings.rate)} allowance from this policy year.`,
        });
      } };
      const surrender = bondMoves.surrenders.get(bd.facts.id);
      if (!surrender) payIn();
      if (bd.dormant) continue;
      const assignment = bondMoves.assignments.get(bd.facts.id);
      if (assignment) {
        // assigned to a spouse, not for money (ITTOIA 2005 s514): the receiving bond takes the policy whole
        const tgt = bonds.find((b) => b.facts.id === assignment.targetId)!;
        const from = nameOf(bd.owners[0].personId);
        const to = nameOf(tgt.owners[0].personId);
        if (tgt.facts.wrapper !== bd.facts.wrapper) warnings.push(`${tgt.facts.name} is taken as ${BOND_WRAPPER_NAMES[bd.facts.wrapper]}, as ${bd.facts.name} is: an assignment moves the same policy.`);
        tgt.facts = { ...tgt.facts, wrapper: bd.facts.wrapper, premiums: bd.facts.premiums };
        tgt.value = bd.value;
        tgt.allowance = { ...bd.allowance };
        tgt.seg = { ...bd.seg };
        tgt.dormant = false;
        tgt.funded = true;
        assignedIn.set(tgt.facts.id, bd.value);
        warnings.push(`${to} is taken as the life assured of ${tgt.facts.name} from ${taxYearLabel(year)}, as the projection treats a bond’s owners as its lives assured. If ${bd.facts.name} was written on ${from}’s life alone, it really ends on ${from}’s death.`);
        const r0 = bondYear(bd.facts, { value: 0, allowance: bd.allowance, segments: bd.seg }, year, [], { growth: 0, charge: 0 }, allowanceSettings);
        lines.push({
          id: `${year}:asset:${bd.assetId}:assigned:${assignment.eventId}`, category: 'asset', personId: bd.owners[0].personId, bondId: bd.facts.id, assetId: bd.assetId, amount: bd.value,
          label: `Assigned to ${to}: ${bd.facts.name}`,
          explanation: `Assigned by ${from} to ${to} on 6 April, not for money, so not a chargeable event (ITTOIA 2005 s514). Its value of ${formatMoney(bd.value)}, premiums of ${formatMoney(bd.seg.premiums)} in ${bd.seg.segments} segment${bd.seg.segments === 1 ? '' : 's'}, ${formatMoney(bd.allowance.withdrawalsToDate)} withdrawn to date and its allowance go with it, as ${tgt.facts.name}; later gains are ${to}’s.`,
        });
        bondYears.push({
          assetId: bd.assetId, liquid: true, opening: bd.value, growth: 0, charges: 0, contributions: 0, withdrawals: 0, transfersIn: 0, transfersOut: bd.value, closing: 0,
          personId: bd.owners[0].personId, label: bd.facts.name,
          bond: {
            bondId: bd.facts.id, wrapper: bd.facts.wrapper, growthRate: 0, rateSource: 'own', chargeRate: 0, startDate: bondStart(bd.facts.premiums), premiumsPaid: bd.seg.premiums, segments: bd.seg.segments,
            segmentsBought: bd.facts.premiums.reduce((t, x) => t + x.segments, 0), withdrawals: [], allowance: r0.allowance, withdrawalsToDate: bd.allowance.withdrawalsToDate, gainsToDate: bd.allowance.gainsTaxed,
            owners: bd.owners.map((o) => ({ ...o })), events: [], assigned: true, ...(bondMoves.entries.has(bd.facts.id) ? { transfers: bondMoves.entries.get(bd.facts.id) } : {}),
          },
        });
        bd.ended = true;
        bd.value = 0;
        continue;
      }
      const inByAssignment = assignedIn.get(bd.facts.id) ?? 0;
      let f = bd.facts;
      const living = (personId: string) => { const q = clientsById.get(personId); return !!q && isAlive(q, year); };
      const label = `${f.name}`;
      const wrapperName = BOND_WRAPPER_NAMES[f.wrapper];
      let start = bondStart(f.premiums);
      const addShare = (personId: string, share: BondWithdrawalShare) => {
        saleProceeds.set(personId, (saleProceeds.get(personId) ?? 0) + share.amount);
        noteAuto(share.withdrawalId, personId, share.amount);
        bondShares.set(personId, [...(bondShares.get(personId) ?? []), share]);
      };
      const rate = f.growthRate ?? rates('economic.investmentReturn', year);
      const charge = f.annualCharge ?? 0;
      let due = bd.withdrawals.length > 0 ? bondWithdrawalsDue(bd.withdrawals, year, bd.seg.premiums, rates) : [];
      const surrenderTo = surrender ? bonds.find((b) => b.facts.id === surrender.targetId)!.facts.name : '';
      if (surrender) {
        // surrendered to move provider (FAT-175): everything, on 6 April, the exit charge kept by the provider first
        if (due.length > 0) warnings.push(`The withdrawals from ${f.name} in ${taxYearLabel(year)} aren’t used: it’s surrendered on 6 April to move to ${surrenderTo}.`);
        due = [{ withdrawalId: `${surrender.eventId}:surrender`, amount: 0, method: 'all' }];
      }
      if (due.length > 0 && `${year}-04-06` < start) {
        warnings.push(`The withdrawals from ${f.name} in ${taxYearLabel(year)} aren’t used: the bond started on ${longDate(start)}, after 6 April.`);
        due = [];
      }
      if (due.length > 0 && !bd.owners.every((o) => living(o.personId))) {
        warnings.push(`The withdrawals from ${f.name} in ${taxYearLabel(year)} aren’t used: not every owner is a living client that year.`);
        due = [];
      }
      // shortfall funding (FAT-115): what the scenario's own withdrawals leave can be withdrawn on 6 April too, across all
      // the segments (§5): within the 5% allowance still unused, untaxed; above it, a chargeable event gain. Held back (§7)
      // until a surrender the scenario plans
      if (!surrender && `${year}-04-06` >= start && bd.owners.length > 0 && bd.owners.every((o) => living(o.personId))) {
        const probe = bondYear(f, { value: bd.value, allowance: bd.allowance, segments: bd.seg }, year, due, { growth: rate, charge }, allowanceSettings, outOfMarket);
        const left = probe.ended ? 0 : Math.max(0, probe.opening - probe.withdrawn);
        // only a bond whose surrender this scenario plans (FAT-117: a bond with none was held back every year)
        const surrenderYear = bondSurrenderYear.get(f.id);
        const kept = surrenderYear != null && year < surrenderYear && holdBack('funding.holdBackBondSurrender', f.id);
        if (kept) heldBack.push({ planId: f.id, rule: 'bondSurrender' });
        // a bond whose last life assured dies this year ends then and is paid out at the end of the year: like a pension in
        // its holder's death year (§6), it isn't drawn on that year (FAT-117)
        const endsOnDeath = bd.owners.every((o) => { const q = clientsById.get(o.personId); return !q || !isAlive(q, year + 1); });
        if (!fundingChoices.get(f.id)?.excluded && !kept && !endsOnDeath && left > PENNY) {
          candidates.push({
            planId: f.id, kind: 'bond', name: f.name, owners: bd.owners.map((o) => ({ personId: o.personId, share: o.share })), available: left,
            // an onshore bond's gain comes with basic rate tax treated as paid: roughly half the tax of an offshore one's
            bond: { allowance: Math.max(0, probe.allowance.available - probe.allowance.used), gainShare: f.wrapper === 'onshore_bond' ? 0.5 : 1 }, // not-config(not a tax figure): a first estimate of the net per £1; each run corrects it
          });
        }
        const autoBond = autoDraws.get(f.id);
        if (autoBond && autoBond.gross > PENNY && left > PENNY) {
          due = [...due, { withdrawalId: `${AUTO_DRAW}${f.id}`, amount: Math.min(autoBond.gross, left), method: 'across' }];
          drawsTaken.push({ planId: f.id, kind: 'bond', name: f.name, gross: Math.min(autoBond.gross, left) });
        }
      }
      let r = bondYear(f, { value: bd.value - (surrender?.exitCharge ?? 0), allowance: bd.allowance, segments: bd.seg }, year, due, { growth: rate, charge }, allowanceSettings, outOfMarket);
      if (surrender && bondMoves.premiums.has(f.id)) {
        // surrendered and paid into the same year: the money paid in starts a new policy after the surrender
        bd.facts = { ...f, premiums: [] };
        bd.value = 0;
        bd.allowance = { available: 0, asAt: `${year}-04-06`, withdrawalsToDate: 0, gainsTaxed: 0, previousExcessDate: null };
        bd.seg = { segments: 0, premiums: 0, share: 1 };
        payIn();
        f = bd.facts;
        start = bondStart(f.premiums);
        const again = bondYear(f, { value: bd.value, allowance: bd.allowance, segments: bd.seg }, year, [], { growth: rate, charge }, allowanceSettings, outOfMarket);
        r = { ...again, opening: r.opening, withdrawals: r.withdrawals, withdrawn: r.withdrawn, events: [...r.events, ...again.events] };
      }
      const segmentsBefore = bd.seg.segments;
      const events: BondChargeableEvent[] = [...r.events];
      // the last life assured dies this year (and the bond is still held): a chargeable event, the deceased's, on its value
      // at the end of the year (deaths are taken as at the end of the tax year)
      if (!r.ended && r.closing > 0 && year !== end && bd.owners.length > 0
        && bd.owners.every((o) => { const q = clientsById.get(o.personId); return !q || !isAlive(q, year + 1); })) {
        const x = surrenderGain(1, r.closing, { withdrawalsToDate: r.state.withdrawalsToDate, premiums: r.segments.premiums, gainsTaxed: r.state.gainsTaxed });
        events.push({ kind: 'death', date: `${year + 1}-04-05`, segments: r.segments.segments, segmentsOf: r.segments.segments, ...x, startDate: start, previousExcessDate: r.state.previousExcessDate ?? null });
      }
      const joint = bd.owners.length > 1;
      const ownerNames = bd.owners.map((o) => fullName(clientsById.get(o.personId)?.person ?? { firstName: 'Someone', lastName: null } as ProjectPerson));
      if (year === base && !bd.funded) {
        const a = initialAllowance(f, allowanceSettings);
        lines.push({
          id: `${year}:note:bond-value:${f.id}`, category: 'note', bondId: f.id, assetId: bd.assetId, amount: 0, label: `Investment bond: ${f.name}`,
          explanation: `The value of ${formatMoney(f.value)} (${longDate(f.valueAsAt)}) is taken as the value on 6 April ${base}. Started ${longDate(start)}; premiums ${formatMoney(bd.seg.premiums)} in ${bd.seg.segments} segment${bd.seg.segments === 1 ? '' : 's'}; `
            + `${formatMoney(f.withdrawalsToDate)} withdrawn and ${formatMoney(f.gainsTaxed)} of gains taxed before then. The 5% allowance available then: ${formatMoney(a.amount)}, `
            + `${a.source === 'provider' ? 'from the provider’s statement' : `${formatMoney(a.builtUp)} built up less ${formatMoney(f.withdrawalsToDate)} withdrawn (assuming no excess so far)`}.`,
        });
      }
      const al = r.allowance;
      const allowanceName = `${percent(al.rate)} allowance`;
      const allowanceText = `Policy year ${al.policyYear} (${longDate(al.policyYearFrom)} to ${longDate(al.policyYearTo)}): ${formatMoney(al.broughtForward)} of the ${allowanceName} brought forward`
        + `${al.added > 0 ? ` and ${formatMoney(al.added)} added (${percent(al.rate)} of the premiums in their first ${al.years} policy years)` : ''}, so ${formatMoney(al.available)} available`
        + `${al.surrendered > 0 ? `, of which ${formatMoney(al.surrendered)} went with the segments cashed in` : ''}`;
      const destination = `The money goes to ${joint ? `the owners’ cash reserves by their shares (${bd.owners.map((o, k) => `${ownerNames[k]} ${percent(o.share)}`).join(', ')})` : `${ownerNames[0]}’s cash reserve`}.`;
      let held = segmentsBefore;
      for (const w of r.withdrawals) {
        if (w.capped && !withdrawalCapWarned.has(w.withdrawalId)) {
          withdrawalCapWarned.add(w.withdrawalId);
          warnings.push(`A withdrawal from ${f.name} asks for ${formatMoney(w.requested)} in ${taxYearLabel(year)}, but only ${formatMoney(w.taken)} is left${w.taken > 0 ? ', so that’s taken' : ''}.`);
        }
        if (w.taken <= 0) continue;
        if (surrender && w.withdrawalId === `${surrender.eventId}:surrender`) {
          const arrives = w.taken - surrender.fromTransfer;
          lines.push({
            id: `${year}:asset:${bd.assetId}:surrender:${surrender.eventId}`, category: 'asset', bondId: f.id, assetId: bd.assetId, amount: w.taken, label: `Surrendered to move to ${surrenderTo}: ${f.name}`,
            explanation: `${formatMoney(w.taken)} paid out on 6 April${surrender.exitCharge > 0 ? `, after the provider’s ${formatMoney(surrender.exitCharge)} exit charge` : ''}: all ${w.segments} segment${w.segments === 1 ? '' : 's'} cashed in, a chargeable event.`
              + `${surrender.fromTransfer > 0 ? ` The ${formatMoney(surrender.fromTransfer)} adviser fee is taken from it;` : ''} ${formatMoney(arrives)} is paid into ${surrenderTo} as a new premium.`,
          });
          continue;
        }
        const how = w.method === 'all'
          ? `the bond surrendered on 6 April: all ${w.segments} segment${w.segments === 1 ? '' : 's'} cashed in`
          : w.method === 'segments'
            ? `${w.segments} whole segment${w.segments === 1 ? '' : 's'} of ${held} cashed in on 6 April, enough to cover the ${formatMoney(w.requested)} asked for${w.taken > w.requested + 0.005 ? ` (the extra ${formatMoney(w.taken - w.requested)} goes to cash too)` : ''}`
            : `withdrawn on 6 April${w.capped ? ` (${formatMoney(w.requested)} was asked for, but that’s all there was)` : ''}, evenly across the ${held} segment${held === 1 ? '' : 's'}`;
        if (w.method !== 'across') held -= w.segments ?? 0;
        lines.push({
          id: `${year}:asset:${bd.assetId}:withdrawal:${w.withdrawalId}`, category: 'asset', bondId: f.id, assetId: bd.assetId, amount: w.taken,
          label: `${w.method === 'all' ? 'Surrendered' : w.method === 'segments' ? 'Segments cashed in' : 'Withdrawal'}: ${f.name}`,
          explanation: `${formatMoney(w.taken)}, ${how}. ${destination}`,
        });
        for (const o of bd.owners) addShare(o.personId, { bondId: f.id, assetId: bd.assetId, withdrawalId: w.withdrawalId, amount: w.taken * o.share });
      }
      if (!r.ended && (r.withdrawn > 0 || al.added > 0 || year === base)) {
        lines.push({
          id: `${year}:note:bond-allowance:${f.id}`, category: 'note', bondId: f.id, assetId: bd.assetId, amount: al.excess, label: `${percent(al.rate)} allowance: ${f.name}`,
          explanation: `${allowanceText}. ${al.used > 0 || al.excess > 0 ? `${formatMoney(al.used + al.excess)} withdrawn across the segments: ` : ''}`
            + (al.excess > 0
              ? `${formatMoney(al.excess)} over the allowance, a chargeable event gain at the end of the policy year (ITTOIA 2005 s507), which uses up the allowance so far (it starts again from nothing).`
              : `${formatMoney(al.carriedForward)} carried forward.`)
            + `${al.toCome > 0 ? ` ${formatMoney(al.toCome)} still to come in later policy years.` : ''}`,
        });
      }
      // chargeable events (FAT-94): each owner's share of the gain (s469), taxed in FAT-95
      const autoTaken = r.withdrawals.filter((w) => w.withdrawalId.startsWith(AUTO_DRAW)).reduce((t, w) => t + w.taken, 0);
      for (const [k, e] of events.entries()) {
        const fromDraws = e.kind === 'excess' ? Math.min(e.gain, autoTaken) : 0;
        for (const o of bd.owners) {
          bondGainShares.set(o.personId, [...(bondGainShares.get(o.personId) ?? []), {
            bondId: f.id, assetId: bd.assetId, wrapper: f.wrapper, kind: e.kind, date: e.date, share: o.share, gain: e.gain * o.share, deficiency: e.deficiency * o.share,
            startDate: e.startDate, previousExcessDate: e.previousExcessDate, years: topSlicingYears(e),
            ...(fromDraws > 0 ? { fromDraws: fromDraws * o.share } : {}),
          }]);
        }
        lines.push({
          id: `${year}:note:bond-gain:${f.id}:${k}`, category: 'note', bondId: f.id, assetId: bd.assetId, amount: e.gain, label: `Chargeable event gain: ${f.name}`,
          explanation: bondEventText(e, wrapperName) + (joint ? ` Shared by the owners’ shares: ${bd.owners.map((o, j) => `${ownerNames[j]} ${formatMoney(e.gain * o.share)}`).join(', ')}.` : ` ${ownerNames[0]}’s.`)
            + ' Taxed as savings income, with top-slicing relief: see the owner’s tax.',
        });
      }
      const source = f.growthRate == null ? 'the investment bond return setting' : 'the bond’s own rate';
      if (!r.ended) {
        lines.push({
          id: `${year}:asset:${bd.assetId}:growth`, category: 'asset', bondId: f.id, assetId: bd.assetId, amount: r.growth, label: `Growth: ${f.name}`,
          explanation: `${percent(rate)} (${source}) on ${formatMoney(r.invested)}, ${r.withdrawn > 0 ? `the value after ${formatMoney(r.withdrawn)} taken on 6 April` : 'the value on 6 April'}.`, // not-config(not a tax figure): the date in words
        });
      }
      if (r.charges > 0) {
        lines.push({
          id: `${year}:asset:${bd.assetId}:charges`, category: 'asset', bondId: f.id, assetId: bd.assetId, amount: r.charges, label: `Charges: ${f.name}`,
          explanation: `${percent(charge)} a year on the value after growth, ${formatMoney(r.invested + r.growth)}.`,
        });
      }
      const moved = paidIn + inByAssignment;
      bondYears.push({
        assetId: bd.assetId, liquid: true, opening: before, growth: r.growth, charges: r.charges, contributions: toppedUp, withdrawals: 0,
        transfersIn: moved, transfersOut: r.withdrawn + (surrender?.exitCharge ?? 0),
        closing: r.closing, personId: joint ? undefined : bd.owners[0]?.personId, label,
        bond: {
          bondId: f.id, wrapper: f.wrapper, growthRate: rate, rateSource: f.growthRate == null ? 'setting' : 'own', chargeRate: charge, startDate: start,
          premiumsPaid: r.segments.premiums, segments: r.segments.segments, segmentsBought: f.premiums.reduce((t, p) => t + p.segments, 0), withdrawals: r.withdrawals, allowance: r.allowance,
          withdrawalsToDate: r.state.withdrawalsToDate, gainsToDate: r.state.gainsTaxed, owners: bd.owners.map((o) => ({ ...o })), events,
          ...(r.ended ? { surrendered: true } : {}),
          ...(bondMoves.entries.has(f.id) ? { transfers: bondMoves.entries.get(f.id) } : {}),
        },
      });
      bd.allowance = r.state;
      bd.seg = r.segments;
      if (r.ended) {
        bd.ended = true;
        bd.value = 0;
      }
    }

    // businesses, cars, art and other assets (FAT-107): held at value, or growth on the value at 6 April; a sale at the
    // start of its year, the proceeds to the owners' cash reserves, the gain (if not exempt) recorded for capital gains tax
    const otherYears: AssetYear[] = [];
    for (const oa of others) {
      if (oa.sold) continue;
      const f = oa.facts;
      const joint = oa.owners.length > 1;
      const what = OTHER_ASSET_KIND_LABELS[f.kind];
      const detailBase = { otherAssetId: f.id, kind: f.kind, businessRelief: f.businessRelief, isWasting: f.isWasting, owners: oa.owners.map((o) => ({ ...o })) };
      if (year === base) {
        lines.push({
          id: `${year}:note:other-asset-value:${f.id}`, category: 'note', assetId: oa.assetId, amount: 0, label: `${what}: ${f.name}`,
          explanation: `The value of ${formatMoney(f.value)} (${longDate(f.valueAsAt)}) is taken as the value on 6 April ${base}.`
            + `${f.projectValue ? '' : ' Its value isn’t projected: it’s held at this value.'}`,
        });
      }
      if (oa.sale?.year === year) {
        const sale = oa.sale;
        const r = otherAssetSale({ kind: f.kind, isWasting: f.isWasting, value: oa.value, cost: oa.cost, params: sale.params, chattelsExemption: settingNumber(cfg, 'cgt.chattelsExemption') });
        oa.sold = true;
        otherYears.push({
          assetId: oa.assetId, liquid: false, opening: oa.value, growth: r.price - oa.value, charges: r.saleCosts, contributions: 0, withdrawals: 0,
          transfersIn: 0, transfersOut: r.netProceeds, closing: 0, personId: joint ? undefined : oa.owners[0]?.personId, label: f.name,
          otherAsset: { ...detailBase, growthRate: 0, rateSource: 'held', sale: { ...r, saleId: sale.id } },
        });
        const ownerNames = oa.owners.map((o) => fullName(clientsById.get(o.personId)?.person ?? { firstName: 'Someone', lastName: null } as ProjectPerson));
        const cgtText = r.exempt === 'car' ? 'A car is exempt from capital gains tax (TCGA 1992 s263).'
          : r.exempt === 'wasting' ? 'It’s a wasting asset, so it’s exempt from capital gains tax (TCGA 1992 s45).'
            : r.cost == null ? 'There’s no base cost, so the gain isn’t worked out.'
              : r.exempt === 'chattel' ? `It sold for ${formatMoney(r.price)}, no more than the ${formatMoney(settingNumber(cfg, 'cgt.chattelsExemption'))} chattels exemption, so there’s no gain (TCGA 1992 s262).`
                : f.kind === 'art' && r.relief !== 0
                  ? (r.gain! >= 0
                    ? `The base cost is ${formatMoney(r.cost)}, so the gain would be ${formatMoney(r.gainBeforeRelief!)}; as a chattel it’s limited to 5/3 of the ${formatMoney(r.price - settingNumber(cfg, 'cgt.chattelsExemption'))} over the exemption: ${formatMoney(r.gain!)} (TCGA 1992 s262(2)).`
                    : `The base cost is ${formatMoney(r.cost)}; as a chattel sold for less than the exemption, the loss is worked out as if it sold for the exemption: ${formatMoney(Math.abs(r.gain!))} (TCGA 1992 s262(3)).`)
                  : `The base cost is ${formatMoney(r.cost)}, so the ${r.gain! >= 0 ? 'gain' : 'loss'} is ${formatMoney(Math.abs(r.gain!))}.${f.kind === 'business' ? ' Business Asset Disposal Relief isn’t modelled yet.' : ''}`;
        lines.push({
          id: `${year}:asset:${oa.assetId}:sale:${sale.id}`, category: 'asset', assetId: oa.assetId, amount: r.price, label: `Sale: ${f.name}`,
          explanation: `Sold at the start of the year for ${formatMoney(r.price)} (${r.priceEntered ? 'the price entered' : 'its value on 6 April'})`
            + `${r.saleCosts > 0 ? `, less ${formatMoney(r.saleCosts)} of sale costs (${percent(r.costsRate)})` : ''}, leaving ${formatMoney(r.netProceeds)} for `
            + `${joint ? `the owners’ cash reserves by their shares (${oa.owners.map((o, k) => `${ownerNames[k]} ${percent(o.share)}`).join(', ')})` : `${ownerNames[0]}’s cash reserve`}. ${cgtText}`,
        });
        for (const [k, o] of oa.owners.entries()) {
          const share = (v: number) => v * o.share;
          saleProceeds.set(o.personId, (saleProceeds.get(o.personId) ?? 0) + share(r.netProceeds));
          if (r.exempt === 'car' || r.exempt === 'wasting') continue;
          const g: CapitalGainYear = {
            otherAssetId: f.id, assetId: oa.assetId, saleId: sale.id, proceeds: share(r.netProceeds), cost: share(r.cost ?? 0), gain: share(r.gain ?? 0),
            ...(r.relief !== 0 ? { gainBeforeRelief: share(r.gainBeforeRelief ?? 0), relief: share(r.relief) } : {}), ...(r.cost == null ? { costUnknown: true } : {}),
          };
          capitalGains.set(o.personId, [...(capitalGains.get(o.personId) ?? []), g]);
          lines.push({
            id: `${year}:note:${o.personId}:capital-gain:${sale.id}`, category: 'note', personId: o.personId, assetId: oa.assetId, amount: g.gain,
            label: `Capital ${g.gain >= 0 ? 'gain' : 'loss'}: ${f.name}`,
            explanation: r.cost == null
              ? `${joint ? `${ownerNames[k]}’s ${percent(o.share)} share: ` : ''}proceeds of ${formatMoney(g.proceeds)}; the gain isn’t worked out without a base cost.`
              : `${joint ? `${ownerNames[k]}’s ${percent(o.share)} share: ` : ''}proceeds of ${formatMoney(g.proceeds)} less ${formatMoney(g.cost)} of base cost${r.relief !== 0 ? `, after the chattels rules (${formatMoney(Math.abs(share(r.relief)))})` : ''}.`,
          });
        }
        continue;
      }
      const { rate, source } = otherAssetGrowth(f, year, rates);
      const growth = oa.value * rate;
      otherYears.push({
        assetId: oa.assetId, liquid: false, opening: oa.value, growth, charges: 0, contributions: 0, withdrawals: 0, transfersIn: 0, transfersOut: 0,
        closing: oa.value + growth, personId: joint ? undefined : oa.owners[0]?.personId, label: f.name,
        otherAsset: { ...detailBase, growthRate: rate, rateSource: source },
      });
      if (source !== 'held') {
        lines.push({
          id: `${year}:asset:${oa.assetId}:growth`, category: 'asset', assetId: oa.assetId, amount: growth, label: `Growth: ${f.name}`,
          explanation: `${percent(rate)} (${source === 'own' ? 'its own rate' : 'the business growth setting'}) on ${formatMoney(oa.value)}, the value on 6 April.`,
        });
      }
    }

    // properties: growth on the value at 6 April; rent less voids and expenses, split by the owners' shares (FAT-78)
    const propertyYears: AssetYear[] = [];
    /**
     * A property sold at the start of the year (FAT-90): no growth or rent this year. Its value moves to the sale price,
     * the sale costs come off, and the rest goes to the owners' cash reserves by their shares; each owner's share of the
     * gain, after private residence relief, is recorded for capital gains tax (FAT-91).
     */
    const sellProperty = (prop: PropertyState) => {
      const f = prop.facts;
      const sale = prop.sale!;
      const prr = privateResidenceRelief({
        use: f.propertyUse, purchaseDate: f.purchaseDate ?? null, periods: f.residencePeriods ?? [], disposalDate: disposalDate(year),
        finalPeriodMonths: settingNumber(cfg, 'cgt.prrFinalPeriodMonths'),
      });
      const r = propertySale({ value: prop.value, params: sale.params, year, cost: prop.cost, prr, rates });
      const joint = prop.owners.length > 1;
      prop.sold = true;
      propertyYears.push({
        assetId: prop.assetId, liquid: false, opening: prop.value, growth: r.price - prop.value, charges: r.saleCosts, contributions: 0, withdrawals: 0,
        transfersIn: 0, transfersOut: r.netProceeds, closing: 0, personId: joint ? undefined : prop.owners[0]?.personId, label: f.name,
        property: {
          propertyId: f.id, propertyUse: f.propertyUse, growthRate: 0, rateSource: f.growthRate == null ? 'setting' : 'own', owners: prop.owners.map((o) => ({ ...o })),
          sale: { ...r, saleId: sale.id },
        },
      });
      const ownerNames = prop.owners.map((o) => fullName(clientsById.get(o.personId)?.person ?? { firstName: 'Someone', lastName: null } as ProjectPerson));
      const reliefText = prr.basis === 'main_residence'
        ? 'It’s a main residence with no periods entered, so it’s taken as the main home throughout: private residence relief covers all of the gain (TCGA 1992 s223).'
        : prr.basis === 'periods'
          ? `Private residence relief covers ${percent(prr.fraction)}: ${prr.occupiedDays.toLocaleString('en-GB')} days lived in as the main home${prr.finalPeriodDays > 0 ? ` and ${prr.finalPeriodDays.toLocaleString('en-GB')} more days of the final period` : ''} out of ${prr.ownedDays.toLocaleString('en-GB')} days owned (TCGA 1992 s223).`
          : 'It wasn’t the main home, so there’s no private residence relief.';
      // the 60-day return and payment is for UK residential property (TCGA 1992 Sch 2)
      const residential = !['commercial', 'land', 'overseas'].includes(f.propertyUse);
      lines.push({
        id: `${year}:asset:${prop.assetId}:sale:${sale.id}`, category: 'asset', propertyId: f.id, assetId: prop.assetId, amount: r.price, label: `Sale: ${f.name}`,
        explanation: `Sold at the start of the year for ${formatMoney(r.price)} (${r.priceEntered ? 'the price entered' : 'its projected value on 6 April'}), less ${formatMoney(r.saleCosts)} of sale costs (${percent(r.costsRate)}), leaving ${formatMoney(r.netProceeds)} for `
          + `${joint ? `the owners’ cash reserves by their shares (${prop.owners.map((o, k) => `${ownerNames[k]} ${percent(o.share)}`).join(', ')})` : `${ownerNames[0]}’s cash reserve`}. `
          + (r.cost == null
            ? 'There’s no purchase price, so the gain isn’t worked out. '
            : `The base cost is ${formatMoney(r.cost)}, so the ${r.gainBeforeRelief! >= 0 ? 'gain' : 'loss'} is ${formatMoney(Math.abs(r.gainBeforeRelief!))}. ${reliefText} `)
          + 'Any mortgage isn’t repaid from the proceeds yet: mortgages come in Phase 4.'
          + (residential && (r.gain ?? 0) > 0 ? ' Capital gains tax on UK residential property is due within 60 days of the sale; the projection counts it in the year of the sale.' : ''),
      });
      for (const [k, o] of prop.owners.entries()) {
        const share = (v: number) => v * o.share;
        saleProceeds.set(o.personId, (saleProceeds.get(o.personId) ?? 0) + share(r.netProceeds));
        const g: CapitalGainYear = {
          propertyId: f.id, assetId: prop.assetId, saleId: sale.id, proceeds: share(r.netProceeds), cost: share(r.cost ?? 0), gain: share(r.gain ?? 0),
          gainBeforeRelief: share(r.gainBeforeRelief ?? 0), relief: share(r.relief), ...(r.cost == null ? { costUnknown: true } : {}),
        };
        capitalGains.set(o.personId, [...(capitalGains.get(o.personId) ?? []), g]);
        lines.push({
          id: `${year}:note:${o.personId}:capital-gain:${sale.id}`, category: 'note', personId: o.personId, propertyId: f.id, assetId: prop.assetId, amount: g.gain,
          label: `Capital ${g.gain >= 0 ? 'gain' : 'loss'}: ${f.name}`,
          explanation: r.cost == null
            ? `${joint ? `${ownerNames[k]}’s ${percent(o.share)} share: ` : ''}proceeds of ${formatMoney(g.proceeds)}; the gain isn’t worked out without a purchase price.`
            : `${joint ? `${ownerNames[k]}’s ${percent(o.share)} share: ` : ''}proceeds of ${formatMoney(g.proceeds)} less ${formatMoney(g.cost)} of base cost${g.relief ? `, less ${formatMoney(Math.abs(g.relief))} of private residence relief` : ''}. Capital gains tax on it is worked out from FAT-91.`,
        });
      }
    };
    /** Each person's share: profit, and receipts (after voids) and expenses for the reliefs, rent-a-room apart (FAT-79). */
    type Share = {
      profit: number; lines: AuditLine[]; room: { receipts: number; expenses: number; shared: boolean }; other: { receipts: number; expenses: number };
      /** Residential finance costs, for Section 24 (FAT-80). */
      financeCosts: number;
    };
    const rentalShares = new Map<string, Share>();
    for (const prop of properties) {
      if (prop.sold) continue;
      const f = prop.facts;
      if (prop.sale?.year === year) {
        sellProperty(prop);
        continue;
      }
      const rate = propertyGrowthRate(f, year, rates);
      const growth = prop.value * rate;
      const joint = prop.owners.length > 1;
      // the mortgages secured on it (FAT-102): this year's interest, the finance costs when it's let
      const mortgages = liabilityYears.filter((l) => l.category === 'mortgage' && l.securedOnAssetId === f.id);
      const mortgageInterest = mortgages.reduce((t, l) => t + l.interest, 0);
      const detail: PropertyAssetDetail = {
        propertyId: f.id, propertyUse: f.propertyUse, growthRate: rate, rateSource: f.growthRate == null ? 'setting' : 'own', owners: prop.owners.map((o) => ({ ...o })),
        ...(mortgages.length ? { mortgageInterest, financeCosts: null } : {}),
      };
      propertyYears.push({
        assetId: prop.assetId, liquid: false, opening: prop.value, growth, charges: 0, contributions: 0, withdrawals: 0, transfersIn: 0, transfersOut: 0,
        closing: prop.value + growth, personId: joint ? undefined : prop.owners[0]?.personId, label: f.name,
        property: detail,
      });
      if (year === base) {
        lines.push({
          id: `${year}:note:property-value:${f.id}`, category: 'note', propertyId: f.id, assetId: prop.assetId, amount: 0, label: `Property: ${f.name}`,
          explanation: `The value of ${formatMoney(f.value)} (${longDate(f.valueAsAt)}) is taken as the value on 6 April ${base}.`,
        });
      }
      lines.push({
        id: `${year}:asset:${prop.assetId}:growth`, category: 'asset', propertyId: f.id, assetId: prop.assetId, amount: growth, label: `Growth: ${f.name}`,
        explanation: `${percent(rate)} (${f.growthRate == null ? 'the property growth setting' : 'the property’s own rate'}) on ${formatMoney(prop.value)}, the value on 6 April.`,
      });
      let let_ = false;
      for (const income of prop.rentals) {
        const r = rentalInYear({ ...income, rental: income.rental! }, year, base, rates, prop.value);
        if (r.rent <= 0) continue;
        let_ = true;
        const name = income.description ? `${f.name}, ${income.description}` : f.name;
        // rent-a-room relief: a room in the owners' main residence; the limit is halved when more than one owner has the rent (ITTOIA 2005 ss786, 789)
        const isRoom = Boolean(income.rental?.rentARoom) && f.propertyUse === 'main_residence';
        const receivers = prop.owners.filter((o) => o.share > 0 && clientsById.get(o.personId) && isAlive(clientsById.get(o.personId)!, year)).length;
        const steps = [
          income.rental?.grossYield != null
            ? `Rent at a ${percent(income.rental.grossYield)} gross yield on the ${formatMoney(prop.value)} value at 6 April: ${formatMoney(r.rent)}`
            : `Rent ${incomeText(income, year, base, rates)}: ${formatMoney(r.rent)}`,
          r.voids > 0 ? `less ${formatMoney(r.voids)} for ${r.voidMonths} void month${r.voidMonths === 1 ? '' : 's'} (${r.voidSource === 'own' ? 'the rental’s own figure' : 'the rental void months setting'})` : '',
          r.expenses > 0 ? `less ${formatMoney(r.expenses)} of expenses` : '',
        ].filter(Boolean).join(', ');
        for (const o of prop.owners) {
          const owner = clientsById.get(o.personId);
          if (!owner || !isAlive(owner, year)) continue;
          const amount = r.profit * o.share;
          const share = rentalShares.get(o.personId) ?? { profit: 0, lines: [], room: { receipts: 0, expenses: 0, shared: false }, other: { receipts: 0, expenses: 0 }, financeCosts: 0 };
          rentalShares.set(o.personId, share);
          share.profit += amount;
          const part = isRoom ? share.room : share.other;
          part.receipts += (r.rent - r.voids) * o.share;
          part.expenses += r.expenses * o.share;
          if (isRoom && receivers > 1) share.room.shared = true;
          share.lines.push({
            id: `${year}:income:rental:${income.id}:${o.personId}`, category: 'income', personId: o.personId, incomeId: income.id, propertyId: f.id, assetId: prop.assetId,
            amount, label: `Rental profit: ${name}`,
            explanation: `${steps}: ${r.profit < 0 ? 'a loss of' : 'profit'} ${formatMoney(Math.abs(r.profit))}${joint ? `; ${fullName(owner.person)}’s ${percent(o.share)} share` : ''}.`,
          });
        }
      }
      // finance costs (FAT-80, FAT-102): this year's interest on the mortgages secured on it, in years it's let. On a
      // dwelling, Section 24 relief instead of a deduction; otherwise an expense. Not on a main residence (a lodger's room
      // is rent-a-room). Split by the owners' shares of the property.
      if (let_ && mortgageInterest > 0 && f.propertyUse !== 'main_residence') {
        const restricted = !UNRESTRICTED_USES.includes(f.propertyUse);
        detail.financeCosts = restricted ? 'section24' : 'expense';
        const names = mortgages.map((l) => l.name ?? 'the mortgage').join(' and ');
        for (const o of prop.owners) {
          const share = rentalShares.get(o.personId);
          if (!share || o.share <= 0) continue;
          const amount = mortgageInterest * o.share;
          if (restricted) share.financeCosts += amount;
          else share.other.expenses += amount;
          share.lines.push({
            id: `${year}:note:${o.personId}:finance-costs:${f.id}`, category: 'note', personId: o.personId, propertyId: f.id, assetId: prop.assetId, amount,
            label: `Finance costs: ${f.name}`,
            explanation: `${formatMoney(mortgageInterest)} of interest this year on ${names}${joint ? `; ${percent(o.share)} share` : ''}. `
              + (restricted
                ? 'Not taken off the rent, as the property is a dwelling (ITTOIA 2005 s272A): it gives a basic rate tax reduction instead (Section 24).'
                : 'Taken off the rent as an expense: Section 24 only restricts finance costs on dwellings.'),
          });
        }
      }
    }
    // each person's rental profits together (one property business), with the property allowance or rent-a-room relief
    // where either gives less profit (FAT-79), less losses brought forward
    const reliefSettings = { propertyAllowance: settingNumber(cfg, 'property.propertyAllowance'), rentARoomLimit: settingNumber(cfg, 'property.rentARoomLimit') };
    // With Section 24 finance costs (FAT-80), the property allowance's relief brings in no expenses, finance costs included
    // (ITTOIA 2005 s783BH(3)), so there's no tax reduction on them: each person's tax is worked out both ways, and the less kept.
    const rentalOptions = new Map<string, RentalIncome[]>();
    for (const [personId, share] of rentalShares) {
      const build = (otherByExpenses: boolean): RentalIncome => {
        const reliefs = propertyReliefs(
          { rentARoom: share.room.receipts > 0 || share.room.expenses > 0 ? share.room : null, other: share.other }, reliefSettings, { otherByExpenses },
        );
        const b = propertyBusinessYear(reliefs.profit, rentalLosses.get(personId) ?? 0);
        const allowanceUsed = reliefs.propertyAllowance != null && reliefs.propertyAllowance.method !== 'expenses';
        const out: RentalIncome = {
          profit: share.profit, taxable: b.taxable, relief: reliefs.relief, lossUsed: b.lossUsed, lossCarriedForward: b.lossCarriedForward,
          financeCosts: allowanceUsed ? 0 : share.financeCosts, lines: [...share.lines],
        };
        out.lines.push(...reliefLines(year, personId, reliefs));
        if (allowanceUsed && share.financeCosts > 0) {
          out.lines.push({
            id: `${year}:note:${personId}:finance-costs-lost`, category: 'note', personId, amount: share.financeCosts, label: 'Finance costs not relieved',
            explanation: `The property allowance was used instead of expenses, so this year’s ${formatMoney(share.financeCosts)} of finance costs gives no Section 24 reduction and isn’t carried forward (ITTOIA 2005 s783BH): that still gives less tax.`,
          });
        }
        if (b.profit < 0) {
          out.lines.push({
            id: `${year}:note:${personId}:rental-loss`, category: 'note', personId, amount: -b.profit, label: 'Rental loss',
            explanation: `Expenses were more than the rent: a loss of ${formatMoney(-b.profit)}, carried forward against later rental profits (ITA 2007 s118). ${formatMoney(b.lossCarriedForward)} carried forward in all. Paying for it from the cash reserve comes with spending, in Phase 4.`,
          });
        } else if (b.lossUsed > 0) {
          out.lines.push({
            id: `${year}:note:${personId}:rental-loss-used`, category: 'note', personId, amount: b.lossUsed, label: 'Rental losses brought forward',
            explanation: `Set against this year’s rental profit of ${formatMoney(b.profit)}, leaving ${formatMoney(b.taxable)} taxable${b.lossCarriedForward > 0 ? ` and ${formatMoney(b.lossCarriedForward)} still to carry forward` : ''}.`,
          });
        }
        return out;
      };
      const usual = build(false);
      // receipts less expenses first, so a tie keeps the finance costs (relieved, or carried forward)
      rentalOptions.set(personId, usual.financeCosts < share.financeCosts ? [build(true), usual] : [usual]);
    }

    // flows and tax
    // each person's pension contributions this year (FAT-82), for their cash reserve and pots
    const contributionsByPerson = new Map<string, PensionContributionsYear>();
    // and their Gift Aid donations (FAT-83), paid from their cash reserve
    const giftAidByPerson = new Map<string, GiftAidYear>();
    // student loan interest blends this September's rates with last September's (FAT-87)
    const loanSettings = plans.some((p) => p.studentLoans.length > 0) ? studentLoanBalanceSettings(cfg, year - 1 >= earliest ? settingsFor(year - 1) : null) : null;
    /**
     * Bed and ISA (FAT-174): the GIA pays the capital gains tax its sale causes. Once a person's tax is known, enough
     * more is sold from each GIA they Bed and ISA'd from, at the end of the year, to pay it: the tax with the sales less
     * the tax without them, in proportion to each one's gain. That sale has a gain too, so the sum is repeated until it
     * settles (each pound sold adds at most 24p of tax, so it does quickly). What a GIA can't cover is paid from the
     * cash reserve, as other CGT is. Returns the extra gains, or null when there's nothing to sell.
     */
    const bedAndIsaTaxSale = (personId: string, name: string, capital: CapitalContext, cgt: CgtResult | undefined): CapitalGainYear[] | null => {
      if (!cgt || cgt.tax <= 0) return null;
      const sources: { entry: InvestmentTransferYear; inv: (typeof investments)[number]; y: AssetYear; gain: number; most: number; costShare: number }[] = [];
      for (const [planId, entries] of invMoves.entries) {
        for (const entry of entries) {
          if (entry.direction !== 'out' || (entry.kind !== 'bed_and_isa' && entry.kind !== 'bed_and_sipp') || entry.ownerId !== personId || entry.gain <= 0) continue;
          const inv = investments.find((x) => x.facts.id === planId);
          const y = inv && investmentYears.find((a) => a.assetId === inv.assetId);
          const share = inv?.owners.find((o) => o.personId === personId)?.share ?? 0;
          if (!inv || !y || y.closing <= 0) {
            sources.push({ entry, inv: inv!, y: y!, gain: entry.gain, most: 0, costShare: 0 });
            continue;
          }
          sources.push({ entry, inv, y, gain: entry.gain, most: y.closing * share, costShare: Math.min(1, (y.investment!.closingCost) / y.closing) });
        }
      }
      if (sources.length === 0) return null;
      const s = cgtSettings(cfg);
      const saleIds = new Set(sources.map((x) => x.entry.eventId));
      const taxOf = (gains: readonly number[]) => capitalGainsTax({ gains, lossesBroughtForward: capital.lossesBroughtForward, taxableIncome: 0, basicRateLimit: cgt.basicRateBandLeft }, s).tax;
      const all = capital.gains.map((g) => g.gain);
      const without = taxOf(capital.gains.filter((g) => !saleIds.has(g.saleId)).map((g) => g.gain));
      const totalGain = sources.reduce((t, x) => t + x.gain, 0);
      const sold = (due: number) => sources.map((x) => Math.min(x.most, (due * x.gain) / totalGain));
      const extra = (parts: number[]) => parts.map((v, i) => v * (1 - sources[i].costShare));
      let due = 0;
      for (let i = 0; i < TAX_SALE_ROUNDS; i++) {
        const next = taxOf([...all, ...extra(sold(due))]) - without;
        if (Math.abs(next - due) < TAX_EPSILON) { due = next; break; }
        due = next;
      }
      const parts = sold(due);
      const gains: CapitalGainYear[] = [];
      sources.forEach((x, i) => {
        const part = (due * x.gain) / totalGain;
        if (part - parts[i] > PENNY) {
          warnings.push(`${name}’s ${x.entry.kind === 'bed_and_sipp' ? 'Bed and SIPP' : 'Bed and ISA'} from ${x.inv?.facts.name ?? 'a GIA'} in ${taxYearLabel(year)} leaves too little in it to sell for the ${formatMoney(part)} of capital gains tax on it: the rest is paid from the cash reserve.`);
        }
        const v = parts[i];
        if (v <= 0) return;
        const cost = v * x.costShare;
        const g: CapitalGainYear = { investmentId: x.inv.facts.id, assetId: x.inv.assetId, saleId: `${x.entry.eventId}:tax`, proceeds: v, cost, gain: v - cost };
        gains.push(g);
        capitalGains.set(personId, [...(capitalGains.get(personId) ?? []), g]);
        saleProceeds.set(personId, (saleProceeds.get(personId) ?? 0) + v);
        x.entry.soldForTax = (x.entry.soldForTax ?? 0) + v;
        // sold at the end of the year: the GIA's closing value and base cost, and a joint one's shares, after it
        const before = x.y.closing;
        x.y.closing -= v;
        x.y.transfersOut += v;
        x.y.investment!.closingCost -= cost;
        if (x.inv.owners.length > 1 && x.y.closing > 0) {
          x.inv.owners = x.inv.owners.map((o) => ({ personId: o.personId, share: (before * o.share - (o.personId === personId ? v : 0)) / x.y.closing })).filter((o) => o.share > SHARE_EPSILON);
          x.y.investment!.owners = x.inv.owners.map((o) => ({ ...o }));
        }
        lines.push({
          id: `${year}:asset:${x.inv.assetId}:bed-and-isa-tax:${x.entry.eventId}`, category: 'asset', personId, investmentId: x.inv.facts.id, assetId: x.inv.assetId, amount: v,
          label: `Sold for the capital gains tax: ${x.inv.facts.name}`,
          explanation: `Sold at the end of the year to pay the ${formatMoney(part)} of capital gains tax the ${x.entry.kind === 'bed_and_sipp' ? 'Bed and SIPP' : 'Bed and ISA'} into ${x.entry.otherLabel} causes, after the annual exempt amount; the proceeds go to the cash reserve. Its own gain, ${formatMoney(v - cost)}, is in that tax.`,
        });
      });
      return gains.length > 0 ? gains : null;
    };
    const people: PersonYear[] = plans.map((p) => {
      if (!isAlive(p, year)) return { personId: p.person.id, age: null, alive: false, grossIncome: 0, tax: 0, netIncome: 0 };
      const sp = statePensionYear(p, year, settingsFor, rates);
      const db = dbPensionsYear(p, year, settingsFor, rates, warnings, accounts.get(p.person.id)!);
      const an = annuitiesYear(p, year, rates);
      const dc = dcIncome.get(p.person.id) ?? { taxable: 0, taxFree: 0, lines: [] };
      const pensions: PensionIncome = {
        taxable: sp.amount + db.taxable + an.taxable + dc.taxable, taxFree: db.taxFree + dc.taxFree, lines: [...sp.lines, ...db.lines, ...an.lines, ...dc.lines],
        ...(dc.autoTaxable ? { autoTaxable: dc.autoTaxable } : {}),
      };
      const id = p.person.id;
      const options = rentalOptions.get(id);
      // VCT, EIS and SEIS lots claimed this year (FAT-98): a new one only if its subscriber is alive in its year
      const claims = investments.flatMap((x) => [...x.lots, ...x.pending]).filter((l) => l.personId === id && l.claimYear === year
        && (!l.newInProjection || isAlive(p, Number(l.date.slice(0, 4))))); // not-config: the year in an ISO date
      const withdrawnNow = ventureWithdrawn.get(id) ?? 0;
      let capital: CapitalContext = {
        gains: capitalGains.get(id) ?? [], lossesBroughtForward: capitalLossesBf.get(id) ?? 0, bondGains: bondGainShares.get(id) ?? [],
        ...(claims.length > 0 || withdrawnNow > 0 ? { venture: { claims, withdrawn: withdrawnNow, settings: ventureSettings(cfg) } } : {}),
      };
      const extra = bedAndSipp.get(id) ?? [];
      const own = cutBack(p);
      const withBedAndSipp: PersonPlan = extra.length > 0 ? { ...own, contributions: [...own.contributions, ...extra] } : own;
      const taxed = (cap: CapitalContext) => {
        let best: { r: RentalIncome; res: ReturnType<typeof personYear>; out: AuditLine[] } | null = null;
        for (const r of options ?? [NO_RENTAL]) {
          const out: AuditLine[] = [];
          const res = personYear(withBedAndSipp, year, ty.ages[id], base, rates, cfg, out, pensions, savingsIncome.get(id) ?? NO_SAVINGS, r, section24Bf.get(id) ?? 0, {
            states: studentLoanStates.get(id)!, balance: loanSettings, finalYear: timeline.finalYear[id] === year,
          }, cap, {
            carriedIn: aaCarry.get(id) ?? [], member: p.dcPensions.length > 0 || p.dbPensions.length > 0,
            mpaaApplies: !!mpaa.get(id) && taxYearOf(mpaa.get(id)!.triggeredOn) <= year, dbNote: p.dbPensions.length > 0,
          });
          // the rent's treatment changes taxable income, so the CGT on any gains too
          const total = (x: typeof res) => x.py.tax + (x.py.capitalGainsTax ?? 0);
          if (!best || total(res) < total(best.res) - TAX_EPSILON) best = { r, res, out };
        }
        return best!;
      };
      let chosen = taxed(capital);
      // a Bed and ISA's GIA sells more to pay its tax, which adds gains: the tax again, with them (gains aren't income)
      const taxSale = bedAndIsaTaxSale(id, fullName(p.person), capital, chosen.res.py.taxDetail?.capitalGainsTax);
      if (taxSale) {
        capital = { ...capital, gains: [...capital.gains, ...taxSale] };
        chosen = taxed(capital);
      }
      lines.push(...chosen!.out);
      if (options && options.length > 1 && chosen!.r === options[0]) {
        lines.push({
          id: `${year}:note:${id}:property-allowance-not-used`, category: 'note', personId: id, amount: 0, label: 'Property allowance not used',
          explanation: 'The property allowance would give less profit, but no Section 24 reduction on the finance costs (ITTOIA 2005 s783BH): receipts less expenses gives less tax, so it’s used instead.',
        });
      }
      if (options) rentalLosses.set(id, chosen!.r.lossCarriedForward);
      section24Bf.set(id, chosen!.res.section24CarriedForward);
      studentLoanStates.set(id, chosen!.res.studentLoanStates);
      capitalLossesBf.set(id, chosen!.res.capitalLossesCarriedForward);
      aaCarry.set(id, chosen!.res.annualAllowanceCarriedOut);
      const aaY = chosen!.res.py.annualAllowance;
      if (aaY && aaY.excess > 0 && !aaWarned.has(id)) {
        aaWarned.add(id);
        warnings.push(`${fullName(p.person)}’s pension contributions are over the annual allowance in ${taxYearLabel(year)}, so the annual allowance charge applies: see that year’s notes.`);
      }
      // the relief given on each lot, for any clawback when it's sold
      const given = new Map((chosen!.res.py.ventureRelief?.byLot ?? []).map((b) => [b.lotId, b.given]));
      if (given.size > 0) {
        for (const x of investments) {
          const set = (l: VentureLot) => (given.has(l.id) ? { ...l, reliefGiven: given.get(l.id)! } : l);
          x.lots = x.lots.map(set);
          x.pending = x.pending.map(set);
        }
      }
      const { py, earnings, contributions: cy, giftAid: ga } = chosen!.res;
      // relief at source contributions are a choice (FAT-105): what was asked, from the plan before any cut back
      const rasPaid = (x: PensionContributionsYear) => x.contributions.filter((q) => q.method === 'relief_at_source').reduce((t, q) => t + q.clientPays, 0);
      const rasAsked = share < 1 ? rasPaid(contributionsFor(p, year, base, rates, cfg)) : rasPaid(cy);
      if (rasAsked > PENNY) optional.push({ personId: id, what: 'relief at source pension contributions', requested: rasAsked, paid: rasPaid(cy) });
      if (ga.paid > 0) giftAidByPerson.set(id, ga);
      if (cy.contributions.length > 0) {
        contributionsByPerson.set(id, cy);
        lines.push(...contributionNotes(year, p.person, cy));
        if (cy.warnings.length > 0 && !contributionWarned.has(id)) {
          contributionWarned.add(id);
          warnings.push(`${fullName(p.person)}’s pension contributions are more than the tax relief allows from ${taxYearLabel(year)}: see that year’s notes.`);
        }
      }
      accrueStatePension(p, year, earnings, cfg, lines);
      const m = mpaa.get(p.person.id);
      const shares = bondShares.get(id) ?? [];
      const withGains0 = capital.gains.length > 0 ? { ...py, capitalGains: [...capital.gains] } : py;
      const bondGains = bondGainShares.get(id) ?? [];
      const isaShares = isaSales.get(id) ?? [];
      const withIsa0 = isaShares.length > 0 ? { ...withGains0, isaSales: isaShares } : withGains0;
      const ly = lisaYears.get(id);
      const lisaCharge = lisaCharges.get(id) ?? 0;
      const withIsa = { ...withIsa0, ...(ly ? { lisaPayments: ly.payments } : {}), ...(lisaCharge > 0 ? { lisaWithdrawalCharge: lisaCharge } : {}) };
      const subs = ventureSubs.get(id) ?? [];
      const vSales = ventureSales.get(id) ?? [];
      const withVenture = { ...withIsa, ...(subs.length > 0 ? { ventureSubscriptions: subs } : {}), ...(vSales.length > 0 ? { ventureSales: vSales } : {}) };
      const withShares = shares.length > 0 ? { ...withVenture, bondWithdrawals: shares } : withVenture;
      const withBondGains = bondGains.length > 0 ? { ...withShares, bondGains } : withShares;
      // gifts, inheritances and protection payouts (FAT-99): not income, paid into the cash reserve
      const inflows = capitalInflowsYear(p, year, base, rates, lines);
      const withGains = inflows.length > 0 ? { ...withBondGains, capitalInflows: inflows } : withBondGains;
      return m && taxYearOf(m.triggeredOn) <= year ? { ...withGains, mpaa: m } : withGains;
    });

    // what each person's tax-free cash used of their Lump Sum Allowance this year (FAT-69)
    for (const p of plans) {
      const account = accounts.get(p.person.id)!;
      const paid = account.paidIn.get(year) ?? 0;
      const over = account.overIn.get(year) ?? 0;
      // for the drill-down's lump sum allowance wheel (FAT-103)
      const pyL = people.find((x) => x.personId === p.person.id);
      if (pyL?.alive) {
        const al = account.allowances(cfg);
        pyL.lumpSumAllowance = { used: account.lsaUsed, of: al.lsa, paidThisYear: paid, lsdbaUsed: account.lsdbaUsed, lsdbaOf: al.lsdba };
      }
      if (paid <= 0 && over <= 0) continue;
      const a = account.allowances(cfg);
      lines.push({
        id: `${year}:note:${p.person.id}:lump-sum-allowance`, category: 'note', personId: p.person.id, amount: paid, label: 'Lump Sum Allowance',
        explanation: `${formatMoney(paid)} of tax-free cash this year${over > 0 ? `; ${formatMoney(over)} more was due, but the allowance didn’t cover it` : ''}. `
          + `Used so far, counting ${formatMoney(account.facts.lsaUsed)} and ${formatMoney(account.facts.lsdbaUsed)} before the projection: ${formatMoney(account.lsaUsed)} of the ${formatMoney(a.lsa)} Lump Sum Allowance and ${formatMoney(account.lsdbaUsed)} of the ${formatMoney(a.lsdba)} Lump Sum and Death Benefit Allowance (${a.basis}). `
          + `${formatMoney(account.left(cfg))} left.`,
      });
    }

    // each living person's State Pension status (FAT-110): qualifying years so far, a year's amount, and when it starts
    for (const p of plans) {
      const sp = p.statePension;
      const py = people.find((x) => x.personId === p.person.id);
      if (!sp || !py?.alive) continue;
      const now = statePensionInYear(sp, year, settingsFor, rates, FIRST_TAX_YEAR);
      // a full year at this year's rates: once paid, its weekly rate; before, as if it had started (no deferral yet)
      const weekly = now.weeks > 0 ? now.weekly : statePensionInYear({ ...sp, start: `${year - 1}-04-06`, deferredWeeks: 0 }, year, settingsFor, rates, FIRST_TAX_YEAR).weekly;
      py.statePension = {
        qualifyingYears: sp.years, fullRateYears: FULL_RATE_YEARS, fromForecast: sp.facts.forecastWeekly != null,
        annual: weekly * WEEKS_IN_A_YEAR, paidThisYear: now.amount,
        start: sp.start, startAge: sp.start && p.person.dateOfBirth ? ageOn(p.person.dateOfBirth, sp.start) : null,
      };
    }

    // payments into ISAs, general and cash accounts due this year (FAT-103): each living owner's part, in the order entered
    const paymentClaims = new Map<string, PaymentClaim[]>();
    for (const pf of paymentFacts) {
      const requested = accountPaymentDue(pf, year, base, rates);
      if (requested <= 0) continue;
      const inv = investments.find((x) => x.facts.id === pf.targetId);
      const acct = cash.find((x) => x.facts.id === pf.targetId);
      const target = inv
        ? { label: inv.facts.name, owners: inv.owners, kind: inv.facts.wrapper === 'isa' ? 'isa' as const : inv.facts.wrapper === 'gia' ? 'gia' as const : null }
        : acct ? { label: acct.facts.name, owners: acct.owners, kind: acct.facts.isCashIsa ? 'cash_isa' as const : 'cash' as const } : null;
      if (!target || !target.kind) {
        warnings.push(`A payment in ${taxYearLabel(year)} isn’t used: ${target ? `${target.label} isn’t an ISA, general investment account or cash account` : 'its account isn’t in the case'}.`);
        continue;
      }
      if (!ownersLiving(target.owners)) {
        warnings.push(`A payment into ${target.label} in ${taxYearLabel(year)} isn’t used: not every owner is a living client that year.`);
        continue;
      }
      for (const o of target.owners) {
        const list = paymentClaims.get(o.personId) ?? [];
        // a payment from cash is a choice that waits for spending and tax (FAT-105); one from surplus only uses the surplus
        const fromCash = pf.params.paidFrom === 'cash';
        if (fromCash) optional.push({ personId: o.personId, what: `payment into ${target.label}`, requested: requested * o.share, paid: requested * o.share * share });
        list.push({ paymentId: pf.id, targetId: pf.targetId, targetLabel: target.label, kind: target.kind, paidFrom: pf.params.paidFrom, requested: requested * o.share * (fromCash ? share : 1) });
        paymentClaims.set(o.personId, list);
      }
    }
    /** Pay a client's payments into their accounts, at the end of the year (ruling 6): no growth on them this year. */
    const payIntoAccounts = (personId: string, paid: readonly PaymentPaid[]) => {
      const who = clientsById.get(personId)?.person;
      for (const x of paid) {
        if (x.paid <= 0) continue;
        const inv = investments.find((v) => v.facts.id === x.targetId);
        const acct = cash.find((v) => v.facts.id === x.targetId);
        const assetId = inv?.assetId ?? acct!.assetId;
        const y = (inv ? investmentYears : cashYears).find((a) => a.assetId === assetId)!;
        y.contributions += x.paid;
        y.closing += x.paid;
        // a general account's base cost rises by what's paid in (ruling 6)
        if (x.kind === 'gia' && y.investment) y.investment.closingCost += x.paid;
        lines.push({
          id: `${year}:asset:${assetId}:payment:${x.paymentId}:${personId}`, category: 'asset', personId, assetId, amount: x.paid,
          ...(inv ? { investmentId: inv.facts.id } : { cashAccountId: acct!.facts.id }),
          label: `Paid in: ${x.targetLabel}`,
          explanation: `Paid in by ${who ? fullName(who) : 'the client'} ${x.paidFrom === 'surplus' ? 'from surplus income' : 'from cash'} at the end of the year, so no ${inv ? 'growth' : 'interest'} on it this year.`
            + `${x.kind === 'gia' ? ' It adds to the base cost.' : x.kind === 'isa' || x.kind === 'cash_isa' ? ' It uses the ISA allowance.' : ''}`
            + `${x.paid < x.requested - PENNY ? ` ${formatMoney(x.requested - x.paid)} of the ${formatMoney(x.requested)} due isn’t paid in (see the notes).` : ''}`,
        });
      }
    };

    // surplus or shortfall, into or out of each living client's cash reserve
    let unfundedShortfall = 0;
    // each client's shortfall their own cash reserve couldn't fund, for the other client's reserve (FAT-105)
    const shortOf = new Map<string, number>();
    const assets: AssetYear[] = [];
    // spending this year (FAT-100), and each client's part of it
    const spendingItems = spendingByYear.get(year) ?? [];
    const spendingOf = (personId: string) => spendingItems.reduce((t, it) => t + it.paidBy.filter((x) => x.personId === personId).reduce((u, x) => u + x.amount, 0), 0);
    for (const it of spendingItems) {
      lines.push({
        id: `${year}:outgoing:spending:${it.outgoingId}`, category: 'outgoing', ...(it.paidBy.length === 1 ? { personId: it.paidBy[0].personId } : {}),
        amount: it.amount, label: it.description, explanation: it.explanation,
      });
    }
    // shortfall funding (FAT-115): each client's cash reserve keeps a floor, the higher of an amount and months of their
    // essential spending, unless this run gives the floors up (§7, §8)
    const giveUpFloors = funding.giveUpFloors.has(year);
    const essentialOf = (personId: string) => spendingItems.filter((it) => it.isEssential).reduce((t, it) => t + it.paidBy.filter((x) => x.personId === personId).reduce((u, x) => u + x.amount, 0), 0);
    const nominalFloor = new Map(clients.filter((p) => isAlive(p, year)).map((p) => [p.person.id,
      Math.max(settingNumber(cfg, 'funding.reserveFloor'), (settingNumber(cfg, 'funding.reserveFloorMonths') / 12) * essentialOf(p.person.id))])); // not-config: months in a year
    const floorOf = new Map([...nominalFloor].map(([id, f]) => [id, giveUpFloors ? 0 : f]));
    /** Each client's shortfall for the funding: chosen contributions aside (they're paid only from what's left), less the reserve above its floor. */
    const fundingShort = new Map<string, number>();
    /** What each client's reserve keeps from its own money (its surplus included), up to its floor: not pooled. */
    const keptOf = new Map<string, number>();
    let floorsHeld = 0;
    // each living client's money this year before payments into accounts, first, so a couple's payments from surplus
    // can use what the two of them have left (FAT-105)
    const before = clients.filter((p) => isAlive(p, year)).map((p) => {
      const py = people.find((x) => x.personId === p.person.id)!;
      const assetId = cashReserveId(p.person.id);
      const opening = reserves.get(assetId) ?? 0;
      // Gift Aid donations (FAT-83) and spending (FAT-100)
      const giftAidPaid = giftAidByPerson.get(p.person.id)?.paid ?? 0;
      const spent = spendingOf(p.person.id);
      // mortgage, loan and credit repayments (FAT-101)
      const debt = debtByPerson.get(p.person.id) ?? 0;
      // protection premiums (FAT-104)
      const premiums = premiumByPerson.get(p.person.id) ?? 0;
      const outgoings = giftAidPaid + spent + debt + premiums;
      // savings interest is income, but stays in the cash accounts; so does reinvested investment income (FAT-89)
      const interest = savingsIncome.get(p.person.id);
      const interestKept = interest ? interest.taxable + interest.taxFree : 0;
      const incomeKept = reinvestedIncome.get(p.person.id) ?? 0;
      const kept = interestKept + incomeKept;
      // investment (FAT-89) and property (FAT-90) sale proceeds come in at the start of the year
      const proceeds = (saleProceeds.get(p.person.id) ?? 0) + (drawnToReserve.get(p.person.id) ?? 0);
      // the client's own pension contributions (net pay, relief at source net of the top-up) come out of take-home pay (FAT-82)
      const paid = contributionsByPerson.get(p.person.id)?.clientPays ?? 0;
      // capital gains tax on this year's sales (FAT-91), paid from the reserve the proceeds went into
      const cgt = py.capitalGainsTax ?? 0;
      // Lifetime ISA payments (FAT-97) come out of take-home pay; the withdrawal charge out of the reserve, as CGT does
      const lisaPaid = lisaYears.get(p.person.id)?.paid ?? 0;
      const lisaCharge = py.lisaWithdrawalCharge ?? 0;
      const subscribed = (py.ventureSubscriptions ?? []).reduce((t, x) => t + x.amount, 0);
      const inflow = (py.capitalInflows ?? []).reduce((t, x) => t + x.amount, 0);
      // adviser fees on transfers paid from cash (FAT-173)
      const fees = feesFromCash.get(p.person.id) ?? 0;
      if (fees > 0) py.adviserFeesFromCash = fees;
      const isaSubscribed = invMoves.isaUsed.get(p.person.id) ?? 0;
      if (isaSubscribed > 0) py.isaSubscriptions = isaSubscribed;
      // bond top-ups (FAT-103) on 6 April, from cash; the annual allowance charge, paid by the client (ruling 4)
      const toppedUp = topUpsFromCash.get(p.person.id) ?? 0;
      if (toppedUp > 0) py.bondTopUps = toppedUp;
      const aaCharge = py.annualAllowance?.charge ?? 0;
      const beforePayments = py.netIncome + inflow - kept - outgoings - fees - paid - cgt - lisaPaid - lisaCharge - subscribed - toppedUp;
      return { p, py, assetId, opening, giftAidPaid, spent, debt, premiums, outgoings, interest, interestKept, incomeKept, kept, proceeds, paid, cgt, lisaPaid, lisaCharge, subscribed, inflow, fees, isaSubscribed, toppedUp, aaCharge, beforePayments };
    });
    let householdLeft = before.reduce((t, x) => t + x.beforePayments, 0);
    let intoPlans = 0;
    for (const { p, py, assetId, opening, giftAidPaid, spent, debt, premiums, outgoings, interest, interestKept, incomeKept, kept, proceeds, paid, cgt, lisaPaid, lisaCharge, subscribed, inflow, fees, isaSubscribed, toppedUp, aaCharge, beforePayments } of before) {
      // payments into ISAs, general and cash accounts (FAT-103), at the end of the year, in the order entered
      const age = ty.ages[p.person.id] ?? null;
      const alloc = allocatePayments(
        // from surplus: never more than the household has left, so nothing goes in while the other client is short
        paymentClaims.get(p.person.id) ?? [], Math.min(beforePayments, householdLeft),
        settingNumber(cfg, 'isa.annualLimit') - lisaPaid - isaSubscribed,
        age != null && age >= CASH_ISA_LIMIT_AGE ? null : settingNumber(cfg, 'isa.cashLimitUnder65'),
      );
      householdLeft -= alloc.total;
      // what goes straight into plans and never reaches the bank (FAT-105): net pay pension contributions, taken by the
      // employer, and interest and investment income left in their accounts
      // the cash reserve's own interest (FAT-109) is cash: it isn't money paid into a plan
      intoPlans += kept - (reserveInterest.get(p.person.id) ?? 0) + (contributionsByPerson.get(p.person.id)?.contributions ?? []).filter((x) => x.method === 'net_pay').reduce((t, x) => t + x.clientPays, 0);
      if (alloc.payments.length > 0) {
        py.accountPayments = alloc.payments;
        if (alloc.isa > 0) py.isaPayments = alloc.isa;
        payIntoAccounts(p.person.id, alloc.payments);
        const short = alloc.payments.filter((x) => x.requested - x.paid > PENNY);
        if (short.length > 0) {
          lines.push({
            id: `${year}:note:${p.person.id}:payments-not-paid-in`, category: 'note', personId: p.person.id, amount: short.reduce((t, x) => t + x.requested - x.paid, 0), label: 'Payments not paid in',
            explanation: [...alloc.warnings, ...short.filter((x) => x.limitedBy === 'surplus').map((x) => `${formatMoney(x.requested - x.paid)} of the payment into ${x.targetLabel} isn’t paid in: it’s only from surplus income, and ${x.paid > 0 ? 'there wasn’t enough' : 'there was none'}.`)].join(' '),
          });
        }
        if (alloc.warnings.length > 0 && !paymentWarned.has(p.person.id)) {
          paymentWarned.add(p.person.id);
          warnings.push(`Some of ${fullName(p.person)}’s payments into ISAs are over the allowance from ${taxYearLabel(year)}, so they stay in cash: see that year’s notes.`);
        }
      }
      isaAllowanceNote(p.person.id, alloc.isa);
      const intoAccounts = alloc.total;
      const net = beforePayments - intoAccounts;
      const contributions = Math.max(0, net);
      // the reserve's interest (FAT-109) is in `kept`, so it's added here, and can pay a shortfall like the rest of it
      const growth = reserveInterest.get(p.person.id) ?? 0;
      const floor = floorOf.get(p.person.id) ?? 0;
      // the floor keeps what the reserve has; a reserve below it isn't filled up by drawing on plans, which pay only the
      // shortfall (FAT-113 §1)
      const own = Math.max(0, opening + proceeds - (drawnToReserve.get(p.person.id) ?? 0) - (autoProceeds.get(p.person.id) ?? 0) + growth);
      const usable = Math.max(0, opening + proceeds + growth - Math.min(floor, own));
      floorsHeld += Math.min(nominalFloor.get(p.person.id) ?? 0, own);
      const withdrawals = Math.min(usable, Math.max(0, -net));
      // chosen contributions (FAT-105) aren't paid by drawing on plans: relief at source, Lifetime ISA payments,
      // subscriptions and top-ups
      const chosen = (contributionsByPerson.get(p.person.id)?.contributions ?? []).filter((x) => x.method === 'relief_at_source').reduce((t, x) => t + x.clientPays, 0) + lisaPaid + subscribed + toppedUp;
      // a client with money over keeps their surplus in their own reserve up to its floor (as their own money); only the
      // rest can pay their partner's shortfall
      const left = beforePayments + chosen;
      const drawn = drawIncome.get(p.person.id) ?? 0;
      const topsUp = Math.max(0, Math.min(floor, own + Math.max(0, left - drawn)) - Math.min(floor, own));
      fundingShort.set(p.person.id, -left - usable + topsUp);
      keptOf.set(p.person.id, Math.min(floor, own + Math.max(0, contributions - drawn)));
      unfundedShortfall += Math.max(0, -net) - withdrawals;
      if (Math.max(0, -net) - withdrawals > PENNY) shortOf.set(p.person.id, Math.max(0, -net) - withdrawals);
      assets.push({ assetId, liquid: true, opening, growth, charges: 0, contributions, withdrawals, transfersIn: proceeds, transfersOut: 0, closing: opening + proceeds + growth + contributions - withdrawals });
      if (growth > 0) lines.push({ id: `${year}:asset:${assetId}:interest`, category: 'asset', personId: p.person.id, assetId, amount: growth, label: 'Interest: cash reserve', explanation: `${percent(rates('economic.cashReturn', year))} (the cash interest setting) on the reserve of ${formatMoney(opening)} on 6 April. Added to the reserve.` });
      if (proceeds > 0) lines.push({ id: `${year}:asset:${assetId}:sale-proceeds`, category: 'asset', personId: p.person.id, assetId, amount: proceeds, label: 'Sale proceeds', explanation: 'From the sales of investments and property, and bond withdrawals, at the start of the year (see each one).' });
      const keptText = [interestKept > 0 ? `${formatMoney(interestKept)} of interest left in cash accounts` : '', incomeKept > 0 ? `${formatMoney(incomeKept)} of investment income reinvested` : ''].filter(Boolean).join(' and ');
      if (contributions > 0) lines.push({ id: `${year}:asset:${assetId}:surplus`, category: 'asset', personId: p.person.id, assetId, amount: contributions, label: 'Surplus to cash reserve', explanation: `Income left after tax${inflow > 0 ? `, with ${formatMoney(inflow)} of gifts, inheritances and payouts received,` : ''}${kept > 0 ? `, other than the ${keptText},` : ''}${paid > 0 ? ` and after ${formatMoney(paid)} of pension contributions paid,` : ''}${spent > 0 ? ` and after ${formatMoney(spent)} of spending,` : ''}${debt > 0 ? ` and after ${formatMoney(debt)} of mortgage and loan repayments,` : ''}${giftAidPaid > 0 ? ` and after ${formatMoney(giftAidPaid)} of Gift Aid donations,` : ''}${cgt > 0 ? ` and after ${formatMoney(cgt)} of capital gains tax,` : ''}${lisaPaid > 0 ? ` and after ${formatMoney(lisaPaid)} paid into Lifetime ISAs,` : ''}${lisaCharge > 0 ? ` and after the ${formatMoney(lisaCharge)} Lifetime ISA withdrawal charge,` : ''}${subscribed > 0 ? ` and after ${formatMoney(subscribed)} of VCT, EIS and SEIS subscriptions,` : ''}${fees > 0 ? ` and after ${formatMoney(fees)} of adviser fees,` : ''}${toppedUp > 0 ? ` and after ${formatMoney(toppedUp)} of bond top-ups,` : ''}${intoAccounts > 0 ? ` and after ${formatMoney(intoAccounts)} paid into accounts,` : ''}${aaCharge > 0 ? ` and after the ${formatMoney(aaCharge)} annual allowance charge,` : ''} saved in the cash reserve.` });
      if (withdrawals > 0) lines.push({ id: `${year}:asset:${assetId}:shortfall`, category: 'asset', personId: p.person.id, assetId, amount: withdrawals, label: 'Shortfall from cash reserve' });
      if (fees > 0) lines.push({ id: `${year}:outgoing:${p.person.id}:adviser-fees`, category: 'outgoing', personId: p.person.id, amount: fees, label: 'Adviser fees', explanation: 'Initial adviser fees on this year’s transfers, paid from cash rather than from the money moved.' });
    }
    // a couple's cash is pooled (FAT-105): what one client's reserve can't fund comes from the other's, before any of it is
    // left unfunded; e.g. joint spending split between an earner and a partner with no income
    for (const [personId, short] of shortOf) {
      let rest = short;
      for (const a of assets) {
        if (rest <= PENNY || a.assetId === cashReserveId(personId) || !a.assetId.startsWith(CASH_RESERVE_PREFIX)) continue;
        const partner = a.assetId.slice(CASH_RESERVE_PREFIX.length);
        // the partner's reserve keeps its own money up to its floor; money drawn into it for the shortfall pays it (§1)
        const take = Math.min(rest, Math.max(0, a.closing - (keptOf.get(partner) ?? 0)));
        if (take <= PENNY) continue;
        a.withdrawals += take;
        a.closing -= take;
        rest -= take;
        const from = clients.find((c) => cashReserveId(c.person.id) === a.assetId)!.person;
        const to = clients.find((c) => c.person.id === personId)!.person;
        lines.push({
          id: `${year}:asset:${a.assetId}:shortfall-for:${personId}`, category: 'asset', personId: from.id, assetId: a.assetId, amount: take, label: 'Shortfall from cash reserve',
          explanation: `Towards ${fullName(to)}’s shortfall, which ${to.firstName}’s own cash reserve couldn’t cover: a couple’s cash is pooled.`,
        });
      }
      unfundedShortfall -= short - rest;
    }
    // contributions cut back (FAT-105): what wasn't paid in, and why
    const askedTotal = optional.reduce((t, x) => t + x.requested, 0);
    const paidTotal = optional.reduce((t, x) => t + x.paid, 0);
    if (askedTotal - paidTotal > PENNY) {
      const cut = optional.filter((x) => x.requested - x.paid > PENNY);
      lines.push({
        id: `${year}:note:contributions-cut-back`, category: 'note', amount: askedTotal - paidTotal, label: 'Contributions cut back',
        ...(new Set(cut.map((x) => x.personId)).size === 1 ? { personId: cut[0].personId } : {}),
        explanation: `${cut.map((x) => `${formatMoney(x.requested - x.paid)} of ${clientsById.get(x.personId) ? `${clientsById.get(x.personId)!.person.firstName}’s` : 'the'} ${x.what} (of ${formatMoney(x.requested)})`).join('; ')} isn’t paid in: `
          + `after spending and tax, ${paidTotal > PENNY ? 'only part of it could be paid' : 'nothing was left to pay it'} from income and the cash reserves. Contributions the clients choose are paid only from what’s left; net pay pension contributions, taken by the employer, aren’t cut.`,
      });
      if (!cutBackWarned) {
        cutBackWarned = true;
        warnings.push(`Some contributions aren’t paid in full from ${taxYearLabel(year)}: after spending and tax, income and the cash reserves couldn’t pay for them. See each year’s notes.`);
      }
    }

    // shortfall funding (FAT-115, FAT-195): what's left unpaid is discretionary spending first, then essential; and what the
    // next run needs to settle the draws
    const discretionary = spendingItems.filter((it) => !it.isEssential).reduce((t, it) => t + it.amount, 0);
    const unpaidDiscretionary = Math.min(Math.max(0, unfundedShortfall), discretionary);
    const strategy = strategyFromSetting(settingNumber(cfg, 'funding.strategy'));
    const fundingPeople: FundingPerson[] = clients.filter((p) => isAlive(p, year)).flatMap((p) => {
      const b = people.find((x) => x.personId === p.person.id)?.fundingBasis;
      if (!b) return [];
      const other = b.taxableIncome - b.fromDraws;
      // the bands with the income other than the draws, the draws' own taper of the allowance included
      const bands = fundingBands({
        other, otherAdjustedNet: b.adjustedNetIncome - b.fromDraws, fullPersonalAllowance: b.fullPersonalAllowance, incomeLimit: b.personalAllowanceIncomeLimit,
        basicRateLimit: b.basicRateLimit, additionalRateThreshold: b.additionalRateThreshold, basicRate: b.basicRate, higherRate: b.higherRate, additionalRate: b.additionalRate,
      });
      const pa = bands.personalAllowance;
      const otherGains = b.gains - b.gainsFromDraws;
      return [{
        personId: p.person.id, otherTaxable: other, personalAllowance: bands.taxFrom, basicRateTop: bands.basicRateTop, rates: bands.rates,
        aeaLeft: Math.max(0, b.annualExemptAmount - otherGains),
        cgtRate: other - pa + Math.max(0, otherGains - b.annualExemptAmount) >= b.basicRateLimit ? b.cgtHigherRate : b.cgtBasicRate,
        shortfall: Math.max(0, fundingShort.get(p.person.id) ?? 0),
      }];
    });
    fundingInfo.set(year, {
      strategy, candidates, belowFloors, people: fundingPeople,
      // a payoff from investments is drawn from the plans even when the reserves could pay it
      short: Math.max([...fundingShort.values()].reduce((t, x) => t + x, 0), payoffFromPlans - (funding.raised.get(year) ?? 0)),
      floorsGivenUp: giveUpFloors, reserveFloors: floorsHeld, useCashBelowFloors: settingFlag(cfg, 'funding.useCashBelowFloors'),
    });
    const householdFunding: HouseholdFundingYear = {
      strategy, draws: drawsTaken, reserveFloors: [...nominalFloor].map(([personId, floor]) => ({ personId, floor })), floorsGivenUp: giveUpFloors,
      unpaidDiscretionary, unpaidEssential: Math.max(0, unfundedShortfall - unpaidDiscretionary), heldBack,
      ...(funding.steps?.get(year) ? { steps: funding.steps.get(year)!.map((st) => naturalIncomeAsPaid(st, yieldPaidOut)) } : {}),
    };

    // defined contribution pensions: this year's withdrawals, then growth less charges on what's left (contributions from Phase 3f)
    for (const pot of pots) {
      if (!isAlive(pot.holder, year)) continue;
      const f = pot.facts;
      const rate = dcGrowthRate(f, year, rates);
      const charge = f.annualCharge ?? 0;
      const moved = pot.inheritedFrom ? undefined : moves.flows.get(f.id);
      const drawn = draws.get(pot.assetId)?.flows ?? { withdrawals: { crystallised: 0, uncrystallised: 0 }, crystallisedInYear: 0 };
      const parts: DcPotParts = growDcPot({ crystallised: pot.crystallised, uncrystallised: pot.uncrystallised }, rate, charge, moved ? { ...drawn, transfers: moved } : drawn);
      // contributions go in at the end of the year, uncrystallised (FAT-82); not into an inherited pot
      const paidIn = pot.inheritedFrom ? [] : (contributionsByPerson.get(pot.holder.person.id)?.contributions ?? []).filter((c) => c.assetId != null && redirectedPot(c.assetId, year, redirects) === f.id && c.total > 0);
      const contributed = paidIn.reduce((t, c) => t + c.total, 0);
      parts.uncrystallised.contributions += contributed;
      parts.uncrystallised.closing += contributed;
      const t = dcPotTotals(parts);
      const holder = pot.holder.person;
      const label = pot.inheritedFrom ? `${f.provider} (inherited from ${fullName(pot.inheritedFrom.person)})` : f.provider;
      const accessibleFrom = pot.inheritedFrom ? null : pot.access.from;
      assets.push({
        assetId: pot.assetId, liquid: !!pot.inheritedFrom || (accessibleFrom != null && accessibleFrom <= `${year + 1}-04-05`), ...t,
        personId: holder.id, label,
        dcPension: {
          ...parts, dcPensionId: f.id, inheritedFrom: pot.inheritedFrom?.person.id ?? null,
          growthRate: rate, growthSource: f.growthRate == null ? 'setting' : 'own', riskLevel: f.riskLevel ?? DEFAULT_RISK_LEVEL, chargeRate: charge, accessibleFrom,
          ...(moves.entries.has(f.id) && !pot.inheritedFrom ? { transfers: moves.entries.get(f.id) } : {}),
          pensionType: pot.inheritedFrom ? null : f.pensionType ?? null,
          minimumPensionAge: pot.inheritedFrom || pot.access.age == null ? null : { age: pot.access.age, protected: pot.access.protected },
          tfcRate: f.tfcRate ?? null, hasGuaranteedAnnuityRate: f.hasGuaranteedAnnuityRate ?? false,
          ...(draws.has(pot.assetId) ? { drawn: drawnSummary(draws.get(pot.assetId)!) } : {}),
          ...(pot.taxFreeToDate ? { taxFreeToDate: { ...pot.taxFreeToDate } } : {}),
        },
      });
      for (const tr of pot.inheritedFrom ? [] : moves.entries.get(f.id) ?? []) {
        const costs = [tr.exitCharge > 0 ? `a ${formatMoney(tr.exitCharge)} exit charge` : '', tr.adviserFee > 0 ? `a ${formatMoney(tr.adviserFee)} adviser fee${tr.feeFrom === 'cash' ? ' paid from cash' : ''}` : ''].filter(Boolean).join(' and ');
        lines.push(tr.direction === 'out'
          ? {
            id: `${year}:asset:${pot.assetId}:transfer-out:${tr.eventId}`, category: 'asset', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: tr.gross,
            label: `Transferred out to ${tr.otherLabel}`,
            explanation: `${formatMoney(tr.gross)} moves to ${tr.otherLabel} at the start of the year${costs ? `, less ${costs}` : ''}: no tax, pension to pension.`,
          }
          : {
            id: `${year}:asset:${pot.assetId}:transfer-in:${tr.eventId}`, category: 'asset', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: tr.arrives,
            label: `Transferred in from ${tr.otherLabel}`,
            explanation: `${formatMoney(tr.gross)} left ${tr.otherLabel}${costs ? `; less ${costs}` : ''}, ${formatMoney(tr.arrives)} arrives at the start of the year${tr.monthsOutOfMarket > 0 ? `, out of the market for ${tr.monthsOutOfMarket} month${tr.monthsOutOfMarket === 1 ? '' : 's'} (no growth on it for that time)` : ''}.`,
          });
      }
      const source = f.growthRate == null ? `the risk ${f.riskLevel ?? DEFAULT_RISK_LEVEL} setting` : 'the pot’s own rate';
      if (year === base && !pot.inheritedFrom) {
        lines.push({
          id: `${year}:note:${holder.id}:dc-value:${f.id}`, category: 'note', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: 0, label: `DC pension: ${f.provider}`,
          explanation: `The fund value of ${formatMoney(f.fundValue)} (${longDate(f.valueAsAt)})${f.crystallisedValue > 0 ? `, ${formatMoney(f.crystallisedValue)} of it crystallised,` : ''} is taken as the value on 6 April ${base}.`,
        });
      }
      const invested = t.opening - t.transfersOut + t.transfersIn - t.withdrawals;
      lines.push({
        id: `${year}:asset:${pot.assetId}:growth`, category: 'asset', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: t.growth,
        label: `Growth: ${label}`,
        explanation: `${percent(rate)} (${source}) on ${formatMoney(invested)}${t.withdrawals > 0 ? `, the fund after ${formatMoney(t.withdrawals)} taken at the start of the year` : ''}.`,
      });
      for (const c of paidIn) {
        lines.push({
          id: `${year}:asset:${pot.assetId}:contribution:${c.contributionId}`, category: 'asset', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: c.total,
          label: `Pension contribution: ${label}${bedAndSippFrom.has(c.contributionId) ? `, Bed and SIPP from ${bedAndSippFrom.get(c.contributionId)}` : ''}`, explanation: contributionText(c),
        });
      }
      if (t.charges > 0) {
        lines.push({
          id: `${year}:asset:${pot.assetId}:charges`, category: 'asset', personId: holder.id, dcPensionId: f.id, assetId: pot.assetId, amount: t.charges,
          label: `Charges: ${label}`, explanation: `${percent(charge)} a year on the fund after growth, ${formatMoney(invested + t.growth)}.`,
        });
      }
    }

    assets.push(...cashYears, ...investmentYears, ...bondYears, ...propertyYears, ...otherYears);

    // a client's final year: their DC pensions pass to the surviving client as inherited pots
    const passed: PotState[] = [];
    for (const pot of pots) {
      const p = pot.holder;
      if (timeline.finalYear[p.person.id] !== year || year === end) continue;
      const survivor = clients.find((o) => o !== p && isAlive(o, year + 1));
      const from = assets.find((a) => a.assetId === pot.assetId);
      if (!survivor || !from?.dcPension) continue;
      const d = from.dcPension;
      const assetId = dcPensionAssetId(pot.facts.id, survivor.person.id);
      const moved = { crystallised: d.crystallised.closing, uncrystallised: d.uncrystallised.closing };
      const zero = { opening: 0, growth: 0, charges: 0, contributions: 0, withdrawals: 0, transfersOut: 0 };
      for (const k of ['crystallised', 'uncrystallised'] as const) {
        d[k].transfersOut += moved[k];
        d[k].closing -= moved[k];
      }
      const amount = moved.crystallised + moved.uncrystallised;
      from.transfersOut += amount;
      from.closing -= amount;
      const label = `${pot.facts.provider} (inherited from ${fullName(p.person)})`;
      assets.push({
        assetId, liquid: true, ...zero, transfersIn: amount, closing: amount, personId: survivor.person.id, label,
        dcPension: {
          crystallised: { ...zero, transfersIn: moved.crystallised, closing: moved.crystallised },
          uncrystallised: { ...zero, transfersIn: moved.uncrystallised, closing: moved.uncrystallised },
          crystallisedInYear: 0, dcPensionId: pot.facts.id, inheritedFrom: p.person.id,
          growthRate: d.growthRate, growthSource: d.growthSource, riskLevel: d.riskLevel, chargeRate: d.chargeRate, accessibleFrom: null,
        },
      });
      lines.push({
        id: `${year}:asset:${pot.assetId}:to-survivor`, category: 'asset', personId: p.person.id, dcPensionId: pot.facts.id, assetId: pot.assetId, amount,
        label: `${pot.facts.provider} passes to ${fullName(survivor.person)}`,
        explanation: 'On death the pension passes to the surviving client as an inherited pot. The tax on inherited pensions and inheritance tax come in Phase 8.',
      });
      passed.push({ ...pot, assetId, holder: survivor, inheritedFrom: p, plans: [], annuity: null, crystallised: 0, uncrystallised: 0 });
    }

    // a client's final year: their reserve passes to the surviving client
    for (const p of clients) {
      if (timeline.finalYear[p.person.id] !== year || year === end) continue;
      const survivor = clients.find((o) => o !== p && isAlive(o, year + 1));
      const from = assets.find((a) => a.assetId === cashReserveId(p.person.id));
      const to = survivor && assets.find((a) => a.assetId === cashReserveId(survivor.person.id));
      if (!from || !to || from.closing <= 0) continue;
      const amount = from.closing;
      from.transfersOut += amount;
      from.closing -= amount;
      to.transfersIn += amount;
      to.closing += amount;
      lines.push({
        id: `${year}:asset:${from.assetId}:to-survivor`, category: 'asset', personId: p.person.id, assetId: from.assetId, amount,
        label: `Cash reserve passes to ${fullName(survivor!.person)}`, explanation: 'On death the reserve passes to the surviving client. Estate rules and inheritance tax come in Phase 8.',
      });
    }
    // a client's final year: their share of each cash account passes to the other owners still living, or else the surviving client
    for (const acct of cash) {
      for (const o of [...acct.owners]) {
        const p = clientsById.get(o.personId);
        if (!p || timeline.finalYear[p.person.id] !== year || year === end) continue;
        const survivor = clients.find((x) => x !== p && isAlive(x, year + 1)) ?? null;
        const next = passShare(acct.owners, p.person.id, (id) => { const q = clientsById.get(id); return !!q && isAlive(q, year + 1); }, survivor?.person.id ?? null);
        if (!next) continue;
        const to = next.filter((x) => (acct.owners.find((y) => y.personId === x.personId)?.share ?? 0) < x.share).map((x) => fullName(clientsById.get(x.personId)!.person));
        acct.owners = next;
        lines.push({
          id: `${year}:asset:${acct.assetId}:share-passes:${p.person.id}`, category: 'asset', personId: p.person.id, cashAccountId: acct.facts.id, assetId: acct.assetId,
          amount: (cashYears.find((a) => a.assetId === acct.assetId)?.closing ?? 0) * o.share,
          label: `${fullName(p.person)}’s share of ${acct.facts.name} passes to ${to.join(' and ')}`,
          explanation: `On death their ${percent(o.share)} share passes to ${to.join(' and ')}. Estate rules and inheritance tax come in Phase 8.`,
        });
      }
    }
    for (const acct of cash) acct.balance = cashYears.find((a) => a.assetId === acct.assetId)!.closing;
    // investments: next year's value and base cost; on a client's death their share passes as for cash accounts, rebased
    // to its value then (TCGA 1992 s62)
    for (const inv of investments) {
      const y = investmentYears.find((a) => a.assetId === inv.assetId)!;
      inv.value = y.closing;
      inv.cost = isVentureWrapper(inv.facts.wrapper) ? lotsCost(inv.lots) : y.investment!.closingCost;
      for (const o of [...inv.owners]) {
        const p = clientsById.get(o.personId);
        if (!p || timeline.finalYear[p.person.id] !== year || year === end) continue;
        const survivor = clients.find((x) => x !== p && isAlive(x, year + 1)) ?? null;
        const next = passShare(inv.owners, p.person.id, (id) => { const q = clientsById.get(id); return !!q && isAlive(q, year + 1); }, survivor?.person.id ?? null);
        if (!next) continue;
        const to = next.filter((x) => (inv.owners.find((z) => z.personId === x.personId)?.share ?? 0) < x.share).map((x) => fullName(clientsById.get(x.personId)!.person));
        const costBefore = inv.cost;
        const venture = isVentureWrapper(inv.facts.wrapper);
        if (venture) {
          // a VCT, EIS or SEIS holding (FAT-98): no relief withdrawn on death; whoever inherits takes it at its value, with no relief
          // and no holding period, and its new subscriptions stop
          inv.lots = rebaseLotsOnDeath(inv.lots, inv.value).map((l) => ({ ...l, personId: next[0]?.personId ?? l.personId }));
          inv.pending = [];
          inv.cost = lotsCost(inv.lots);
        } else inv.cost = rebaseOnDeath(inv.cost, inv.value, o.share);
        inv.owners = next;
        lines.push({
          id: `${year}:asset:${inv.assetId}:share-passes:${p.person.id}`, category: 'asset', personId: p.person.id, investmentId: inv.facts.id, assetId: inv.assetId,
          amount: inv.value * o.share,
          label: `${fullName(p.person)}’s share of ${inv.facts.name} passes to ${to.join(' and ')}`,
          explanation: venture
            ? `On death the ${VENTURE_NAMES[inv.facts.wrapper as keyof typeof VENTURE_NAMES]} holding passes to ${to.join(' and ')}. No relief is withdrawn on a death, and there’s no capital gains tax: it’s taken on at its value then, ${formatMoney(inv.value)} (TCGA 1992 s62), with no relief and no holding period. Estate rules and inheritance tax (including business relief) come in Phase 8.`
            : isTaxFreeWrapper(inv.facts.wrapper)
            ? `On death the ISA passes to ${to.join(' and ')} and stays tax-free here. The spouse’s additional permitted subscription and estate rules come in Phase 8.`
            : `On death their ${percent(o.share)} share passes to ${to.join(' and ')}. There’s no capital gains tax on death, and the share is taken on at its value then, ${formatMoney(inv.value * o.share)} (TCGA 1992 s62): `
              + `the base cost goes from ${formatMoney(costBefore)} to ${formatMoney(inv.cost)}. Estate rules and inheritance tax come in Phase 8.`,
        });
      }
    }
    // investment bonds (FAT-93): next year's value; the owners are the lives assured, so on a death the share passes to the
    // other owners still living, and the bond ends on the last owner's death (paid out to the surviving client then)
    for (const bd of bonds) {
      if (bd.ended || bd.dormant) continue;
      const y = bondYears.find((a) => a.assetId === bd.assetId)!;
      bd.value = y.closing;
      for (const o of [...bd.owners]) {
        const p = clientsById.get(o.personId);
        if (!p || timeline.finalYear[p.person.id] !== year || year === end) continue;
        const next = passShare(bd.owners, p.person.id, (id) => { const q = clientsById.get(id); return !!q && isAlive(q, year + 1); }, null);
        if (next) {
          const to = next.filter((x) => (bd.owners.find((z) => z.personId === x.personId)?.share ?? 0) < x.share).map((x) => fullName(clientsById.get(x.personId)!.person));
          bd.owners = next;
          lines.push({
            id: `${year}:asset:${bd.assetId}:share-passes:${p.person.id}`, category: 'asset', personId: p.person.id, bondId: bd.facts.id, assetId: bd.assetId, amount: bd.value * o.share,
            label: `${fullName(p.person)}’s share of ${bd.facts.name} passes to ${to.join(' and ')}`,
            explanation: `On death their ${percent(o.share)} share passes to ${to.join(' and ')}, who carries on as the last life assured. Estate rules and inheritance tax come in Phase 8.`,
          });
          continue;
        }
        // no owner left: the bond ends (a chargeable event; its gain is recorded with this year's) and is paid out to the
        // surviving client's cash reserve at the end of the year, as the other assets pass on a death
        const survivor = clients.find((x) => x !== p && isAlive(x, year + 1)) ?? null;
        const reserve = survivor && assets.find((a) => a.assetId === cashReserveId(survivor.person.id));
        bd.ended = true;
        y.bond!.endedOnDeath = true;
        if (reserve && bd.value > 0) {
          y.transfersOut += bd.value;
          y.closing -= bd.value;
          y.bond!.paidOutOnDeath = bd.value;
          reserve.transfersIn += bd.value;
          reserve.closing += bd.value;
        }
        lines.push({
          id: `${year}:asset:${bd.assetId}:ends-on-death:${p.person.id}`, category: 'asset', personId: p.person.id, bondId: bd.facts.id, assetId: bd.assetId, amount: bd.value,
          label: `${bd.facts.name} ends on ${fullName(p.person)}’s death`,
          explanation: `The lives assured are the owners, and ${fullName(p.person)} was the last: the bond ends, worth ${formatMoney(bd.value)}`
            + `${reserve ? `, paid to ${fullName(survivor!.person)}’s cash reserve at the end of the year` : ''}. Its chargeable event gain is ${fullName(p.person)}’s, taxed this year; estate rules and inheritance tax come with Phase 8.`,
        });
      }
    }
    // a client's final year: their share of each property passes to the other owners still living, or else the surviving client
    // (joint tenancy and wills come in Phase 8)
    for (const prop of properties) {
      if (prop.sold) continue;
      for (const o of [...prop.owners]) {
        const p = clientsById.get(o.personId);
        if (!p || timeline.finalYear[p.person.id] !== year || year === end) continue;
        const survivor = clients.find((x) => x !== p && isAlive(x, year + 1)) ?? null;
        const next = passShare(prop.owners, p.person.id, (id) => { const q = clientsById.get(id); return !!q && isAlive(q, year + 1); }, survivor?.person.id ?? null);
        if (!next) continue;
        const to = next.filter((x) => (prop.owners.find((y) => y.personId === x.personId)?.share ?? 0) < x.share).map((x) => fullName(clientsById.get(x.personId)!.person));
        prop.owners = next;
        const value = propertyYears.find((a) => a.assetId === prop.assetId)?.closing ?? 0;
        // the share that passes is taken on at its value then (TCGA 1992 s62), for capital gains tax on a later sale (FAT-90)
        const costBefore = prop.cost;
        if (prop.cost != null) prop.cost = rebaseOnDeath(prop.cost, value, o.share);
        lines.push({
          id: `${year}:asset:${prop.assetId}:share-passes:${p.person.id}`, category: 'asset', personId: p.person.id, propertyId: prop.facts.id, assetId: prop.assetId,
          amount: value * o.share,
          label: `${fullName(p.person)}’s share of ${prop.facts.name} passes to ${to.join(' and ')}`,
          explanation: `On death their ${percent(o.share)} share passes to ${to.join(' and ')}, with its share of the rent. There’s no capital gains tax on death, and the share is taken on at its value then, ${formatMoney(value * o.share)} (TCGA 1992 s62)`
            + `${costBefore != null ? `: the base cost goes from ${formatMoney(costBefore)} to ${formatMoney(prop.cost!)}` : ''}. Joint tenancy, wills and inheritance tax come in Phase 8.`,
        });
      }
    }
    for (const prop of properties) {
      const y = propertyYears.find((a) => a.assetId === prop.assetId);
      if (y) prop.value = y.closing;
    }
    // a client's final year: their share of each other asset passes to the other owners still living, or else the
    // surviving client, taken on at its value then (TCGA 1992 s62) (FAT-107; wills and inheritance tax come in Phase 8)
    for (const oa of others) {
      if (oa.sold) continue;
      const value = otherYears.find((a) => a.assetId === oa.assetId)?.closing ?? oa.value;
      for (const o of [...oa.owners]) {
        const p = clientsById.get(o.personId);
        if (!p || timeline.finalYear[p.person.id] !== year || year === end) continue;
        const survivor = clients.find((x) => x !== p && isAlive(x, year + 1)) ?? null;
        const next = passShare(oa.owners, p.person.id, (id) => { const q = clientsById.get(id); return !!q && isAlive(q, year + 1); }, survivor?.person.id ?? null);
        if (!next) continue;
        const to = next.filter((x) => (oa.owners.find((y) => y.personId === x.personId)?.share ?? 0) < x.share).map((x) => fullName(clientsById.get(x.personId)!.person));
        oa.owners = next;
        const costBefore = oa.cost;
        if (oa.cost != null) oa.cost = rebaseOnDeath(oa.cost, value, o.share);
        lines.push({
          id: `${year}:asset:${oa.assetId}:share-passes:${p.person.id}`, category: 'asset', personId: p.person.id, assetId: oa.assetId, amount: value * o.share,
          label: `${fullName(p.person)}’s share of ${oa.facts.name} passes to ${to.join(' and ')}`,
          explanation: `On death their ${percent(o.share)} share passes to ${to.join(' and ')}. There’s no capital gains tax on death, and the share is taken on at its value then, ${formatMoney(value * o.share)} (TCGA 1992 s62)`
            + `${costBefore != null ? `: the base cost goes from ${formatMoney(costBefore)} to ${formatMoney(oa.cost!)}` : ''}. Wills${oa.facts.businessRelief ? ', business relief' : ''} and inheritance tax come in Phase 8.`,
        });
      }
      oa.value = value;
    }

    for (const a of assets) reserves.set(a.assetId, a.closing);
    pots = [...pots.filter((x) => !passed.some((q) => q.facts.id === x.facts.id)), ...passed];
    for (const pot of pots) {
      const a = assets.find((x) => x.assetId === pot.assetId);
      if (a?.dcPension) {
        pot.crystallised = a.dcPension.crystallised.closing;
        pot.uncrystallised = a.dcPension.uncrystallised.closing;
      }
    }

    const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
    return {
      year, cpiIndex: cpiDeflator(base, year, rates),
      economic: { cpi: rates('economic.cpi', year), rpi: rates('economic.rpi', year), earnings: rates('economic.earnings', year), salaryGrowth: rates('economic.salaryGrowth', year), rentalGrowth: rates('economic.rentalGrowth', year) },
      people, assets, liabilities: liabilityYears, ...(protectionYears.length > 0 ? { protection: protectionYears } : {}), lines,
      household: {
        // DC withdrawals are part of people's income, but come from an asset; so are savings interest, which stays in its
        // account, and investment income, reinvested or paid out of the account (FAT-89)
        externalIncome: sum(people, (p) => p.grossIncome) - sum([...draws.values()], (w) => w.taxFree + w.taxable) - sum([...savingsIncome.values()], (i) => i.taxable + i.taxFree + (i.dividends ?? 0) + (i.isaIncome ?? 0)),
        capitalInflows: sum(people, (p) => (p.capitalInflows ?? []).reduce((t, x) => t + x.amount, 0)),
        tax: sum(people, (p) => p.tax),
        capitalGainsTax: sum(people, (p) => p.capitalGainsTax ?? 0),
        lisaWithdrawalCharge: sum(people, (p) => p.lisaWithdrawalCharge ?? 0),
        ventureSubscriptions: sum(people, (p) => (p.ventureSubscriptions ?? []).reduce((t, x) => t + x.amount, 0)),
        outgoings: sum([...giftAidByPerson.values()], (g) => g.paid) + sum(allFees, (x) => x.fromCash) + sum(spendingItems, (it) => it.amount) + sum([...debtByPerson.values()], (x) => x) + sum([...premiumByPerson.values()], (x) => x),
        ...(debtByPerson.size > 0 ? { debtRepayments: sum([...debtByPerson.values()], (x) => x) } : {}),
        ...(premiumByPerson.size > 0 ? { protectionPremiums: sum([...premiumByPerson.values()], (x) => x) } : {}),
        spending: sum(spendingItems, (it) => it.amount),
        ...(spendingItems.length > 0 ? { spendingItems: spendingItems.map(({ outgoingId, description, category, isEssential, kind, amount, paidBy }) => ({ outgoingId, description, category, isEssential, kind, amount, paidBy })) } : {}),
        // exit charges, and Lifetime ISA charges taken from investment transfers (FAT-174)
        transferCharges: sum(allFees, (x) => x.exitCharge) + invMoves.lisaCharges,
        ...(boughtAnnuities.some((b) => b.taxYear === year) ? { annuityPurchases: sum(boughtAnnuities.filter((b) => b.taxYear === year), (b) => b.used - b.taxFreeCash) } : {}),
        adviserFees: sum(allFees, (x) => x.fromTransfer),
        adviserFeesFromCash: sum(allFees, (x) => x.fromCash),
        assetContributions: sum(assets, (a) => a.contributions),
        // employer and relief at source top-ups (FAT-82) and the Lifetime ISA bonus (FAT-97)
        externalContributions: sum([...contributionsByPerson.values()], (c) => c.fromOthers) + sum([...lisaYears.values()], (l) => l.bonus),
        assetWithdrawals: sum(assets, (a) => a.withdrawals),
        newBorrowing: 0,
        unfundedShortfall,
        funding: householdFunding,
        intoPlans,
        ...(askedTotal > PENNY ? { chosenContributions: { requested: askedTotal, paid: paidTotal } } : {}),
      },
    };
  });

  const extra = boughtAnnuities.length > 0 ? { boughtAnnuities } : {};
  return retirementYears ? { years, warnings, retirementYears, ...extra, funding: fundingInfo } : { years, warnings, ...extra, funding: fundingInfo };
}


