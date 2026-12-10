import { FIRST_TAX_YEAR, type TaxKey, type TaxValue } from './cashflow/taxTables/data.js';
import { DEFAULT_PROJECTION_ASSUMPTIONS, publishedTaxValue, resolveTaxYear, resolveTaxYears } from './cashflow/taxTables/resolve.js';

export type LoanPlan = 2 | 5;

export interface StudentLoanInputs {
  loanPlan: LoanPlan;
  startYear: number;
  graduationYear: number;
  annualSalary: number;
  salaryGrowthRate: number; // decimal, e.g. 0.03
  inflationRate: number; // decimal RPI assumption, e.g. 0.04
  savingsGrowthRate: number; // decimal
  debtAmount: number;
  lumpSumAmount: number; // one-off, applied at month 1. 0 = not used.
  extraMonthlyReal: number; // ongoing, year-1 £, inflation-indexed each year. 0 = not used.
  useAdvancedSalary?: boolean;
  salaryOverrides?: Record<number, number>; // keyed by relative year (2..N); year 1 is always annualSalary
}

export interface MonthlyPoint {
  month: number;
  year: number;
  investDebt: number;
  overpayDebt: number;
  investWealthNominal: number;
  overpayWealthNominal: number;
  investWealthReal: number;
  overpayWealthReal: number;
}

export interface YearlySnapshot {
  year: number;
  month: number;
  annualSalary: number;
  /** The rate set that September (September to March); April to August uses the one set the September before. */
  loanInterestRatePct: number;
  baseMonthlyRepayment: number;
  extraMonthly: number;
  investDebtRemaining: number;
  overpayDebtRemaining: number;
  investWealthNominal: number;
  overpayWealthNominal: number;
  investWealthReal: number;
  overpayWealthReal: number;
}

export interface ScenarioSummary {
  clearedMonth: number | null;
  clearedYear: number | null;
  writtenOff: boolean;
  finalDebtRemaining: number;
  totalInterestCharged: number;
  finalWealthNominal: number;
  finalWealthReal: number;
}

export interface Crossover {
  month: number;
  year: number;
  leader: 'invest' | 'overpay';
}

export interface StudentLoanResult {
  isValid: boolean;
  validationMessage: string | null;
  totalMonths: number;
  writeOffYear: number;
  salaryByYear: number[]; // index 0 = relative year 1, etc.
  monthly: MonthlyPoint[];
  yearly: YearlySnapshot[];
  invest: ScenarioSummary;
  overpay: ScenarioSummary;
  interestSaved: number; // invest.totalInterestCharged - overpay.totalInterestCharged
  // False whenever either scenario is written off: interest that accrues on a written-off
  // balance is forgiven, never actually paid, so "interest saved" would compare a real cash
  // cost against phantom interest that was never collected — misleading rather than useful.
  interestSavedMeaningful: boolean;
  crossover: Crossover | null;
  finalLeader: 'invest' | 'overpay' | 'tie';
}

// FAT-165: every figure comes from the cash flow tax tables (packages/core/src/cashflow/taxTables/data.ts),
// year by year: the repayment thresholds and rate, the interest rates set each 1 September (with any
// government cap), Plan 2's sliding scale and the write-off terms. Years after the published figures
// are projected with this calculator's own RPI input, by each figure's own rule (Plan 2's threshold is
// held to 2029/30, then rises with RPI; a September's rate is the RPI assumed for the year before, plus
// any margin). Year 1 is the start year's tax year (2026 = 2026/27).
//
// Interest, as in the cash flow engine (FAT-87): April to August at the rate set the September
// before, September to March at the one set that September. Plan 2's rate is the lowest rate at or
// below the repayment threshold, adding up to the margin on a sliding scale to the upper threshold,
// never above the highest rate.

const MONTHS_BEFORE_SEPTEMBER = 5; // not-config: calendar (April to August)

interface PlanKeys {
  threshold: TaxKey;
  writeOffYears: TaxKey;
}
const PLAN_KEYS: Record<LoanPlan, PlanKeys> = {
  2: { threshold: 'studentLoans.plan2Threshold', writeOffYears: 'studentLoans.plan2WriteOffYears' },
  5: { threshold: 'studentLoans.plan5Threshold', writeOffYears: 'studentLoans.plan5WriteOffYears' },
};

/** The rates set one 1 September. */
interface SeptemberRates {
  plan5: number;
  plan2Min: number;
  plan2Max: number;
}

/** One tax year's figures. */
interface LoanYearSettings {
  threshold: number;
  repaymentRate: number;
  /** Set the September before the tax year (April to August). */
  previous: SeptemberRates;
  /** Set in September of the tax year (September to March). */
  current: SeptemberRates;
  plan2Lower: number;
  plan2Upper: number;
  plan2Margin: number;
}

function num(v: TaxValue, key: TaxKey, year: number): number {
  if (typeof v !== 'number') throw new Error(`No ${key} for ${year}`);
  return v;
}

function septemberRates(read: (key: TaxKey) => number): SeptemberRates {
  return {
    plan5: read('studentLoans.plan5InterestRate'),
    plan2Min: read('studentLoans.plan2InterestRateMin'),
    plan2Max: read('studentLoans.plan2InterestRateMax'),
  };
}

/** Each year's figures, year 1 = the start year, with later years projected at the calculator's RPI. */
function loanSettingsByYear(loanPlan: LoanPlan, startYear: number, totalYears: number, inflationRate: number): LoanYearSettings[] {
  const lastYear = startYear + totalYears - 1;
  const tables = resolveTaxYears(lastYear, { ...DEFAULT_PROJECTION_ASSUMPTIONS, rpi: inflationRate });
  const byYear = new Map(tables.map((t) => [t.year, t]));
  const result: LoanYearSettings[] = [];
  for (let year = startYear; year <= lastYear; year++) {
    const t = byYear.get(year)!;
    const read = (key: TaxKey) => num(t.values[key], key, year);
    const prev = byYear.get(year - 1);
    result.push({
      threshold: read(PLAN_KEYS[loanPlan].threshold),
      repaymentRate: read('studentLoans.repaymentRate'),
      previous: septemberRates((key) => (prev ? num(prev.values[key], key, year - 1) : num(publishedTaxValue(key, year - 1), key, year - 1))),
      current: septemberRates(read),
      plan2Lower: read('studentLoans.plan2Threshold'),
      plan2Upper: read('studentLoans.plan2InterestUpperThreshold'),
      plan2Margin: read('studentLoans.plan2InterestMargin'),
    });
  }
  return result;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The rate set one September for this loan and year's salary. */
function septemberRate(loanPlan: LoanPlan, r: SeptemberRates, s: LoanYearSettings, yearSalary: number): number {
  if (loanPlan === 5) return r.plan5;
  const along = s.plan2Upper > s.plan2Lower
    ? Math.min(1, Math.max(0, (yearSalary - s.plan2Lower) / (s.plan2Upper - s.plan2Lower)))
    : yearSalary > s.plan2Lower ? 1 : 0;
  return Math.min(r.plan2Max, r.plan2Min + s.plan2Margin * along);
}

function buildSalaryByYear(
  annualSalary: number,
  salaryGrowthRate: number,
  totalYears: number,
  useAdvancedSalary: boolean,
  salaryOverrides: Record<number, number>,
): number[] {
  const result: number[] = [];
  if (!useAdvancedSalary) {
    for (let year = 1; year <= totalYears; year++) {
      result.push(round2(annualSalary * Math.pow(1 + salaryGrowthRate, year - 1)));
    }
    return result;
  }
  // Advanced mode: any year without its own override compounds off the previous
  // (possibly overridden) year's salary, rather than off the original year-1 salary.
  let prev = annualSalary;
  for (let year = 1; year <= totalYears; year++) {
    const value = year === 1 ? annualSalary : (salaryOverrides[year] ?? prev * (1 + salaryGrowthRate));
    result.push(round2(value));
    prev = value;
  }
  return result;
}

function emptyScenario(): ScenarioSummary {
  return {
    clearedMonth: null,
    clearedYear: null,
    writtenOff: false,
    finalDebtRemaining: 0,
    totalInterestCharged: 0,
    finalWealthNominal: 0,
    finalWealthReal: 0,
  };
}

export function calculateStudentLoanRepayment(inputs: StudentLoanInputs): StudentLoanResult {
  const {
    loanPlan, startYear, graduationYear, annualSalary, salaryGrowthRate,
    inflationRate, savingsGrowthRate, debtAmount, lumpSumAmount, extraMonthlyReal,
    useAdvancedSalary = false, salaryOverrides = {},
  } = inputs;

  const invalid = (validationMessage: string, writeOffYear: number): StudentLoanResult => ({
      isValid: false,
      validationMessage,
      totalMonths: 0,
      writeOffYear,
      salaryByYear: [],
      monthly: [],
      yearly: [],
      invest: emptyScenario(),
      overpay: emptyScenario(),
      interestSaved: 0,
      interestSavedMeaningful: false,
      crossover: null,
      finalLeader: 'tie',
  });

  if (startYear < FIRST_TAX_YEAR) {
    return invalid(`The figures start in ${FIRST_TAX_YEAR}/${String((FIRST_TAX_YEAR + 1) % 100).padStart(2, '0')}: choose a start year of ${FIRST_TAX_YEAR} or later.`, 0);
  }
  const termKey = PLAN_KEYS[loanPlan].writeOffYears;
  const term = num(resolveTaxYear(startYear).values[termKey], termKey, startYear);
  const writeOffYear = graduationYear + 1 + term;
  const totalYears = writeOffYear - startYear;
  const totalMonths = totalYears * 12;

  if (totalMonths <= 0) {
    return invalid(`The loan's write-off year (${writeOffYear}) is not after the start year (${startYear}) — check the graduation year and start year.`, writeOffYear);
  }

  const settings = loanSettingsByYear(loanPlan, startYear, totalYears, inflationRate);

  const salaryByYear = buildSalaryByYear(annualSalary, salaryGrowthRate, totalYears, useAdvancedSalary, salaryOverrides);

  let investDebt = debtAmount;
  const lumpAppliedToOverpay = Math.min(lumpSumAmount, debtAmount);
  const lumpExcess = Math.max(0, lumpSumAmount - debtAmount);
  let overpayDebt = round2(debtAmount - lumpAppliedToOverpay);

  let investBalance = round2(lumpSumAmount); // lump sum invested from month 1 if the "invest" choice is taken
  let overpayBalance = round2(lumpExcess); // any lump sum beyond the debt is invested immediately either way

  let investClearedMonth: number | null = null;
  // 0 = lump sum alone cleared the debt before month 1 even starts.
  let overpayClearedMonth: number | null = overpayDebt <= 0 ? 0 : null;

  let investInterestTotal = 0;
  let overpayInterestTotal = 0;

  const monthly: MonthlyPoint[] = [];
  const yearly: YearlySnapshot[] = [];

  const signHistory: Array<{ month: number; year: number; sign: number }> = [];

  for (let month = 1; month <= totalMonths; month++) {
    const year = Math.floor((month - 1) / 12) + 1;
    const yearSalary = salaryByYear[year - 1];

    const s = settings[year - 1];
    const septemberSetRate = septemberRate(loanPlan, s.current, s, yearSalary);
    const monthOfYear = month - (year - 1) * 12;
    const rate = monthOfYear <= MONTHS_BEFORE_SEPTEMBER ? septemberRate(loanPlan, s.previous, s, yearSalary) : septemberSetRate;

    const baseRepayment = round2(Math.max(0, ((yearSalary - s.threshold) * s.repaymentRate) / 12));
    const extraMonthly = round2(extraMonthlyReal * Math.pow(1 + inflationRate, year - 1));

    // ── Invest track: debt paid down on the normal schedule only ──────────
    let investFreed = 0;
    if (investDebt > 0) {
      const interest = round2(investDebt * (rate / 12));
      investInterestTotal += interest;
      const next = round2(Math.max(0, investDebt + interest - baseRepayment));
      if (next <= 0 && investClearedMonth === null) {
        investFreed = round2(Math.max(0, baseRepayment - (investDebt + interest)));
        investClearedMonth = month;
      }
      investDebt = next;
    } else {
      investFreed = baseRepayment;
    }
    investBalance = round2(investBalance + extraMonthly + investFreed);
    investBalance = round2(investBalance + investBalance * (savingsGrowthRate / 12));

    // ── Overpay track: lump sum already applied to opening balance; extra
    // monthly is added to every repayment, clearing debt earlier ──────────
    let overpayFreed = 0;
    if (overpayDebt > 0) {
      const interest = round2(overpayDebt * (rate / 12));
      overpayInterestTotal += interest;
      const totalRepayment = round2(baseRepayment + extraMonthly);
      const next = round2(Math.max(0, overpayDebt + interest - totalRepayment));
      if (next <= 0 && overpayClearedMonth === null) {
        overpayFreed = round2(Math.max(0, totalRepayment - (overpayDebt + interest)));
        overpayClearedMonth = month;
      }
      overpayDebt = next;
    } else {
      overpayFreed = round2(baseRepayment + extraMonthly);
    }
    overpayBalance = round2(overpayBalance + overpayFreed);
    overpayBalance = round2(overpayBalance + overpayBalance * (savingsGrowthRate / 12));

    // Single, consistent real-terms deflator applied everywhere (chart + table) — the two
    // source prototypes used different formulas for "real" figures in the chart vs. the
    // table, which would show different numbers for the same month if cross-checked.
    const deflator = Math.pow(1 + inflationRate, month / 12);
    const investWealthReal = investBalance / deflator;
    const overpayWealthReal = overpayBalance / deflator;

    monthly.push({
      month, year,
      investDebt, overpayDebt,
      investWealthNominal: investBalance,
      overpayWealthNominal: overpayBalance,
      investWealthReal, overpayWealthReal,
    });

    const diff = overpayBalance - investBalance;
    const sign = diff > 0.005 ? 1 : diff < -0.005 ? -1 : 0;
    if (sign !== 0) signHistory.push({ month, year, sign });

    if (month % 12 === 0) {
      yearly.push({
        year, month,
        annualSalary: yearSalary,
        loanInterestRatePct: septemberSetRate * 100,
        baseMonthlyRepayment: baseRepayment,
        extraMonthly,
        investDebtRemaining: investDebt,
        overpayDebtRemaining: overpayDebt,
        investWealthNominal: investBalance,
        overpayWealthNominal: overpayBalance,
        investWealthReal, overpayWealthReal,
      });
    }
  }

  const finalDeflator = Math.pow(1 + inflationRate, totalMonths / 12);
  const clearedMonthToYear = (m: number | null) => (m === null ? null : m === 0 ? 0 : Math.floor((m - 1) / 12) + 1);

  const invest: ScenarioSummary = {
    clearedMonth: investClearedMonth,
    clearedYear: clearedMonthToYear(investClearedMonth),
    writtenOff: investClearedMonth === null,
    finalDebtRemaining: investDebt,
    totalInterestCharged: round2(investInterestTotal),
    finalWealthNominal: investBalance,
    finalWealthReal: investBalance / finalDeflator,
  };

  const overpay: ScenarioSummary = {
    clearedMonth: overpayClearedMonth,
    clearedYear: clearedMonthToYear(overpayClearedMonth),
    writtenOff: overpayClearedMonth === null,
    finalDebtRemaining: overpayDebt,
    totalInterestCharged: round2(overpayInterestTotal),
    finalWealthNominal: overpayBalance,
    finalWealthReal: overpayBalance / finalDeflator,
  };

  // Crossover = the last month the leader changed. Everything after it stays with the same
  // leader through to the end of the term, which is what makes "X wins from year N onward" a
  // true statement rather than just the most recent of several flips.
  let crossover: Crossover | null = null;
  for (let i = 1; i < signHistory.length; i++) {
    if (signHistory[i].sign !== signHistory[i - 1].sign) {
      crossover = { month: signHistory[i].month, year: signHistory[i].year, leader: signHistory[i].sign > 0 ? 'overpay' : 'invest' };
    }
  }

  const finalDiff = overpay.finalWealthNominal - invest.finalWealthNominal;
  const finalLeader: StudentLoanResult['finalLeader'] = finalDiff > 0.5 ? 'overpay' : finalDiff < -0.5 ? 'invest' : 'tie';

  return {
    isValid: true,
    validationMessage: null,
    totalMonths,
    writeOffYear,
    salaryByYear,
    monthly,
    yearly,
    invest,
    overpay,
    interestSaved: round2(invest.totalInterestCharged - overpay.totalInterestCharged),
    interestSavedMeaningful: !invest.writtenOff && !overpay.writtenOff,
    crossover,
    finalLeader,
  };
}
