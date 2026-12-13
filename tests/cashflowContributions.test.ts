import { describe, expect, it } from 'vitest';
import { contributionAmounts, pensionContributionsYear, type ContributionFacts, type EmploymentPay, type PensionContributionSettings } from '@calc/core/cashflow';

// FAT-82: pension contribution methods. Figures worked by hand: basic rate 20%,
// basic amount £3,600, salary sacrifice NI cap £2,000 from 2029/30.

const rates = () => 0.03; // every escalation rate 3%
const S: PensionContributionSettings = { basicRate: 0.2, reliefBasicAmount: 3_600, salarySacrificeNiCap: null };
const S2029 = { ...S, salarySacrificeNiCap: 2_000 };
let n = 0;
const contribution = (over: Partial<ContributionFacts> & Pick<ContributionFacts, 'method'>): ContributionFacts => ({
  id: `c${++n}`, personId: 'ann', assetId: 'pot', employmentIncomeId: 'job', employeeBasis: null, employeeValue: null, employeeAmountIsNet: false,
  employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, ...over,
});
const pay = (salary: number, bonus = 0): Map<string, EmploymentPay> => new Map([['job', { salary, bonus }]]);
const year = (cs: ContributionFacts[], p: Map<string, EmploymentPay>, s = S, y = 2026, trading = 0) => pensionContributionsYear(cs, y, 2026, rates, p, trading, s);

describe('salary sacrifice', () => {
  it('5% of £60,000 salary (not the £5,000 bonus) given up: pay £62,000 for tax and NI, £3,000 into the pot from the employer', () => {
    const r = year([contribution({ method: 'salary_sacrifice', employeeBasis: 'percent', employeeValue: 0.05 })], pay(60_000, 5_000));
    expect(r.payForTax.get('job')).toBeCloseTo(62_000, 9);
    expect(r.payForNi.get('job')).toBeCloseTo(62_000, 9);
    expect(r.contributions[0]).toMatchObject({ employee: 0, sacrificed: 3_000, employer: 3_000, total: 3_000, clientPays: 0 });
    expect(r.clientPays).toBe(0);
    expect(r.fromOthers).toBeCloseTo(3_000, 9);
  });

  it('from 2029/30, £5,000 sacrificed: NI on the £3,000 over the £2,000 cap; income tax still on the lower pay', () => {
    const r = year([contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 5_000 })], pay(60_000), S2029, 2029);
    expect(r.payForTax.get('job')).toBeCloseTo(55_000, 9);
    expect(r.payForNi.get('job')).toBeCloseTo(58_000, 9);
  });

  it('the cap is per job: two sacrifices through one job share it', () => {
    const r = year([
      contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 1_500 }),
      contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 1_500 }),
    ], pay(40_000), S2029, 2029);
    expect(r.payForNi.get('job')).toBeCloseTo(37_000 + 1_000, 9);
  });

  it('never more than the pay, with a warning', () => {
    const r = year([contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 12_000 })], pay(10_000));
    expect(r.contributions[0].sacrificed).toBe(10_000);
    expect(r.payForTax.get('job')).toBe(0);
    expect(r.warnings[0]).toContain('more than the pay left');
  });

  it('an employer contribution on top goes into the pot too', () => {
    const r = year([contribution({ method: 'salary_sacrifice', employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.03 })], pay(50_000));
    expect(r.contributions[0]).toMatchObject({ sacrificed: 2_500, employer: 4_000, total: 4_000 });
  });
});

describe('net pay', () => {
  it('£300 a month off pay before income tax; NI on the full pay; the client pays it', () => {
    const r = year([contribution({ method: 'net_pay', employeeBasis: 'amount', employeeValue: 300, frequency: 'monthly' })], pay(40_000));
    expect(r.netPayRelief).toBeCloseTo(3_600, 9);
    expect(r.payForTax.get('job')).toBe(40_000);
    expect(r.payForNi.get('job')).toBe(40_000);
    expect(r.contributions[0]).toMatchObject({ employee: 3_600, clientPays: 3_600, unrelieved: 0 });
  });

  it('over relevant UK earnings: the excess gets no relief', () => {
    const r = year([contribution({ method: 'net_pay', employeeBasis: 'amount', employeeValue: 12_000 })], pay(10_000));
    expect(r.netPayRelief).toBe(10_000);
    expect(r.contributions[0]).toMatchObject({ relieved: 10_000, unrelieved: 2_000, clientPays: 12_000 });
    expect(r.warnings[0]).toContain('£2,000.00 gets no tax relief');
  });
});

describe('relief at source', () => {
  it('£800 a month net: £9,600 paid, £2,400 basic rate added, £12,000 into the pot', () => {
    const r = year([contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 800, frequency: 'monthly', employeeAmountIsNet: true })], pay(60_000));
    expect(r.contributions[0].clientPays).toBeCloseTo(9_600, 9);
    expect(r.contributions[0].topUp).toBeCloseTo(2_400, 9);
    expect(r.contributions[0].employee).toBeCloseTo(12_000, 9);
    expect(r.reliefAtSourceGross).toBeCloseTo(12_000, 9);
    expect(r.payForTax.get('job')).toBe(60_000); // pay unchanged
  });

  it('£10,000 gross: the client pays £8,000', () => {
    const r = year([contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 10_000 })], pay(60_000));
    expect(r.contributions[0]).toMatchObject({ employee: 10_000 });
    expect(r.contributions[0].clientPays).toBeCloseTo(8_000, 9);
  });

  it('a % of salary is gross: 5% of £40,000 = £2,000 in, £1,600 paid', () => {
    const r = year([contribution({ method: 'relief_at_source', employeeBasis: 'percent', employeeValue: 0.05 })], pay(40_000));
    expect(r.contributions[0].employee).toBeCloseTo(2_000, 9);
    expect(r.contributions[0].clientPays).toBeCloseTo(1_600, 9);
  });

  it('no earnings: relief up to the £3,600 basic amount (£2,880 net)', () => {
    const r = year([contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 2_880, employeeAmountIsNet: true })], new Map());
    expect(r.reliefLimit).toBe(3_600);
    expect(r.contributions[0].employee).toBeCloseTo(3_600, 9);
    expect(r.warnings).toEqual([]);
  });

  it('£5,000 net with £2,000 of earnings: relief only on £3,600 gross; £2,120 goes in with no top-up (FA 2004 s190)', () => {
    // intended gross 6,250; relieved 3,600 → top-up 720; the client pays 5,000; pot 5,720
    const r = year([contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 5_000, employeeAmountIsNet: true })], pay(2_000));
    const c = r.contributions[0];
    expect(c.relieved).toBeCloseTo(3_600, 9);
    expect(c.topUp).toBeCloseTo(720, 9);
    expect(c.clientPays).toBeCloseTo(5_000, 9);
    expect(c.employee).toBeCloseTo(5_720, 9);
    expect(c.unrelieved).toBeCloseTo(2_120, 9);
    expect(r.warnings[0]).toContain('no basic rate top-up');
  });

  it('net pay takes the limit first; relief at source gets what’s left of relevant UK earnings', () => {
    // earnings 20,000; net pay 15,000; RAS room 5,000 of 8,000 gross
    const r = year([
      contribution({ method: 'net_pay', employeeBasis: 'amount', employeeValue: 15_000 }),
      contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 8_000 }),
    ], pay(20_000));
    expect(r.netPayRelief).toBe(15_000);
    expect(r.reliefAtSourceGross).toBeCloseTo(5_000, 9);
    expect(r.contributions[1].topUp).toBeCloseTo(1_000, 9);
  });

  it('self-employed profits are relevant UK earnings', () => {
    const r = year([contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 20_000 })], new Map(), S, 2026, 30_000);
    expect(r.relevantEarnings).toBe(30_000);
    expect(r.reliefAtSourceGross).toBe(20_000);
  });

  it('salary sacrifice lowers relevant UK earnings', () => {
    const r = year([
      contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 6_000 }),
      contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 10_000 }),
    ], pay(10_000));
    expect(r.relevantEarnings).toBe(4_000);
    expect(r.reliefAtSourceGross).toBe(4_000);
  });
});

describe('employer only, and the link to the employment', () => {
  it('the employer’s £3,000 goes into the pot; nothing from the client, pay unchanged', () => {
    const r = year([contribution({ method: 'employer_only', employerBasis: 'amount', employerValue: 3_000 })], pay(30_000));
    expect(r.contributions[0]).toMatchObject({ employee: 0, employer: 3_000, clientPays: 0 });
    expect(r.payForTax.get('job')).toBe(30_000);
    expect(r.fromOthers).toBe(3_000);
  });

  it('stops when the employment stops: nothing in a year the job pays nothing', () => {
    const c = contribution({ method: 'net_pay', employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.05 });
    expect(contributionAmounts(c, 2030, 2026, rates, { salary: 0, bonus: 0 })).toBeNull();
    expect(contributionAmounts(c, 2030, 2026, rates, null)).toBeNull();
    expect(year([c], new Map(), S, 2030).contributions).toEqual([]);
  });

  it('a personal contribution with no employment keeps going', () => {
    const c = contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 1_000 });
    expect(contributionAmounts(c, 2040, 2026, rates, null)).toEqual({ employee: 1_000, employer: 0 });
  });

  it('its own years and escalation: £1,000 rising 3% from 2027/28 to 2028/29 only', () => {
    const c = contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 1_000, startTaxYear: 2027, endTaxYear: 2028, escalationType: 'fixed', escalationRate: 0.03 });
    expect(contributionAmounts(c, 2026, 2026, rates, null)).toBeNull();
    expect(contributionAmounts(c, 2028, 2026, rates, null)!.employee).toBeCloseTo(1_000 * 1.03 * 1.03, 9);
    expect(contributionAmounts(c, 2029, 2026, rates, null)).toBeNull();
  });

  it('a % follows the salary, not its own escalation', () => {
    const c = contribution({ method: 'net_pay', employeeBasis: 'percent', employeeValue: 0.1 });
    expect(contributionAmounts(c, 2028, 2026, rates, { salary: 45_000, bonus: 9_000 })!.employee).toBeCloseTo(4_500, 9);
  });
});

// ---------------------------------------------------------------------------
// In the projection: 2026/27 rates, allowance £12,570, basic rate band £37,700,
// Class 1 8% from £12,570 to £50,270 then 2%. Pots grow at 0% to keep the sums plain.
// ---------------------------------------------------------------------------
import { checkInvariants, dcPensionAssetId, formatViolations, project, type CaseFacts, type ProjectIncome, type Projection } from '@calc/core/cashflow';

const CASE = '00000000-0000-4000-8000-0000000000c2';
const ann = { id: 'ann', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1980-06-15', sex: 'female' as const, taxResidency: 'ruk' as const, isClient: true, dateOfDeath: null, archivedAt: null };
const job = (amount: number, over: Partial<ProjectIncome> = {}): ProjectIncome => ({
  id: 'job', personId: 'ann', incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null, ...over,
});
const pot = { id: 'pot', personId: 'ann', provider: 'Acme', fundValue: 50_000, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
const facts = (incomes: ProjectIncome[], contributions: ContributionFacts[]): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'ann', ageAtDeath: 90 }],
  incomes, dcPensions: [pot], contributions,
});
const run = (f: CaseFacts): Projection => {
  const p = project(f, { id: 's', caseId: CASE }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const at = (p: Projection, y: number) => {
  const yr = p.years.find((x) => x.year === y)!;
  return { yr, py: yr.people[0], pot: yr.assets.find((a) => a.assetId === dcPensionAssetId('pot'))!, reserve: yr.assets.find((a) => a.assetId.startsWith('cash-reserve:'))! };
};

describe('in the projection', () => {
  it('salary sacrifice across the NI upper earnings limit: £55,000, 10% given up, pay £49,500', () => {
    const { py, pot: a, yr } = at(run(facts([job(55_000)], [contribution({ method: 'salary_sacrifice', employeeBasis: 'percent', employeeValue: 0.1, employerBasis: 'percent', employerValue: 0.03 })])), 2026);
    // tax (49,500 − 12,570) × 20% = 7,386; NI 36,930 × 8% = 2,954.40 (none at 2%: under the £50,270 limit)
    expect(py.grossIncome).toBeCloseTo(49_500, 8);
    expect(py.taxDetail!.incomeTax.tax).toBeCloseTo(7_386, 8);
    expect(py.taxDetail!.nationalInsurance.total).toBeCloseTo(2_954.4, 8);
    expect(a.contributions).toBeCloseTo(5_500 + 1_650, 8);
    expect(a.closing).toBeCloseTo(50_000 + 7_150, 8);
    expect(yr.household.externalContributions).toBeCloseTo(7_150, 8);
    expect(yr.lines.find((l) => l.id === '2026:income:job')!.explanation).toContain('less £5,500.00 given up by salary sacrifice');
  });

  it('net pay: £60,000, 5% (£3,000) off pay for income tax; NI on £60,000; the £3,000 comes from take-home pay', () => {
    const { py, pot: a, reserve } = at(run(facts([job(60_000)], [contribution({ method: 'net_pay', employeeBasis: 'percent', employeeValue: 0.05 })])), 2026);
    // tax: 44,430 taxable: 7,540 + 6,730 × 40% = 10,232; NI 3,016 + 9,730 × 2% = 3,210.60
    expect(py.grossIncome).toBe(60_000);
    expect(py.taxDetail!.incomeTax.tax).toBeCloseTo(10_232, 8);
    expect(py.taxDetail!.nationalInsurance.total).toBeCloseTo(3_210.6, 8);
    expect(a.contributions).toBeCloseTo(3_000, 8);
    expect(reserve.contributions).toBeCloseTo(60_000 - 10_232 - 3_210.6 - 3_000, 8);
  });

  it('relief at source: £400 a month net: £4,800 paid, £6,000 in; NI unchanged, the basic rate band £6,000 wider (FAT-83)', () => {
    const { py, pot: a, reserve, yr } = at(run(facts([job(60_000)], [contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 400, frequency: 'monthly', employeeAmountIsNet: true })])), 2026);
    // 47,430 taxable, band 43,700: 8,740 + 3,730 × 40% = 10,232 (11,432 without: £1,200 of higher rate relief)
    expect(py.tax).toBeCloseTo(10_232 + 3_210.6, 8);
    expect(a.contributions).toBeCloseTo(6_000, 8);
    expect(reserve.contributions).toBeCloseTo(60_000 - 13_442.6 - 4_800, 8);
    expect(yr.household.externalContributions).toBeCloseTo(1_200, 8);
    expect(yr.lines.find((l) => l.id === '2026:note:ann:relief-at-source')!.amount).toBeCloseTo(6_000, 8);
  });

  it('from 2029/30, NI on salary sacrifice over £2,000: £60,000, £5,000 given up', () => {
    const { py, yr } = at(run(facts([job(60_000)], [contribution({ method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 5_000 })])), 2029);
    // tax on 55,000: 7,540 + 4,730 × 40% = 9,432; NI on 55,000 + the 3,000 over the cap = 58,000: 3,016 + 7,730 × 2% = 3,170.60
    expect(py.taxDetail!.incomeTax.tax).toBeCloseTo(9_432, 8);
    expect(py.taxDetail!.nationalInsurance.total).toBeCloseTo(3_170.6, 8);
    expect(yr.lines.find((l) => l.id === '2029:note:ann:salary-sacrifice-ni')!.amount).toBeCloseTo(3_000, 8);
  });

  it('stops when the employment stops: the job ends in 2027/28, so nothing goes in from 2028/29; a personal contribution goes on', () => {
    const p = run(facts([job(40_000, { endTaxYear: 2027 })], [
      contribution({ method: 'net_pay', employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.05 }),
      contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 1_000 }),
    ]));
    expect(at(p, 2027).pot.contributions).toBeCloseTo(2_000 + 2_000 + 1_000, 8);
    expect(at(p, 2028).pot.contributions).toBeCloseTo(1_000, 8);
  });

  it('a contribution into a pot that isn’t projected is left out with a warning', () => {
    const p = run(facts([job(40_000)], [contribution({ method: 'net_pay', assetId: 'gone', employeeBasis: 'percent', employeeValue: 0.05 })]));
    expect(p.warnings.some((w) => w.includes('goes into a pension that isn’t projected'))).toBe(true);
    expect(at(p, 2026).pot.contributions).toBe(0);
  });

  it('over the relief limit: a warning once, and a note in the year', () => {
    // a gift pays for it: a contribution nothing can pay for is cut back (FAT-105)
    const gift = job(10_000, { id: 'gift', incomeType: 'gift_received', employment: null });
    const p = run(facts([job(2_000), gift], [contribution({ method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 5_000, employeeAmountIsNet: true })]));
    expect(p.warnings.filter((w) => w.includes('more than the tax relief allows')).length).toBe(1);
    expect(at(p, 2026).pot.contributions).toBeCloseTo(5_720, 8);
    expect(at(p, 2026).yr.lines.some((l) => l.id === '2026:note:ann:contribution-limit:0')).toBe(true);
  });
});
