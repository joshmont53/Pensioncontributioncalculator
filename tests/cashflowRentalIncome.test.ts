import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, project, propertyAssetId, propertyBusinessYear, rentalInYear, ratesFromConfig, resolveConfig,
  type CaseFacts, type LiabilityInput, type OverrideRow, type ProjectIncome, type ProjectPerson, type Projection, type PropertyFacts,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-78: properties and rental income in the projection. Figures worked by
// hand from the 2026/27 settings: allowance £12,570, basic rate band £37,700
// at 20%, higher rate 40%, Class 1 8% from £12,570; rental growth and
// property growth 3%; rental void months 0. Rental profit is taxed as
// non-savings income with no NI until FAT-79.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const scenario = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1980-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const alex = person('p1', 'Alex');
const jo = person('p2', 'Jo', { sex: 'male' });

let n = 0;
const salary = (personId: string, amount: number): ProjectIncome => ({
  id: `s${++n}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const rent = (propertyId: string, amount: number, over: Partial<ProjectIncome> & { voidMonths?: number | null; expenses?: number; rentARoom?: boolean } = {}): ProjectIncome => {
  const { voidMonths = null, expenses = 0, rentARoom = false, ...rest } = over;
  return {
    id: `r${++n}`, personId: null, incomeType: 'rental', description: null, amount, frequency: 'monthly', startTaxYear: null, endTaxYear: null,
    escalationType: 'rental', escalationRate: null, employment: null, selfEmployment: null,
    rental: { propertyAssetId: propertyId, voidMonths, annualExpenses: expenses, rentARoom }, ...rest,
  };
};
const property = (id: string, owners: PropertyFacts['owners'], over: Partial<PropertyFacts> = {}): PropertyFacts => ({
  id, name: `Flat ${id}`, propertyUse: 'buy_to_let', value: 200_000, valueAsAt: '2026-06-01', growthRate: null, jointTenancy: false, owners, ...over,
});
const facts = (people: ProjectPerson[], incomes: ProjectIncome[], properties: PropertyFacts[], ageAtDeath = 90): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
  people, profiles: people.map((p) => ({ personId: p.id, ageAtDeath })), incomes, properties,
});
const run = (f: CaseFacts, overrides: OverrideRow[] = []): Projection => {
  // the reserves earn nothing here, so the income is what each test sets up; reserve interest is FAT-109's tests
  const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST, ...overrides] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const personIn = (p: Projection, y: number, id: string) => year(p, y).people.find((x) => x.personId === id)!;

describe('rent less voids and expenses, taxed with other income (FAT-78)', () => {
  const f = facts([alex], [salary(alex.id, 30_000), rent('a', 1_000, { voidMonths: 1, expenses: 2_000 })], [property('a', [{ personId: alex.id, share: 1 }])]);
  const p = run(f);

  it('2026/27: £12,000 rent, £1,000 void, £2,000 expenses: £9,000 profit taxed at 20%, no NI on it', () => {
    const py = personIn(p, 2026, alex.id);
    const d = py.taxDetail!;
    expect(py.grossIncome).toBeCloseTo(39_000, 8);
    // salary (30,000 − 12,570) × 20% = 3,486; the £9,000 profit is property income, at the main rates in 2026/27: £1,800
    expect(d.incomeTax.tax).toBeCloseTo(17_430 * 0.2, 8);
    expect(d.propertyTax!.tax).toBeCloseTo(1_800, 8);
    expect(d.nationalInsurance.total).toBeCloseTo(17_430 * 0.08, 8); // the salary only
    expect(py.netIncome).toBeCloseTo(39_000 - 5_286 - 1_394.4, 8);
    const line = year(p, 2026).lines.find((l) => l.id.startsWith('2026:income:rental:'))!;
    expect(line).toMatchObject({ personId: alex.id, propertyId: 'a', assetId: propertyAssetId('a'), label: 'Rental profit: Flat a' });
    expect(line.amount).toBeCloseTo(9_000, 8);
    expect(line.explanation).toContain('less £1,000.00 for 1 void month (the rental’s own figure), less £2,000.00 of expenses: profit £9,000.00');
    expect(year(p, 2026).lines.find((l) => l.id === `2026:tax:${alex.id}:property-tax`)!.explanation)
      .toBe('On £9,000.00 of property income, at the main rates, after other income: £9,000.00 at 20%. No National Insurance on property income.');
  });

  it('2027/28: rent and expenses both rise 3% with rental growth', () => {
    // 12,360 − 1,030 − 2,060
    expect(year(p, 2027).lines.find((l) => l.id.startsWith('2027:income:rental:'))!.amount).toBeCloseTo(9_270, 8);
  });

  it('isn’t earnings: no State Pension qualifying year from rent alone', () => {
    const q = run(facts([alex], [rent('a', 2_000)], [property('a', [{ personId: alex.id, share: 1 }])]));
    expect(year(q, 2026).lines.some((l) => l.label === 'State Pension qualifying year')).toBe(false);
    expect(personIn(q, 2026, alex.id).taxDetail!.nationalInsurance.total).toBe(0);
  });

  it('void months come from the setting when the rental has none (economic.rentalVoidMonths)', () => {
    const o: OverrideRow = { id: 'o1', scope: 'case', caseId: CASE, scenarioId: null, key: 'economic.rentalVoidMonths', value: 2, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null };
    const q = run(facts([alex], [rent('a', 1_000)], [property('a', [{ personId: alex.id, share: 1 }])]), [o]);
    const line = year(q, 2026).lines.find((l) => l.id.startsWith('2026:income:rental:'))!;
    expect(line.amount).toBeCloseTo(10_000, 8);
    expect(line.explanation).toContain('for 2 void months (the rental void months setting)');
    // the default is no void
    expect(year(run(facts([alex], [rent('a', 1_000)], [property('a', [{ personId: alex.id, share: 1 }])])), 2026).lines.find((l) => l.id.startsWith('2026:income:rental:'))!.amount).toBeCloseTo(12_000, 8);
  });
});

describe('split by the owners’ shares (FAT-78)', () => {
  const f = facts([alex, jo], [salary(alex.id, 60_000), rent('a', 1_500, { expenses: 3_000 })], [property('a', [{ personId: alex.id, share: 0.7 }, { personId: jo.id, share: 0.3 }])]);
  const p = run(f);

  it('70/30: £15,000 profit, £10,500 to Alex at 40%, £4,500 to Jo inside the allowance', () => {
    const lines = year(p, 2026).lines.filter((l) => l.id.startsWith('2026:income:rental:'));
    expect(lines.map((l) => [l.personId, l.amount])).toEqual([[alex.id, 10_500], [jo.id, 4_500]]);
    expect(lines[0].explanation).toContain('Alex Smith’s 70% share');
    // Alex: salary £60,000 − £12,570 = £47,430: £37,700 × 20% + £9,730 × 40% = £11,432; the £10,500 share all at 40% = £4,200
    expect(personIn(p, 2026, alex.id).taxDetail!.incomeTax.tax).toBeCloseTo(11_432, 8);
    expect(personIn(p, 2026, alex.id).taxDetail!.propertyTax!.tax).toBeCloseTo(4_200, 8);
    expect(personIn(p, 2026, jo.id).tax).toBe(0);
    expect(personIn(p, 2026, jo.id).grossIncome).toBeCloseTo(4_500, 8);
    expect(year(p, 2026).household.externalIncome).toBeCloseTo(75_000, 8);
  });

  it('on death the share passes to the other owner, with its rent', () => {
    // Alex reaches 47 in 2027/28, their final year
    const f = facts([alex, jo], [rent('a', 1_000)], [property('a', [{ personId: alex.id, share: 0.5 }, { personId: jo.id, share: 0.5 }])]);
    const q = run({ ...f, profiles: [{ personId: alex.id, ageAtDeath: 47 }, { personId: jo.id, ageAtDeath: 90 }] });
    expect(year(q, 2027).lines.filter((l) => l.id.startsWith('2027:income:rental:')).map((l) => l.personId)).toEqual([alex.id, jo.id]);
    expect(year(q, 2027).lines.find((l) => l.id === `2027:asset:${propertyAssetId('a')}:share-passes:${alex.id}`)!.label).toBe('Alex Smith’s share of Flat a passes to Jo Smith');
    const after = year(q, 2028).lines.filter((l) => l.id.startsWith('2028:income:rental:'));
    expect(after.map((l) => l.personId)).toEqual([jo.id]);
    // 12,000 × 1.03²
    expect(after[0].amount).toBeCloseTo(12_000 * 1.03 * 1.03, 8);
  });

  it('a share owned by someone who isn’t a client isn’t projected, with a warning', () => {
    const kid = person('k', 'Kit', { isClient: false, dateOfBirth: '2010-01-01' });
    const q = run(facts([alex, kid], [rent('a', 1_000)], [property('a', [{ personId: alex.id, share: 0.5 }, { personId: kid.id, share: 0.5 }])]));
    expect(q.warnings).toContain('Kit Smith, who isn’t a client, owns 50% of Flat a: any rent on that share isn’t projected.');
    expect(year(q, 2026).lines.filter((l) => l.id.startsWith('2026:income:rental:')).map((l) => [l.personId, l.amount])).toEqual([[alex.id, 6_000]]);
  });

  it('a share in pennies with joint interest, all inside the allowance: no tax in any year', () => {
    // £1,100 a month, one void month, £2,400 expenses: £9,700 profit, 70/30, rising 3% a year; £60,000 joint at 4.5% (the preview household,
    // where a floating point crumb of allowance once went to dividends there weren't and stopped the projection)
    const acct = { id: 'c1', name: 'Saver', accountType: 'easy_access' as const, balance: 60_000, valueAsAt: '2026-06-01', interestRate: 0.045, isCashIsa: false,
      owners: [{ personId: alex.id, share: 0.5 }, { personId: jo.id, share: 0.5 }] };
    const q = run({ ...facts([alex, jo], [rent('a', 1_100, { voidMonths: 1, expenses: 2_400 })], [property('a', [{ personId: alex.id, share: 0.7 }, { personId: jo.id, share: 0.3 }])]), cashAccounts: [acct] });
    expect(personIn(q, 2026, alex.id).tax).toBe(0); // 6,790 + 1,350 inside £12,570
    expect(q.years.every((y) => y.people.every((p) => !p.taxDetail?.dividendTax))).toBe(true);
  });
});

describe('one property business: profits and losses together, losses carried forward (ITTOIA 2005 s264, ITA 2007 s118)', () => {
  it('a £2,000 loss in 2026/27 comes off the next year’s rental profit', () => {
    const f = facts([alex], [
      salary(alex.id, 20_000),
      rent('a', 500, { expenses: 8_000, escalationType: 'none', endTaxYear: 2026 }),
      rent('b', 1_000, { escalationType: 'none', startTaxYear: 2027 }),
    ], [property('a', [{ personId: alex.id, share: 1 }]), property('b', [{ personId: alex.id, share: 1 }])]);
    const p = run(f);
    // 2026/27: the loss adds nothing to income
    expect(personIn(p, 2026, alex.id).grossIncome).toBeCloseTo(20_000, 8);
    expect(personIn(p, 2026, alex.id).taxDetail!.incomeTax.tax).toBeCloseTo(7_430 * 0.2, 8);
    expect(year(p, 2026).lines.find((l) => l.id === `2026:note:${alex.id}:rental-loss`)!.amount).toBeCloseTo(2_000, 8);
    // 2027/28: £12,000 of rent with no expenses, so the property allowance gives £11,000 (FAT-79); less the £2,000 loss: £9,000
    // at the 24% property basic rate, after the £20,000 salary (£1,486)
    expect(personIn(p, 2027, alex.id).grossIncome).toBeCloseTo(32_000, 8);
    expect(personIn(p, 2027, alex.id).taxDetail!.incomeTax.tax).toBeCloseTo(1_486, 8);
    expect(personIn(p, 2027, alex.id).taxDetail!.propertyTax!.tax).toBeCloseTo(9_000 * 0.24, 8);
    expect(year(p, 2027).lines.find((l) => l.id === `2027:note:${alex.id}:property-allowance`)!.amount).toBeCloseTo(1_000, 8);
    expect(year(p, 2027).lines.find((l) => l.id === `2027:note:${alex.id}:rental-loss-used`)!.amount).toBeCloseTo(2_000, 8);
  });

  it('propertyBusinessYear', () => {
    expect(propertyBusinessYear(-500, 1_000)).toEqual({ profit: -500, lossUsed: 0, taxable: 0, lossCarriedForward: 1_500 });
    expect(propertyBusinessYear(600, 1_000)).toEqual({ profit: 600, lossUsed: 600, taxable: 0, lossCarriedForward: 400 });
    expect(propertyBusinessYear(5_000, 1_000)).toEqual({ profit: 5_000, lossUsed: 1_000, taxable: 4_000, lossCarriedForward: 0 });
  });
});

describe('the property itself (FAT-78)', () => {
  it('grows at the property growth setting, or its own rate; isn’t liquid', () => {
    const p = run(facts([alex], [], [property('a', [{ personId: alex.id, share: 1 }]), property('b', [{ personId: alex.id, share: 1 }], { growthRate: 0.025 })]));
    const a = year(p, 2026).assets.find((x) => x.assetId === propertyAssetId('a'))!;
    expect(a).toMatchObject({ liquid: false, opening: 200_000, personId: alex.id, label: 'Flat a' });
    expect(a.closing).toBeCloseTo(206_000, 8);
    expect(a.property).toMatchObject({ propertyId: 'a', propertyUse: 'buy_to_let', growthRate: 0.03, rateSource: 'setting' });
    const b = year(p, 2027).assets.find((x) => x.assetId === propertyAssetId('b'))!;
    expect(b.opening).toBeCloseTo(205_000, 8);
    expect(b.closing).toBeCloseTo(205_000 * 1.025, 8);
    expect(b.property!.rateSource).toBe('own');
  });

  it('rent with no property in the case isn’t projected, with a warning', () => {
    const p = run(facts([alex], [rent('gone', 1_000, { description: 'Old flat' })], []));
    expect(p.warnings).toContain('A rental income (“Old flat”) has no property in the case, so it isn’t projected.');
    expect(year(p, 2026).people[0].grossIncome).toBe(0);
  });
});

describe('rentalInYear', () => {
  const rates = ratesFromConfig(resolveConfig({ fromYear: 2026, toYear: 2028, overrides: [] }).years);
  const r = { amount: 900, frequency: 'monthly' as const, startTaxYear: 2027, endTaxYear: 2027, escalationType: 'none' as const, escalationRate: null,
    rental: { propertyAssetId: 'a', voidMonths: 1.5, annualExpenses: 1_200 } };
  it('is nil outside its years, and works out voids by the month', () => {
    expect(rentalInYear(r, 2026, 2026, rates)).toMatchObject({ rent: 0, voids: 0, expenses: 0, profit: 0 });
    // 10,800 − 10,800 × 1.5/12 − 1,200
    expect(rentalInYear(r, 2027, 2026, rates)).toMatchObject({ rent: 10_800, voids: 1_350, expenses: 1_200, profit: 8_250, voidSource: 'own' });
    expect(rentalInYear(r, 2028, 2026, rates).rent).toBe(0);
  });
});

describe('the property allowance and rent-a-room relief in the projection (FAT-79)', () => {
  const sole = (use: PropertyFacts['propertyUse'] = 'buy_to_let') => property('a', [{ personId: alex.id, share: 1 }], { propertyUse: use });
  const tax = (p: Projection, id = alex.id, y = 2026) => personIn(p, y, id).taxDetail!;
  const note = (p: Projection, what: string, id = alex.id, y = 2026) => year(p, y).lines.find((l) => l.id === `${y}:note:${id}:${what}`);

  it('£1,200 of rent and no expenses: partial relief, £200 taxed at 20%', () => {
    const p = run(facts([alex], [salary(alex.id, 30_000), rent('a', 100)], [sole()]));
    expect(tax(p).propertyTax!.propertyIncome).toBeCloseTo(200, 8);
    expect(tax(p).propertyTax!.tax).toBeCloseTo(40, 8);
    expect(note(p, 'property-allowance')!.explanation).toBe('£1,200.00 of rent with £0.00 of expenses. The £1,000.00 property allowance gives partial relief: the rent less the allowance, with no expenses, as that\'s more than the expenses (ITTOIA 2005 s783BH). Taxable: £200.00.');
    // cash received is the rent: gross income counts the whole £1,200
    expect(personIn(p, 2026, alex.id).grossIncome).toBeCloseTo(31_200, 8);
  });

  it('£960 of rent: full relief, nothing taxed', () => {
    const p = run(facts([alex], [salary(alex.id, 30_000), rent('a', 80)], [sole()]));
    expect(tax(p).propertyTax).toBeUndefined();
    expect(note(p, 'property-allowance')!.amount).toBeCloseTo(960, 8);
  });

  it('a lodger in the home: £7,200 with £500 of expenses, full rent-a-room relief', () => {
    const p = run(facts([alex], [salary(alex.id, 30_000), rent('a', 600, { expenses: 500, rentARoom: true })], [sole('main_residence')]));
    expect(tax(p).propertyTax).toBeUndefined();
    expect(note(p, 'rent-a-room')!.amount).toBeCloseTo(6_700, 8);
    expect(note(p, 'property-allowance')).toBeUndefined();
  });

  it('joint owners sharing a lodger’s rent: £3,750 each; £8,400 split 50/50 is £4,200 each, £450 taxed by the alternative method', () => {
    const home = property('a', [{ personId: alex.id, share: 0.5 }, { personId: jo.id, share: 0.5 }], { propertyUse: 'main_residence' });
    const p = run(facts([alex, jo], [rent('a', 700, { rentARoom: true })], [home]));
    for (const id of [alex.id, jo.id]) {
      expect(tax(p, id).propertyTax!.propertyIncome).toBeCloseTo(450, 8);
      expect(note(p, 'rent-a-room', id)!.explanation).toContain('The limit is £3,750.00 (halved, as another owner has the rent too); the alternative method');
    }
  });

  it('a room let in a buy-to-let isn’t rent-a-room: a warning, and the property allowance instead', () => {
    const p = run(facts([alex], [salary(alex.id, 30_000), rent('a', 600, { description: 'Room', rentARoom: true })], [sole()]));
    expect(p.warnings).toContain('A rental income (“Room”) is marked as a room in the owners’ home, but Flat a isn’t a main residence, so rent-a-room relief isn’t given.');
    expect(note(p, 'rent-a-room')).toBeUndefined();
    expect(tax(p).propertyTax!.propertyIncome).toBeCloseTo(6_200, 8);
  });
});

describe('the property rates from 2027/28 (FAT-79)', () => {
  // £45,000 salary, £20,000 rent with £5,000 of expenses rising 3% a year with the rent: 2027/28 profit £15,450.
  // Salary: £32,430 taxable at 20%. Property from £32,430: £5,270 at 24% and £10,180 at 44%.
  const f = (who: ProjectPerson) => facts([who], [salary(who.id, 45_000), rent('a', 20_000, { frequency: 'annual', expenses: 5_000 })], [property('a', [{ personId: who.id, share: 1 }])]);

  it('England, Wales and Northern Ireland: the property rates, after the salary', () => {
    const p = run(f(alex));
    const d = personIn(p, 2027, alex.id).taxDetail!;
    expect(d.incomeTax.tax).toBeCloseTo(6_486, 8);
    expect(d.propertyTax!.bands.map((b) => [b.amount, b.rate])).toEqual([[5_270, 0.24], [expect.closeTo(10_180, 8), 0.44], [0, 0.49]]);
    expect(d.propertyTax!.tax).toBeCloseTo(5_270 * 0.24 + 10_180 * 0.44, 8);
    expect(year(p, 2027).lines.find((l) => l.id === `2027:tax:${alex.id}:property-tax`)!.explanation).toContain('at the property rates (ITA 2007 s11CA), after other income and before savings and dividends (s16A)');
    expect(year(p, 2027).lines.find((l) => l.id === `2027:tax:${alex.id}:income-tax`)!.explanation).toContain('other than property income.');
  });

  it('a Scottish taxpayer: the main rates, as for their other income until Scottish tax is calculated', () => {
    const scot = person('p1', 'Alex', { taxResidency: 'scotland' });
    const d = personIn(run(f(scot)), 2027, scot.id).taxDetail!;
    expect(d.propertyTax!.tax).toBeCloseTo(5_270 * 0.2 + 10_180 * 0.4, 8);
  });
});

describe('rent as a gross yield on the property’s value (FAT-163)', () => {
  // the agreed example: 5% of £1,000,000 = £50,000; with 10% growth, 5% of £1,100,000 = £55,000 the next year
  const home = property('y', [{ personId: alex.id, share: 0.6 }, { personId: jo.id, share: 0.4 }], { value: 1_000_000, growthRate: 0.1 });
  const byYield = (over: Partial<ProjectIncome> = {}, expenses = 2_000) =>
    rent('y', 0, { frequency: 'annual', voidMonths: 1, expenses, escalationType: 'none', ...over, rental: { propertyAssetId: 'y', voidMonths: 1, annualExpenses: expenses, grossYield: 0.05 } });
  const line = (p: Projection, y: number, personId: string) => year(p, y).lines.find((l) => l.category === 'income' && l.personId === personId && l.propertyId === 'y')!;

  it('follows the value each year, with voids and expenses off it, split by the shares', () => {
    const p = run(facts([alex, jo], [byYield()], [home]));
    // 2026/27: £50,000 − £50,000 × 1/12 − £2,000 = £43,833.33; Alex 60%, Jo 40%
    expect(line(p, 2026, alex.id).amount).toBeCloseTo((50_000 - 50_000 / 12 - 2_000) * 0.6, 8);
    expect(line(p, 2026, jo.id).amount).toBeCloseTo((50_000 - 50_000 / 12 - 2_000) * 0.4, 8);
    expect(line(p, 2026, alex.id).explanation).toContain('Rent at a 5% gross yield on the £1,000,000.00 value at 6 April: £50,000.00');
    // 2027/28: £55,000 − £55,000 × 1/12 − £2,000 (no increase on the expenses)
    expect(line(p, 2027, alex.id).amount).toBeCloseTo((55_000 - 55_000 / 12 - 2_000) * 0.6, 8);
    // 2028/29: £60,500
    expect(line(p, 2028, jo.id).amount).toBeCloseTo((60_500 - 60_500 / 12 - 2_000) * 0.4, 8);
  });

  it('ignores the amount, and runs only in its years', () => {
    const p = run(facts([alex, jo], [byYield({ amount: 9_999, startTaxYear: 2027, endTaxYear: 2027 })], [home]));
    expect(line(p, 2026, alex.id)).toBeUndefined();
    expect(line(p, 2027, alex.id).amount).toBeCloseTo((55_000 - 55_000 / 12 - 2_000) * 0.6, 8);
    expect(line(p, 2028, alex.id)).toBeUndefined();
  });

  it('the escalation applies to the expenses only', () => {
    const rates = ratesFromConfig(resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years);
    const terms = { amount: 0, frequency: 'annual' as const, startTaxYear: null, endTaxYear: null, escalationType: 'cpi' as const, escalationRate: null,
      rental: { propertyAssetId: 'y', voidMonths: 0, annualExpenses: 1_000, grossYield: 0.04 } };
    const r = rentalInYear(terms, 2027, 2026, rates, 500_000);
    expect(r.rent).toBeCloseTo(20_000, 8);
    expect(r.expenses).toBeCloseTo(1_000 * (1 + rates('economic.cpi', 2027)), 8);
  });
});

/** An interest-only mortgage on a property (FAT-102): `interest` a year, at 5%. */
const mortgage = (propertyId: string, interest: number, owners: LiabilityInput['owners']): LiabilityInput => ({
  id: `m${++n}`, category: 'mortgage', name: `Mortgage on ${propertyId}`, balance: interest / 0.05, balanceAsAt: '2026-04-06', interestRate: 0.05,
  securedOnAssetId: propertyId, repaymentType: 'interest_only', interestOnlyPart: null, termEnd: '2050-03-01', fixedUntil: null, reversion: null,
  reversionMargin: null, reversionRate: null, monthlyPayment: null, overpayYearly: null, ercRate: null, offsetAssetId: null, clearedMonthly: false, owners,
});

describe('Section 24: finance costs on residential lets (FAT-80), from the mortgage interest (FAT-102)', () => {
  // 2026/27: allowance £12,570, basic rate 20%; 2027/28: property basic rate 24%. Rent and expenses with no increase.
  // The finance costs are the interest on an interest-only mortgage on the flat.
  const alone = [{ personId: alex.id, share: 1 }];
  const lets = (people: ProjectPerson[], incomes: ProjectIncome[], interest: number, over: Partial<PropertyFacts> = {}): CaseFacts => ({
    ...facts(people, incomes, [property('f', alone, over)]), liabilities: [mortgage('f', interest, alone)],
  });
  const annualRent = (amount: number, expenses: number) => rent('f', amount, { frequency: 'annual', escalationType: 'none', expenses });
  const taxLine = (p: Projection, y: number, id: string) => year(p, y).lines.find((l) => l.id === `${y}:tax:${id}:finance-cost-relief`);

  it('£30,000 salary, £18,000 rent, £2,000 expenses, £8,000 interest: £16,000 taxed, £8,000 × 20% = £1,600 off', () => {
    const p = run(lets([alex], [salary(alex.id, 30_000), annualRent(18_000, 2_000)], 8_000));
    const d = personIn(p, 2026, alex.id).taxDetail!;
    expect(d.propertyTax!.propertyIncome).toBeCloseTo(16_000, 9);
    // monthly interest summed: to the penny, not exactly
    expect(d.section24).toMatchObject({ limitedBy: 'costs', carriedForward: 0, rate: 0.2 });
    expect(d.section24!.financeCosts).toBeCloseTo(8_000, 6);
    expect(d.section24!.relieved).toBeCloseTo(8_000, 6);
    expect(d.section24!.applied).toBeCloseTo(1_600, 9);
    // 17,430 × 20% + 16,000 × 20% − 1,600
    expect(personIn(p, 2026, alex.id).tax - d.nationalInsurance.total).toBeCloseTo(3_486 + 3_200 - 1_600, 8);
    expect(taxLine(p, 2026, alex.id)!.amount).toBeCloseTo(-1_600, 9);
    expect(year(p, 2026).lines.find((l) => l.id === `2026:note:${alex.id}:finance-costs:f`)!.explanation).toContain('Not taken off the rent');
  });

  it('HMRC’s Example 4 in the projection: limited by the profits, the rest carried forward; the property basic rate from 2027/28', () => {
    // £36,000 salary, £20,000 rent, £7,000 expenses, £15,000 interest: profits £13,000, so £13,000 × 20% = £2,600 and £2,000 carried forward
    const p = run(lets([alex], [salary(alex.id, 36_000), annualRent(20_000, 7_000)], 15_000));
    const y1 = personIn(p, 2026, alex.id).taxDetail!.section24!;
    expect(y1).toMatchObject({ relievable: 15_000, relieved: 13_000, limitedBy: 'profits', carriedForward: 2_000 });
    expect(y1.applied).toBeCloseTo(2_600, 9);
    // 2027/28: £15,000 + £2,000 brought forward, still £13,000 of profits, at 24%: £3,120, and £4,000 carried forward
    const y2 = personIn(p, 2027, alex.id).taxDetail!.section24!;
    expect(y2).toMatchObject({ broughtForward: 2_000, relievable: 17_000, relieved: 13_000, carriedForward: 4_000, rate: 0.24 });
    expect(y2.applied).toBeCloseTo(3_120, 8);
  });

  it('uses finance costs brought forward from before the case', () => {
    const f = lets([alex], [salary(alex.id, 30_000), annualRent(18_000, 2_000)], 8_000);
    const p = run({ ...f, profiles: [{ personId: alex.id, ageAtDeath: 90, section24FinanceCostsBf: 3_000 }] });
    expect(personIn(p, 2026, alex.id).taxDetail!.section24).toMatchObject({ broughtForward: 3_000, relievable: 11_000, relieved: 11_000 });
    expect(personIn(p, 2026, alex.id).taxDetail!.section24!.applied).toBeCloseTo(2_200, 9);
  });

  it('splits a joint property’s finance costs by the owners’ shares', () => {
    const owners = [{ personId: alex.id, share: 0.6 }, { personId: jo.id, share: 0.4 }];
    const p = run({
      ...facts([alex, jo], [salary(alex.id, 30_000), salary(jo.id, 30_000), annualRent(30_000, 0)], [property('f', owners)]),
      liabilities: [mortgage('f', 10_000, owners)],
    });
    expect(personIn(p, 2026, alex.id).taxDetail!.section24!.financeCosts).toBeCloseTo(6_000, 9);
    expect(personIn(p, 2026, jo.id).taxDetail!.section24!.financeCosts).toBeCloseTo(4_000, 9);
  });

  it('commercial property: the interest is an ordinary expense, no reduction', () => {
    const p = run(lets([alex], [salary(alex.id, 30_000), annualRent(18_000, 2_000)], 8_000, { propertyUse: 'commercial' }));
    const d = personIn(p, 2026, alex.id).taxDetail!;
    expect(d.propertyTax!.propertyIncome).toBeCloseTo(8_000, 9);
    expect(d.section24).toBeUndefined();
  });

  it('the property allowance or expenses with the reduction: whichever gives less tax', () => {
    // £1,200 rent, no expenses. Allowance: £200 taxed, £40, no reduction. Expenses: £1,200 taxed, £240, less 20% of the finance costs
    const tax = (fc: number) => {
      const p = run(lets([alex], [salary(alex.id, 30_000), annualRent(1_200, 0)], fc));
      return { p, d: personIn(p, 2026, alex.id).taxDetail! };
    };
    // £900: expenses would be £240 − £180 = £60, more than £40: the allowance, and the costs are lost
    const a = tax(900);
    expect(a.d.propertyTax!.propertyIncome).toBeCloseTo(200, 9);
    expect(a.d.section24).toBeUndefined();
    expect(year(a.p, 2026).lines.some((l) => l.label === 'Finance costs not relieved')).toBe(true);
    // £1,100: £240 − £220 = £20, less than £40: expenses, with the reduction
    const b = tax(1_100);
    expect(b.d.propertyTax!.propertyIncome).toBeCloseTo(1_200, 9);
    expect(b.d.section24!.applied).toBeCloseTo(220, 9);
    expect(year(b.p, 2026).lines.some((l) => l.label === 'Property allowance not used')).toBe(true);
    // £1,000: £40 either way: expenses, so the costs aren't lost
    expect(tax(1_000).d.section24!.applied).toBeCloseTo(200, 9);
  });

  it('a main residence’s mortgage interest isn’t counted: a lodger’s room is rent-a-room', () => {
    const p = run(lets([alex], [salary(alex.id, 30_000), rent('f', 600, { rentARoom: true })], 9_000, { propertyUse: 'main_residence' }));
    expect(personIn(p, 2026, alex.id).taxDetail!.section24).toBeUndefined();
    expect(year(p, 2026).assets.find((a) => a.assetId === propertyAssetId('f'))!.property).toMatchObject({ mortgageInterest: 9_000, financeCosts: null });
  });

  it('only in years it’s let', () => {
    const p = run(lets([alex], [salary(alex.id, 30_000), { ...annualRent(18_000, 0), endTaxYear: 2026 }], 8_000));
    expect(personIn(p, 2026, alex.id).taxDetail!.section24).toBeDefined();
    expect(personIn(p, 2027, alex.id).taxDetail!.section24).toBeUndefined();
  });
});
