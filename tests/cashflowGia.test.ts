import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, formatViolations, investmentAssetId, investmentYear, project, rebaseOnDeath, salesDue,
  InvestmentSaleParamsSchema, ScenarioEventSaveSchema,
  type CaseFacts, type InvestmentFacts, type InvestmentSaleFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-89: general investment accounts. The base cost is a section 104 pool
// (TCGA 1992 s104): a sale at the start of the year takes cost × sold ÷ value
// before the sale (s42), reinvested income adds to the pool (HMRC CG57707),
// and a share passing on death is rebased to its value then (s62). The yield
// is taxed as dividends; the gains are recorded here and taxed from FAT-91.
// Every figure is worked by hand: dividend allowance £500 and ordinary rate
// 10.75% in 2026/27, personal allowance £12,570.

const flat = () => 0;
const g = (growth: number, yieldRate = 0, charge = 0) => ({ growth, yield: yieldRate, charge });

describe('the cost pool', () => {
  it('a partial sale takes its proportional cost, the rest keeps the remainder', () => {
    // £100,000 with a £60,000 cost: selling £10,000 takes £6,000 of cost, a £4,000 gain
    const r = investmentYear({ value: 100_000, cost: 60_000 }, [{ saleId: 's', all: false, amount: 10_000 }], g(0), 0);
    expect(r.sales).toEqual([{ saleId: 's', requested: 10_000, sold: 10_000, cost: 6_000, gain: 4_000, capped: false }]);
    expect(r).toMatchObject({ invested: 90_000, closing: 90_000, closingCost: 54_000 });
  });

  it('a full sale takes the whole remaining cost', () => {
    const r = investmentYear({ value: 94_500, cost: 55_800 }, [{ saleId: 's', all: true }], g(0.05, 0.02), 0);
    expect(r.sales).toEqual([{ saleId: 's', requested: 94_500, sold: 94_500, cost: 55_800, gain: 38_700, capped: false }]);
    expect(r).toMatchObject({ invested: 0, income: 0, growth: 0, closing: 0, closingCost: 0 });
  });

  it('two sales in a year: each takes its share of what’s left, the same as one sale of both', () => {
    // £20,000 takes £10,000 of £50,000 (value £80,000, cost £40,000 left); then £30,000 takes £15,000
    const r = investmentYear({ value: 100_000, cost: 50_000 }, [{ saleId: 'a', all: false, amount: 20_000 }, { saleId: 'b', all: false, amount: 30_000 }], g(0), 0);
    expect(r.sales.map((s) => [s.cost, s.gain])).toEqual([[10_000, 10_000], [15_000, 15_000]]);
    expect(r.closingCost).toBe(25_000);
    const once = investmentYear({ value: 100_000, cost: 50_000 }, [{ saleId: 'x', all: false, amount: 50_000 }], g(0), 0);
    expect(once.sales[0].cost).toBe(25_000);
  });

  it('a sale bigger than the account sells what there is, and says so', () => {
    const r = investmentYear({ value: 100_000, cost: 70_000 }, [{ saleId: 's', all: false, amount: 150_000 }, { saleId: 't', all: false, amount: 1_000 }], g(0.05), 0);
    expect(r.sales[0]).toEqual({ saleId: 's', requested: 150_000, sold: 100_000, cost: 70_000, gain: 30_000, capped: true });
    expect(r.sales[1]).toEqual({ saleId: 't', requested: 1_000, sold: 0, cost: 0, gain: 0, capped: true });
    expect(r).toMatchObject({ closing: 0, closingCost: 0 });
  });

  it('a sale at a loss: the cost is more than the proceeds', () => {
    const r = investmentYear({ value: 40_000, cost: 50_000 }, [{ saleId: 's', all: false, amount: 8_000 }], g(0), 0);
    expect(r.sales[0]).toMatchObject({ cost: 10_000, gain: -2_000 });
  });

  it('reinvested income is a purchase: it adds to the cost; paid out, it doesn’t', () => {
    // £100,000, 5% total return of which 2% yield: £2,000 income, £5,000 growth
    const kept = investmentYear({ value: 100_000, cost: 60_000 }, [], g(0.05, 0.02), 0);
    expect(kept).toMatchObject({ income: 2_000, paidOut: 0, reinvested: 2_000, growth: 5_000, closing: 105_000, closingCost: 62_000 });
    const paid = investmentYear({ value: 100_000, cost: 60_000 }, [], g(0.05, 0.02), 1);
    expect(paid).toMatchObject({ income: 2_000, paidOut: 2_000, reinvested: 0, closing: 103_000, closingCost: 60_000 });
  });

  it('charges come off the value after growth and don’t change the cost', () => {
    const r = investmentYear({ value: 100_000, cost: 80_000 }, [], g(0.05, 0, 0.01), 0);
    expect(r).toMatchObject({ growth: 5_000, charges: 1_050, closing: 103_950, closingCost: 80_000 });
  });

  it('reconciles over a series of purchases (reinvested income) and sales', () => {
    // the opening cost plus every purchase equals the cost taken by every sale plus the closing cost; and at the end
    // the gains are the proceeds less that cost
    let state = { value: 250_000, cost: 180_000 };
    const plan: [number, 'all' | number | null][] = [[0, 12_000], [1, null], [2, 30_000], [3, 5_000], [4, null], [5, 'all']];
    let purchases = 0;
    let costTaken = 0;
    let proceeds = 0;
    let gains = 0;
    for (const [i, s] of plan) {
      const due = s == null ? [] : [s === 'all' ? { saleId: `s${i}`, all: true as const } : { saleId: `s${i}`, all: false as const, amount: s }];
      const r = investmentYear(state, due, g(i % 2 ? -0.08 : 0.07, 0.025, 0.004), 0);
      purchases += r.reinvested;
      for (const x of r.sales) { costTaken += x.cost; proceeds += x.sold; gains += x.gain; }
      expect(r.openingCost + r.reinvested).toBeCloseTo(r.sales.reduce((t, x) => t + x.cost, 0) + r.closingCost, 6);
      state = { value: r.closing, cost: r.closingCost };
    }
    expect(state).toEqual({ value: 0, cost: 0 });
    expect(180_000 + purchases).toBeCloseTo(costTaken, 6);
    expect(gains).toBeCloseTo(proceeds - costTaken, 6);
  });

  it('on death the share that passes is rebased to its value; the rest keeps its cost', () => {
    expect(rebaseOnDeath(40_000, 110_250, 0.5)).toBe(75_125);
    expect(rebaseOnDeath(40_000, 110_250, 1)).toBe(110_250);
  });
});

describe('sales due in a year', () => {
  const sale = (id: string, firstYear: number, params: Partial<InvestmentSaleFacts['params']>, sortOrder = 0): InvestmentSaleFacts => ({
    id, investmentId: 'i', firstYear, sortOrder, params: { sell: 'amount', amount: 1_000, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
  });

  it('once in its first year with no last year; each year to the last year with one, rising as chosen', () => {
    const once = sale('a', 2027, {});
    expect(salesDue([once], 2026, flat)).toEqual([]);
    expect(salesDue([once], 2027, flat)).toEqual([{ saleId: 'a', all: false, amount: 1_000 }]);
    expect(salesDue([once], 2028, flat)).toEqual([]);
    const yearly = sale('b', 2026, { endTaxYear: 2028, increase: 'fixed', increaseRate: 0.1 });
    expect(salesDue([yearly], 2028, flat)[0]).toMatchObject({ amount: expect.closeTo(1_210, 9) });
    expect(salesDue([yearly], 2029, flat)).toEqual([]);
    const cpi = sale('c', 2026, { endTaxYear: 2030, increase: 'cpi' });
    expect(salesDue([cpi], 2027, (k) => (k === 'economic.cpi' ? 0.02 : 0))[0]).toMatchObject({ amount: expect.closeTo(1_020, 9) });
  });

  it('in order: first year, then the order set, then id', () => {
    const due = salesDue([sale('z', 2026, {}, 1), sale('y', 2026, { sell: 'all', amount: null }, 0), sale('x', 2025, { endTaxYear: 2027 })], 2026, flat);
    expect(due.map((d) => d.saleId)).toEqual(['x', 'y', 'z']);
    expect(due[1]).toEqual({ saleId: 'y', all: true });
  });
});

describe('the sale event', () => {
  const base = { caseId: '00000000-0000-4000-8000-0000000000c1', scenarioId: '00000000-0000-4000-8000-0000000000d1', investmentId: '00000000-0000-4000-8000-0000000000e1', personId: null, sortOrder: 0 };
  it('an amount needs one; everything is once, with no amount or increase', () => {
    expect(InvestmentSaleParamsSchema.safeParse({ sell: 'amount', amount: 5_000, endTaxYear: 2030, increase: 'cpi', increaseRate: null }).success).toBe(true);
    expect(InvestmentSaleParamsSchema.safeParse({ sell: 'amount', amount: null, endTaxYear: null, increase: 'none', increaseRate: null }).success).toBe(false);
    expect(InvestmentSaleParamsSchema.safeParse({ sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null }).success).toBe(true);
    expect(InvestmentSaleParamsSchema.safeParse({ sell: 'all', amount: null, endTaxYear: 2030, increase: 'none', increaseRate: null }).success).toBe(false);
    expect(InvestmentSaleParamsSchema.safeParse({ sell: 'all', amount: null, endTaxYear: null, increase: 'cpi', increaseRate: null }).success).toBe(false);
  });
  it('the last year can’t be before the first', () => {
    const params = { sell: 'amount', amount: 5_000, endTaxYear: 2027, increase: 'none', increaseRate: null };
    expect(ScenarioEventSaveSchema.safeParse({ ...base, eventType: 'investment_sale', triggerValue: 2027, params }).success).toBe(true);
    expect(ScenarioEventSaveSchema.safeParse({ ...base, eventType: 'investment_sale', triggerValue: 2028, params }).success).toBe(false);
  });
});

// --- in the projection ---

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const salary = (personId: string, amount: number): ProjectIncome => ({
  id: `salary-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const gia = (id: string, value: number, baseCost: number, over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
  id, name: `GIA ${id}`, wrapper: 'gia', value, valueAsAt: '2026-06-01', growthRate: 0.05, annualCharge: null, baseCost, yieldRate: 0,
  incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }], ...over,
});
const saleEvent = (id: string, investmentId: string, firstYear: number, params: Partial<InvestmentSaleFacts['params']>): ScenarioChoice => ({
  id, eventType: 'investment_sale', statePensionId: null, dbPensionId: null, investmentId, triggerKind: 'tax_year', triggerValue: firstYear,
  params: { sell: 'amount', amount: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
});
const facts = (investments: InvestmentFacts[], incomes: ProjectIncome[] = [], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes, investments, ...over,
});
const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number, id: string) => yr(p, year).assets.find((a) => a.assetId === investmentAssetId(id))!;
const reserve = (p: Projection, year: number, pid = 'p1') => yr(p, year).assets.find((a) => a.assetId === cashReserveId(pid))!;
const who = (p: Projection, year: number, pid = 'p1') => yr(p, year).people.find((x) => x.personId === pid)!;
const line = (p: Projection, year: number, id: string) => yr(p, year).lines.find((l) => l.id === `${year}:${id}`);

describe('in the projection', () => {
  it('a sale: proceeds to the cash reserve, the gain recorded, reinvested dividends taxed and added to the cost', () => {
    // £100,000 (cost £60,000), 5% with a 2% yield, £10,000 sold in 2026/27: £6,000 of cost, a £4,000 gain;
    // £90,000 left earns £1,800 of dividends (reinvested) and grows £4,500 to £94,500; cost £54,000 + £1,800
    const p = run(facts([gia('g', 100_000, 60_000, { yieldRate: 0.02 })], [salary('p1', 30_000)]), [saleEvent('s', 'g', 2026, { amount: 10_000 })]);
    expect(asset(p, 2026, 'g')).toMatchObject({ opening: 100_000, transfersOut: 10_000, growth: 4_500, withdrawals: 0, closing: 94_500 });
    expect(asset(p, 2026, 'g').investment).toMatchObject({ openingCost: 60_000, closingCost: 55_800, income: 1_800, reinvested: 1_800, paidOut: 0 });
    expect(who(p, 2026).capitalGains).toEqual([{ investmentId: 'g', assetId: investmentAssetId('g'), saleId: 's', proceeds: 10_000, cost: 6_000, gain: 4_000 }]);
    expect(reserve(p, 2026).transfersIn).toBe(10_000);
    // £1,800 dividends within the basic rate band: £1,300 over the allowance at 10.75% = £139.75
    expect(who(p, 2026).taxDetail!.dividendTax!.tax).toBeCloseTo(139.75, 9);
    expect(line(p, 2026, 'asset:investment:g:sale:s')!.explanation).toContain('a gain of £4,000.00');
    // 2027/28: no sale; £1,890 income and £4,725 growth on £94,500; cost £57,690
    expect(asset(p, 2027, 'g')).toMatchObject({ opening: 94_500, transfersOut: 0, closing: 99_225 });
    expect(asset(p, 2027, 'g').investment!.closingCost).toBeCloseTo(57_690, 9);
    expect(who(p, 2027).capitalGains).toBeUndefined();
  });

  it('joint, income paid out: each owner’s share of the dividends and of a full sale', () => {
    // £100,000 (cost £40,000), 5% with a 3% yield paid out: £3,000 (£1,500 each), closing £102,000, cost unchanged;
    // then everything sold in 2027/28: £102,000 less £40,000, £31,000 each
    const f = facts([gia('j', 100_000, 40_000, { yieldRate: 0.03, incomeTreatment: 'distribute', owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] })], [], { people: [ann, bob] });
    const p = run(f, [saleEvent('all', 'j', 2027, { sell: 'all' })]);
    expect(asset(p, 2026, 'j')).toMatchObject({ withdrawals: 3_000, closing: 102_000 });
    expect(asset(p, 2026, 'j').investment!.closingCost).toBe(40_000);
    expect(line(p, 2026, 'income:investment-income:j:p2')?.amount).toBe(1_500);
    expect(asset(p, 2027, 'j')).toMatchObject({ transfersOut: 102_000, closing: 0 });
    for (const pid of ['p1', 'p2']) {
      expect(who(p, 2027, pid).capitalGains).toEqual([{ investmentId: 'j', assetId: investmentAssetId('j'), saleId: 'all', proceeds: 51_000, cost: 20_000, gain: 31_000 }]);
      expect(reserve(p, 2027, pid).transfersIn).toBe(51_000);
    }
    expect(asset(p, 2028, 'j')).toMatchObject({ opening: 0, closing: 0 });
  });

  it('a share passing on death is rebased to its value then', () => {
    // Ann's final year is 2027/28 (age 61): £100,000 at 5% is £110,250 then; her half is rebased, so the cost goes
    // from £40,000 to £20,000 + £55,125 = £75,125, all Bob's
    const f = facts([gia('j', 100_000, 40_000, { owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] })], [], {
      people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 61 }, { personId: 'p2', ageAtDeath: 90 }],
    });
    const p = run(f);
    expect(line(p, 2027, 'asset:investment:j:share-passes:p1')).toMatchObject({ label: 'Ann Smith’s share of GIA j passes to Bob Smith' });
    expect(asset(p, 2028, 'j').investment).toMatchObject({ openingCost: 75_125, owners: [{ personId: 'p2', share: 1 }] });
  });

  it('warns when a sale asks for more than there is, and sells what’s left', () => {
    const p = run(facts([gia('g', 10_000, 8_000, { growthRate: 0 })]), [saleEvent('s', 'g', 2026, { amount: 15_000 })]);
    expect(asset(p, 2026, 'g')).toMatchObject({ transfersOut: 10_000, closing: 0 });
    expect(p.warnings.some((w) => w.includes('asks for £15,000.00') && w.includes('only £10,000.00 is left'))).toBe(true);
  });

  it('uses the investment return setting when the account has no rate of its own', () => {
    const p = run(facts([gia('g', 100_000, 100_000, { growthRate: null })]));
    expect(asset(p, 2026, 'g')).toMatchObject({ growth: 5_000, closing: 105_000 });
    expect(asset(p, 2026, 'g').investment!.rateSource).toBe('setting');
  });
});
