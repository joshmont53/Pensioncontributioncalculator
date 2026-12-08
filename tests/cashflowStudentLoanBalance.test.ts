import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, initialStudentLoanStates, project, resolveConfig, studentLoanBalanceSettings, studentLoansForYear,
  type CaseFacts, type ProjectIncome, type StudentLoanBalanceSettings, type StudentLoanFacts, type StudentLoanIncome, type StudentLoanSettings,
} from '@calc/core/cashflow';

// FAT-87: student loan interest, the final-year cap and write-off.
// Rates (SLC "How interest is calculated", DfE 10 Aug 2026): set 1 September 2025: Plan 1, 4, 5 3.2%, Plan 2 3.2% to 6.2%,
// Postgraduate 6.2%; set 1 September 2026: Plan 1, 4, 5 4.1%, Plan 2 4.1% to 6% (capped), Postgraduate 6% (capped).
// A tax year's rate is 5/12 of the September before and 7/12 of this September's (decided 8 Dec 2026): Plan 1 in
// 2026/27 = (5 × 3.2% + 7 × 4.1%) / 12 = 3.725%. Plan 2's sliding scale: + up to 3% between £29,385 and £52,885.
// Write-off (gov.uk): Plan 1 25 years, Plan 2 30, Plan 4 30, Plan 5 40, Postgraduate 30 after the first April due;
// Plan 1 before 1 Sep 2006 at 65; Plan 4 before 1 Aug 2007 at 65 or 30 years, whichever is sooner.

const S: StudentLoanSettings = {
  thresholds: { plan_1: 26_900, plan_2: 29_385, plan_4: 33_795, plan_5: 25_000, postgraduate: 21_000 },
  repaymentRate: 0.09, postgraduateRepaymentRate: 0.06, unearnedIncomeThreshold: 2_000,
};
const B: StudentLoanBalanceSettings = {
  previous: { plan_1: 0.032, plan_4: 0.032, plan_5: 0.032, postgraduate: 0.062, plan2Min: 0.032, plan2Max: 0.062 },
  current: { plan_1: 0.041, plan_4: 0.041, plan_5: 0.041, postgraduate: 0.06, plan2Min: 0.041, plan2Max: 0.06 },
  previousPublished: true, plan2Margin: 0.03, plan2Lower: 29_385, plan2Upper: 52_885,
  sources: { previous: { plan_1: 'published', plan_4: 'published', plan_5: 'published', postgraduate: 'published', plan2Min: 'published', plan2Max: 'published' }, current: { plan_1: 'published', plan_4: 'published', plan_5: 'published', postgraduate: 'published', plan2Min: 'published', plan2Max: 'published' } },
  writeOffYears: { plan_1: 25, plan_2: 30, plan_4: 30, plan_5: 40, postgraduate: 30 }, writeOffAge: 65,
};
let n = 0;
const loan = (plan: StudentLoanFacts['plan'], over: Partial<StudentLoanFacts> = {}): StudentLoanFacts => ({
  id: `l${++n}`, personId: 'ann', plan, balance: 10_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2020, firstLoanBeforeCutoff: false, ...over,
});
const paye = (pay: number): StudentLoanIncome => ({
  jobs: pay > 0 ? [{ incomeId: 'j', label: 'Job', pay }] : [], earned: pay, unearned: 0, reliefAtSourceGross: 0,
  hasTradingOrPropertyIncome: { trading: false, property: false }, higherRateReliefToClaim: false,
});
const run = (loans: StudentLoanFacts[], pay: number, over: { year?: number; dateOfBirth?: string | null; finalYear?: boolean; balance?: StudentLoanBalanceSettings } = {}) =>
  studentLoansForYear({
    loans, states: initialStudentLoanStates(loans), year: over.year ?? 2026, dateOfBirth: over.dateOfBirth ?? null, income: paye(pay),
    repayment: S, balance: over.balance ?? B, finalYear: over.finalYear ?? false,
  });
const PLAN1_2026 = (5 * 0.032 + 7 * 0.041) / 12; // 3.725%

describe('interest', () => {
  it('blends the two September rates: Plan 1, 4 and 5 3.725%, Postgraduate (5 × 6.2% + 7 × 6%) / 12', () => {
    const r = run([loan('plan_1'), loan('plan_4'), loan('plan_5'), loan('postgraduate')], 0);
    expect(r.balances.map((b) => b.interestRate.rate)).toEqual([PLAN1_2026, PLAN1_2026, PLAN1_2026, (5 * 0.062 + 7 * 0.06) / 12].map((x) => expect.closeTo(x, 12)));
    expect(r.balances[0].interest).toBeCloseTo(372.5, 9);
  });

  it.each([
    // income, rate set Sept 2025, rate set Sept 2026 (gov.uk examples for 2026/27: £35,000 4.82%, £40,000 5.46%, £45,000 capped at 6%)
    [29_385, 0.032, 0.041],
    [35_000, 0.032 + 0.03 * 5_615 / 23_500, 0.041 + 0.03 * 5_615 / 23_500],
    [40_000, 0.032 + 0.03 * 10_615 / 23_500, 0.041 + 0.03 * 10_615 / 23_500],
    [45_000, 0.032 + 0.03 * 15_615 / 23_500, 0.06],
    [60_000, 0.062, 0.06],
  ])('Plan 2 on £%d: by income, never over the highest rate', (pay, previous, current) => {
    const b = run([loan('plan_2', { balance: 30_000 })], pay).balances[0];
    expect(b.interestRate.previous).toBeCloseTo(previous, 12);
    expect(b.interestRate.current).toBeCloseTo(current, 12);
    expect(b.interest).toBeCloseTo(30_000 * (5 * previous + 7 * current) / 12, 9);
  });

  it('the gov.uk Plan 2 figures for 2026/27 (rate set September 2026)', () => {
    const current = (pay: number) => run([loan('plan_2')], pay).balances[0].interestRate.current;
    expect(Number((current(35_000) * 100).toFixed(2))).toBe(4.82);
    expect(Number((current(40_000) * 100).toFixed(2))).toBe(5.46);
    expect(current(45_000)).toBe(0.06);
  });

  it('Plan 2 before repayments are due: the highest rate, nothing repaid', () => {
    const b = run([loan('plan_2', { firstRepaymentTaxYear: 2028 })], 60_000).balances[0];
    expect(b.interestRate.plan2).toBe('studying');
    expect(b.interestRate.rate).toBeCloseTo((5 * 0.062 + 7 * 0.06) / 12, 12);
    expect(b.repaying).toBe(false);
    expect(b.repayment).toBe(0);
  });

  it('on the opening balance, then the repayment: £10,000 + £372.50 − £549 = £9,823.50', () => {
    const b = run([loan('plan_1')], 33_000).balances[0];
    expect(b.repayment).toBeCloseTo(549, 9);
    expect(b.closing).toBeCloseTo(9_823.5, 9);
    expect(b.event).toBeNull();
  });
});

describe('the final-year cap', () => {
  it('repays no more than the balance plus interest; the rest is refunded', () => {
    // Plan 2, £500 owed, on £40,000: £955.35 due, but only £500 + interest is owed
    const r = run([loan('plan_2', { balance: 500 })], 40_000);
    const b = r.balances[0];
    const owed = 500 * (1 + b.interestRate.rate);
    expect(b.beforeCap).toBeCloseTo(955.35, 9);
    expect(b.repayment).toBeCloseTo(owed, 9);
    expect(b.closing).toBe(0);
    expect(b.event).toBe('repaid');
    expect(r.repayments!.total).toBeCloseTo(owed, 9);
    expect(r.states.get(b.loanId)).toEqual({ balance: 0, ended: 'repaid' });
  });

  it('a repaid loan drops out the next year, so its band goes', () => {
    // Plan 1 £100 and Plan 2 on £40,000: Plan 1 takes 9% × (£29,385 − £26,900) = £223.65, capped at £103.725
    const p1 = loan('plan_1', { balance: 100 }); const p2 = loan('plan_2', { balance: 30_000 });
    const y1 = run([p1, p2], 40_000);
    expect(y1.repayments!.loans.map((l) => l.repayment)).toEqual([expect.closeTo(100 * (1 + PLAN1_2026), 9), expect.closeTo(955.35, 9)]);
    const y2 = studentLoansForYear({ loans: [p1, p2], states: y1.states, year: 2027, dateOfBirth: null, income: paye(40_000), repayment: S, balance: B, finalYear: false });
    expect(y2.balances.map((b) => b.loanId)).toEqual([p2.id]);
    expect(y2.repayments!.total).toBeCloseTo(955.35, 9);
  });
});

describe('write-off', () => {
  it('Plan 1: 25 years after the first April due, at the start of that tax year', () => {
    const l = loan('plan_1', { firstRepaymentTaxYear: 2002 });
    expect(run([l], 40_000).balances[0].event).toBeNull();
    const b = run([l], 40_000, { year: 2027 }).balances[0];
    expect(b).toMatchObject({ event: 'written_off', share: 0, interest: 0, repayment: 0, writtenOff: 10_000, closing: 0, writeOffReason: '25 years after repayments were first due in April 2002' });
  });

  it.each([['plan_2', 30], ['plan_4', 30], ['plan_5', 40], ['postgraduate', 30]] as const)('%s after %d years', (plan, years) => {
    const l = loan(plan, { firstRepaymentTaxYear: 2026 - years });
    expect(run([l], 0).balances[0].event).toBe('written_off');
    expect(run([{ ...l, firstRepaymentTaxYear: 2027 - years }], 0).balances[0].event).toBeNull();
  });

  it('older Plan 1: at 65, with interest and repayments to the birthday (183 of 365 days)', () => {
    // born 6 October 1961: 65 on 6 October 2026, 183 days into 2026/27
    const b = run([loan('plan_1', { firstRepaymentTaxYear: 2000, firstLoanBeforeCutoff: true })], 40_000, { dateOfBirth: '1961-10-06' }).balances[0];
    const share = 183 / 365;
    expect(b.share).toBeCloseTo(share, 12);
    expect(b.interest).toBeCloseTo(10_000 * PLAN1_2026 * share, 9);
    expect(b.repayment).toBeCloseTo(0.09 * 13_100 * share, 9);
    expect(b.writtenOff).toBeCloseTo(10_000 + 10_000 * PLAN1_2026 * share - 0.09 * 13_100 * share, 9);
    expect(b).toMatchObject({ event: 'written_off', closing: 0, writeOffReason: 'at 65 (first loan before 1 September 2006)' });
  });

  it('older Plan 1 isn’t written off by the 25 years', () => {
    expect(run([loan('plan_1', { firstRepaymentTaxYear: 1990, firstLoanBeforeCutoff: true })], 0, { dateOfBirth: '1980-01-01' }).balances[0].event).toBeNull();
  });

  it('older Plan 4: at 65 or after 30 years, whichever is sooner', () => {
    const older = (first: number) => run([loan('plan_4', { firstRepaymentTaxYear: first, firstLoanBeforeCutoff: true })], 0, { dateOfBirth: '1961-10-06' }).balances[0];
    expect(older(2000).writeOffReason).toBe('at 65 (first loan before 1 August 2007)');
    expect(older(1995)).toMatchObject({ share: 0, writeOffReason: '30 years after repayments were first due in April 1995' });
  });

  it('cancelled on death: what’s left at the end of the last year', () => {
    const b = run([loan('plan_1')], 33_000, { finalYear: true }).balances[0];
    expect(b).toMatchObject({ event: 'cancelled_on_death', closing: 0 });
    expect(b.writtenOff).toBeCloseTo(9_823.5, 9);
  });
});

describe('the settings', () => {
  const years = resolveConfig({ fromYear: 2026, toYear: 2028, overrides: [] }).years;
  it('2026/27 blends with the rates published for September 2025', () => {
    const s = studentLoanBalanceSettings(years[0], null);
    expect(s.previous).toEqual({ plan_1: 0.032, plan_4: 0.032, plan_5: 0.032, postgraduate: 0.062, plan2Min: 0.032, plan2Max: 0.062 });
    expect(s.current).toEqual({ plan_1: 0.041, plan_4: 0.041, plan_5: 0.041, postgraduate: 0.06, plan2Min: 0.041, plan2Max: 0.06 });
    expect(s).toMatchObject({ previousPublished: true, plan2Margin: 0.03, plan2Lower: 29_385, plan2Upper: 52_885, writeOffAge: 65 });
  });
  it('after the published years, RPI for the year before (+3% for the Postgraduate Loan and Plan 2’s highest rate); caps don’t continue', () => {
    const rpi = years[0].values['economic.rpi'] as number;
    const s = studentLoanBalanceSettings(years[1], years[0]);
    expect(s.current).toEqual({ plan_1: rpi, plan_4: rpi, plan_5: rpi, postgraduate: rpi + 0.03, plan2Min: rpi, plan2Max: rpi + 0.03 });
    expect(s.previous.plan_1).toBe(0.041);
    expect(years[1].sources['studentLoans.postgraduateInterestRate']).toMatchObject({ kind: 'tax', provenance: { status: 'projected', rule: 'RPI (year before) + 3%' } });
  });
});

describe('in the projection', () => {
  const CASE = '00000000-0000-4000-8000-0000000000d1';
  const ann = { id: 'ann', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1995-06-15', sex: 'female' as const, taxResidency: 'ruk' as const, isClient: true, dateOfDeath: null, archivedAt: null };
  const job = (amount: number): ProjectIncome => ({
    id: 'job', personId: 'ann', incomeType: 'employment', description: 'NHS', amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
    escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
  });
  const run2 = (incomes: ProjectIncome[], studentLoans: StudentLoanFacts[], over: Partial<CaseFacts> = {}, overrides: Parameters<typeof project>[2]['overrides'] = []) => {
    const p = project({
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'ann', ageAtDeath: 90 }], incomes, studentLoans, ...over,
    }, { id: 's', caseId: CASE }, { overrides });
    const v = checkInvariants(p);
    if (v.length) throw new Error(formatViolations(v));
    return p;
  };

  it('carries the balance from year to year: Plan 2 £30,000 on £40,000', () => {
    const l = loan('plan_2', { balance: 30_000 });
    const p = run2([job(40_000)], [l]);
    const [y1, y2] = [p.years[0].people[0].studentLoans![0], p.years[1].people[0].studentLoans![0]];
    const rate = (5 * (0.032 + 0.03 * 10_615 / 23_500) + 7 * (0.041 + 0.03 * 10_615 / 23_500)) / 12;
    expect(y1.closing).toBeCloseTo(30_000 * (1 + rate) - 955.35, 9);
    expect(y2.opening).toBe(y1.closing);
    // the September 2026 rate, on 2027/28's scale: its upper threshold is assumed to rise with RPI
    const upper2027 = resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years[1].values['studentLoans.plan2InterestUpperThreshold'] as number;
    expect(upper2027).toBeGreaterThan(52_885);
    expect(y2.interestRate.previous).toBeCloseTo(0.041 + 0.03 * 10_615 / (upper2027 - 29_385), 12);
    const line = p.years[0].lines.find((x) => x.id === `2026:note:ann:student-loan:${l.id}`)!;
    expect(line.label).toBe('Plan 2 balance');
    expect(line.explanation).toContain('Plan 2: £30,000.00 at the start of the year; interest');
    expect(line.explanation).toContain('5/12 at');
  });

  it('with no income: nothing repaid, interest still added', () => {
    const b = run2([], [loan('plan_2', { balance: 30_000 })]).years[0].people[0].studentLoans![0];
    expect(b.interest).toBeCloseTo(30_000 * PLAN1_2026, 9); // Plan 2 at the lowest rate = Plan 1's
    expect(b.repayment).toBe(0);
  });

  it('the final-year repayment is the capped one, in the tax', () => {
    const p = run2([job(40_000)], [loan('plan_2', { balance: 500 })]);
    const py = p.years[0].people[0];
    const owed = 500 * (1 + py.studentLoans![0].interestRate.rate);
    expect(py.taxDetail!.studentLoan!.total).toBeCloseTo(owed, 9);
    expect(p.years[0].lines.find((x) => x.id === '2026:tax:ann:student-loan')!.amount).toBeCloseTo(owed, 9);
    expect(p.years[1].people[0].studentLoans).toBeUndefined();
    expect(p.years[1].people[0].taxDetail!.studentLoan).toBeUndefined();
  });

  it('an override of the rate set in September 2026 reaches 2026/27 (7/12) and 2027/28 (5/12)', () => {
    const row = { id: 'o', scope: 'case' as const, caseId: CASE, scenarioId: null, key: 'studentLoans.plan1InterestRate', fromTaxYear: 2026, toTaxYear: 2026, value: 0.05, note: null, uprateBy: null };
    const p = run2([], [loan('plan_1')], {}, [row]);
    expect(p.years[0].people[0].studentLoans![0].interestRate.rate).toBeCloseTo((5 * 0.032 + 7 * 0.05) / 12, 12);
    expect(p.years[1].people[0].studentLoans![0].interestRate.previous).toBe(0.05);
  });
});
