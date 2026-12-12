import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, OutgoingSaveSchema, project, resolveYearConfig, ScenarioEventSaveSchema,
  type Outgoing, type ScenarioEvent,
} from '@calc/core/cashflow';
import { makeCase, makeClient, makeIncome, makeOutgoing, makePerson, makeProfile, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-100: spending. Every amount here is worked out by hand from the rules in
// docs/superpowers/plans/2026-12-12-spending.md and the settings' CPI and RPI.

const household = makeClient({ name: 'Smith household' });
// Ann is 45 and Bob 49 on 6 April 2026
const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', isClient: true, sex: 'male', dateOfBirth: '1977-01-10' });
const model = makeCase(household.id, { name: 'Model', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const other = makeScenario(model.id, { name: 'Spend more', isBase: false });
// Bob dies at 80: his final year is 2056/57, the tax year he turns 80 (January 2057); Ann at 90
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 80 })];
// Ann's salary to 2040/41, so she retires in 2041/42; Bob's to 2043/44, so he retires in 2044/45
const salaries = [
  makeIncome(model, ann.id, { description: 'Ann salary', amount: 60_000, endTaxYear: 2040 }),
  makeIncome(model, bob.id, { description: 'Bob salary', amount: 40_000, endTaxYear: 2043 }),
];

const cfg = (y: number) => resolveYearConfig(y, { overrides: [], caseId: model.id, scenarioId: base.id }).values;
const cpi = (y: number) => cfg(y)['economic.cpi'] as number;
const rpi = (y: number) => cfg(y)['economic.rpi'] as number;
/** What 1 in 2026/27 money is by `year` at a yearly rate. */
const factor = (rate: (y: number) => number, year: number) => { let f = 1; for (let y = 2027; y <= year; y++) f *= 1 + rate(y); return f; };

function run(outgoings: Outgoing[], events: ScenarioEvent[] = [], scenario = base) {
  return project(
    { caseRecord: model, people: [ann, bob], profiles, incomes: salaries, outgoings },
    { id: scenario.id, caseId: model.id, isBase: scenario.isBase, events: events.filter((e) => e.scenarioId === scenario.id) },
    { overrides: [] },
  );
}
const spentIn = (p: ReturnType<typeof run>, year: number, id?: string) => {
  const y = p.years.find((x) => x.year === year)!;
  return (y.household.spendingItems ?? []).filter((i) => !id || i.outgoingId === id).reduce((t, i) => t + i.amount, 0);
};
const paidYears = (p: ReturnType<typeof run>, id: string) => p.years.filter((y) => (y.household.spendingItems ?? []).some((i) => i.outgoingId === id)).map((y) => y.year);

describe('spending in the projection (FAT-100)', () => {
  it('a joint regular item: rises with CPI from the base year, split equally, and comes out of the reserves', () => {
    const bills = makeOutgoing(model, { amount: 12_000 });
    const p = run([bills]);
    const none = run([]);
    expect(spentIn(p, 2026)).toBeCloseTo(12_000, 6);
    expect(spentIn(p, 2030)).toBeCloseTo(12_000 * factor(cpi, 2030), 6);
    const y = p.years[0];
    expect(y.household.spending).toBeCloseTo(12_000, 6);
    expect(y.household.outgoings).toBeCloseTo(12_000, 6);
    // half from each client's cash reserve
    const saved = (q: typeof p, id: string) => q.years[0].assets.find((a) => a.assetId === `cash-reserve:${id}`)!.contributions;
    expect(saved(none, ann.id) - saved(p, ann.id)).toBeCloseTo(6_000, 6);
    expect(saved(none, bob.id) - saved(p, bob.id)).toBeCloseTo(6_000, 6);
    expect(y.lines.find((l) => l.id === `2026:outgoing:spending:${bills.id}`)!.explanation).toBe(
      'Living costs, essential, from the start of the plan: £12,000.00 a year in 2026/27 money (the amount entered), rising with CPI. Split equally between the clients.',
    );
    expect(formatViolations(checkInvariants(p))).toBe('');
  });

  it('monthly amounts are a year’s worth; one person’s item comes from their reserve only', () => {
    const gym = makeOutgoing(model, { amount: 50, frequency: 'monthly', personId: bob.id, escalationType: 'none', isEssential: false });
    const p = run([gym]);
    const y = p.years[0];
    expect(spentIn(p, 2026)).toBeCloseTo(600, 6);
    expect(spentIn(p, 2035)).toBeCloseTo(600, 6);
    const line = y.lines.find((l) => l.id === `2026:outgoing:spending:${gym.id}`)!;
    expect(line.personId).toBe(bob.id);
    const none = run([]);
    const reserve = (q: typeof p, id: string) => q.years[0].assets.find((a) => a.assetId === `cash-reserve:${id}`)!.contributions;
    expect(reserve(none, ann.id) - reserve(p, ann.id)).toBeCloseTo(0, 6);
    expect(reserve(none, bob.id) - reserve(p, bob.id)).toBeCloseTo(600, 6);
  });

  it('a repeating purchase every 6 years, stopping at Bob’s 75 (the last is the year before)', () => {
    const car = makeOutgoing(model, { kind: 'repeating', amount: 25_000, everyYears: 6, personId: bob.id, endKind: 'age', endAge: 75, category: 'asset_purchases' });
    const p = run([car]);
    // Bob is 75 on 6 April 2052, so the last year paid is 2051/52: 2026, 2032, 2038, 2044, 2050
    expect(paidYears(p, car.id)).toEqual([2026, 2032, 2038, 2044, 2050]);
    expect(spentIn(p, 2032)).toBeCloseTo(25_000 * factor(cpi, 2032), 6);
  });

  it('one-off costs are paid once; RPI and CPI + a margin and a set rate rise as they say', () => {
    const kitchen = makeOutgoing(model, { kind: 'one_off', frequency: 'once', startKind: 'tax_year', startTaxYear: 2030, amount: 20_000, escalationType: 'rpi' });
    const fees = makeOutgoing(model, { amount: 2_000, escalationType: 'cpi_plus', escalationRate: 0.02, category: 'professional_fees' });
    const club = makeOutgoing(model, { amount: 1_000, escalationType: 'fixed', escalationRate: 0.05 });
    const p = run([kitchen, fees, club]);
    expect(paidYears(p, kitchen.id)).toEqual([2030]);
    expect(spentIn(p, 2030, kitchen.id)).toBeCloseTo(20_000 * factor(rpi, 2030), 6);
    expect(spentIn(p, 2028, fees.id)).toBeCloseTo(2_000 * factor((y) => cpi(y) + 0.02, 2028), 6);
    expect(spentIn(p, 2028, club.id)).toBeCloseTo(1_000 * 1.05 ** 2, 6);
  });

  it('starts at retirement (joint: when both have retired), at an age, or in a year; ends in a year', () => {
    const joint = makeOutgoing(model, { startKind: 'retirement' });
    const annOnly = makeOutgoing(model, { personId: ann.id, startKind: 'retirement' });
    const at60 = makeOutgoing(model, { startKind: 'age', startAge: 60, startAgePersonId: ann.id });
    const school = makeOutgoing(model, { startKind: 'tax_year', startTaxYear: 2028, endKind: 'tax_year', endTaxYear: 2030 });
    const p = run([joint, annOnly, at60, school]);
    expect(paidYears(p, joint.id)[0]).toBe(2044);
    expect(paidYears(p, annOnly.id)[0]).toBe(2041);
    // Ann is 60 on 6 April 2041 (born June 1980: 60 in June 2040, so 60 on 6 April 2041)
    expect(paidYears(p, at60.id)[0]).toBe(2041);
    expect(paidYears(p, school.id)).toEqual([2028, 2029, 2030]);
  });

  it('a step change at retirement, and the keep share after the first death', () => {
    const holidays = makeOutgoing(model, {
      amount: 8_000, isEssential: false,
      steps: [{ fromKind: 'retirement', fromTaxYear: null, fromAge: null, personId: null, amount: 9_000 }, { fromKind: 'age', fromTaxYear: null, fromAge: 75, personId: bob.id, amount: 4_000 }],
    });
    const food = makeOutgoing(model, { amount: 9_600, survivorShare: 0.7 });
    const p = run([holidays, food]);
    expect(spentIn(p, 2043, holidays.id)).toBeCloseTo(8_000 * factor(cpi, 2043), 6);
    expect(spentIn(p, 2044, holidays.id)).toBeCloseTo(9_000 * factor(cpi, 2044), 6);
    expect(spentIn(p, 2052, holidays.id)).toBeCloseTo(4_000 * factor(cpi, 2052), 6);
    // Bob's final year is 2056/57: paid in full that year, 70% from the next, all from Ann
    expect(spentIn(p, 2056, food.id)).toBeCloseTo(9_600 * factor(cpi, 2056), 6);
    expect(spentIn(p, 2057, food.id)).toBeCloseTo(9_600 * factor(cpi, 2057) * 0.7, 6);
    const item = p.years.find((y) => y.year === 2057)!;
    expect(item.lines.find((l) => l.id === `2057:outgoing:spending:${food.id}`)!.personId).toBe(ann.id);
    expect(formatViolations(checkInvariants(p))).toBe('');
  });

  it('ends at the first death; a yearly gift runs from its first year to its last', () => {
    const golf = makeOutgoing(model, { personId: bob.id, endKind: 'first_death' });
    const gift = makeOutgoing(model, {
      kind: 'gift', category: 'gifts_support', frequency: 'annual', startKind: 'tax_year', startTaxYear: 2027, endKind: 'tax_year', endTaxYear: 2029, escalationType: 'none', amount: 3_600,
      gift: { recipientPersonId: null, recipientName: 'Grandchildren', treatment: 'normal_expenditure' },
    });
    const p = run([golf, gift]);
    expect(paidYears(p, golf.id).at(-1)).toBe(2056);
    expect(paidYears(p, gift.id)).toEqual([2027, 2028, 2029]);
    expect(spentIn(p, 2028, gift.id)).toBe(3_600);
  });

  it('a scenario changes an item: a different amount, a later start, an earlier stop, or leaves it out', () => {
    const hols = makeOutgoing(model, { amount: 8_000 });
    const car = makeOutgoing(model, { amount: 5_000 });
    const club = makeOutgoing(model, { amount: 1_000 });
    const pets = makeOutgoing(model, { amount: 1_800 });
    const ev = (outgoingId: string, change: 'amount' | 'later_start' | 'earlier_stop' | 'left_out', year: number | null, amount: number | null = null) =>
      makeScenarioEvent(other, { eventType: 'spending_change', outgoingId, triggerKind: year == null ? null : 'tax_year', triggerValue: year, params: { change, amount } });
    const events = [ev(hols.id, 'amount', 2039, 10_000), ev(car.id, 'later_start', 2030), ev(club.id, 'earlier_stop', 2035), ev(pets.id, 'left_out', null)];
    const p = run([hols, car, club, pets], events, other);
    expect(spentIn(p, 2038, hols.id)).toBeCloseTo(8_000 * factor(cpi, 2038), 6);
    expect(spentIn(p, 2039, hols.id)).toBeCloseTo(10_000 * factor(cpi, 2039), 6);
    expect(paidYears(p, car.id)[0]).toBe(2030);
    expect(paidYears(p, club.id).at(-1)).toBe(2034);
    expect(paidYears(p, pets.id)).toEqual([]);
    // the base scenario doesn't see them
    const b = run([hols, car, club, pets], events, base);
    expect(paidYears(b, pets.id)[0]).toBe(2026);
    expect(spentIn(b, 2039, hols.id)).toBeCloseTo(8_000 * factor(cpi, 2039), 6);
  });

  it('spending more than income comes from the reserves, then shows as unfunded', () => {
    const big = makeOutgoing(model, { amount: 150_000 });
    const p = run([big]);
    const y = p.years[0];
    expect(y.household.unfundedShortfall).toBeGreaterThan(0);
    expect(formatViolations(checkInvariants(p))).toBe('');
  });

  it('warns when “at retirement” is read from State Pension age', () => {
    const p = project(
      { caseRecord: model, people: [ann, bob], profiles, incomes: [makeIncome(model, ann.id, { amount: 30_000 })], outgoings: [makeOutgoing(model, { startKind: 'retirement' })] },
      { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    );
    expect(p.warnings.some((w) => w.includes('earnings have no end year, so spending “at retirement” is taken from their State Pension age'))).toBe(true);
  });
});

describe('saving spending (FAT-100)', () => {
  const ok = { caseId: model.id, clientId: household.id, kind: 'regular', description: 'Bills', category: 'living_costs', isEssential: true, amount: 100, frequency: 'monthly', startKind: 'now', endKind: 'never', escalationType: 'cpi' } as const;
  const errors = (v: object) => { const r = OutgoingSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`); };

  it('checks what each kind needs', () => {
    expect(errors(ok)).toEqual([]);
    expect(errors({ ...ok, kind: 'repeating', frequency: 'annual' })).toEqual(['everyYears: Enter how often, in years']);
    expect(errors({ ...ok, kind: 'one_off', frequency: 'once' })).toEqual(['startTaxYear: Choose the tax year']);
    expect(errors({ ...ok, startKind: 'age', startAge: 60 })).toEqual(['startAgePersonId: Choose whose age']);
    expect(errors({ ...ok, startKind: 'tax_year', startTaxYear: 2030, endKind: 'tax_year', endTaxYear: 2029 })).toEqual(['endTaxYear: It can’t end before it starts']);
    expect(errors({ ...ok, escalationType: 'fixed' })).toEqual(['escalationRate: Enter the margin or rate']);
    expect(errors({ ...ok, kind: 'gift', frequency: 'once', startKind: 'tax_year', startTaxYear: 2030, gift: { treatment: 'pet' } })).toEqual(['gift.recipientName: Say who gets it']);
    expect(errors({ ...ok, kind: 'one_off', frequency: 'once', startKind: 'tax_year', startTaxYear: 2030, steps: [{ fromKind: 'tax_year', fromTaxYear: 2031, amount: 1 }] }))
      .toEqual(['steps: Only regular and repeating spending can change over time']);
  });

  it('a scenario’s change needs its year, except left out', () => {
    const e = { caseId: model.id, scenarioId: other.id, outgoingId: model.id, eventType: 'spending_change' } as const;
    expect(ScenarioEventSaveSchema.safeParse({ ...e, params: { change: 'left_out' } }).success).toBe(true);
    expect(ScenarioEventSaveSchema.safeParse({ ...e, params: { change: 'later_start' } }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...e, triggerKind: 'tax_year', triggerValue: 2030, params: { change: 'amount' } }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...e, triggerKind: 'tax_year', triggerValue: 2030, params: { change: 'amount', amount: 5_000 } }).success).toBe(true);
  });
});
