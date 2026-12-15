// Shortfall funding: what a scenario chooses, and what a year records (FAT-113 to FAT-115, FAT-195).

import type { FundingLimit, FundingPlanKind, FundingStrategy } from './strategies.js';

/** A scenario's choice for one plan (§7, §2 Custom): leave it out, put a held-back plan back, or change a cash account's floor. */
export interface FundingPlanChoice {
  /** The plan's id in the facts: a cash account, DC pension, investment or bond. */
  planId: string;
  /** Never drawn in a shortfall in this scenario. */
  excluded?: boolean;
  /** Drawn even though a rule holds it back (§7); the always-held rules still apply. */
  putBack?: boolean;
  /** A cash account's "Keep at least" for this scenario (null or absent: the account's own). */
  keepAtLeast?: number | null;
}

/** A line of a scenario's custom order (§2 Custom): a plan with how much that line can take. */
export interface FundingCustomLine {
  planId: string;
  limit: FundingLimit;
}

/** A scenario's shortfall funding choices. The strategy itself is a setting (funding.strategy). */
export interface ScenarioFunding {
  plans?: readonly FundingPlanChoice[];
  /** The custom order, used when the strategy is Custom; with none, Custom is the Standard order. Plans not on it come at the end. */
  custom?: readonly FundingCustomLine[];
}

/** A person's tax position this year, for the limits and the net per £1 of each draw (§4). */
export interface FundingBasis {
  /** Taxable income before the personal allowance: non-savings, property, savings, dividends and bond gains. */
  taxableIncome: number;
  /** Of it, from this year's automatic draws: pension income and bond gains. */
  fromDraws: number;
  /** The allowance after the taper. */
  personalAllowance: number;
  /** The allowance before the taper, the adjusted net income it tapers above, and this year's adjusted net income. */
  fullPersonalAllowance: number;
  personalAllowanceIncomeLimit: number;
  adjustedNetIncome: number;
  /** The basic rate band's width, extended by relief at source contributions and Gift Aid. */
  basicRateLimit: number;
  additionalRateThreshold: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
  /** This year's capital gains less losses, and of them, from automatic sales. */
  gains: number;
  gainsFromDraws: number;
  annualExemptAmount: number;
  cgtBasicRate: number;
  cgtHigherRate: number;
}

/** One automatic draw in a year, as taken. */
export interface FundingDrawYear {
  planId: string;
  kind: FundingPlanKind;
  name: string;
  /** Sold, withdrawn or paid out, gross. */
  gross: number;
  /** General accounts and ISAs: yield paid out instead of reinvested. */
  yieldTaken?: number;
  /** Cash accounts: taken from below the floor (§8). */
  belowFloor?: number;
}

/**
 * One line of the order as the year's draws took it (FAT-116): the step's plan, its limit, what it took and raised.
 * The net is the engine's own sum for the line, from each person's bands and rates with the rest of their year; the
 * tax on it is what it took less what it raised. Lines that took nothing (the plan was empty, or its limit used) are
 * kept, up to the line that closed the gap.
 */
export interface FundingStepTaken {
  planId: string;
  kind: FundingPlanKind;
  name: string;
  /** Its owners: one for a pension. */
  owners: string[];
  /** The line's limit; 'belowFloor' for cash used below what it keeps, when nothing else could pay (§8). */
  limit: FundingLimit | 'belowFloor';
  /** Sold, withdrawn or paid out, gross. */
  gross: number;
  /** General accounts and ISAs: yield paid out instead of reinvested. */
  yieldTaken?: number;
  /** What it raised towards the gap, after tax. */
  net: number;
  /** Pensions: the taxable part of what it paid out. */
  taxable?: number;
  /** General accounts and bonds: the gain in what it sold or withdrew. */
  gain?: number;
  /** Nothing taken: the plan had nothing left (rather than its limit being used). */
  empty?: boolean;
}

/**
 * Why a rule keeps a plan out of a year's shortfall funding (§7): a VCT, EIS or SEIS holding in its holding period, a
 * Lifetime ISA before the charge-free age, a fixed term before it ends, a bond kept for a planned surrender, or a pension
 * before its owner can draw it.
 */
export type FundingHeldBackRule = 'ventureCapital' | 'lisa' | 'fixedTerm' | 'bondSurrender' | 'pensionAge';
export interface FundingHeldBack { planId: string; rule: FundingHeldBackRule }

/** A year's shortfall funding (FAT-115, FAT-195). */
export interface HouseholdFundingYear {
  strategy: FundingStrategy;
  /** The automatic draws, in the order taken. */
  draws: FundingDrawYear[];
  /** The cash reserves' floors this year, by client. */
  reserveFloors: { personId: string; floor: number }[];
  /** Cash was used below its floors because nothing else could pay (§8). */
  floorsGivenUp: boolean;
  /** Spending left unpaid, discretionary first (§8; FAT-195). Their sum is `unfundedShortfall`. */
  unpaidDiscretionary: number;
  unpaidEssential: number;
  /** The plans a rule held back this year (§7). */
  heldBack?: FundingHeldBack[];
  /** The order's lines as taken, in order (FAT-116). */
  steps?: FundingStepTaken[];
}
