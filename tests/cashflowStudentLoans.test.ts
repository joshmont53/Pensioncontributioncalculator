import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, project, studentLoanRepayments,
  type CaseFacts, type GiftAidFacts, type ProjectIncome, type StudentLoanFacts, type StudentLoanIncome, type StudentLoanSettings,
} from '@calc/core/cashflow';

// FAT-86: student loan repayments. 2026/27 thresholds: Plan 1 £26,900, Plan 2 £29,385, Plan 4 £33,795,
// Plan 5 £25,000, Postgraduate £21,000; 9% (6% Postgraduate); unearned income counts only if over £2,000
// (Education (Student Loans) (Repayment) Regulations 2009 reg 29; gov.uk "Repaying your student loan").

const S: StudentLoanSettings = {
  thresholds: { plan_1: 26_900, plan_2: 29_385, plan_4: 33_795, plan_5: 25_000, postgraduate: 21_000 },
  repaymentRate: 0.09, postgraduateRepaymentRate: 0.06, unearnedIncomeThreshold: 2_000,
};
let n = 0;
const loan = (plan: StudentLoanFacts['plan'], over: Partial<StudentLoanFacts> = {}): StudentLoanFacts => ({
  id: `l${++n}`, personId: 'ann', plan, balance: 40_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2020, firstLoanBeforeCutoff: false, ...over,
});
const payeOnly = (...pays: number[]): StudentLoanIncome => ({
  jobs: pays.map((pay, k) => ({ incomeId: `j${k}`, label: `Job ${k + 1}`, pay })), earned: pays.reduce((t, p) => t + p, 0), unearned: 0, reliefAtSourceGross: 0,
  hasTradingOrPropertyIncome: { trading: false, property: false }, higherRateReliefToClaim: false,
});
const total = (loans: StudentLoanFacts[], income: StudentLoanIncome, year = 2026) => studentLoanRepayments(loans, year, income, S)?.total ?? 0;
const cents = (v: number) => Math.round(v * 100) / 100;

describe('each plan, one job (PAYE)', () => {
  it.each([
    // plan, salary, 9% (6% Postgraduate) of the excess
    ['plan_1', 33_000, 0.09 * 6_100],   // £549, the gov.uk example a year (£45.81 a month)
    ['plan_2', 40_000, 0.09 * 10_615],  // £955.35
    ['plan_4', 36_000, 0.09 * 2_205],   // £198.45, the gov.uk example (£16.56 a month)
    ['plan_5', 30_000, 0.09 * 5_000],   // £450
    ['postgraduate', 30_000, 0.06 * 9_000], // £540
  ] as const)('%s on £%d', (plan, salary, expected) => {
    expect(cents(total([loan(plan)], payeOnly(salary)))).toBe(cents(expected));
  });

  it('nothing under the threshold', () => {
    expect(total([loan('plan_2')], payeOnly(29_385))).toBe(0);
  });
});

describe('more than one plan', () => {
  it('Plan 1 and Plan 2 on £38,400: 9% over the lower threshold, split at the higher one (gov.uk)', () => {
    const p1 = loan('plan_1'); const p2 = loan('plan_2');
    const y = studentLoanRepayments([p2, p1], 2026, payeOnly(38_400), S)!;
    // £38,400 − £26,900 = £11,500 × 9% = £1,035; Plan 1 takes 9% × (£29,385 − £26,900) = £223.65, Plan 2 the rest, £811.35
    expect(cents(y.total)).toBe(1_035);
    expect(cents(y.loans.find((l) => l.loanId === p1.id)!.repayment)).toBe(223.65);
    expect(cents(y.loans.find((l) => l.loanId === p2.id)!.repayment)).toBe(811.35);
  });

  it('Plan 2 and a Postgraduate Loan on £30,000: both at once (gov.uk)', () => {
    const p2 = loan('plan_2'); const pg = loan('postgraduate');
    const y = studentLoanRepayments([p2, pg], 2026, payeOnly(30_000), S)!;
    // Postgraduate 6% × (£30,000 − £21,000) = £540; Plan 2 9% × (£30,000 − £29,385) = £55.35
    expect(cents(y.loans.find((l) => l.loanId === pg.id)!.repayment)).toBe(540);
    expect(cents(y.loans.find((l) => l.loanId === p2.id)!.repayment)).toBe(55.35);
    expect(cents(y.total)).toBe(595.35);
  });

  it('Plan 1 and a Postgraduate Loan on £50,000', () => {
    // Plan 1 9% × £23,100 = £2,079; Postgraduate 6% × £29,000 = £1,740
    expect(cents(total([loan('plan_1'), loan('postgraduate')], payeOnly(50_000)))).toBe(3_819);
  });
});

describe('PAYE: each job on its own', () => {
  it('two jobs of £25,000 on Plan 2: neither is over the threshold, so nothing (gov.uk)', () => {
    expect(total([loan('plan_2')], payeOnly(25_000, 25_000))).toBe(0);
  });
  it('£35,000 and £10,000 on Plan 2: only the first, 9% × £5,615 = £505.35', () => {
    expect(cents(total([loan('plan_2')], payeOnly(35_000, 10_000)))).toBe(505.35);
  });
});

describe('unearned income and the self-assessment basis', () => {
  const withUnearned = (salary: number, unearned: number): StudentLoanIncome => ({ ...payeOnly(salary), unearned });

  it('£2,100 of unearned income: a return, and all of it counts (CSLM16035)', () => {
    // £28,000 + £2,100 = £30,100 − £29,385 = £715 × 9% = £64.35
    const y = studentLoanRepayments([loan('plan_2')], 2026, withUnearned(28_000, 2_100), S)!;
    expect(y.basis).toBe('self_assessment');
    expect(y.unearnedCounted).toBe(true);
    expect(cents(y.total)).toBe(64.35);
  });

  it('£2,000 of unearned income: not over, so left out: PAYE on £28,000, nothing', () => {
    const y = studentLoanRepayments([loan('plan_2')], 2026, withUnearned(28_000, 2_000), S)!;
    expect(y.basis).toBe('paye');
    expect(y.total).toBe(0);
  });

  it('a return for property income, with unearned income under £2,000 left out', () => {
    // £31,000 of earnings; £1,500 of property income isn't over £2,000: 9% × (£31,000 − £29,385) = £145.35
    const y = studentLoanRepayments([loan('plan_2')], 2026, { ...withUnearned(31_000, 1_500), hasTradingOrPropertyIncome: { trading: false, property: true } }, S)!;
    expect(y.basis).toBe('self_assessment');
    expect(y.reasons).toEqual(['property income']);
    expect(y.unearnedCounted).toBe(false);
    expect(cents(y.total)).toBe(145.35);
  });

  it('self-assessment adds the jobs together: £25,000 + £25,000 with a return is 9% × £20,615 = £1,855.35', () => {
    const y = studentLoanRepayments([loan('plan_2')], 2026, { ...payeOnly(25_000, 25_000), hasTradingOrPropertyIncome: { trading: true, property: false } }, S)!;
    expect(cents(y.total)).toBe(1_855.35);
  });

  it('relief at source contributions come off total income (reg 29(4)(j))', () => {
    // self-employed £40,000, £5,000 gross relief at source: 9% × (£35,000 − £29,385) = £505.35
    const y = studentLoanRepayments([loan('plan_2')], 2026, {
      jobs: [], earned: 40_000, unearned: 0, reliefAtSourceGross: 5_000, hasTradingOrPropertyIncome: { trading: true, property: false }, higherRateReliefToClaim: false,
    }, S)!;
    expect(cents(y.total)).toBe(505.35);
    expect(y.reliefAtSourceDeducted).toBe(5_000);
  });

  it('pensions count only with a return: £35,000 of pension and nothing else is no PAYE repayment', () => {
    const pension: StudentLoanIncome = { jobs: [], earned: 35_000, unearned: 0, reliefAtSourceGross: 0, hasTradingOrPropertyIncome: { trading: false, property: false }, higherRateReliefToClaim: false };
    expect(studentLoanRepayments([loan('plan_2')], 2026, pension, S)!.total).toBe(0);
    expect(cents(studentLoanRepayments([loan('plan_2')], 2026, { ...pension, higherRateReliefToClaim: true }, S)!.total)).toBe(505.35);
  });
});

describe('when repayments start', () => {
  it('not before the first repayment year', () => {
    expect(studentLoanRepayments([loan('plan_5', { firstRepaymentTaxYear: 2028 })], 2027, payeOnly(40_000), S)).toBeNull();
    expect(studentLoanRepayments([loan('plan_5', { firstRepaymentTaxYear: 2028 })], 2028, payeOnly(40_000), S)!.total).toBeCloseTo(1_350, 9);
  });
  it('a loan with nothing owed isn’t repaid', () => {
    expect(studentLoanRepayments([loan('plan_2', { balance: 0 })], 2026, payeOnly(40_000), S)).toBeNull();
  });
});

describe('in the projection', () => {
  const CASE = '00000000-0000-4000-8000-0000000000d1';
  const ann = { id: 'ann', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1995-06-15', sex: 'female' as const, taxResidency: 'ruk' as const, isClient: true, dateOfDeath: null, archivedAt: null };
  const income = (id: string, incomeType: ProjectIncome['incomeType'], amount: number, over: Partial<ProjectIncome> = {}): ProjectIncome => ({
    id, personId: 'ann', incomeType, description: id === 'job' ? 'NHS' : null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
    escalationType: 'none', escalationRate: null, employment: incomeType === 'employment' ? { bonusAmount: 0 } : null,
    selfEmployment: incomeType === 'self_employment' ? { usesTradingAllowance: false } : null, ...over,
  });
  const pot = { id: 'pot', personId: 'ann', provider: 'Acme', fundValue: 0, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
  const contribution = (over: Partial<GiftAidFacts>): GiftAidFacts => ({
    id: 'c', personId: 'ann', assetId: 'pot', employmentIncomeId: 'job', method: 'net_pay', employeeBasis: 'percent', employeeValue: 0.05, employeeAmountIsNet: false,
    employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, ...over,
  });
  const year = (incomes: ProjectIncome[], studentLoans: StudentLoanFacts[], over: Partial<CaseFacts> = {}) => {
    const p = project({
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'ann', ageAtDeath: 90 }],
      incomes, dcPensions: [pot], studentLoans, ...over,
    }, { id: 's', caseId: CASE }, { overrides: [] });
    const v = checkInvariants(p);
    if (v.length) throw new Error(formatViolations(v));
    const y = p.years[0];
    return { y, py: y.people[0], line: y.lines.find((l) => l.id === '2026:tax:ann:student-loan') };
  };

  it('Plan 2 on £40,000: £955.35, in the tax and off net income, with a line saying how', () => {
    const { py, line } = year([income('job', 'employment', 40_000)], [loan('plan_2')]);
    // income tax £27,430 × 20% = £5,486; Class 1 £27,430 × 8% = £2,194.40; student loan £955.35
    expect(cents(py.taxDetail!.studentLoan!.total)).toBe(955.35);
    expect(cents(py.tax)).toBe(cents(5_486 + 2_194.4 + 955.35));
    expect(cents(py.netIncome)).toBe(cents(40_000 - 5_486 - 2_194.4 - 955.35));
    expect(line!.amount).toBeCloseTo(955.35, 9);
    expect(line!.explanation).toContain('Through PAYE, each job on its own (NHS £40,000.00); 9% over £29,385.00 (Plan 2)');
  });

  it('salary sacrifice lowers the pay repaid on; net pay doesn’t (PAYE is on NI earnings)', () => {
    // 5% sacrificed: £38,000 → 9% × £8,615 = £775.35; 5% net pay: still £40,000 → £955.35
    expect(cents(year([income('job', 'employment', 40_000)], [loan('plan_2')], { contributions: [contribution({ method: 'salary_sacrifice' })] }).py.taxDetail!.studentLoan!.total)).toBe(775.35);
    expect(cents(year([income('job', 'employment', 40_000)], [loan('plan_2')], { contributions: [contribution({ method: 'net_pay' })] }).py.taxDetail!.studentLoan!.total)).toBe(955.35);
  });

  it('self-employment: a return, on profits less relief at source contributions', () => {
    // profit £40,000; £4,000 net = £5,000 gross relief at source: 9% × (£35,000 − £29,385) = £505.35
    const { py, line } = year([income('se', 'self_employment', 40_000)], [loan('plan_2')], {
      contributions: [contribution({ employmentIncomeId: null, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 4_000, employeeAmountIsNet: true })],
    });
    expect(py.taxDetail!.studentLoan!.basis).toBe('self_assessment');
    expect(cents(py.taxDetail!.studentLoan!.total)).toBe(505.35);
    expect(line!.explanation).toContain('a return is needed for self-employment or partnership profits');
  });

  it('dividends over £2,000 bring them in: £28,000 salary and £2,500 of dividends is 9% × £1,115 = £100.35', () => {
    expect(cents(year([income('job', 'employment', 28_000), income('div', 'company_dividend', 2_500)], [loan('plan_2')]).py.taxDetail!.studentLoan!.total)).toBe(100.35);
    expect(year([income('job', 'employment', 28_000), income('div', 'company_dividend', 1_900)], [loan('plan_2')]).py.taxDetail!.studentLoan!.total).toBe(0);
  });

  it('a loan of someone who isn’t projected is left out with a warning', () => {
    const p = project({
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'ann', ageAtDeath: 90 }],
      incomes: [income('job', 'employment', 40_000)], studentLoans: [loan('plan_2', { personId: 'bob' })],
    }, { id: 's', caseId: CASE }, { overrides: [] });
    expect(p.warnings.some((w) => w.includes('A student loan belongs to someone who isn’t a client'))).toBe(true);
    expect(p.years[0].people[0].taxDetail!.studentLoan).toBeUndefined();
  });
});
