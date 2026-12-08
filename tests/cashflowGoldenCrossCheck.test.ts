import { describe, expect, it } from 'vitest';
import { calculatePension, DEFAULT_CONFIG, type PensionInputs } from '@calc/core';
import { CALCULATORS } from './cashflow/golden/calculators';
import { loadFixtures } from './cashflow/golden/harness';

// FAT-85: the Phase 3f golden cases cross-checked with the existing Pension Contribution Calculator (calculatePension,
// 2026/27 only). Each case is entered in the calculator as the nearest equivalent; the figures should agree except
// where a difference is explained below.

const fixture = (id: string) => {
  const f = loadFixtures().find((x) => x.fixture.id === id)?.fixture;
  if (!f) throw new Error(`No fixture ${id}`);
  return CALCULATORS[f.calculator](f.input, f.taxYear) as Record<string, number>;
};
const calculator = (over: Partial<PensionInputs>) => calculatePension({
  employedEarnings: 0, selfEmployedEarnings: 0, netContribution: 0, netGiftAid: 0, savingsInterest: 0, rentalProfit: 0, dividendIncome: 0,
  hasStudentLoan: false, studentLoanPlan: 2, employerContribution: 0, salarySacrifice: 0, carryForward: [], ...over,
}, DEFAULT_CONFIG);
const penny = (a: number, b: number) => expect(Math.round(a * 100)).toBe(Math.round(b * 100));

describe('Phase 3f golden cases against the existing Pension Contribution Calculator', () => {
  it('projection-056, personal allowance restored by relief at source: agrees except for the restored allowance', () => {
    const e = fixture('projection-056');
    const c = calculator({ employedEarnings: 110_000, netContribution: 8_000 });
    // PAYE tax before the relief, and NI
    penny(c.grossIncomeTax, e['ann.incomeTax'] + e['ann.reliefAtSourceHigherRateRelief']);
    penny(c.class1NI, e['ann.class1']);
    // The calculator's additional relief is £1,000 lower: it takes 20% of the fall in taxable income (£15,000, the
    // £5,000 of allowance restored included) off the drop in tax, as if the provider had relieved the restored
    // allowance too. The provider relieves only the £10,000 contribution (FA 2004 s192(1)), so the engine's £4,000 is
    // right. Reported at FAT-85; the calculator is outside the cash flow modeller.
    penny(c.totalAdditionalRelief, 3_000);
    penny(e['ann.reliefAtSourceHigherRateRelief'], 4_000);
    penny(c.takeHomePay + 1_000, e['ann.cashReserve']);
  });

  it('projection-057, salary sacrifice across the upper earnings limit: the same', () => {
    const e = fixture('projection-057');
    const c = calculator({ employedEarnings: 55_000, salarySacrifice: 5_500 });
    penny(c.grossIncomeTax, e['ann.incomeTax']);
    penny(c.class1NI, e['ann.class1']);
    penny(c.takeHomePay, e['ann.cashReserve']);
    const without = calculator({ employedEarnings: 55_000 });
    penny(without.grossIncomeTax - c.grossIncomeTax, e['ann.salarySacrificeIncomeTaxSaved']);
    penny(without.class1NI - c.class1NI, e['ann.salarySacrificeNiSaved']);
  });

  it('projection-058, net pay against relief at source: the same (the calculator has no net pay, so only its income tax)', () => {
    const e = fixture('projection-058');
    const bob = calculator({ employedEarnings: 30_000, netContribution: 1_200 });
    penny(bob.grossIncomeTax - bob.totalAdditionalRelief, e['bob.incomeTax']);
    penny(bob.class1NI, e['bob.class1']);
    penny(bob.takeHomePay, e['bob.cashReserve']);
    // net pay entered as salary sacrifice: the same income tax; its NI is lower because salary sacrifice saves NI and net pay doesn't
    const ann = calculator({ employedEarnings: 30_000, salarySacrifice: 1_500 });
    penny(ann.grossIncomeTax, e['ann.incomeTax']);
    penny(calculator({ employedEarnings: 30_000 }).class1NI, e['ann.class1']);
  });

  it('projection-059, Gift Aid for a higher rate taxpayer: the same', () => {
    const e = fixture('projection-059');
    const c = calculator({ employedEarnings: 70_000, netGiftAid: 2_000 });
    penny(c.giftAidAdditionalRelief.total, e['ann.giftAidHigherRateRelief']);
    penny(c.grossIncomeTax - c.totalAdditionalRelief, e['ann.incomeTax']);
    penny(c.class1NI, e['ann.class1']);
    penny(c.takeHomePay, e['ann.cashReserve']);
  });
});
