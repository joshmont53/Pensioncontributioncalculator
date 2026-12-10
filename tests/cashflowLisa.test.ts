import { describe, expect, it } from 'vitest';
import {
  ContributionSaveSchema, InvestmentSaleParamsSchema, InvestmentSaveSchema, lisaContributionsYear, lisaSettings, lisaWithdrawalCharge,
  resolveYearConfig, settingNumber, type ContributionFacts, type RateLookup,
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
