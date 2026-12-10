import { describe, expect, it } from 'vitest';
import { chartRows } from '../src/app/cashflow/projection';
import { yearCash } from '../src/app/cashflow/drilldown';
import {
  cashReserveId, checkInvariants, ContributionSaveSchema, formatViolations, investmentAssetId, InvestmentSaleParamsSchema, InvestmentSaveSchema,
  lisaContributionsYear, lisaSettings, lisaWithdrawalCharge, project, resolveYearConfig, settingNumber,
  type CaseFacts, type ContributionFacts, type InvestmentFacts, type InvestmentSaleFacts, type ProjectPerson, type Projection, type RateLookup, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-97: Lifetime ISAs. Paid into through contributions (personal, no tax relief) with a 25% government bonus on up
// to £4,000 a year from 18 until 50; withdrawn free from 60, for a first home or for terminal illness, otherwise
// with a 25% charge on the amount taken. Design: docs/superpowers/specs/2026-12-10-lifetime-isa-design.md.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const CLIENT = '00000000-0000-4000-8000-0000000000c2';
const P1 = '00000000-0000-4000-8000-000000000001';
const P2 = '00000000-0000-4000-8000-000000000002';
const LISA = '00000000-0000-4000-8000-0000000000a1';
const JOB = '00000000-0000-4000-8000-0000000000b1';

describe('Lifetime ISA data', () => {
  const lisa = (owners: { personId: string; share: number }[]) => InvestmentSaveSchema.safeParse({
    caseId: CASE, clientId: CLIENT, name: 'Moneybox LISA', wrapper: 'lisa', value: 12_000, valueAsAt: '2026-06-01', owners,
  });

  it('a LISA has one owner and no base cost', () => {
    const ok = lisa([{ personId: P1, share: 1 }]);
    expect(ok.success && ok.data.baseCost).toBe(0);
    const joint = lisa([{ personId: P1, share: 0.5 }, { personId: P2, share: 0.5 }]);
    expect(joint.success).toBe(false);
    expect(joint.error?.issues.map((i) => i.message)).toContain('An ISA has one owner');
  });

  const pay = (over: Record<string, unknown>) => ContributionSaveSchema.safeParse({
    caseId: CASE, clientId: CLIENT, personId: P1, assetId: LISA, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: 4_000, ...over,
  });
  const messages = (r: ReturnType<typeof pay>) => r.error?.issues.map((i) => i.message) ?? [];

  it('a LISA contribution is an amount the client pays, with no employer or employment', () => {
    expect(pay({}).success).toBe(true);
    expect(messages(pay({ employeeBasis: 'percent', employeeValue: 0.05, employmentIncomeId: JOB }))).toContain('A Lifetime ISA contribution is an amount');
    expect(messages(pay({ employerBasis: 'amount', employerValue: 100 }))).toContain('A Lifetime ISA contribution has no employer part');
    expect(messages(pay({ employmentIncomeId: JOB }))).toContain('A Lifetime ISA contribution isn’t paid through an employment');
    expect(messages(pay({ employeeAmountIsNet: true }))).toContain('Only a relief at source amount can be net');
    expect(messages(pay({ assetId: null }))).toContain('Choose the Lifetime ISA it’s paid into');
  });

  it('a sale’s reason defaults to other', () => {
    const r = InvestmentSaleParamsSchema.parse({ sell: 'amount', amount: 10_000, endTaxYear: null, increase: 'none', increaseRate: null });
    expect(r.reason).toBe('other');
    expect(InvestmentSaleParamsSchema.parse({ sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null, reason: 'first_home' }).reason).toBe('first_home');
  });

  it('the ages are settings', () => {
    const y = resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: null });
    expect(settingNumber(y, 'isa.lifetimeMinContributionAge')).toBe(18);
    expect(settingNumber(y, 'isa.lifetimeMaxContributionAge')).toBe(50);
    expect(settingNumber(y, 'isa.lifetimeChargeFreeAge')).toBe(60);
  });
});

describe('Lifetime ISA payments, bonus and charge', () => {
  const S = { limit: 4_000, bonusRate: 0.25, chargeRate: 0.25, minAge: 18, maxAge: 50, chargeFreeAge: 60 };
  const noRates: RateLookup = () => 0;
  const payIn = (id: string, amount: number, over: Partial<ContributionFacts> = {}): ContributionFacts => ({
    id, personId: P1, assetId: LISA, employmentIncomeId: null, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: amount,
    employeeAmountIsNet: false, employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null,
    escalationType: 'none', escalationRate: null, ...over,
  });
  const year = (cs: ContributionFacts[], age: number | null, y = 2026) => lisaContributionsYear(cs, y, 2026, noRates, age, S);

  it('reads its settings', () => {
    expect(lisaSettings(resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: null }))).toEqual(S);
  });

  it('pays in and adds the bonus', () => {
    const r = year([payIn('a', 3_000)], 30);
    expect(r).toMatchObject({ paid: 3_000, bonus: 750, warnings: [] });
    expect(r.payments).toEqual([{ contributionId: 'a', assetId: LISA, requested: 3_000, paid: 3_000, bonus: 750 }]);
  });

  it('pays monthly amounts for the year', () => {
    expect(year([payIn('a', 250, { frequency: 'monthly' })], 30)).toMatchObject({ paid: 3_000, bonus: 750 });
  });

  it('caps at the limit', () => {
    const r = year([payIn('a', 5_000)], 30);
    expect(r).toMatchObject({ paid: 4_000, bonus: 1_000 });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('£1,000');
  });

  it('caps escalating payments', () => {
    const c = payIn('a', 3_900, { escalationType: 'fixed', escalationRate: 0.05 });
    expect(year([c], 30, 2026)).toMatchObject({ paid: 3_900, bonus: 975, warnings: [] });
    const r = year([c], 31, 2027);
    expect(r.payments[0]).toMatchObject({ requested: 4_095, paid: 4_000, bonus: 1_000 });
  });

  it('shares the limit across contributions', () => {
    const r = year([payIn('a', 3_000), payIn('b', 2_000)], 30);
    expect(r.payments.map((x) => x.paid)).toEqual([3_000, 1_000]);
    expect(r.bonus).toBe(1_000);
  });

  it('pays in only from 18 and before 50 (ages on 6 April)', () => {
    for (const [age, paid] of [[17, 0], [18, 1_000], [49, 1_000], [50, 0]] as const) {
      const r = year([payIn('a', 1_000)], age);
      expect(r.paid).toBe(paid);
      expect(r.warnings).toHaveLength(paid === 0 ? 1 : 0);
    }
    expect(year([payIn('a', 1_000)], null).paid).toBe(0);
  });

  it('nothing outside the contribution’s years', () => {
    expect(year([payIn('a', 1_000, { startTaxYear: 2028 })], 30)).toEqual({ payments: [], paid: 0, bonus: 0, warnings: [] });
  });

  it('charges 25% on a withdrawal for another reason before 60', () => {
    expect(lisaWithdrawalCharge(10_000, { age: 45, reason: 'other', dying: false }, S)).toBe(2_500);
    expect(lisaWithdrawalCharge(10_000, { age: 45, reason: 'first_home', dying: false }, S)).toBe(0);
    expect(lisaWithdrawalCharge(10_000, { age: 45, reason: 'terminal_illness', dying: false }, S)).toBe(0);
    expect(lisaWithdrawalCharge(10_000, { age: 59, reason: 'other', dying: false }, S)).toBe(2_500);
    expect(lisaWithdrawalCharge(10_000, { age: 60, reason: 'other', dying: false }, S)).toBe(0);
    expect(lisaWithdrawalCharge(10_000, { age: 45, reason: 'other', dying: true }, S)).toBe(0);
    expect(lisaWithdrawalCharge(10_000, { age: null, reason: 'other', dying: false }, S)).toBe(2_500);
  });
});

describe('a Lifetime ISA in the projection', () => {
  const person = (id: string, firstName: string, dateOfBirth: string): ProjectPerson => ({
    id, firstName, lastName: 'Smith', dateOfBirth, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
  });
  const lisa = (over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
    id: 'l', name: 'Moneybox LISA', wrapper: 'lisa', value: 10_000, valueAsAt: '2026-06-01', growthRate: 0.05, annualCharge: null,
    baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }], ...over,
  });
  const payIn = (amount: number, assetId = 'l'): ContributionFacts => ({
    id: 'k', personId: 'p1', assetId, employmentIncomeId: null, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: amount,
    employeeAmountIsNet: false, employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null,
    escalationType: 'none', escalationRate: null,
  });
  const sale = (year: number, params: Partial<InvestmentSaleFacts['params']>): ScenarioChoice => ({
    id: 'sale-l', eventType: 'investment_sale', statePensionId: null, dbPensionId: null, investmentId: 'l', triggerKind: 'tax_year', triggerValue: year,
    params: { sell: 'amount', amount: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
  });
  const run = (people: ProjectPerson[], over: Partial<CaseFacts>, events: ScenarioChoice[] = [], ageAtDeath: Record<string, number> = {}): Projection => {
    const f: CaseFacts = {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
      profiles: people.map((p) => ({ personId: p.id, ageAtDeath: ageAtDeath[p.id] ?? 90 })), incomes: [], ...over,
    };
    const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
    const v = checkInvariants(p);
    if (v.length) throw new Error(formatViolations(v));
    return p;
  };
  const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
  const asset = (p: Projection, y: number, id: string) => yr(p, y).assets.find((a) => a.assetId === id)!;
  const ann30 = person('p1', 'Ann', '1996-04-06'); // 30 on 6 April 2026
  const ann45 = person('p1', 'Ann', '1981-04-06');
  const ann60 = person('p1', 'Ann', '1966-04-06');

  it('the year’s cash keeps LISA payments and the charge apart from pension contributions', () => {
    const salary = { id: 'job', personId: 'p1', incomeType: 'employment' as const, description: null, amount: 40_000, frequency: 'annual' as const, startTaxYear: null, endTaxYear: null, escalationType: 'none' as const, escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null };
    const p = run([ann30], { incomes: [salary], investments: [lisa()], contributions: [payIn(4_000)] }, [sale(2026, { amount: 10_000 })]);
    const cash = yearCash(yr(p, 2026));
    expect(cash).toMatchObject({ paidIn: 0, lisaPaid: 4_000, lisaCharge: 2_500 });
    // what's left of income after everything is what the reserve saves (the sale's proceeds go in apart, as a transfer)
    const left = cash.net - cash.kept - cash.paidIn - cash.lisaPaid - cash.lisaCharge - yr(p, 2026).household.outgoings - yr(p, 2026).household.capitalGainsTax;
    expect(left).toBeCloseTo(cash.saved, 6);
  });

  it('pays in from net income, with the bonus, at the end of the year', () => {
    const salary = { id: 'job', personId: 'p1', incomeType: 'employment' as const, description: null, amount: 40_000, frequency: 'annual' as const, startTaxYear: null, endTaxYear: null, escalationType: 'none' as const, escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null };
    const without = run([ann30], { incomes: [salary], investments: [lisa()] });
    const p = run([ann30], { incomes: [salary], investments: [lisa()], contributions: [payIn(4_000)] });
    const a = asset(p, 2026, investmentAssetId('l'));
    expect(a).toMatchObject({ opening: 10_000, growth: 500, contributions: 5_000, closing: 15_500 });
    expect(a.investment).toMatchObject({ paidIn: 4_000, bonus: 1_000 });
    const py = yr(p, 2026).people[0];
    expect(py.lisaPayments).toEqual([{ contributionId: 'k', assetId: investmentAssetId('l'), requested: 4_000, paid: 4_000, bonus: 1_000 }]);
    expect(py.tax).toBeCloseTo(yr(without, 2026).people[0].tax, 9); // no tax relief
    const reserve = (x: Projection) => asset(x, 2026, cashReserveId('p1')).contributions;
    expect(reserve(p)).toBeCloseTo(reserve(without) - 4_000, 9);
    expect(yr(p, 2026).household.externalContributions).toBeCloseTo(1_000, 9);
    expect(yr(p, 2026).lines.find((l) => l.id === `2026:asset:${investmentAssetId('l')}:lisa-bonus`)?.amount).toBe(1_000);
  });

  it('withdrawal before 60 for another reason is charged 25%, paid from the cash reserve', () => {
    const p = run([ann45], { investments: [lisa({ growthRate: 0 })] }, [sale(2026, { amount: 10_000 })]);
    const py = yr(p, 2026).people[0];
    expect(py.isaSales).toEqual([{ investmentId: 'l', assetId: investmentAssetId('l'), saleId: 'sale-l', amount: 10_000, charge: 2_500, reason: 'other' }]);
    expect(py.lisaWithdrawalCharge).toBe(2_500);
    expect(py.tax).toBe(0);
    expect(yr(p, 2026).household.lisaWithdrawalCharge).toBe(2_500);
    expect(asset(p, 2026, cashReserveId('p1'))).toMatchObject({ transfersIn: 10_000, withdrawals: 2_500, closing: 7_500 });
    expect(yr(p, 2026).lines.find((l) => l.id === '2026:note:p1:lisa-charge:sale-l')?.amount).toBe(2_500);
  });

  it('no charge for a first home or terminal illness, or from 60', () => {
    for (const [who, reason] of [[ann45, 'first_home'], [ann45, 'terminal_illness'], [ann60, 'other']] as const) {
      const py = yr(run([who], { investments: [lisa({ growthRate: 0 })] }, [sale(2026, { amount: 10_000, reason })]), 2026).people[0];
      expect(py.isaSales?.[0]).toMatchObject({ amount: 10_000, charge: 0, reason });
      expect(py.lisaWithdrawalCharge ?? 0).toBe(0);
    }
  });

  it('no charge in the year of death', () => {
    const p = run([ann45], { investments: [lisa({ growthRate: 0 })] }, [sale(2026, { amount: 10_000 })], { p1: 45 });
    expect(yr(p, 2027)?.people[0].alive ?? false).toBe(false);
    expect(yr(p, 2026).people[0].isaSales?.[0].charge).toBe(0);
  });

  it('once it has passed to a spouse on death, the charge no longer applies', () => {
    const bob = { ...person('p2', 'Bob', '1986-04-06'), sex: 'male' as const };
    const p = run([ann45, bob], { investments: [lisa({ growthRate: 0 })] }, [sale(2028, { amount: 5_000 })], { p1: 45 });
    const py = yr(p, 2028).people.find((x) => x.personId === 'p2')!;
    expect(py.isaSales?.[0]).toMatchObject({ amount: 5_000, charge: 0 });
  });

  it('contribution to a missing LISA is left out', () => {
    const p = run([ann30], { investments: [], contributions: [payIn(1_000, 'gone')] });
    expect(p.warnings).toContain('A Lifetime ISA contribution of Ann Smith’s goes into a Lifetime ISA that isn’t projected, so it’s left out.');
    expect(yr(p, 2026).people[0].lisaPayments).toBeUndefined();
  });

  it('no payments in from 50, with a warning', () => {
    const p = run([person('p1', 'Ann', '1976-04-06')], { investments: [lisa()], contributions: [payIn(1_000)] });
    expect(yr(p, 2026).people[0].lisaPayments?.[0].paid).toBe(0);
    expect(p.warnings.some((w) => w.includes('Lifetime ISA payments'))).toBe(true);
  });
});

describe('the chart', () => {
  it('shows ISA and Lifetime ISA withdrawals as sales, and the charge with CGT', () => {
    const f: CaseFacts = {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
      people: [{ id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1981-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null }],
      profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [],
      investments: (['isa', 'lisa'] as const).map((w) => ({
        id: w, name: w, wrapper: w, value: 20_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null, baseCost: 0, yieldRate: 0,
        incomeTreatment: 'reinvest' as const, owners: [{ personId: 'p1', share: 1 }],
      })),
    };
    const events: ScenarioChoice[] = ['isa', 'lisa'].map((id) => ({
      id: `sale-${id}`, eventType: 'investment_sale', statePensionId: null, dbPensionId: null, investmentId: id, triggerKind: 'tax_year', triggerValue: 2026,
      params: { sell: 'amount', amount: 10_000, endTaxYear: null, increase: 'none', increaseRate: null },
    }));
    const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
    const [row] = chartRows(p, [{ id: 'p1', firstName: 'Ann', isClient: true }], 'nominal');
    expect(row).toMatchObject({ sales: 20_000, cgt: 0, lisaCharge: 2_500, salesAfterCgt: 17_500, taxWithCgt: 2_500 });
  });
});
