import type { FundingBasis, HouseholdFundingYear } from '../funding/types.js';
import type { BondTransferYear } from '../transfers/bondTransfers.js';
import type { OtherAssetSaleResult } from '../other/assets.js';
import type { OtherAssetKind } from '../schemas/otherAssets.js';
import type { InvestmentTransferYear } from '../transfers/investmentTransfers.js';
import type { StudentLoanBalanceYear } from '../studentLoans/balance.js';
import type { LiabilityYearDetail } from '../liabilities/schedule.js';
import type { LiabilityCategory } from '../schemas/liabilities.js';
import type { OutgoingCategory, OutgoingKind } from '../schemas/outgoings.js';
import type { VentureReliefYear, VentureScheme } from '../investments/ventureCapital.js';
import type { MpaaStatus } from '../dcPension/mpaa.js';
import type { DcTransferYear } from '../transfers/pensionTransfers.js';
// The engine's output contract, version 1 (FAT-43, decision A).
// `project(caseFacts, scenario, config)` (Phase 2) returns a Projection. The
// year drill-down, charts, invariant checks and later the AI all read this.
// Phase 2+ will extend it (more detail per person/asset), but these totals
// and identities stay.
//
// All amounts are £ for the tax year, at full precision (rounded for display).

import type { IncomeTaxResult, IncomeTaxSettings } from '../tax/incomeTax.js';
import type { NationalInsuranceResult, NationalInsuranceSettings } from '../tax/nationalInsurance.js';
import type { DcPotParts } from '../dcPension/fund.js';
import type { SavingsTaxResult, SavingsTaxSettings } from '../tax/savings.js';
import type { DividendTaxResult, DividendTaxSettings } from '../tax/dividends.js';
import type { PropertyTaxResult, PropertyTaxSettings } from '../tax/property.js';
import type { Section24Result } from '../property/section24.js';
import type { AllowanceSplit } from '../tax/stacked.js';
import type { CgtResult, CgtSettings } from '../tax/cgt.js';
import type { BondGainsTaxResult } from '../tax/bonds.js';
import type { GiftAidYear } from '../contributions/giftAid.js';
import type { LisaPayment } from '../contributions/lisa.js';
import type { AnnualAllowanceCharge, AnnualAllowanceYear } from '../contributions/annualAllowance.js';
import type { PaymentPaid } from '../contributions/accountPayments.js';
import type { LisaWithdrawalReason } from '../schemas/scenarioEvents.js';
import type { StudentLoanYear } from '../studentLoans/repayment.js';
import type { CashAccountType, CashOwner } from '../schemas/cashAccounts.js';
import type { PropertyOwner, PropertyUse } from '../schemas/properties.js';
import type { IncomeTreatment, InvestmentOwner, InvestmentWrapper } from '../schemas/investments.js';
import type { SaleResult } from '../investments/gia.js';
import type { BondAllowanceYear, BondChargeableEvent, BondEventKind, BondWithdrawalResult } from '../investments/bonds.js';
import type { BondOwner, BondWrapper } from '../schemas/bonds.js';
import type { PropertySaleResult } from '../property/sale.js';
import type { CapitalInflowType } from '../schemas/incomes.js';

export interface PersonYear {
  personId: string;
  /** Age on 6 April of the tax year; null if no date of birth. */
  age: number | null;
  alive: boolean;
  /** All taxable and non-taxable income attributed to the person, incl. taxable asset withdrawals. */
  grossIncome: number;
  /** Income tax + NI + student loan repayments. */
  tax: number;
  netIncome: number;
  /** How the tax was worked out (people with income; FAT-61's tax-band visual reads this). */
  taxDetail?: PersonTaxDetail;
  /** Their tax position for the shortfall funding limits (FAT-114). */
  fundingBasis?: FundingBasis;
  /** Set from the tax year the money purchase annual allowance is triggered (FAT-70), for Phase 4's contribution checks. */
  mpaa?: MpaaStatus;
  /** Each student loan still running at the start of the year: interest, repayment, write-off and balance (FAT-87). */
  studentLoans?: StudentLoanBalanceYear[];
  /** Their share of each sale this year, from an investment (FAT-89) or of a property (FAT-90), with its gain or loss. */
  /** Their share of bond withdrawals this year (FAT-93): capital, paid into their cash reserve. */
  bondWithdrawals?: BondWithdrawalShare[];
  /** Their share of this year's sales from stocks and shares ISAs (FAT-167) and Lifetime ISAs (FAT-97): capital, tax-free. */
  isaSales?: IsaSaleShare[];
  /** What they paid into Lifetime ISAs this year, from their net income, and the government bonus on it (FAT-97). */
  lisaPayments?: LisaPayment[];
  /**
   * The charge on this year's Lifetime ISA withdrawals (FAT-97). Kept apart from `tax`, like capital gains tax: it
   * isn't income tax, and it's paid from the cash reserve the proceeds went into.
   */
  lisaWithdrawalCharge?: number;
  /** New VCT, EIS and SEIS subscriptions this year (FAT-98), from their net income, at the start of the year. */
  ventureSubscriptions?: VentureSubscriptionYear[];
  /** Adviser fees on this year's transfers paid from their cash reserve (FAT-173), not from the money moved. */
  adviserFeesFromCash?: number;
  /** Their Bed and ISA subscriptions this year (FAT-174), part of their ISA allowance. */
  isaSubscriptions?: number;
  /** Their payments into ISAs, general and cash accounts this year (FAT-103), at the end of the year. */
  accountPayments?: PaymentPaid[];
  /** What those payments put into ISAs and cash ISAs: part of the ISA allowance. */
  isaPayments?: number;
  /** Their share of this year's bond top-ups (FAT-103), paid from cash on 6 April. */
  bondTopUps?: number;
  /** Their Lump Sum Allowance used to date, of their allowance, and the tax-free cash paid this year (FAT-103's wheel). */
  lumpSumAllowance?: {
    used: number; of: number; paidThisYear: number;
    /** The Lump Sum and Death Benefit Allowance used to date, of their allowance (FAT-110's drill-down bar). */
    lsdbaUsed: number; lsdbaOf: number;
  };
  /** Their State Pension this year (FAT-110): qualifying years, what it pays a year, and when it starts. */
  statePension?: StatePensionStatus;
  /** Their pension annual allowance this year (FAT-103), and the charge on any excess (in `tax`). */
  annualAllowance?: AnnualAllowanceYear & { charge: number; chargeBands: AnnualAllowanceCharge['bands']; dbNote: boolean };
  /**
   * Gifts, inheritances and protection payouts received this year (FAT-99): capital, not income, so they're kept out of
   * `grossIncome` and tax, and paid into their cash reserve.
   */
  capitalInflows?: CapitalInflowYear[];
  /** VCT, EIS and SEIS relief claimed this year (FAT-98), on this year's subscriptions or carried back from next year's; also on `taxDetail.ventureCapital`. */
  ventureRelief?: VentureReliefYear;
  /** Relief withdrawn on VCT, EIS and SEIS shares sold inside their holding period (FAT-98): income tax, in `tax`. */
  ventureReliefWithdrawn?: number;
  /** This year's sales from VCT, EIS and SEIS holdings (FAT-98): what they raised, any relief withdrawn, and whether the gain is exempt. */
  ventureSales?: VentureSaleYear[];
  /** Their share of this year's investment bond chargeable event gains (FAT-94); taxed as savings income from FAT-95. */
  bondGains?: BondGainShare[];
  capitalGains?: CapitalGainYear[];
  /**
   * Capital gains tax this year (FAT-91), when they made a gain or loss or had losses brought forward; the working is in
   * `taxDetail.capitalGainsTax`. Kept apart from `tax`, so it isn't in net income: it's paid from their cash reserve.
   */
  capitalGainsTax?: number;
}

/** A person's State Pension at the end of a year (FAT-110), for the drill-down's State Pension panel. */
export interface StatePensionStatus {
  /** Qualifying years so far (null: a forecast was entered instead), and the years for the full rate. */
  qualifyingYears: number | null;
  fullRateYears: number;
  /** From the entered forecast, not the years. */
  fromForecast: boolean;
  /** A full year's State Pension at this year's rates: what it pays once started, or would pay (any deferral left out before it starts). */
  annual: number;
  /** Paid this year. */
  paidThisYear: number;
  /** The day it starts (State Pension age plus any deferral), and the age then; null if it started before the projection could say. */
  start: string | null;
  startAge: number | null;
}

/** One owner's share of a bond withdrawal (or a payout after the last owner's death). */
export interface BondWithdrawalShare {
  bondId: string;
  assetId: string;
  /** The withdrawal plan. */
  withdrawalId: string;
  amount: number;
}

/** A person's share of a sale from a stocks and shares ISA (FAT-167): tax-free capital, into their cash reserve. */
export interface IsaSaleShare {
  investmentId: string;
  assetId: string;
  saleId: string;
  amount: number;
  /** A Lifetime ISA's withdrawal charge (FAT-97), paid from the cash reserve the proceeds went into; 0 otherwise. */
  charge: number;
  /** A Lifetime ISA withdrawal's reason (FAT-97). */
  reason?: LisaWithdrawalReason;
}

/** A person's share of one sale: from an investment (FAT-89) or of a property (FAT-90). */
/** One owner's share of a bond's chargeable event gain (FAT-94; ITTOIA 2005 s469). */
export interface BondGainShare {
  bondId: string;
  assetId: string;
  wrapper: BondWrapper;
  kind: BondEventKind;
  /** When the gain arises. */
  date: string;
  /** Their share of the bond. */
  share: number;
  gain: number;
  /** Their share of a surrender's loss up to the earlier gains (deficiency relief, s539, from FAT-95). */
  deficiency: number;
  /** For top-slicing (FAT-95): the bond's start, and the end of the policy year of its last excess event before this. */
  startDate: string;
  previousExcessDate: string | null;
  /** N for top-slicing relief (s536): complete years, at least 1 (FAT-95). */
  years: number;
  /** Of `gain`, the part from a withdrawal to cover a shortfall (FAT-115): the excess up to what that withdrawal took. */
  fromDraws?: number;
}

export interface CapitalGainYear {
  investmentId?: string;
  /** A business or art sold (FAT-107). */
  otherAssetId?: string;
  propertyId?: string;
  assetId: string;
  saleId: string;
  /**
   * Their share of the proceeds (for a property, after sale costs: what they receive), of the base cost, and of the
   * gain after any private residence relief (negative: an allowable loss).
   */
  proceeds: number;
  cost: number;
  gain: number;
  /** Property sales: their share of the gain before relief, and of the relief (FAT-90); art: before the chattels rules (FAT-107). */
  gainBeforeRelief?: number;
  relief?: number;
  /** The base cost isn't known (no purchase price), so no gain is worked out: gain is 0. */
  costUnknown?: boolean;
}

export interface PersonTaxDetail {
  /**
   * Capital gains tax (FAT-91): gains, losses, the annual exempt amount, the rates and the losses carried forward, with
   * each disposal in the order of `PersonYear.capitalGains`.
   */
  capitalGainsTax?: CgtResult;
  capitalGainsTaxSettings?: CgtSettings;
  /** Income tax on non-savings income (with the part of the allowance set against it). */
  incomeTax: IncomeTaxResult;
  /** The income tax settings used (allowance, taper limit, bands), for the tax-band visual. */
  incomeTaxSettings: IncomeTaxSettings;
  nationalInsurance: NationalInsuranceResult;
  /** The NI rates and thresholds used, for showing them beside the figures. */
  nationalInsuranceSettings: NationalInsuranceSettings;
  /** Income tax on savings interest (FAT-72), when there is taxable interest; stacked above `incomeTax`. */
  savingsTax?: SavingsTaxResult;
  savingsTaxSettings?: SavingsTaxSettings;
  /** Income tax on dividends (FAT-76), when there are any; stacked above savings. */
  dividendTax?: DividendTaxResult;
  dividendTaxSettings?: DividendTaxSettings;
  /** Income tax on property income (FAT-79), when there is taxable property income; after other non-savings income, before savings. */
  propertyTax?: PropertyTaxResult;
  /** The property rates used: the main rates in 2026/27 and for Scottish taxpayers. */
  propertyTaxSettings?: PropertyTaxSettings;
  /** The Section 24 tax reduction on residential finance costs (FAT-80), with what was given after capping at the tax due. */
  section24?: Section24Result & { applied: number };
  /** How the personal allowance was set against other non-savings income, property income, savings and dividends (ITA 2007 s25). */
  personalAllowanceSplit: AllowanceSplit;
  /**
   * How far the basic and higher rate limits were extended (FAT-83): by gross relief at source pension
   * contributions (FA 2004 s192(4)) and grossed up Gift Aid (ITA 2007 s414(2)(b)). `incomeTaxSettings`
   * already has the extended limits; this says by how much and why. Both also come off adjusted net income (s58).
   */
  bandExtension?: { reliefAtSource: number; giftAid: number; total: number };
  /** Gift Aid donations (FAT-83), with any charge where the tax paid is less than the tax the charities claim (ITA 2007 ss423, 424). */
  giftAid?: GiftAidYear & { charge: number };
  /**
   * The tax relief each kind of contribution gives this year (FAT-84), already in the figures above: the tax with and
   * without it, in the order they apply (salary sacrifice and net pay off pay, then relief at source, then Gift Aid).
   * `higherRate` is the relief beyond the basic rate, claimed through self-assessment by a higher or additional rate
   * taxpayer, including any personal allowance restored.
   */
  relief?: {
    salarySacrifice?: { amount: number; incomeTax: number; ni: number };
    netPay?: { amount: number; incomeTax: number };
    reliefAtSource?: { paid: number; gross: number; basicRateAdded: number; higherRate: number };
    giftAid?: { paid: number; gross: number; claimedByCharity: number; higherRate: number };
  };
  /**
   * Income tax on the person's bond chargeable event gains (FAT-95): the gains as the highest part of income, top-slicing
   * relief, any deficiency relief and the tax treated as paid on onshore gains. `tax` (what the gains add) is in `tax`.
   */
  bondGains?: BondGainsTaxResult;
  /**
   * VCT, EIS and SEIS relief (FAT-98): what's due and given on each lot, `applied` (what it took off income tax, which
   * can be less than the relief where it uses up tax the onshore bond credit would have covered) and any relief withdrawn.
   */
  ventureCapital?: VentureReliefYear & { applied: number; withdrawn: number };
  /** Student loan repayments (FAT-86): the basis (self-assessment or PAYE) and why, the income repaid on, and each loan's part. In `tax`. */
  studentLoan?: StudentLoanYear;
}

/** One asset (cash, ISA, GIA, pension, property, ...) for one year. */
export interface AssetYear {
  assetId: string;
  /** Liquid assets can fund a shortfall (cash, ISA, GIA, accessible pension). */
  liquid: boolean;
  opening: number;
  /** Investment growth, interest or revaluation; negative in a fall. */
  growth: number;
  /** Product and platform charges (≥ 0). */
  charges: number;
  /** Money paid in from household cash (contributions, saved surplus). */
  contributions: number;
  /** Money paid out to household cash (withdrawals, sale proceeds). */
  withdrawals: number;
  /** Moved in from another asset (e.g. pension → annuity, cash → ISA). */
  transfersIn: number;
  transfersOut: number;
  closing: number;
  /** Whose it is this year, and what to call it (DC pensions; the cash reserves are named by their id). */
  personId?: string;
  label?: string;
  /** A defined contribution pension (FAT-67): its two parts, which add up to the figures above. */
  dcPension?: DcPensionAssetDetail;
  /** A cash account (FAT-73): its interest is the growth above, and stays in the account. */
  cashAccount?: CashAccountAssetDetail;
  /** A property (FAT-78): its growth is the revaluation above. Not liquid. */
  property?: PropertyAssetDetail;
  /** An investment (FAT-89): its income, sales and the pool's cost. Sales are the transfers out (to the owners' cash reserves). */
  investment?: InvestmentAssetDetail;
  /** An investment bond (FAT-93): its withdrawals (the transfers out, to the owners' cash reserves) and the 5% allowance. */
  bond?: BondAssetDetail;
  /** A business, car, art or other asset (FAT-107): held at value or grown; a sale is the transfer out. Not liquid. */
  otherAsset?: OtherAssetDetail;
}

export interface OtherAssetDetail {
  otherAssetId: string;
  kind: OtherAssetKind;
  /** This year's growth rate and where it came from ('held': its value isn't projected). */
  growthRate: number;
  rateSource: 'own' | 'setting' | 'held';
  businessRelief: boolean;
  isWasting: boolean;
  owners: { personId: string; share: number }[];
  /** Sold at the start of this year: the price, costs, base cost, any exemption or chattels relief, and the gain. Its value is then nil. */
  sale?: OtherAssetSaleResult & { saleId: string };
}

export interface BondAssetDetail {
  bondId: string;
  wrapper: BondWrapper;
  /** The growth rate used this year, and where it came from; the charge. */
  growthRate: number;
  rateSource: 'setting' | 'own';
  chargeRate: number;
  /** When the bond started (its first premium), the premiums paid and their segments. */
  startDate: string;
  premiumsPaid: number;
  segments: number;
  /** Segments bought: `premiumsPaid` and `segments` are of those still held, after any cashed in (FAT-94). */
  segmentsBought: number;
  withdrawals: BondWithdrawalResult[];
  /** Chargeable events this year and their gains (FAT-94), for the whole bond. */
  events: BondChargeableEvent[];
  /** Every segment was cashed in this year: the bond has ended. */
  surrendered?: boolean;
  allowance: BondAllowanceYear;
  /** Withdrawals taken and gains from chargeable events to date, this year's included. */
  withdrawalsToDate: number;
  gainsToDate: number;
  owners: BondOwner[];
  /** The bond ended at the end of this year: the last owner (life assured) died, and its value is paid to the surviving client's cash reserve then (`paidOutOnDeath`). */
  endedOnDeath?: boolean;
  /** Paid to the surviving client's cash reserve at the end of this year, on the last owner's death. */
  paidOutOnDeath?: number;
  /** This year's transfers to and from other bonds (FAT-175), in order. */
  transfers?: BondTransferYear[];
  /** Assigned to a spouse on 6 April (FAT-175): the policy goes on as the receiving bond. */
  assigned?: boolean;
}

export interface InvestmentAssetDetail {
  investmentId: string;
  /** This year's transfers to and from other investments and cash ISAs (FAT-174), in order. */
  transfers?: InvestmentTransferYear[];
  wrapper: InvestmentWrapper;
  /** The growth rate (a total return) used this year, and where it came from (setting: its risk level's); the charge and yield. */
  growthRate: number;
  rateSource: 'setting' | 'own';
  /** Its risk level, 1 to 7 (FAT-171). */
  riskLevel: number;
  chargeRate: number;
  yieldRate: number;
  incomeTreatment: IncomeTreatment;
  /** The section 104 pool's cost at the start and end of the year. */
  openingCost: number;
  closingCost: number;
  /** This year's sales, in order, each with the cost it took and its gain; a Lifetime ISA's with its withdrawal charge (FAT-97). */
  sales: (SaleResult & { charge?: number; withdrawn?: number; exempt?: boolean })[];
  /** The year's income, how much was paid out (the withdrawals above) and how much stayed in (and added to the cost). */
  income: number;
  paidOut: number;
  reinvested: number;
  /** A Lifetime ISA's (FAT-97): paid in by the owner at the end of the year, and the government bonus on it; 0 otherwise. */
  paidIn: number;
  bonus: number;
  /** A VCT, EIS or SEIS holding's new subscriptions this year (FAT-98), at the start of the year after the sales; 0 otherwise. */
  subscribed?: number;
  /** Who owns it this year, and their shares (income, sales and gains are split the same way). */
  owners: InvestmentOwner[];
}

export interface PropertyAssetDetail {
  propertyId: string;
  propertyUse: PropertyUse;
  /** The growth rate used this year, and where it came from. */
  growthRate: number;
  rateSource: 'setting' | 'own';
  /** Who owns it this year, and their shares (rent is split the same way). */
  owners: PropertyOwner[];
  /** Sold at the start of this year (FAT-90): the price, costs, base cost, relief and gain. Its value is then nil. */
  sale?: PropertySaleResult & { saleId: string };
  /** This year's interest on the mortgages secured on it (FAT-102); absent when none is. */
  mortgageInterest?: number;
  /**
   * How that interest is relieved (FAT-102): finance costs for Section 24 (a dwelling that's let), an expense against the
   * rent (commercial property or land), or null (not let this year, or a main residence).
   */
  financeCosts?: 'section24' | 'expense' | null;
}

export interface CashAccountAssetDetail {
  cashAccountId: string;
  /** This year's transfers to and from investments (a cash ISA's, FAT-174), in order. */
  transfers?: InvestmentTransferYear[];
  accountType: CashAccountType;
  isCashIsa: boolean;
  /** Premium Bonds (FAT-107): the interest is tax-free prizes. */
  isPremiumBonds?: boolean;
  /** The interest rate used this year, and where it came from. */
  interestRate: number;
  rateSource: 'setting' | 'own';
  /** Who owns it this year, and their shares (the interest is split the same way). */
  owners: CashOwner[];
}

export interface DcPensionAssetDetail extends DcPotParts {
  dcPensionId: string;
  /** The person it was inherited from (it passes to the surviving client on death until Phase 8); null for the holder's own. */
  inheritedFrom: string | null;
  /** Growth rate and charge used this year, and where the rate came from (setting: its risk level's). */
  growthRate: number;
  growthSource: 'setting' | 'own';
  /** Its risk level, 1 to 7 (FAT-171). */
  riskLevel: number;
  chargeRate: number;
  /** The date money can first be taken (null: not in the projection); inherited pots can be drawn on at any age. */
  accessibleFrom: string | null;
  /** This year's transfers to and from other pots (FAT-173), in order; part of `transfersIn` and `transfersOut`. */
  transfers?: DcTransferYear[];
  /** The minimum pension age that applies to it (FAT-110), and whether it's the pot's protected age; null for an inherited pot or no date of birth. */
  minimumPensionAge?: { age: number; protected: boolean } | null;
  /** The plan type (FAT-110): sipp, personal, workplace and so on; null for an inherited pot. */
  pensionType?: string | null;
  /** A protected tax-free cash rate (null: the standard quarter) and a guaranteed annuity rate, for the drill-down (FAT-110). */
  tfcRate?: number | null;
  hasGuaranteedAnnuityRate?: boolean;
  /** What was taken this year (FAT-110), gross: drawdown income, UFPLS, small pot lump sums, and the tax-free cash in them and from crystallising. */
  drawn?: { drawdown: number; ufpls: number; smallPot: number; taxFree: number; crystallised: number };
  /** Tax-free cash taken from this pot within the projection so far, and the first and last years it was (FAT-110). */
  taxFreeToDate?: { amount: number; firstYear: number; lastYear: number };
}

export interface LiabilityYear {
  liabilityId: string;
  /** The mortgage, loan or credit card (FAT-101). */
  name?: string;
  category?: LiabilityCategory;
  /** The property a mortgage is secured on (FAT-101). */
  securedOnAssetId?: string | null;
  /** Who pays it this year, and their shares (FAT-101). */
  payers?: { personId: string; share: number }[];
  /** The year's schedule (FAT-101): payments, overpayments, lump sums, the final payment, the charge and the rates. */
  detail?: LiabilityYearDetail;
  /** Amount owed at the start of the year. */
  opening: number;
  interest: number;
  /** Paid from household cash (part of outgoings). */
  repayments: number;
  /** New money borrowed into household cash. */
  newBorrowing: number;
  closing: number;
}

/** Household cash for the year: where money came from and where it went. */
export interface HouseholdYear {
  /** Income not drawn from a modelled asset: earnings, State/DB pensions, annuities, rent. */
  externalIncome: number;
  /** Σ gifts, inheritances and protection payouts received (FAT-99): money in, but not income. */
  capitalInflows: number;
  /** Σ person tax (income tax, NI and student loan repayments). */
  tax: number;
  /** Σ person capital gains tax (FAT-91), paid from the cash reserves. */
  capitalGainsTax: number;
  /** Σ person Lifetime ISA withdrawal charges (FAT-97), paid from the cash reserves. */
  lisaWithdrawalCharge: number;
  /** Σ new VCT, EIS and SEIS subscriptions (FAT-98), from the clients' net income: part of `assetContributions`. */
  ventureSubscriptions: number;
  /** Spending incl. loan repayments and premiums (not contributions to assets); adviser fees paid from cash (FAT-173) included. */
  outgoings: number;
  /** Exit charges on this year's transfers (FAT-173): taken from the money moved, so it leaves the household. */
  transferCharges: number;
  /** Paid from DC pensions to buy annuities (FAT-200): transfers out with no transfer in, as an annuity isn't an asset. */
  annuityPurchases?: number;
  /** Adviser fees taken from the money moved on this year's transfers (FAT-173). */
  adviserFees: number;
  /** Adviser fees on this year's transfers paid from the cash reserves (FAT-173); part of `outgoings`. */
  adviserFeesFromCash: number;
  /** Mortgage, loan and credit repayments this year, with any early repayment charges (FAT-101); part of `outgoings`. */
  debtRepayments?: number;
  /** Protection premiums this year (FAT-104); part of `outgoings`. */
  protectionPremiums?: number;
  /** Spending this year (FAT-100); part of `outgoings`. */
  spending: number;
  /** Each item of spending this year (FAT-100), for the categories; who paid it, for the Outflow tab (FAT-105). */
  spendingItems?: { outgoingId: string; description: string; category: OutgoingCategory; isEssential: boolean; kind: OutgoingKind; amount: number; paidBy: { personId: string; amount: number }[] }[];
  /** Σ asset contributions. */
  assetContributions: number;
  /** Money into assets from outside the household (FAT-82): employer pension contributions (salary sacrifice included), the provider's relief at source top-up and the Lifetime ISA bonus (FAT-97). */
  externalContributions: number;
  /** Σ asset withdrawals. */
  assetWithdrawals: number;
  /** Σ liability new borrowing. */
  newBorrowing: number;
  /** Shortfall that no asset could fund (≥ 0); shown in red. */
  unfundedShortfall: number;
  /** Shortfall funding (FAT-115): the automatic draws, the reserves' floors and the spending left unpaid (FAT-195). */
  funding?: HouseholdFundingYear;
  /**
   * Money that goes straight into plans and never reaches the bank (FAT-105): net pay pension contributions and the
   * interest and investment income left in their accounts. Income, but not there to spend.
   */
  intoPlans: number;
  /**
   * The contributions the clients chose to make this year (FAT-105): relief at source pension contributions, Lifetime
   * ISA payments, VCT, EIS and SEIS subscriptions, bond top-ups and payments into accounts from cash; what was asked
   * and what was paid, after any cut back because spending and tax came first.
   */
  chosenContributions?: { requested: number; paid: number };
}

/** One line of the audit trail: explains a figure for the drill-down and the AI. */
export interface AuditLine {
  id: string;
  category: 'income' | 'tax' | 'outgoing' | 'asset' | 'liability' | 'event' | 'note';
  label: string;
  amount: number;
  personId?: string;
  /** The income record an income line comes from. */
  incomeId?: string;
  /** The State Pension record a line comes from (FAT-63). */
  statePensionId?: string;
  /** The defined benefit pension a line comes from (FAT-64). */
  dbPensionId?: string;
  /** The cash account a line comes from (FAT-73). */
  cashAccountId?: string;
  /** The property a line comes from (FAT-78). */
  propertyId?: string;
  /** The investment a line comes from (FAT-89). */
  investmentId?: string;
  /** The investment bond a line comes from (FAT-93). */
  bondId?: string;
  /** The annuity a line comes from (FAT-65). */
  annuityId?: string;
  /** The defined contribution pension a line comes from (FAT-67). */
  dcPensionId?: string;
  assetId?: string;
  liabilityId?: string;
  explanation?: string;
}

/** A protection policy's year (FAT-104): the premiums paid while it's in force, by its living lives. */
export interface ProtectionYear {
  policyId: string;
  title: string;
  /** Months of premiums paid this year (0 to 12). */
  months: number;
  premium: number;
  payers: { personId: string; share: number }[];
}

export interface ProjectionYear {
  /** Tax year start year (2026 = 2026/27). */
  year: number;
  /**
   * Prices this year relative to the first projected year: CPI compounded
   * year by year (1 in the first year). Divide an amount by it for today's money.
   */
  cpiIndex: number;
  /** The year's escalation rates from the settings (0.035 = 3.5%), for showing how incomes rose. */
  economic: { cpi: number; rpi: number; earnings: number; salaryGrowth: number; rentalGrowth: number };
  people: PersonYear[];
  assets: AssetYear[];
  liabilities: LiabilityYear[];
  /** Each protection policy in force this year (FAT-104): its premium and who paid it. */
  protection?: ProtectionYear[];
  household: HouseholdYear;
  lines: AuditLine[];
}

export interface Projection {
  years: ProjectionYear[];
  /** About the whole projection: data left out, settings that couldn't be used. */
  warnings: string[];
  /** When there's spending (FAT-100): the tax year each client retires, as spending "at retirement" reads it. */
  retirementYears?: Record<string, number>;
  /** Annuities bought from DC pensions in the scenario (FAT-200); none if nothing is bought. */
  boughtAnnuities?: BoughtAnnuity[];
}

/** An annuity bought from a DC pension in the projection (FAT-200): the purchase, and the annuity as it's paid. */
export interface BoughtAnnuity {
  /** The annuity's id in income lines (annuityId): "bought:<event id>". */
  id: string;
  eventId: string;
  dcPensionId: string;
  personId: string;
  provider: string;
  taxYear: number;
  ageAtPurchase: number | null;
  /** The pot on the day, before it's used. */
  potValue: number;
  /** Taken from the pot. */
  used: number;
  taxFreeCash: number;
  charge: number;
  purchasePrice: number;
  rate: number;
  rateText: string;
  annualAmount: number;
  firstYearAmount: number;
  increaseType: 'none' | 'rpi' | 'cpi' | 'fixed';
  increaseRate: number | null;
  frequency: 'monthly' | 'annual';
  timing: 'advance' | 'arrears';
  guaranteeYears: number;
  jointLifePersonId: string | null;
  jointLifeRate: number | null;
}

/** A new VCT, EIS or SEIS subscription in a year (FAT-98). */
export interface VentureSubscriptionYear { lotId: string; assetId: string; scheme: VentureScheme; amount: number }

/** A gift, inheritance or protection payout received in the year (FAT-99). */
export interface CapitalInflowYear { incomeId: string; incomeType: CapitalInflowType; description: string | null; amount: number }


/** A sale from a VCT, EIS or SEIS holding (FAT-98). */
export interface VentureSaleYear { assetId: string; saleId: string; proceeds: number; withdrawn: number; exempt: boolean }
