import { describe, expect, it } from 'vitest';
import {
  annuityFirstYearShare, annuityInYear, annuityRateFor, checkInvariants, dcPensionAssetId, formatViolations, project, ratesFromConfig, resolveConfig, ScenarioEventSaveSchema,
  withdrawFromPot, type CaseFacts, type ContributionFacts, type Outgoing, type DcAnnuityParams, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioDecisions,
} from '@calc/core/cashflow';

// FAT-200: buying an annuity from a DC pension, a scenario decision on the pot.

const CASE = '00000000-0000-4000-8000-0000000002a1';
const BASE = '00000000-0000-4000-8000-0000000002b1';
const OTHER = '00000000-0000-4000-8000-0000000002b2';
// Ann, born 1 April 1957: 65 on 6 April 2022, 70 on 6 April 2027; Bob, her husband
const ann: ProjectPerson = { id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1957-04-01', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null };
const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1955-01-01', sex: 'male' };
const pot = { id: 'pot', personId: 'p1', provider: 'Acme', fundValue: 200_000, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
const params = (over: Partial<DcAnnuityParams> = {}): DcAnnuityParams => ({
  portion: 'all', portionAmount: null, portionPercent: null, taxFreeCash: 'max', taxFreeCashAmount: null, increase: 'none', increaseRate: null, rate: null,
  provider: null, frequency: 'monthly', timing: 'advance', guaranteeYears: 0, jointLifePersonId: null, jointLifeRate: null, charge: 'none', chargeAmount: null, chargePercent: null, ...over,
});
type Ev = NonNullable<ScenarioDecisions['events']>[number];
const annuity = (over: Partial<DcAnnuityParams> = {}, when: { kind: 'age' | 'tax_year'; value: number } = { kind: 'age', value: 70 }, id = 'buy'): Ev => ({
  id, eventType: 'dc_annuity', statePensionId: null, dbPensionId: null, dcPensionId: 'pot', triggerKind: when.kind, triggerValue: when.value, sortOrder: 9, params: params(over),
} as Ev);
const ufpls = (age: number, amount: number, id = 'uf'): Ev => ({
  id, eventType: 'dc_ufpls', statePensionId: null, dbPensionId: null, dcPensionId: 'pot', triggerKind: 'age', triggerValue: age, sortOrder: 0,
  params: { annualAmount: amount, endAge: null, increase: 'none', increaseRate: null },
} as Ev);
const run = (events: Ev[], over: Partial<CaseFacts> = {}, scenarioId = BASE): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann, bob],
    profiles: [{ personId: 'p1', ageAtDeath: 95 }, { personId: 'p2', ageAtDeath: 95 }], incomes: [], dcPensions: [pot], ...over,
  };
  const p = project(f, { id: scenarioId, caseId: CASE, isBase: scenarioId === BASE, events }, { overrides: [{ id: 'cash', scope: 'case', caseId: CASE, scenarioId: null, key: 'economic.cashReturn', value: 0, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null }] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const spending = (amount: number): Outgoing => ({
  id: 'o', ownerId: 'x', caseId: CASE, clientId: CASE, kind: 'regular', description: 'Living costs', category: 'living_costs', isEssential: true, personId: null, amount, frequency: 'annual',
  everyYears: null, startKind: 'now', startTaxYear: null, startAge: null, startAgePersonId: null, endKind: 'never', endTaxYear: null, endAge: null, endAgePersonId: null,
  escalationType: 'none', escalationRate: null, survivorShare: null, gift: null, steps: [], createdAt: '2026-04-06T00:00:00Z', updatedAt: '2026-04-06T00:00:00Z',
});
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const potYear = (p: Projection, y: number) => year(p, y).assets.find((a) => a.assetId === dcPensionAssetId('pot'))!;
const annuityPaid = (p: Projection, y: number) => year(p, y).lines.filter((l) => l.category === 'income' && l.annuityId?.startsWith('bought:')).reduce((t, l) => t + l.amount, 0);
const rates = ratesFromConfig(resolveConfig({ fromYear: 2026, toYear: 2060, overrides: [], caseId: CASE, scenarioId: BASE, levels: ['global', 'case', 'scenario'] }).years);

describe('the annuity rate from Settings', () => {
  it('by age, level or rising, read along the line between two ages', () => {
    expect(annuityRateFor(70, 'level', 2030, rates).rate).toBeCloseTo(0.084, 10);
    expect(annuityRateFor(70, 'rising', 2030, rates).rate).toBeCloseTo(0.059, 10);
    expect(annuityRateFor(72, 'level', 2030, rates).rate).toBeCloseTo(0.084 + (0.098 - 0.084) * 0.4, 10);
    expect(annuityRateFor(50, 'level', 2030, rates).rate).toBeCloseTo(0.058, 10); // under 55: the 55 rate
    expect(annuityRateFor(90, 'rising', 2030, rates).rate).toBeCloseTo(0.113, 10); // over 85: the 85 rate
    expect(annuityRateFor(72, 'level', 2030, rates).text).toBe('the level rate at 72, read between 70 and 75');
  });
});

describe('payments in the first year', () => {
  it('in advance: all of it; monthly in arrears: 11 payments; yearly in arrears: none', () => {
    expect(annuityFirstYearShare('monthly', 'advance')).toBe(1);
    expect(annuityFirstYearShare('annual', 'advance')).toBe(1);
    expect(annuityFirstYearShare('monthly', 'arrears')).toBeCloseTo(11 / 12, 12);
    expect(annuityFirstYearShare('annual', 'arrears')).toBe(0);
  });
  it('is paid from its tax year, rising from the next', () => {
    const a = { id: 'b', personId: 'p1', provider: 'Acme', annualAmount: 12_000, amountAsAt: '2030-04-06', increaseType: 'rpi' as const, increaseRate: null, increaseCap: null, endDate: null, bought: { taxYear: 2030, firstYearShare: 11 / 12, payment: 'monthly in arrears' } };
    expect(annuityInYear(a, 2029, rates, 2026).amount).toBe(0);
    expect(annuityInYear(a, 2030, rates, 2026).amount).toBeCloseTo(11_000, 6);
    expect(annuityInYear(a, 2031, rates, 2026).amount).toBeCloseTo(12_000 * (1 + rates('economic.rpi', 2031)), 6);
  });
});

describe('the pot step', () => {
  it('uses uncrystallised money first, and pays tax-free cash only on it', () => {
    const w = withdrawFromPot({ crystallised: 40_000, uncrystallised: 60_000 }, [{ kind: 'annuity', planId: 'b', portion: { kind: 'amount', amount: 80_000 }, taxFreeCash: { kind: 'max' } }], null);
    expect(w.steps[0].annuity).toEqual({ potValue: 100_000, purchase: 65_000, fromUncrystallised: 60_000, fromCrystallised: 20_000, taxFreeMax: 15_000 });
    expect(w.taxFree).toBe(15_000);
    expect(w.taxable).toBe(0);
    // the tax-free cash is paid to her; the rest goes to the provider, a transfer out rather than a withdrawal
    expect(w.flows.withdrawals).toEqual({ crystallised: 0, uncrystallised: 15_000 });
    expect(w.flows.annuityPurchase).toEqual({ crystallised: 20_000, uncrystallised: 45_000 });
  });
  it('a chosen amount of tax-free cash is cut to the most the money can pay', () => {
    const w = withdrawFromPot({ crystallised: 0, uncrystallised: 100_000 }, [{ kind: 'annuity', planId: 'b', portion: { kind: 'all' }, taxFreeCash: { kind: 'amount', amount: 40_000 } }], null);
    expect(w.taxFree).toBe(25_000);
  });
  it('is taken before the year’s other withdrawals', () => {
    const w = withdrawFromPot({ crystallised: 0, uncrystallised: 100_000 }, [
      { kind: 'ufpls', planId: 'u', amount: 10_000 },
      { kind: 'annuity', planId: 'b', portion: { kind: 'percent', share: 0.5 }, taxFreeCash: { kind: 'none' } },
    ], null);
    expect(w.steps.map((s) => [s.step.kind, s.amount])).toEqual([['annuity', 50_000], ['ufpls', 10_000]]);
  });
});

describe('buying an annuity in the projection', () => {
  it('uses the pot as projected on the day: after contributions and earlier draws', () => {
    // a part-time job to 2026/27 with £5,000 in by the employer, £8,000 a year drawn from 66, then the rest buys an annuity at 70
    const job: ProjectIncome = {
      id: 'job', personId: 'p1', incomeType: 'employment', description: null, amount: 20_000, frequency: 'annual', startTaxYear: null, endTaxYear: 2026,
      escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
    };
    const contribution: ContributionFacts = {
      id: 'c', personId: 'p1', assetId: 'pot', employmentIncomeId: 'job', method: 'employer_only', employeeBasis: null, employeeValue: null, employeeAmountIsNet: false,
      employerBasis: 'amount', employerValue: 5_000, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    };
    const p = run([ufpls(66, 8_000), annuity()], { contributions: [contribution], incomes: [job] });
    const bought = p.boughtAnnuities![0];
    expect(bought.taxYear).toBe(2027);
    expect(bought.used).toBeCloseTo(potYear(p, 2026).closing, 6);
    expect(potYear(p, 2026).contributions).toBe(5_000);
    expect(bought.used).toBeCloseTo(200_000 + 5_000 - 8_000, 6); // at 0% growth
  });

  it('pays the most tax-free cash: 25%, within the Lump Sum Allowance', () => {
    expect(run([annuity()]).boughtAnnuities![0].taxFreeCash).toBeCloseTo(50_000, 6);
    // £260,000 of the £268,275 allowance used before: only £8,275 is tax-free; the rest buys the annuity
    const p = run([annuity()], { profiles: [{ personId: 'p1', ageAtDeath: 95, lsaUsed: 260_000 }, { personId: 'p2', ageAtDeath: 95 }] });
    expect(p.boughtAnnuities![0].taxFreeCash).toBeCloseTo(8_275, 6);
    expect(p.boughtAnnuities![0].purchasePrice).toBeCloseTo(200_000 - 8_275, 6);
  });

  it('a partial annuity leaves the rest invested, and its withdrawals carry on', () => {
    const p = run([ufpls(70, 5_000), annuity({ portion: 'percent', portionPercent: 0.25, taxFreeCash: 'none' })]);
    expect(p.boughtAnnuities![0].used).toBeCloseTo(50_000, 6); // 25% of £200,000, before the year's UFPLS
    expect(potYear(p, 2027).closing).toBeCloseTo(145_000, 6);
    expect(potYear(p, 2028).closing).toBeCloseTo(140_000, 6);
  });

  it('all of it ends the pot’s other withdrawals, and nothing is drawn from it after', () => {
    // and £30,000 of spending a year, which the shortfall funding can't take from the money used
    const p = run([ufpls(66, 8_000), ufpls(72, 3_000, 'late'), annuity()], { outgoings: [spending(30_000)] });
    expect(p.warnings.some((w) => w.includes('isn’t used: the whole pot buys an annuity in 2027/28'))).toBe(true);
    expect(potYear(p, 2026).withdrawals).toBeGreaterThanOrEqual(8_000);
    for (const y of p.years.filter((x) => x.year >= 2027)) {
      expect(potYear(p, y.year).closing).toBe(0);
      expect(potYear(p, y.year).withdrawals).toBe(y.year === 2027 ? p.boughtAnnuities![0].taxFreeCash : 0);
    }
  });

  it('pays level or rising with RPI, monthly in arrears: 11 payments, then 12 rising', () => {
    const p = run([annuity({ increase: 'rpi', frequency: 'monthly', timing: 'arrears' })]);
    const b = p.boughtAnnuities![0];
    expect(b.rate).toBeCloseTo(0.059, 10);
    expect(b.annualAmount).toBeCloseTo(150_000 * 0.059, 6);
    expect(annuityPaid(p, 2027)).toBeCloseTo(b.annualAmount * 11 / 12, 6);
    expect(annuityPaid(p, 2028)).toBeCloseTo(b.annualAmount * (1 + rates('economic.rpi', 2028)), 6);
    const level = run([annuity()]);
    expect(annuityPaid(level, 2030)).toBeCloseTo(annuityPaid(level, 2027), 6);
  });

  it('is shown in the year: the purchase with its audit, and the tax-free cash', () => {
    const p = run([annuity({ increase: 'rpi' })]);
    const lines = year(p, 2027).lines;
    const e = lines.find((l) => l.category === 'event' && l.label === 'Buys an annuity: Acme')!;
    expect(e.explanation).toContain('£200,000.00 of the pot used');
    expect(e.explanation).toContain('tax-free cash £50,000.00');
    expect(e.explanation).toContain('purchase price £150,000.00 at 5.9%');
    expect(e.explanation).toContain('buys £8,850.00 a year, rising with RPI, paid monthly in advance');
    expect(lines.find((l) => l.id === '2027:income:dc-tax-free-cash:pot')!.amount).toBeCloseTo(50_000, 6);
    expect(p.warnings.some((w) => w.includes('money purchase annual allowance'))).toBe(false); // a lifetime annuity doesn't trigger it
  });

  it('stores the joint-life pension and the guarantee for Phase 8', () => {
    const p = run([annuity({ rate: 0.06, guaranteeYears: 10, jointLifePersonId: 'p2', jointLifeRate: 0.5 })]);
    expect(p.boughtAnnuities![0]).toMatchObject({ guaranteeYears: 10, jointLifePersonId: 'p2', jointLifeRate: 0.5, rate: 0.06 });
    // said in her last year, as for an annuity already in payment
    expect(p.years.some((y) => y.lines.some((l) => l.label === 'Joint-life annuity' && l.annuityId === 'bought:buy' && !!l.explanation?.includes('50% on to Bob Smith')))).toBe(true);
  });

  it('isn’t bought before the pot can be drawn on, or before the projection', () => {
    const young = { ...ann, dateOfBirth: '1980-01-01' };
    const p = run([annuity({}, { kind: 'age', value: 50 })], { people: [young, bob] });
    expect(p.boughtAnnuities).toBeUndefined();
    expect(p.warnings.some((w) => w.includes('isn’t bought: the pension can’t be drawn on in 2030/31'))).toBe(true);
    const past = run([annuity({}, { kind: 'age', value: 65 })]);
    expect(past.boughtAnnuities).toBeUndefined();
    expect(past.warnings.some((w) => w.includes('is before the projection'))).toBe(true);
  });

  it('can be bought in a tax year instead of at an age', () => {
    expect(run([annuity({}, { kind: 'tax_year', value: 2030 })]).boughtAnnuities![0]).toMatchObject({ taxYear: 2030, ageAtPurchase: 73 });
  });

  it('changing scenario B’s purchase never changes scenario A or the facts', () => {
    const facts = { dcPensions: [Object.freeze({ ...pot })] };
    const a1 = run([annuity()], facts, BASE);
    run([annuity({ portion: 'percent', portionPercent: 0.5 }, { kind: 'age', value: 75 })], facts, OTHER);
    const a2 = run([annuity()], facts, BASE);
    expect(a2.years).toEqual(a1.years);
    expect(facts.dcPensions[0]).toEqual(pot);
  });
});

describe('the decision’s rules', () => {
  const save = (over: Partial<DcAnnuityParams>, trigger: { triggerKind: 'age' | 'tax_year'; triggerValue: number } = { triggerKind: 'age', triggerValue: 70 }) =>
    ScenarioEventSaveSchema.safeParse({ caseId: CASE, scenarioId: BASE, personId: CASE, eventType: 'dc_annuity', dcPensionId: CASE, ...trigger, params: params(over) });
  const messages = (r: ReturnType<typeof save>) => (r.success ? [] : r.error.issues.map((i) => i.message));
  it('a fixed increase, a guarantee or joint life needs the quoted rate', () => {
    expect(save({}).success).toBe(true);
    expect(messages(save({ increase: 'fixed', increaseRate: 0.03 }))).toContain('Enter the quoted rate: Settings’ rates are level or rising with RPI or CPI');
    expect(messages(save({ guaranteeYears: 5 }))).toContain('Enter the quoted rate: Settings’ rates have no guarantee');
    expect(messages(save({ jointLifePersonId: 'p2', jointLifeRate: 0.5 }))).toContain('Enter the quoted rate: Settings’ rates are single life');
    expect(save({ jointLifePersonId: 'p2', jointLifeRate: 0.5, rate: 0.05, guaranteeYears: 5 }).success).toBe(true);
  });
  it('an age from 40 to 100 or a tax year; a guarantee of none, 5 or 10 years', () => {
    expect(messages(save({}, { triggerKind: 'age', triggerValue: 30 }))).toContain('The age must be 40 or more');
    expect(save({}, { triggerKind: 'tax_year', triggerValue: 2035 }).success).toBe(true);
    expect(messages(save({ guaranteeYears: 7, rate: 0.05 }))).toContain('The guarantee period must be none, 5 or 10 years');
  });
  it('amounts go with their choice', () => {
    expect(messages(save({ portion: 'amount' }))).toContain('Enter the amount');
    expect(messages(save({ taxFreeCash: 'amount' }))).toContain('Enter the tax-free cash');
    expect(messages(save({ charge: 'percent' }))).toContain('Enter the charge');
    expect(messages(save({ jointLifePersonId: CASE, rate: 0.05, jointLifeRate: 0.5 }))).toContain('Choose someone else');
  });
});
