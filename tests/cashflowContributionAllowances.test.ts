import { describe, expect, it } from 'vitest';
import {
  allocatePayments, bondAssetId, cashAccountAssetId, dcPensionAssetId, cashReserveId, checkInvariants, formatViolations, investmentAssetId, project,
  AccountPaymentParamsSchema, BondTopUpParamsSchema, UnusedAnnualAllowanceSetSchema, resolveYearConfig,
  type BondFacts, type CaseFacts, type CashAccountFacts, type ContributionFacts, type InvestmentFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { allowanceRings, ringState } from '../src/app/cashflow/yearSummary';
import { makeOutgoing } from './cashflow/fakeRepository';
import { formatPounds } from '../src/app/format';

// FAT-103: the pension annual allowance in the projection, payments into ISAs, general and cash accounts, and bond
// top-ups. Plan: docs/superpowers/plans/2026-12-12-contributions-allowances.md.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, dateOfBirth = '1976-06-15'): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob');
const job = (amount: number, personId = 'p1'): ProjectIncome => ({
  id: `job-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const pot = { id: 'pot', personId: 'p1', provider: 'Acme', fundValue: 50_000, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
const employer = (amount: number, over: Partial<ContributionFacts> = {}): ContributionFacts => ({
  id: 'emp', personId: 'p1', assetId: 'pot', employmentIncomeId: 'job-p1', method: 'employer_only', employeeBasis: null, employeeValue: null, employeeAmountIsNet: false,
  employerBasis: 'amount', employerValue: amount, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, ...over,
});
const run = (over: Partial<CaseFacts>, events: ScenarioChoice[] = [], people: ProjectPerson[] = [ann]): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
    profiles: people.map((p) => ({ personId: p.id, ageAtDeath: 90 })), incomes: [], ...over,
  };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const asset = (p: Projection, y: number, id: string) => yr(p, y).assets.find((a) => a.assetId === id)!;
const line = (p: Projection, y: number, id: string) => yr(p, y).lines.find((l) => l.id === id);

describe('the pension annual allowance in the projection', () => {
  it('charges the excess as the top slice: £70,000 in on £100,000 of pay, £10,000 over at 40%', () => {
    const p = run({ incomes: [job(100_000)], dcPensions: [pot], contributions: [employer(70_000)] });
    const py = yr(p, 2026).people[0];
    expect(py.annualAllowance).toMatchObject({ input: 70_000, allowance: 60_000, excess: 10_000, adjustedIncome: 170_000 });
    expect(py.annualAllowance!.charge).toBeCloseTo(4_000, 6);
    expect(line(p, 2026, '2026:tax:p1:annual-allowance-charge')?.amount).toBeCloseTo(4_000, 6);
    const without = run({ incomes: [job(100_000)], dcPensions: [pot], contributions: [employer(60_000)] });
    expect(py.tax - yr(without, 2026).people[0].tax).toBeCloseTo(4_000, 6);
    expect(p.warnings.some((w) => w.includes('over the annual allowance in 2026/27'))).toBe(true);
  });

  it('carries forward unused allowance from the profile, oldest first, then from year to year', () => {
    const p = run({
      incomes: [job(100_000)], dcPensions: [pot], contributions: [employer(70_000)],
      profiles: [{ personId: 'p1', ageAtDeath: 90, unusedAa1: 6_000, unusedAa3: 5_000 }],
    });
    const a = yr(p, 2026).people[0].annualAllowance!;
    expect(a.carryForwardUsed).toEqual([{ year: 2023, unused: 5_000 }, { year: 2025, unused: 5_000 }]);
    expect(a.excess).toBe(0);
    expect(line(p, 2026, '2026:tax:p1:annual-allowance-charge')).toBeUndefined();
    // 2027/28: £1,000 left from 2025/26 covers part of the £10,000 over
    expect(yr(p, 2027).people[0].annualAllowance).toMatchObject({ carryForwardAvailable: 1_000, excess: 9_000 });
  });

  it('tapers the allowance on high income', () => {
    const p = run({ incomes: [job(300_000)], dcPensions: [pot], contributions: [employer(20_000)] });
    expect(yr(p, 2026).people[0].annualAllowance).toMatchObject({ allowance: 30_000, taperReduction: 30_000, excess: 0, unused: 10_000 });
    expect(line(p, 2026, '2026:note:p1:annual-allowance')?.explanation).toContain('Tapered by £30,000.00');
  });

  it('the MPAA: input over £10,000 is excess, and carry forward doesn’t cover it', () => {
    const p = run({
      incomes: [job(50_000)], dcPensions: [pot], contributions: [employer(15_000)],
      profiles: [{ personId: 'p1', ageAtDeath: 90, mpaaTriggeredOn: '2020-01-01', unusedAa1: 40_000 }],
    });
    const a = yr(p, 2026).people[0].annualAllowance!;
    expect(a).toMatchObject({ mpaaExceeded: true, excess: 5_000, limit: 10_000, limitedBy: 'mpaa', unused: 50_000 });
    // £50,000 of taxable income less the £12,570 allowance: £37,430, so £270 at 20% and £4,730 at 40%
    expect(a.charge).toBeCloseTo(270 * 0.2 + 4_730 * 0.4, 6);
  });

  it('no pension, no check', () => {
    expect(yr(run({ incomes: [job(100_000)] }), 2026).people[0].annualAllowance).toBeUndefined();
  });
});

const isa = (over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
  id: 'i', name: 'Ann’s ISA', wrapper: 'isa', value: 10_000, valueAsAt: '2026-06-01', growthRate: 0.05, annualCharge: null,
  baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }], ...over,
});
const payment = (targetAssetId: string, amount: number, over: Record<string, unknown> = {}, id = 'pay'): ScenarioChoice => ({
  id, eventType: 'account_payment', statePensionId: null, dbPensionId: null, targetAssetId, personId: null, triggerKind: 'tax_year', triggerValue: 2026, sortOrder: 0,
  params: { amount, frequency: 'annual', endTaxYear: null, increase: 'none', increaseRate: null, paidFrom: 'cash', ...over },
});

describe('payments into accounts', () => {
  it('pays into an ISA at the end of the year, within the allowance; the rest stays in cash', () => {
    const p = run({ incomes: [job(60_000)], investments: [isa()] }, [payment('i', 25_000)]);
    const a = asset(p, 2026, investmentAssetId('i'));
    expect(a).toMatchObject({ opening: 10_000, growth: 500, contributions: 20_000, closing: 30_500 });
    const py = yr(p, 2026).people[0];
    expect(py.isaPayments).toBe(20_000);
    expect(py.accountPayments![0]).toMatchObject({ requested: 25_000, paid: 20_000, limitedBy: 'isa_allowance' });
    expect(line(p, 2026, '2026:note:p1:payments-not-paid-in')?.amount).toBe(5_000);
    expect(line(p, 2026, '2026:note:p1:isa-allowance')?.explanation).toContain('£20,000.00 of the £20,000.00 ISA allowance used');
    const none = run({ incomes: [job(60_000)], investments: [isa()] });
    expect(asset(p, 2026, cashReserveId('p1')).closing).toBeCloseTo(asset(none, 2026, cashReserveId('p1')).closing - 20_000, 6);
  });

  it('only from surplus income pays what’s left, up to the amount', () => {
    const p = run({ incomes: [job(20_000)], investments: [isa()], outgoings: [] }, [payment('i', 50_000, { paidFrom: 'surplus' })]);
    const py = yr(p, 2026).people[0];
    const paid = py.accountPayments![0].paid;
    expect(paid).toBeCloseTo(py.netIncome, 6);
    expect(asset(p, 2026, cashReserveId('p1')).contributions).toBeCloseTo(0, 6);
    // no income: nothing paid in, and no shortfall drawn for it
    const q = run({ investments: [isa()] }, [payment('i', 5_000, { paidFrom: 'surplus' })]);
    expect(yr(q, 2026).people[0].accountPayments![0].paid).toBe(0);
  });

  it('a joint general account is paid by its owners in their shares, and its base cost rises', () => {
    const gia: InvestmentFacts = isa({ id: 'g', name: 'Joint GIA', wrapper: 'gia', baseCost: 8_000, growthRate: 0, owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] });
    const p = run({ incomes: [job(40_000), job(40_000, 'p2')], investments: [gia] }, [payment('g', 10_000)], [ann, bob]);
    const a = asset(p, 2026, investmentAssetId('g'));
    expect(a.contributions).toBe(10_000);
    expect(a.investment!.closingCost).toBe(18_000);
    expect(yr(p, 2026).people.map((x) => x.accountPayments?.[0].paid)).toEqual([5_000, 5_000]);
    expect(yr(p, 2026).people[0].isaPayments).toBeUndefined();
  });

  it('a cash account gets no interest on the payment this year', () => {
    const acct: CashAccountFacts = { id: 'c', name: 'Savings', accountType: 'easy_access', balance: 1_000, valueAsAt: '2026-06-01', interestRate: 0.04, isCashIsa: false, owners: [{ personId: 'p1', share: 1 }] };
    const p = run({ incomes: [job(40_000)], cashAccounts: [acct] }, [payment('c', 2_400, { frequency: 'monthly', amount: 200 })]);
    expect(asset(p, 2026, cashAccountAssetId('c'))).toMatchObject({ growth: 40, contributions: 2_400, closing: 3_440 });
  });

  it('Lifetime ISA payments come off the allowance first', () => {
    const lisa = isa({ id: 'l', name: 'LISA', wrapper: 'lisa' });
    const lisaPay: ContributionFacts = { ...employer(0), id: 'lp', assetId: 'l', employmentIncomeId: null, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: 4_000, employerBasis: null, employerValue: null };
    const young = person('p1', 'Ann', '1996-04-06');
    const p = run({ incomes: [job(60_000)], investments: [isa(), lisa], contributions: [lisaPay] }, [payment('i', 20_000)], [young]);
    expect(yr(p, 2026).people[0].isaPayments).toBe(16_000);
  });

  it('allocates in order, the ISA allowance shared', () => {
    const r = allocatePayments([
      { paymentId: 'a', targetId: 'x', targetLabel: 'X', kind: 'isa', paidFrom: 'cash', requested: 15_000 },
      { paymentId: 'b', targetId: 'y', targetLabel: 'Y', kind: 'cash_isa', paidFrom: 'cash', requested: 10_000 },
      { paymentId: 'c', targetId: 'z', targetLabel: 'Z', kind: 'gia', paidFrom: 'surplus', requested: 10_000 },
    ], 12_000, 20_000, 20_000);
    expect(r.payments.map((x) => x.paid)).toEqual([15_000, 5_000, 0]);
    expect(r.isa).toBe(20_000);
    expect(r.warnings).toHaveLength(1);
  });
});

describe('bond top-ups', () => {
  const bond: BondFacts = {
    id: 'b', name: 'Bond', wrapper: 'onshore_bond', value: 100_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
    premiums: [{ date: '2020-07-01', amount: 100_000, segments: 100 }], withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: null,
    owners: [{ personId: 'p1', share: 1 }],
  };
  const topUp = (premium: number, over: Record<string, unknown> = {}): ScenarioChoice => ({
    id: 'top', eventType: 'bond_top_up', statePensionId: null, dbPensionId: null, targetAssetId: 'b', personId: null, triggerKind: 'tax_year', triggerValue: 2026, sortOrder: 0,
    params: { premium, segments: 20, frequency: 'one_off', endTaxYear: null, ...over },
  });

  it('is a new premium on 6 April, from cash, with its own segments', () => {
    // pay enough to afford it: a top-up nothing can pay for is cut back (FAT-105)
    const p = run({ incomes: [job(100_000)], bonds: [bond] }, [topUp(50_000)]);
    const a = asset(p, 2026, bondAssetId('b'));
    expect(a).toMatchObject({ opening: 100_000, contributions: 50_000, closing: 150_000 });
    expect(a.bond).toMatchObject({ premiumsPaid: 150_000, segments: 120 });
    expect(yr(p, 2026).people[0].bondTopUps).toBe(50_000);
    expect(line(p, 2026, `2026:asset:${bondAssetId('b')}:top-up:top`)?.amount).toBe(50_000);
    // once only
    expect(asset(p, 2027, bondAssetId('b')).contributions).toBe(0);
  });

  it('each year to the last', () => {
    const p = run({ incomes: [job(40_000)], bonds: [bond] }, [topUp(10_000, { frequency: 'annual', endTaxYear: 2027 })]);
    expect([2026, 2027, 2028].map((y) => asset(p, y, bondAssetId('b')).contributions)).toEqual([10_000, 10_000, 0]);
  });
});

describe('the data', () => {
  it('a payment needs an amount; a rate only for a fixed increase; a one-off has no last year', () => {
    const ok = { amount: 100, frequency: 'monthly', endTaxYear: null, increase: 'none', increaseRate: null, paidFrom: 'surplus' };
    expect(AccountPaymentParamsSchema.safeParse(ok).success).toBe(true);
    expect(AccountPaymentParamsSchema.safeParse({ ...ok, amount: 0 }).success).toBe(false);
    expect(AccountPaymentParamsSchema.safeParse({ ...ok, increase: 'earnings' }).success).toBe(true);
    expect(AccountPaymentParamsSchema.safeParse({ ...ok, increaseRate: 0.02 }).success).toBe(false);
    expect(AccountPaymentParamsSchema.safeParse({ ...ok, frequency: 'one_off', endTaxYear: 2030 }).success).toBe(false);
    expect(BondTopUpParamsSchema.safeParse({ premium: 1_000, segments: 0, frequency: 'one_off', endTaxYear: null }).success).toBe(false);
  });

  it('unused allowance before the case: blank or an amount, never negative', () => {
    const ids = { caseId: CASE, clientId: CASE, personId: CASE };
    expect(UnusedAnnualAllowanceSetSchema.safeParse({ ...ids, unusedAa1: 10_000, unusedAa2: null, unusedAa3: 0 }).success).toBe(true);
    expect(UnusedAnnualAllowanceSetSchema.safeParse({ ...ids, unusedAa1: -1, unusedAa2: null, unusedAa3: null }).success).toBe(false);
  });
});


describe('the allowance gauges (FAT-103)', () => {
  const settings = resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: null }).values;
  const money = (v: number) => formatPounds(v);
  const ring = (p: Projection, key: string) => allowanceRings(yr(p, 2026).people[0], settings, money, 2026).find((r) => r.key === key)!;

  it('seven rings in the board’s order', () => {
    const p = run({ incomes: [job(60_000)], dcPensions: [pot], contributions: [employer(10_000)] });
    expect(allowanceRings(yr(p, 2026).people[0], settings, money, 2026).map((r) => r.label)).toEqual([
      'Personal allowance', 'Basic-rate band', 'Savings allowance', 'CGT exempt amount', 'ISA allowance', 'Pension annual allowance', 'Lump sum allowance',
    ]);
  });

  it('the pension ring is the allowance with carry forward, and red when over', () => {
    const p = run({
      incomes: [job(100_000)], dcPensions: [pot], contributions: [employer(70_000)],
      profiles: [{ personId: 'p1', ageAtDeath: 90, unusedAa3: 5_000 }],
    });
    const r = ring(p, 'pension');
    expect(r).toMatchObject({ label: 'Pension annual allowance', used: 70_000, of: 65_000 });
    expect(r.note).toBe('£5,000 over, so the annual allowance charge applies');
    expect(ringState(r)).toBe('over');
  });

  it('under the MPAA the ring is the MPAA, with when it was triggered', () => {
    const p = run({
      incomes: [job(50_000)], dcPensions: [pot], contributions: [employer(9_000)],
      profiles: [{ personId: 'p1', ageAtDeath: 90, mpaaTriggeredOn: '2020-01-01' }],
    });
    const r = ring(p, 'pension');
    expect(r).toMatchObject({ label: 'Pension (MPAA)', used: 9_000, of: settings['pensions.moneyPurchaseAnnualAllowance'] });
    expect(ringState(r)).toBe('near');
  });

  it('the ISA ring counts payments in', () => {
    const p = run({ incomes: [job(60_000)], investments: [isa()] }, [payment('i', 12_000)]);
    expect(ring(p, 'isa')).toMatchObject({ used: 12_000, of: 20_000, note: 'Payments in, Bed and ISA and Lifetime ISA payments count' });
  });

  it('with no pension, the pension ring is empty; the lump sum ring is the setting', () => {
    const p = run({ incomes: [job(60_000)] });
    expect(ring(p, 'pension')).toMatchObject({ used: 0, note: 'Nothing paid in' });
    expect(ring(p, 'lsa')).toMatchObject({ used: 0, of: settings['pensions.lumpSumAllowance'] });
  });
});

describe('contributions come after spending and tax (FAT-105)', () => {
  const spend = (amount: number, personId: string | null = null) => makeOutgoing({ id: CASE, clientId: CASE }, { amount, personId });
  const ras = (net: number): ContributionFacts => ({
    ...employer(0), id: 'ras', employmentIncomeId: null, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: net, employeeAmountIsNet: true, employerBasis: null, employerValue: null,
  });
  const netPay = (amount: number): ContributionFacts => ({ ...employer(0), id: 'np', method: 'net_pay', employeeBasis: 'amount', employeeValue: amount, employerBasis: null, employerValue: null });
  const bond: BondFacts = {
    id: 'b', name: 'Bond', wrapper: 'onshore_bond', value: 100_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
    premiums: [{ date: '2020-07-01', amount: 100_000, segments: 100 }], withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: null, owners: [{ personId: 'p1', share: 1 }],
  };
  const topUp = (premium: number, year: number): ScenarioChoice => ({
    id: 'top', eventType: 'bond_top_up', statePensionId: null, dbPensionId: null, targetAssetId: 'b', personId: null, triggerKind: 'tax_year', triggerValue: year, sortOrder: 0,
    params: { premium, segments: 20, frequency: 'one_off', endTaxYear: null },
  });

  it('net income £32,319.60, spending £25,000 and £10,000 of contributions: what’s left is paid in, the rest cut back, and nothing is short', () => {
    const p = run({ incomes: [job(40_000)], dcPensions: [pot], contributions: [ras(10_000)], outgoings: [spend(25_000)] });
    const y = yr(p, 2026);
    expect(y.people[0].netIncome).toBeCloseTo(32_319.6, 6);
    const left = y.people[0].netIncome - 25_000;
    expect(y.household.unfundedShortfall).toBeCloseTo(0, 6);
    expect(y.household.chosenContributions!.requested).toBeCloseTo(10_000, 6);
    expect(y.household.chosenContributions!.paid).toBeCloseTo(left, 6);
    // £7,319.60 net, £9,149.50 gross with the basic rate top-up
    expect(asset(p, 2026, dcPensionAssetId('pot')).contributions).toBeCloseTo(7_319.6 / 0.8, 6);
    expect(line(p, 2026, '2026:note:contributions-cut-back')?.amount).toBeCloseTo(2_680.4, 6);
    expect(line(p, 2026, '2026:note:contributions-cut-back')?.explanation).toContain('£2,680.40 of Ann’s relief at source pension contributions (of £10,000.00) isn’t paid in');
    expect(p.warnings.filter((w) => w.startsWith('Some contributions aren’t paid in full from 2026/27'))).toHaveLength(1);
    // with nothing else to pay, all of it goes in
    const all = run({ incomes: [job(40_000)], dcPensions: [pot], contributions: [ras(10_000)] });
    expect(yr(all, 2026).household.chosenContributions).toEqual({ requested: 10_000, paid: 10_000 });
    expect(line(all, 2026, '2026:note:contributions-cut-back')).toBeUndefined();
  });

  it('net pay is taken by the employer, so it’s never cut: the spending it leaves unpaid is a shortfall', () => {
    const p = run({ incomes: [job(20_000)], dcPensions: [pot], contributions: [netPay(10_000)], outgoings: [spend(15_000)] });
    const y = yr(p, 2026);
    expect(asset(p, 2026, dcPensionAssetId('pot')).contributions).toBe(10_000);
    expect(y.household.unfundedShortfall).toBeGreaterThan(0);
    expect(y.household.chosenContributions).toBeUndefined();
    expect(y.household.intoPlans).toBe(10_000);
  });

  it('a bond top-up is paid from the cash reserve when there’s enough, and cut back when there isn’t', () => {
    // 2026/27’s surplus is saved, so 2027/28’s £50,000 top-up is paid in full
    const saved = run({ incomes: [job(40_000)], bonds: [bond] }, [topUp(50_000, 2027)]);
    expect(asset(saved, 2027, bondAssetId('b')).contributions).toBe(50_000);
    expect(yr(saved, 2027).household.unfundedShortfall).toBe(0);
    // in the first year there is only the year’s net income
    const first = run({ incomes: [job(40_000)], bonds: [bond] }, [topUp(50_000, 2026)]);
    const y = yr(first, 2026);
    expect(asset(first, 2026, bondAssetId('b')).contributions).toBeCloseTo(y.people[0].netIncome, 1);
    expect(y.household.unfundedShortfall).toBeCloseTo(0, 6);
    expect(asset(first, 2026, cashReserveId('p1')).closing).toBeCloseTo(0, 1);
  });

  it('a couple’s payments from surplus use what the two of them have left, so nothing goes in while the other is short', () => {
    const p = run(
      // Bob has no income and £40,000 of spending: Ann's £45,357.40 net leaves £5,357.40 for the ISA
      { incomes: [job(60_000)], investments: [isa()], outgoings: [spend(40_000, 'p2')] },
      [payment('i', 20_000, { paidFrom: 'surplus' })], [ann, bob],
    );
    const y = yr(p, 2026);
    expect(y.people[0].accountPayments![0].paid).toBeCloseTo(y.people[0].netIncome - 40_000, 6);
    expect(y.household.unfundedShortfall).toBeCloseTo(0, 6);
  });

  it('no year is left short while a contribution it chose is paid', () => {
    const p = run({ incomes: [job(30_000)], dcPensions: [pot], contributions: [ras(6_000)], outgoings: [spend(20_000)], bonds: [bond] }, [topUp(20_000, 2028)]);
    for (const y of p.years) if (y.household.unfundedShortfall > 0.01) expect(y.household.chosenContributions?.paid ?? 0).toBeCloseTo(0, 1);
  });
});
