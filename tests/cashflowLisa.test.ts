import { describe, expect, it } from 'vitest';
import {
  ContributionSaveSchema, InvestmentSaleParamsSchema, InvestmentSaveSchema, resolveYearConfig, settingNumber,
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
