import { describe, expect, it } from 'vitest';
import { keptLabel, yearCash } from '../src/app/cashflow/drilldown';
import { yearLeft } from '../src/app/cashflow/outflow';
import { investorHousehold, projectFunding } from './cashflow/fundingHousehold';

// FAT-117: investment income that's reinvested is income, but stays in the ISA or account, so the Summary and Outflow
// tabs take it off what's left, as they do interest kept in cash accounts. Before, an ISA reinvesting its yield made
// the year's surplus look that much bigger than what reached the cash reserve.

describe('investment income reinvested (FAT-117)', () => {
  // Ann's £150,000 ISA yields 3% and reinvests it; her £30,000 of spending is drawn from her plans
  const h = investorHousehold();
  h.facts.investments = h.facts.investments!.map((i) => (i.id === 'isa' ? { ...i, yieldRate: 0.03 } : i));
  const y = projectFunding(h).years[0];
  const isa = y.assets.find((a) => a.assetId === 'investment:isa')!.investment!;

  it('counts the yield reinvested as kept, not as money left for the cash reserve', () => {
    expect(isa.reinvested).toBeGreaterThan(0);
    const cash = yearCash(y);
    expect(cash.reinvested).toBeCloseTo(isa.reinvested, 6);
    expect(cash.kept).toBeCloseTo(isa.reinvested, 6);
    const reserves = y.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));
    const moved = reserves.reduce((t, a) => t + a.contributions - a.withdrawals, 0) - y.household.unfundedShortfall;
    expect(yearLeft(y)).toBeCloseTo(moved, 2);
  });

  it('names it: investment income reinvested, with interest kept in cash accounts when there is both', () => {
    expect(keptLabel({ kept: 500, keptIn: 'cash accounts', reinvested: 0 })).toBe('Interest kept in cash accounts');
    expect(keptLabel({ kept: 500, keptIn: 'cash accounts', reinvested: 500 })).toBe('Investment income reinvested');
    expect(keptLabel({ kept: 800, keptIn: 'the cash reserve', reinvested: 500 })).toBe('Interest kept in the cash reserve and investment income reinvested');
  });
});
