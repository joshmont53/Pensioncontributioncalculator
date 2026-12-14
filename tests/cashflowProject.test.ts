import { describe, expect, it } from 'vitest';
import {
  ANNUAL_BASIS_NOTE, cashReserveId, checkDeterministic, checkInvariants, formatViolations, project,
  type CaseFacts, type OverrideRow, type ProjectIncome, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-54: the projection engine. Expected figures are worked by hand from the
// 2026/27 settings (allowance £12,570, basic rate band £37,700 at 20%, higher
// 40%; NI 8% / 2% between £12,570 and £50,270; salary growth 3.5%).

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d1';
const OTHER_SCEN = '00000000-0000-4000-8000-0000000000d2';
const scenario = { id: SCEN, caseId: CASE };

let n = 0;
const person = (p: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id: `p${++n}`, firstName: 'Alex', lastName: 'Smith', dateOfBirth: '1980-06-15', sex: 'female', taxResidency: 'ruk',
  isClient: true, dateOfDeath: null, archivedAt: null, ...p,
});
const income = (personId: string | null, p: Partial<ProjectIncome> = {}): ProjectIncome => ({
  id: `i${++n}`, personId, incomeType: 'employment', description: null, amount: 60_000, frequency: 'annual',
  startTaxYear: null, endTaxYear: null, escalationType: 'salary', escalationRate: null, employment: null, selfEmployment: null, ...p,
});
const facts = (people: ProjectPerson[], incomes: ProjectIncome[] = [], ages: Record<string, number> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
  people,
  profiles: Object.entries(ages).map(([personId, ageAtDeath]) => ({ personId, ageAtDeath })),
  incomes,
});
const run = (f: CaseFacts, overrides: OverrideRow[] = []) => {
  // the reserves earn nothing here, so the income is what each test sets up; reserve interest is FAT-109's tests
  const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST, ...overrides] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yearOf = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;

describe('an empty case', () => {
  it('projects its first year without errors, and the invariants hold', () => {
    const p = run(facts([]));
    expect(p.years.map((y) => y.year)).toEqual([2026]);
    expect(p.warnings).toEqual([]);
    expect(p.years[0]).toMatchObject({ people: [], assets: [], liabilities: [], lines: [] });
  });

  it('a client with no income: a cash reserve at nil every year', () => {
    const alex = person();
    const p = run(facts([alex], [], { [alex.id]: 90 }));
    expect(p.years).toHaveLength(2070 - 2026 + 1);
    expect(p.years.every((y) => y.assets[0].closing === 0 && y.household.tax === 0)).toBe(true);
  });
});

describe('the timeline', () => {
  it('runs to the last client’s final year (age at death 90, born 15 June 1980 → 2070/71)', () => {
    const alex = person();
    const p = run(facts([alex], [], { [alex.id]: 90 }));
    expect(p.years[0].people[0].age).toBe(45);
    expect(p.years.at(-1)!.year).toBe(2070);
    expect(p.years.at(-1)!.lines.find((l) => l.label === 'Final modelled year')!.explanation).toBe('Alex Smith reaches 90, the age at death used (set by the adviser).');
  });

  it('uses ONS life expectancy when there’s no override', () => {
    const p = run(facts([person()]));
    expect(p.years.length).toBeGreaterThan(30);
    expect(p.years.at(-1)!.lines.some((l) => l.explanation?.includes('ONS cohort life expectancy'))).toBe(true);
  });

  it('without a date of birth: one year, with warnings', () => {
    const p = run(facts([person({ dateOfBirth: null })]));
    expect(p.years).toHaveLength(1);
    expect(p.warnings).toEqual([
      'Alex Smith has no date of birth, so their life expectancy and State Pension age aren’t known: they are modelled to the end of the projection and National Insurance is charged every year.',
      'No client has a known life expectancy, so only 2026/27 is projected.',
    ]);
  });

  it('refuses a scenario from another case', () => {
    expect(() => project(facts([]), { id: SCEN, caseId: 'other' }, { overrides: [] })).toThrow('The scenario belongs to a different case');
  });
});

describe('a salary, year by year', () => {
  const alex = person();
  const p = run(facts([alex], [income(alex.id, { endTaxYear: 2045 })], { [alex.id]: 90 }));

  it('2026/27: £60,000, income tax £11,432, NI £3,210.60, the rest saved', () => {
    const y = yearOf(p, 2026);
    expect(y.people[0]).toMatchObject({ grossIncome: 60_000, alive: true });
    expect(y.people[0].taxDetail!.incomeTax.tax).toBeCloseTo(7_540 + 9_730 * 0.4, 8);
    expect(y.people[0].taxDetail!.nationalInsurance.total).toBeCloseTo(3_016 + 9_730 * 0.02, 8);
    expect(y.people[0].tax).toBeCloseTo(14_642.6, 8);
    expect(y.people[0].netIncome).toBeCloseTo(45_357.4, 8);
    expect(y.assets).toEqual([expect.objectContaining({ assetId: cashReserveId(alex.id), opening: 0, contributions: expect.closeTo(45_357.4, 8), closing: expect.closeTo(45_357.4, 8) })]);
  });

  it('2027/28: up 3.5% to £62,100 against frozen thresholds; the reserve carries forward', () => {
    const y = yearOf(p, 2027);
    expect(y.people[0].grossIncome).toBeCloseTo(62_100, 8);
    expect(y.people[0].tax).toBeCloseTo(7_540 + 11_830 * 0.4 + 3_016 + 11_830 * 0.02, 8);
    expect(y.assets[0].opening).toBeCloseTo(45_357.4, 8);
    expect(y.assets[0].closing).toBeCloseTo(45_357.4 + 62_100 - 15_524.6, 8);
  });

  it('stops after its last year', () => {
    expect(yearOf(p, 2045).people[0].grossIncome).toBeGreaterThan(0);
    expect(yearOf(p, 2046).people[0].grossIncome).toBe(0);
    expect(yearOf(p, 2046).assets[0].closing).toBe(yearOf(p, 2045).assets[0].closing);
  });

  it('explains each figure in the audit trail', () => {
    const lines = yearOf(p, 2027).lines;
    expect(lines.find((l) => l.category === 'income')).toMatchObject({ label: 'Employment', amount: expect.closeTo(62_100, 8), explanation: '£60,000.00 a year in 2026/27 money, rising with salary growth, × 1.0350 since 2026/27' });
    expect(lines.find((l) => l.label === 'Income tax')!.explanation).toBe('On £62,100.00 of taxable income. Personal allowance £12,570.00; £37,700.00 at 20%, £11,830.00 at 40%.');
    expect(lines.find((l) => l.label === 'National Insurance (employee, Class 1)')!.amount).toBeCloseTo(3_252.6, 8);
    expect(lines.filter((l) => l.category === 'note').map((l) => l.explanation)).toEqual([ANNUAL_BASIS_NOTE]);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
  });
});

describe('State Pension age', () => {
  // born 31 July 1960: State Pension age 66 and 4 months, on 30 November 2026
  const sam = person({ dateOfBirth: '1960-07-31', firstName: 'Sam' });
  const p = run(facts([sam], [income(sam.id, { amount: 30_000, escalationType: 'none' })], { [sam.id]: 85 }));

  it('is marked in the year it’s reached', () => {
    expect(yearOf(p, 2026).lines.find((l) => l.category === 'event' && l.label === 'Reaches State Pension age')!.explanation)
      .toBe('Sam Smith reaches State Pension age (66 and 4 months) on 30 November 2026.');
  });

  it('employee NI on the share of 2026/27 before it (238 of 365 days), then none', () => {
    expect(yearOf(p, 2026).people[0].taxDetail!.nationalInsurance.total).toBeCloseTo(17_430 * 0.08 * 238 / 365, 8);
    expect(yearOf(p, 2027).people[0].taxDetail!.nationalInsurance.total).toBe(0);
    expect(yearOf(p, 2027).people[0].tax).toBeCloseTo(17_430 * 0.2, 8);
  });
});

describe('a couple', () => {
  const alex = person({ firstName: 'Alex' });
  const jo = person({ firstName: 'Jo', dateOfBirth: '1982-01-10', sex: 'male' });
  // Alex reaches 70 in 2050/51; Jo reaches 90 in 2071/72
  const p = run(facts([alex, jo], [income(alex.id, { amount: 20_000, escalationType: 'none' }), income(jo.id, { amount: 10_000, escalationType: 'none', incomeType: 'other_tax_free' })], { [alex.id]: 70, [jo.id]: 90 }));

  it('each has their own tax and cash reserve', () => {
    const y = yearOf(p, 2026);
    expect(y.people.map((x) => x.tax)).toEqual([expect.closeTo(7_430 * 0.2 + 7_430 * 0.08, 8), 0]);
    expect(y.assets.map((a) => a.assetId)).toEqual([cashReserveId(alex.id), cashReserveId(jo.id)]);
  });

  it('in Alex’s final year, Alex’s reserve passes to Jo; then only Jo is modelled', () => {
    const final = yearOf(p, 2050);
    const [a, j] = final.assets;
    expect(a.transfersOut).toBeCloseTo(a.opening + a.contributions, 8);
    expect(a.closing).toBe(0);
    expect(j.transfersIn).toBeCloseTo(a.transfersOut, 8);
    const next = yearOf(p, 2051);
    expect(next.assets.map((x) => x.assetId)).toEqual([cashReserveId(jo.id)]);
    expect(next.people[0]).toMatchObject({ alive: false, grossIncome: 0, age: null });
    expect(p.years.at(-1)!.year).toBe(2071);
  });
});

describe('types of income', () => {
  it('self-employment with the trading allowance: income tax and Class 4 on the profit', () => {
    const alex = person();
    const p = run(facts([alex], [income(alex.id, { incomeType: 'self_employment', amount: 20_000, escalationType: 'none', selfEmployment: { usesTradingAllowance: true } })], { [alex.id]: 90 }));
    const y = yearOf(p, 2026);
    // profit £19,000: income tax (£19,000 − £12,570) × 20%, Class 4 × 6%
    expect(y.people[0].grossIncome).toBe(20_000);
    expect(y.people[0].tax).toBeCloseTo(6_430 * 0.2 + 6_430 * 0.06, 8);
    expect(y.lines.find((l) => l.label === 'Trading allowance')!.amount).toBe(1_000);
  });

  it('a bonus is earnings; tax-free income is income but not taxed; a gift isn’t income (FAT-99)', () => {
    const alex = person();
    const p = run(facts([alex], [
      income(alex.id, { amount: 40_000, escalationType: 'none', employment: { bonusAmount: 5_000 } }),
      income(alex.id, { incomeType: 'other_tax_free', amount: 100, frequency: 'monthly', escalationType: 'none' }),
      income(alex.id, { incomeType: 'gift_received', amount: 10_000, frequency: 'one_off', startTaxYear: 2027, escalationType: 'none' }),
    ], { [alex.id]: 90 }));
    expect(yearOf(p, 2026).people[0].grossIncome).toBe(46_200);
    expect(yearOf(p, 2026).people[0].tax).toBeCloseTo(32_430 * 0.2 + 32_430 * 0.08, 8);
    expect(yearOf(p, 2027).people[0].grossIncome).toBe(46_200);
    expect(yearOf(p, 2027).people[0].capitalInflows?.[0].amount).toBe(10_000);
    expect(yearOf(p, 2027).people[0].tax).toBeCloseTo(yearOf(p, 2026).people[0].tax, 8);
  });

  it('partnership profit pays income tax and Class 4; other taxable income only income tax', () => {
    const alex = person();
    const p = run(facts([alex], [
      income(alex.id, { incomeType: 'partnership', amount: 30_000, escalationType: 'none' }),
      income(alex.id, { incomeType: 'other_taxable', amount: 5_000, escalationType: 'none' }),
    ], { [alex.id]: 90 }));
    const d = yearOf(p, 2026).people[0].taxDetail!;
    expect(d.incomeTax.tax).toBeCloseTo(22_430 * 0.2, 8);
    expect(d.nationalInsurance.class4.total).toBeCloseTo(17_430 * 0.06, 8);
  });

  it('company dividends: taxed as dividends (FAT-76; more in cashflowDividendIncome.test.ts)', () => {
    const alex = person();
    const p = run(facts([alex], [income(alex.id, { incomeType: 'company_dividend', amount: 20_000, escalationType: 'none' })], { [alex.id]: 90 }));
    const y = yearOf(p, 2026);
    // the allowance covers £12,570, then £500 at 0% and £6,930 at 10.75%
    expect(y.people[0].grossIncome).toBe(20_000);
    expect(y.people[0].tax).toBeCloseTo(744.975, 8);
  });

  it('left out with a warning: rent without a property, a non-client’s income, an archived or deceased owner’s income', () => {
    const alex = person();
    const child = person({ firstName: 'Kit', isClient: false, dateOfBirth: '2010-01-01' });
    const gone = person({ firstName: 'Lee', archivedAt: '2026-01-01T00:00:00Z' });
    const p = run(facts([alex, child, gone], [
      income(null, { incomeType: 'rental', description: 'Flat', escalationType: 'cpi' }),
      income(child.id, { description: 'Paper round', amount: 500 }),
      income(gone.id, { description: 'Old job' }),
    ], { [alex.id]: 90 }));
    expect(p.warnings).toEqual([
      'An income (“Paper round”) belongs to Kit Smith, who isn’t a client, so it isn’t projected.',
      'An income (“Old job”) belongs to someone who has died or been archived, so it isn’t projected.',
      'A rental income (“Flat”) has no property in the case, so it isn’t projected.',
    ]);
    expect(p.years[0].household.externalIncome).toBe(0);
    // the child is shown with an age, but no reserve
    expect(p.years[0].people.map((x) => [x.personId, x.age])).toEqual([[alex.id, 45], [child.id, 16]]);
  });
});

describe('settings for this scenario', () => {
  const alex = person();
  const f = facts([alex], [income(alex.id, { amount: 30_000, escalationType: 'none' })], { [alex.id]: 90 });
  const row = (scenarioId: string, key: string, value: number): OverrideRow => ({
    id: `o${++n}`, scope: 'scenario', caseId: CASE, scenarioId, key, value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
  });

  it('uses this scenario’s overrides, not another scenario’s', () => {
    const mine = run(f, [row(SCEN, 'incomeTax.basicRate', 0.25)]);
    const theirs = run(f, [row(OTHER_SCEN, 'incomeTax.basicRate', 0.25)]);
    expect(yearOf(mine, 2026).people[0].taxDetail!.incomeTax.tax).toBeCloseTo(17_430 * 0.25, 8);
    expect(yearOf(theirs, 2026).people[0].taxDetail!.incomeTax.tax).toBeCloseTo(17_430 * 0.2, 8);
  });

  it('salary growth from the settings', () => {
    const p = run(facts([alex], [income(alex.id)], { [alex.id]: 90 }), [row(SCEN, 'economic.salaryGrowth', 0.05)]);
    expect(yearOf(p, 2028).people[0].grossIncome).toBeCloseTo(60_000 * 1.05 * 1.05, 8);
  });

  it('gives each year its CPI index for today’s money: compounded year by year from the settings', () => {
    const p = run(f, [row(SCEN, 'economic.cpi', 0.05)]);
    expect(p.years.slice(0, 3).map((y) => y.cpiIndex)).toEqual([1, expect.closeTo(1.05, 12), expect.closeTo(1.05 * 1.05, 12)]);
    expect(run(f).years[2].cpiIndex).toBeCloseTo(1.02 * 1.02, 12);
  });

  it('warns about an override it can’t use', () => {
    const p = run(f, [row(SCEN, 'no.suchSetting', 1)]);
    expect(p.warnings).toEqual([expect.stringContaining('A settings override for no.suchSetting isn’t used')]);
  });
});

// ---------------------------------------------------------------- properties

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1_664_525 + 1_013_904_223) >>> 0) / 2 ** 32);
}

function randomFacts(seed: number): CaseFacts {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const clients = Array.from({ length: 1 + Math.floor(r() * 2) }, () =>
    person({ dateOfBirth: `${1945 + Math.floor(r() * 50)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`, sex: pick(['male', 'female'] as const) }));
  const types = ['employment', 'self_employment', 'partnership', 'company_dividend', 'other_taxable', 'other_tax_free', 'gift_received'] as const;
  const incomes = Array.from({ length: Math.floor(r() * 6) }, () => {
    const incomeType = pick(types);
    const start = r() < 0.5 ? null : 2026 + Math.floor(r() * 15);
    const frequency = pick(['weekly', 'monthly', 'quarterly', 'annual', 'one_off'] as const);
    return income(pick(clients).id, {
      incomeType, frequency, amount: Math.round(r() * 200_000 * 100) / 100 / (frequency === 'weekly' ? 52 : frequency === 'monthly' ? 12 : 1),
      startTaxYear: start, endTaxYear: frequency === 'one_off' ? start : r() < 0.5 ? null : (start ?? 2026) + Math.floor(r() * 20),
      escalationType: pick(['none', 'cpi', 'rpi', 'earnings', 'salary'] as const),
      employment: incomeType === 'employment' ? { bonusAmount: r() < 0.3 ? Math.round(r() * 20_000) : 0 } : null,
      selfEmployment: incomeType === 'self_employment' ? { usesTradingAllowance: r() < 0.5 } : null,
    });
  });
  return facts(clients, incomes, Object.fromEntries(clients.filter(() => r() < 0.5).map((c) => [c.id, 70 + Math.floor(r() * 30)])));
}

describe('properties of every projection', () => {
  it('the invariants hold for 200 random households', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const p = project(randomFacts(seed), scenario, { overrides: [] });
      const v = checkInvariants(p);
      expect(v, `seed ${seed}\n${formatViolations(v)}`).toEqual([]);
    }
  });

  it('is deterministic and leaves its input alone', () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect(checkDeterministic((f: CaseFacts) => project(f, scenario, { overrides: [] }), randomFacts(seed))).toEqual([]);
    }
  });

  it('net income is never negative and tax never exceeds income', () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const y of project(randomFacts(seed), scenario, { overrides: [] }).years) {
        for (const p of y.people) expect(p.tax).toBeLessThanOrEqual(p.grossIncome + 1e-9);
      }
    }
  });
});
