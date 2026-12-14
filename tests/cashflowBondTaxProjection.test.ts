import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, project, topSlicingYears,
  type BondFacts, type CaseFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-95 in the projection: each owner's bond gains taxed on top of their other income, by hand with the 2028/29
// settings (allowance £12,570, basic rate band £37,700, savings rates 24%/44%/49% from 2027/28 (Budgets 2025 and 2026), savings allowance
// £1,000/£500, starting rate band £5,000).

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1960-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
// one premium of £100,000 on 1 July 2010; £150,000 now, no growth; £20,000 withdrawn before
const bond = (over: Partial<BondFacts> = {}): BondFacts => ({
  id: 'b', name: 'Bond b', wrapper: 'onshore_bond', value: 150_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
  premiums: [{ date: '2010-07-01', amount: 100_000, segments: 100 }], withdrawalsToDate: 20_000, gainsTaxed: 0, allowanceAvailable: 5_000,
  owners: [{ personId: 'p1', share: 1 }], ...over,
});
const salary = (amount: number): ProjectIncome => ({
  id: 'salary', personId: 'p1', incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const surrender = (y: number): ScenarioChoice => ({
  id: 's', eventType: 'bond_withdrawal', statePensionId: null, dbPensionId: null, bondId: 'b', triggerKind: 'tax_year', triggerValue: y,
  params: { basis: 'all', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null },
});
const run = (bonds: BondFacts[], incomes: ProjectIncome[], events: ScenarioChoice[] = []): Projection => {
  const f: CaseFacts = { caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes, bonds };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const ann28 = (p: Projection) => p.years.find((y) => y.year === 2028)!.people.find((x) => x.personId === 'p1')!;

describe('N, complete years for top-slicing (s536)', () => {
  it('a surrender counts from the start; an excess from the start or the last excess, in whole policy years', () => {
    const at = (kind: 'surrender' | 'excess' | 'death', date: string, previousExcessDate: string | null = null) => topSlicingYears({ kind, date, startDate: '2010-07-01', previousExcessDate });
    expect(at('surrender', '2028-04-06')).toBe(17);
    expect(at('surrender', '2011-06-30')).toBe(1); // under a year: at least 1
    expect(at('death', '2028-04-05')).toBe(17);
    expect(at('excess', '2026-06-30')).toBe(16);
    expect(at('excess', '2028-06-30', '2026-06-30')).toBe(2);
  });
});

describe('bond gains in the owner’s income tax', () => {
  it('offshore, no other income: the allowance and the slice’s nil bands take the whole tax away', () => {
    const p = run([bond({ wrapper: 'offshore_bond' })], [], [surrender(2028)]);
    const b = ann28(p).taxDetail!.bondGains!;
    // £70,000: £12,570 allowance, £5,000 at 0%, £500 savings allowance, £32,200 at 24%, £19,730 at 44%
    expect(b.slice).toMatchObject({ personalAllowanceUsed: 12_570, taxable: 57_430 });
    expect(b.slice.tax).toBeCloseTo(32_200 * 0.24 + 19_730 * 0.44, 6);
    // TL = £16,409.20 − £16,800; the £4,117.65 slice is all in the allowance: RL = −£16,800; relief £16,409.20
    expect(b.topSlicing.totalLiability).toBeCloseTo(-390.8, 6);
    expect(b.topSlicing.relievedLiability).toBeCloseTo(-16_800, 6);
    expect(b.topSlicing.relief).toBeCloseTo(16_409.2, 6);
    expect(b.taxTreatedAsPaid).toEqual({ rate: 0.24, amount: 0, used: 0 });
    expect(b.totalIncomeTax).toBeCloseTo(0, 6);
    expect(ann28(p).tax).toBeCloseTo(0, 6);
    expect(p.years.find((y) => y.year === 2028)!.lines.find((l) => l.id === '2028:tax:p1:bond-gains-tax')!.explanation).toContain('Top-slicing relief £16,409.20');
  });

  it('onshore, on top of £45,000 of pay: the allowance tapered, 24% treated as paid', () => {
    const p = run([bond()], [salary(45_000)], [surrender(2028)]);
    const b = ann28(p).taxDetail!.bondGains!;
    // adjusted net income £115,000: allowance £5,070; pay £39,930 taxable: £7,540 + £892
    expect(b.otherIncomeTax).toBeCloseTo(8_432, 6);
    // the gain from £39,930 (higher rate): £500 savings allowance, £69,500 at 44%
    expect(b.slice.tax).toBeCloseTo(30_580, 6);
    // TL = £30,580 − £16,800 = £13,780; the slice (£4,117.65, full allowance back) £1,000 savings allowance, £3,117.65 at
    // 24%: RL = (£748.24 − £988.24) × 17 = −£4,080; TL − RL £17,860, but no more than £30,580 − £16,800 = £13,780
    expect(b.topSlicing.totalLiability).toBeCloseTo(13_780, 6);
    expect(b.topSlicing.relievedLiability).toBeCloseTo(-4_080, 6);
    expect(b.topSlicing.worked).toBeCloseTo(17_860, 6);
    expect(b.topSlicing.relief).toBeCloseTo(13_780, 6);
    // £8,432 + £30,580 − £13,780 − £16,800 treated as paid: £8,432; the gain adds nothing to the tax with the allowance tapered
    expect(b.taxTreatedAsPaid).toMatchObject({ rate: 0.24, amount: 16_800, used: 16_800 });
    expect(b.totalIncomeTax).toBeCloseTo(8_432, 6);
    expect(b.tax).toBeCloseTo(0, 6);
    // in the year's tax, beside NI: the same pay without the surrender has £6,486 of income tax (the gain costs the allowance lost)
    const without = ann28(run([bond()], [salary(45_000)]));
    expect(ann28(p).tax - without.tax).toBeCloseTo(8_432 - 6_486, 6);
  });

  it('no gains, no bond tax', () => {
    expect(ann28(run([bond()], [salary(45_000)])).taxDetail!.bondGains).toBeUndefined();
  });

  it('the gains sit above other taxable income', () => {
    const p = run([bond({ wrapper: 'offshore_bond' })], [salary(20_000)], [surrender(2028)]);
    expect(ann28(p).taxDetail!.bondGains!.slice.from).toBeCloseTo(20_000 - 12_570, 6);
  });
});
