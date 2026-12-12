import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, LiabilitySaveSchema, levelPayment, project, ScenarioEventSaveSchema,
  type CashAccount, type Liability, type Property, type ScenarioEvent,
} from '@calc/core/cashflow';
import {
  makeCase, makeCashAccount, makeClient, makeIncome, makeLiability, makeOverride, makePerson, makeProfile, makeProperty, makeScenario, makeScenarioEvent,
} from './cashflow/fakeRepository';

// FAT-101: mortgages, loans and credit in the projection. The schedule itself is checked against the amortisation
// formula in cashflowLiabilitySchedule.test.ts; here, how it's paid and what changes it.

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', isClient: true, sex: 'male', dateOfBirth: '1977-01-10' });
const model = makeCase(household.id, { name: 'Model', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const downsize = makeScenario(model.id, { name: 'Downsize at 70', isBase: false });
// Bob dies at 80: his final year is 2056/57
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 80 })];
const salaries = [
  makeIncome(model, ann.id, { description: 'Ann salary', amount: 60_000, endTaxYear: 2040 }),
  makeIncome(model, bob.id, { description: 'Bob salary', amount: 40_000, endTaxYear: 2043 }),
];
const joint = [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }];
const home = makeProperty(model, ann.id, { name: 'Family home', propertyUse: 'main_residence', value: 450_000, owners: joint });
const saver = makeCashAccount(model, ann.id, { name: 'Offset saver', balance: 20_000, owners: joint });
const mortgage = (over: Partial<Liability> = {}) => makeLiability(model, ann.id, {
  category: 'mortgage', name: 'Mortgage on the family home', balance: 115_000, balanceAsAt: '2026-04-01', interestRate: 0.039,
  securedOnAssetId: home.id, repaymentType: 'repayment', termEnd: '2036-03-01', monthlyPayment: null, owners: joint, ...over,
});

function run(liabilities: Liability[], events: ScenarioEvent[] = [], scenario = base, extra: { properties?: Property[]; cashAccounts?: CashAccount[]; overrides?: ReturnType<typeof makeOverride>[] } = {}) {
  return project(
    { caseRecord: model, people: [ann, bob], profiles, incomes: salaries, properties: extra.properties ?? [home], cashAccounts: extra.cashAccounts ?? [], liabilities },
    { id: scenario.id, caseId: model.id, isBase: scenario.isBase, events: events.filter((e) => e.scenarioId === scenario.id) },
    { overrides: extra.overrides ?? [] },
  );
}
const reserveIn = (p: ReturnType<typeof run>, year: number, id: string) => p.years.find((y) => y.year === year)!.assets.find((a) => a.assetId === `cash-reserve:${id}`)!;
const debtIn = (p: ReturnType<typeof run>, year: number, id: string) => p.years.find((y) => y.year === year)!.liabilities.find((l) => l.liabilityId === id);
const change = (scenario: typeof base, liabilityId: string, year: number, params: Record<string, unknown>) =>
  makeScenarioEvent(scenario, { eventType: 'liability_change', liabilityId, triggerKind: 'tax_year', triggerValue: year, params });

describe('mortgages and loans in the projection (FAT-101)', () => {
  it('a joint repayment mortgage: twelve payments a year, half from each reserve, cleared at the term end', () => {
    const m = mortgage();
    const p = run([m]);
    const none = run([]);
    const pay = levelPayment(115_000, 0.039 / 12, 120);
    const y = debtIn(p, 2026, m.id)!;
    expect(y.repayments).toBeCloseTo(12 * pay, 6);
    expect(y.opening).toBe(115_000);
    expect(y.closing).toBeCloseTo(y.opening + y.interest - y.repayments, 6);
    expect(y.payers).toEqual(joint);
    expect(p.years[0].household.debtRepayments).toBeCloseTo(12 * pay, 6);
    expect(p.years[0].household.outgoings).toBeCloseTo(12 * pay, 6);
    for (const who of [ann.id, bob.id]) expect(reserveIn(none, 2026, who).contributions - reserveIn(p, 2026, who).contributions).toBeCloseTo(6 * pay, 6);
    expect(debtIn(p, 2035, m.id)!.closing).toBe(0);
    expect(debtIn(p, 2036, m.id)).toBeUndefined();
    const line = p.years[0].lines.find((l) => l.id === `2026:liability:${m.id}:repayments`)!;
    expect(line.explanation).toBe('Mortgage: £13,906.34 of monthly payments at 3.9%, of which £4,314.76 is interest. Owed £115,000.00 at the start of the year and £105,408.42 at the end. Paid from the borrowers’ cash reserves.');
    expect(formatViolations(checkInvariants(p))).toBe('');
  });

  it('selling the property repays the mortgage, with the charge inside the fixed period', () => {
    const m = mortgage({ fixedUntil: '2031-04-01', reversion: 'base', reversionMargin: 0.015, ercRate: 0.02 });
    const sale = makeScenarioEvent(downsize, { eventType: 'property_sale', propertyId: home.id, triggerKind: 'tax_year', triggerValue: 2029, params: { price: null, saleCostsRate: null } });
    const p = run([m], [sale], downsize);
    const y = debtIn(p, 2029, m.id)!;
    expect(y.detail!.lumpSum).toBeCloseTo(y.opening, 6);
    expect(y.detail!.earlyRepaymentCharge).toBeCloseTo(y.opening * 0.02, 6);
    expect(y.detail!.cleared).toBe('sale');
    expect(debtIn(p, 2030, m.id)).toBeUndefined();
    expect(formatViolations(checkInvariants(p))).toBe('');
    // moved with the home: not repaid
    const moved = run([m], [sale, change(downsize, m.id, 2028, { change: 'move_with_home' })], downsize);
    expect(debtIn(moved, 2029, m.id)!.detail!.lumpSum).toBe(0);
    expect(debtIn(moved, 2030, m.id)!.opening).toBeGreaterThan(0);
  });

  it('paying off in a scenario; from investments is paid from cash until Phase 6, with a warning', () => {
    const m = mortgage();
    const p = run([m], [change(downsize, m.id, 2030, { change: 'pay_off', paidFrom: 'investments' })], downsize);
    expect(debtIn(p, 2030, m.id)!.detail!.cleared).toBe('change');
    expect(p.warnings).toContain('Mortgage on the family home: paying from investments by the draw order comes in Phase 6, so it’s paid from cash for now.');
    // the base scenario doesn't see it
    expect(debtIn(run([m], [change(downsize, m.id, 2030, { change: 'pay_off', paidFrom: 'cash' })]), 2030, m.id)!.detail!.cleared).toBeUndefined();
  });

  it('an overpayment and a remortgage', () => {
    const m = mortgage();
    const p = run([m], [change(base, m.id, 2027, { change: 'overpay', amount: 10_000, paidFrom: 'cash' }), change(base, m.id, 2028, { change: 'remortgage', rate: 0.045 })]);
    expect(debtIn(p, 2027, m.id)!.detail!.lumpSum).toBe(10_000);
    expect(debtIn(p, 2028, m.id)!.detail!.rates).toEqual([0.045]);
  });

  it('after the fixed period it follows the base rate setting plus the margin', () => {
    const m = mortgage({ fixedUntil: '2027-04-01', reversion: 'base', reversionMargin: 0.015 });
    expect(debtIn(run([m]), 2027, m.id)!.detail!.rates).toEqual([0.0375 + 0.015]);
    const higher = run([m], [], base, { overrides: [makeOverride({ scope: 'global', key: 'economic.baseRate', value: 0.05 })] });
    expect(debtIn(higher, 2027, m.id)!.detail!.rates).toEqual([0.065]);
  });

  it('offset savings: the interest is on the balance less the account', () => {
    const m = mortgage({ offsetAssetId: saver.id });
    const off = run([m], [], base, { cashAccounts: [saver] });
    const y = debtIn(off, 2026, m.id)!;
    expect(y.interest).toBeLessThan(115_000 * 0.039);
    expect(y.detail!.regular).toBeCloseTo(12 * levelPayment(115_000, 0.039 / 12, 120), 6);
    expect(off.years[0].lines.find((l) => l.id === `2026:liability:${m.id}:repayments`)!.explanation).toContain('£20,000.00 of savings offset');
  });

  it('a loan from one reserve; a credit card cleared every month isn’t projected', () => {
    const car = makeLiability(model, bob.id, { category: 'car_finance', name: 'Car finance', balance: 12_000, monthlyPayment: 350, termEnd: '2029-03-01' });
    const card = makeLiability(model, ann.id, { category: 'credit_card', name: 'Credit card', balance: 2_400, clearedMonthly: true, monthlyPayment: null });
    const p = run([car, card]);
    const none = run([]);
    expect(debtIn(p, 2026, card.id)).toBeUndefined();
    expect(debtIn(p, 2026, car.id)!.payers).toEqual([{ personId: bob.id, share: 1 }]);
    expect(reserveIn(none, 2026, bob.id).contributions - reserveIn(p, 2026, bob.id).contributions).toBeCloseTo(4_200, 6);
    expect(reserveIn(none, 2026, ann.id).contributions - reserveIn(p, 2026, ann.id).contributions).toBeCloseTo(0, 6);
    expect(debtIn(p, 2028, car.id)!.detail!.finalPayment).toBeGreaterThan(0);
  });

  it('after a borrower dies, the surviving client pays', () => {
    const m = mortgage({ termEnd: '2066-03-01', balance: 300_000, owners: [{ personId: bob.id, share: 1 }] });
    const p = run([m]);
    expect(debtIn(p, 2056, m.id)!.payers).toEqual([{ personId: bob.id, share: 1 }]);
    expect(debtIn(p, 2057, m.id)!.payers).toEqual([{ personId: ann.id, share: 1 }]);
    expect(formatViolations(checkInvariants(p))).toBe('');
  });

  it('warns when a mortgage isn’t on a property in the case, or its balance is from another year', () => {
    const p = run([mortgage({ securedOnAssetId: null, balanceAsAt: '2025-01-01' })]);
    expect(p.warnings).toContain('Mortgage on the family home isn’t secured on a property in the case, so a sale doesn’t repay it. Choose the property it’s on.');
    expect(p.warnings.some((w) => w.startsWith('The Mortgage on the family home balance is at 1 January 2025'))).toBe(true);
  });
});

describe('saving a liability (FAT-101)', () => {
  const ids = { caseId: model.id, clientId: model.clientId };
  it('a mortgage needs its property, repayment type and term; part and part its interest-only part', () => {
    const r = LiabilitySaveSchema.safeParse({ ...ids, category: 'mortgage', name: 'M', balance: 1, balanceAsAt: '2026-04-01', interestRate: 0.04, owners: joint, repaymentType: 'part_and_part' });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['securedOnAssetId', 'termEnd', 'interestOnlyPart']));
  });
  it('a loan needs its payment unless a credit card is cleared every month', () => {
    const loan = { ...ids, category: 'personal_loan', name: 'Loan', balance: 1, balanceAsAt: '2026-04-01', interestRate: 0.04, owners: joint } as const;
    expect(LiabilitySaveSchema.safeParse(loan).success).toBe(false);
    expect(LiabilitySaveSchema.safeParse({ ...loan, category: 'credit_card', clearedMonthly: true }).success).toBe(true);
    expect(LiabilitySaveSchema.safeParse({ ...loan, clearedMonthly: true, monthlyPayment: 5 }).success).toBe(false);
  });
  it('a change: an overpayment needs an amount, a remortgage a rate, a payoff where it’s paid from', () => {
    const ev = { caseId: model.id, scenarioId: base.id, liabilityId: home.id, triggerValue: 2030, eventType: 'liability_change' } as const;
    expect(ScenarioEventSaveSchema.safeParse({ ...ev, params: { change: 'overpay', paidFrom: 'cash' } }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...ev, params: { change: 'remortgage' } }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...ev, params: { change: 'pay_off' } }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...ev, params: { change: 'move_with_home' } }).success).toBe(true);
  });
});
