import { describe, expect, it } from 'vitest';
import {
  firstMonthlyPayment, levelPayment, liabilityRepayments, liabilityYear, rateInMonth, startLiability,
  type LiabilityFacts, type LiabilityYearDetail, type LiabilityYearInput,
} from '@calc/core/cashflow';

// FAT-101: the schedule must match a standard lender amortisation calculator to within £1 a year. The calculator here
// is the closed form: after k level payments P at monthly rate r, the balance is B(1+r)^k − P((1+r)^k − 1)/r.

const BASE = 2026;
const BASE_RATE = 0.0375;

const mortgage = (over: Partial<LiabilityFacts> = {}): LiabilityFacts => ({
  id: 'm', category: 'mortgage', name: 'Mortgage', balance: 100_000, interestRate: 0.05, repaymentType: 'repayment', interestOnlyPart: null,
  termEnd: '2051-03-01', fixedUntil: null, reversion: null, reversionMargin: null, reversionRate: null, monthlyPayment: null,
  overpayYearly: null, ercRate: null, clearedMonthly: false, ...over,
});
const loan = (over: Partial<LiabilityFacts> = {}): LiabilityFacts => mortgage({ category: 'personal_loan', repaymentType: null, termEnd: null, ...over });

/** Every year until it's cleared (or `years`), with the same input. */
function run(f: LiabilityFacts, years = 40, input: (year: number) => Partial<LiabilityYearInput> = () => ({})): LiabilityYearDetail[] {
  const state = startLiability(f);
  const out: LiabilityYearDetail[] = [];
  for (let y = BASE; y < BASE + years; y++) {
    out.push(liabilityYear(f, state, { year: y, baseRate: BASE_RATE, ...input(y) }));
    if (state.closed) break;
  }
  return out;
}

/** The calculator: balance after k payments. */
const balanceAfter = (b: number, r: number, p: number, k: number) => b * (1 + r) ** k - (p * ((1 + r) ** k - 1)) / r;

describe('level payments', () => {
  it('£100,000 at 5% over 25 years is £584.59 a month', () => {
    expect(levelPayment(100_000, 0.05 / 12, 300)).toBeCloseTo(584.59, 2);
  });
  it('at 0% the balance over the months', () => {
    expect(levelPayment(12_000, 0, 24)).toBe(500);
  });
});

describe('a repayment mortgage', () => {
  it('matches the calculator to within £1 a year, and clears at the term end', () => {
    const years = run(mortgage());
    const r = 0.05 / 12;
    const p = levelPayment(100_000, r, 300);
    expect(years).toHaveLength(25);
    years.forEach((y, i) => {
      const open = balanceAfter(100_000, r, p, 12 * i);
      const close = i === 24 ? 0 : balanceAfter(100_000, r, p, 12 * (i + 1));
      expect(Math.abs(y.opening - open)).toBeLessThan(1);
      expect(Math.abs(y.closing - close)).toBeLessThan(1);
      expect(Math.abs(y.interest - (12 * p - (open - close)))).toBeLessThan(1);
      expect(y.closing).toBeCloseTo(y.opening + y.interest - liabilityRepayments(y), 6);
    });
    expect(years[24].cleared).toBe('term');
    expect(years[24].finalPayment).toBeLessThan(1);
  });

  it('fixed, then the base rate plus the margin: the payment is worked out again on what’s left', () => {
    // 3.9% fixed to June 2028 (26 months from April 2026), then 3.75% + 1.5%; ends March 2036 (120 months)
    const f = mortgage({ balance: 115_000, interestRate: 0.039, termEnd: '2036-03-01', fixedUntil: '2028-06-01', reversion: 'base', reversionMargin: 0.015 });
    const years = run(f);
    const r1 = 0.039 / 12;
    const p1 = levelPayment(115_000, r1, 120);
    expect(firstMonthlyPayment(f, BASE, BASE_RATE)).toBeCloseTo(p1, 6);
    const atFixEnd = balanceAfter(115_000, r1, p1, 26);
    const r2 = (0.0375 + 0.015) / 12;
    const p2 = levelPayment(atFixEnd, r2, 94);
    expect(years[2].rates).toEqual([0.039, 0.0525]);
    // 2028/29: 2 months fixed, 10 at the new rate
    const open = balanceAfter(115_000, r1, p1, 24);
    const close = balanceAfter(atFixEnd, r2, p2, 10);
    expect(Math.abs(years[2].closing - close)).toBeLessThan(1);
    expect(Math.abs(years[2].regular - (2 * p1 + 10 * p2))).toBeLessThan(1);
    expect(Math.abs(years[2].interest - (2 * p1 + 10 * p2 - (open - close)))).toBeLessThan(1);
    expect(years.at(-1)!.closing).toBe(0);
    expect(years).toHaveLength(10);
  });

  it('a set rate after the fixed period', () => {
    const f = mortgage({ fixedUntil: '2027-04-01', reversion: 'set', reversionRate: 0.07 });
    expect(rateInMonth(f, { remortgageRate: null }, 2027 * 12 + 2, BASE_RATE)).toBe(0.05);
    expect(rateInMonth(f, { remortgageRate: null }, 2027 * 12 + 3, BASE_RATE)).toBe(0.07);
  });

  it('an entered payment is used until the rate first changes', () => {
    const f = mortgage({ monthlyPayment: 700, fixedUntil: '2027-04-01', reversion: 'set', reversionRate: 0.06 });
    const [first, second] = run(f, 2);
    expect(first.regular).toBeCloseTo(8_400, 6);
    expect(second.payment).toBeCloseTo(levelPayment(first.closing, 0.06 / 12, 288), 6);
  });

  it('overpaying each year clears it sooner', () => {
    const plain = run(mortgage());
    const over = run(mortgage({ overpayYearly: 3_600 }));
    expect(over[0].overpaid).toBeCloseTo(3_600, 6);
    expect(over.length).toBeLessThan(plain.length);
    expect(over.at(-1)!.cleared).toBe('payments');
  });

  it('an offset account cuts the interest; the payment is the same, so more comes off', () => {
    const [plain] = run(mortgage(), 1);
    const [offset] = run(mortgage(), 1, () => ({ offset: 20_000 }));
    expect(offset.regular).toBeCloseTo(plain.regular, 6);
    expect(offset.interest).toBeLessThan(plain.interest);
    expect(offset.closing).toBeLessThan(plain.closing);
  });
});

describe('interest only, and part and part', () => {
  it('interest only pays the interest each year and the balance at the term end', () => {
    const years = run(mortgage({ repaymentType: 'interest_only', termEnd: '2031-03-01' }));
    expect(years).toHaveLength(5);
    for (const y of years) expect(y.interest).toBeCloseTo(5_000, 6);
    expect(years[0].closing).toBeCloseTo(100_000, 6);
    expect(years[4].finalPayment).toBeCloseTo(100_000, 6);
    expect(years[4].cleared).toBe('term');
  });

  it('part and part: the interest-only part stays until the term end', () => {
    const years = run(mortgage({ repaymentType: 'part_and_part', interestOnlyPart: 40_000, termEnd: '2036-03-01' }));
    const r = 0.05 / 12;
    const p = levelPayment(60_000, r, 120);
    expect(years[0].payment).toBeCloseTo(40_000 * r + p, 6);
    expect(Math.abs(years[0].closing - (40_000 + balanceAfter(60_000, r, p, 12)))).toBeLessThan(1);
    expect(years.at(-1)!.finalPayment).toBeCloseTo(40_000, 0);
  });
});

describe('scenario changes and sales', () => {
  const fixed = mortgage({ fixedUntil: '2029-04-01', reversion: 'base', reversionMargin: 0.01, ercRate: 0.03 });

  it('paying off inside the fixed period carries the early repayment charge', () => {
    const years = run(fixed, 40, (y) => (y === 2028 ? { lumpSum: { kind: 'pay_off', reason: 'change' } } : {}));
    const y = years.at(-1)!;
    expect(years).toHaveLength(3);
    expect(y.lumpSum).toBeCloseTo(y.opening, 6);
    expect(y.earlyRepaymentCharge).toBeCloseTo(y.opening * 0.03, 6);
    expect(y.cleared).toBe('change');
  });

  it('after the fixed period there’s no charge', () => {
    const years = run(fixed, 40, (y) => (y === 2030 ? { lumpSum: { kind: 'pay_off', reason: 'sale' } } : {}));
    expect(years.at(-1)!.earlyRepaymentCharge).toBe(0);
    expect(years.at(-1)!.cleared).toBe('sale');
  });

  it('an overpayment comes off the balance; the payment stays, so it ends sooner', () => {
    const plain = run(mortgage());
    const years = run(mortgage(), 40, (y) => (y === 2027 ? { lumpSum: { kind: 'overpay', amount: 20_000 } } : {}));
    expect(years[1].lumpSum).toBe(20_000);
    expect(years[1].closing).toBeLessThan(plain[1].closing - 19_000);
    expect(years[1].payment).toBeCloseTo(plain[1].payment, 6);
    expect(years.length).toBeLessThan(plain.length);
  });

  it('a remortgage changes the rate from then on, with the charge inside the fix', () => {
    const years = run(fixed, 40, (y) => (y === 2027 ? { remortgageRate: 0.03 } : {}));
    expect(years[1].rates).toEqual([0.03]);
    expect(years[1].earlyRepaymentCharge).toBeCloseTo(years[1].opening * 0.03, 6);
    expect(years[1].payment).toBeCloseTo(levelPayment(years[1].opening, 0.03 / 12, 288), 6);
    expect(years[5].rates).toEqual([0.03]);
  });
});

describe('loans and credit', () => {
  it('a loan pays its monthly payment until it’s cleared', () => {
    const years = run(loan({ balance: 10_000, interestRate: 0.069, monthlyPayment: 300 }));
    const r = 0.069 / 12;
    expect(Math.abs(years[0].closing - balanceAfter(10_000, r, 300, 12))).toBeLessThan(1);
    expect(years.at(-1)!.cleared).toBe('payments');
    const total = years.reduce((t, y) => t + liabilityRepayments(y), 0);
    expect(total).toBeCloseTo(10_000 + years.reduce((t, y) => t + y.interest, 0), 6);
  });

  it('car finance: whatever is left at the end is the final payment', () => {
    const years = run(loan({ category: 'car_finance', balance: 20_000, interestRate: 0.079, monthlyPayment: 250, termEnd: '2029-03-01' }));
    expect(years).toHaveLength(3);
    const r = 0.079 / 12;
    expect(Math.abs(years[2].finalPayment - balanceAfter(20_000, r, 250, 36))).toBeLessThan(1);
    expect(years[2].cleared).toBe('term');
  });

  it('a 0% family loan: the payments, no interest', () => {
    const [y] = run(loan({ category: 'other', balance: 6_000, interestRate: 0, monthlyPayment: 100 }), 1);
    expect(y.interest).toBe(0);
    expect(y.closing).toBe(4_800);
  });

  it('a credit card: cleared every month isn’t projected; otherwise its payment is what’s paid', () => {
    expect(startLiability(loan({ category: 'credit_card', clearedMonthly: true, monthlyPayment: null })).closed).toBe(true);
    expect(firstMonthlyPayment(loan({ category: 'credit_card', clearedMonthly: true, monthlyPayment: null }), BASE, BASE_RATE)).toBeNull();
    const [y] = run(loan({ category: 'credit_card', balance: 2_400, interestRate: 0.239, monthlyPayment: 100 }), 1);
    expect(y.regular).toBe(1_200);
  });

  it('a payment below the interest: the debt grows, and says so', () => {
    const [y] = run(loan({ balance: 10_000, interestRate: 0.24, monthlyPayment: 100 }), 1);
    expect(y.growing).toBe(true);
    expect(y.closing).toBeGreaterThan(10_000);
  });

  it('a term that ended before the projection is repaid in the first month', () => {
    const [y] = run(mortgage({ termEnd: '2025-03-01' }), 1);
    expect(y.finalPayment).toBe(100_000);
    expect(y.cleared).toBe('term');
  });
});
