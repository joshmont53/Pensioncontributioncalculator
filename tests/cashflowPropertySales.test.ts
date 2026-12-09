import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, formatViolations, privateResidenceRelief, project, propertyAssetId, propertyBaseCost, propertySale,
  PropertySaleParamsSchema, PropertySaveSchema, ScenarioEventSaveSchema,
  type CaseFacts, type ProjectIncome, type ProjectPerson, type Projection, type PropertyFacts, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-90: property sales and private residence relief (TCGA 1992 ss222–223, HMRC HS283), agreed with the adviser on
// 2026-12-09. A sale is of the whole property at the start of its tax year: the projected value (or a price entered),
// less sale costs (2% by default), to the owners' cash reserves by their shares. The gain is the net proceeds less the
// base cost (purchase price + costs + improvements), less private residence relief, split by the owners' shares; it's
// taxed from FAT-91. Every figure is worked by hand; day counts were checked with Python's date arithmetic.

const flat = () => 0;

describe('private residence relief', () => {
  const at2030 = { disposalDate: '2030-04-06', finalPeriodMonths: 9 };

  it('a main residence with no periods is the main home throughout: all of the gain', () => {
    expect(privateResidenceRelief({ use: 'main_residence', purchaseDate: null, periods: [], ...at2030 })).toMatchObject({ basis: 'main_residence', fraction: 1 });
  });

  it('any other use with no periods: none', () => {
    for (const use of ['buy_to_let', 'second_home', 'holiday_let', 'commercial', 'land', 'overseas'] as const) {
      expect(privateResidenceRelief({ use, purchaseDate: '2010-04-06', periods: [], ...at2030 })).toMatchObject({ basis: 'none', fraction: 0 });
    }
  });

  it('lived in for the first five years of twenty, then let: those years and the final 9 months', () => {
    // owned 6 April 2010 to 6 April 2030: 7,305 days; lived in to 6 April 2015: 1,826 days; final 9 months from
    // 6 July 2029: 274 days. Relief 2,100 ÷ 7,305 = 28.747%
    const r = privateResidenceRelief({ use: 'buy_to_let', purchaseDate: '2010-04-06', periods: [{ fromDate: '2010-04-06', toDate: '2015-04-06' }], ...at2030 });
    expect(r).toMatchObject({ basis: 'periods', ownedDays: 7_305, occupiedDays: 1_826, finalPeriodDays: 274 });
    expect(r.fraction).toBeCloseTo(2_100 / 7_305, 12);
  });

  it('the final period is counted once where it was lived in anyway', () => {
    // owned from 6 April 2020 (3,652 days); lived in to 6 October 2029 (3,470 days), so the final 9 months from
    // 6 July 2029 add only 6 October 2029 to 6 April 2030: 182 days. 3,652 ÷ 3,652: all relieved
    const r = privateResidenceRelief({ use: 'main_residence', purchaseDate: '2020-04-06', periods: [{ fromDate: '2020-04-06', toDate: '2029-10-06' }], ...at2030 });
    expect(r).toMatchObject({ ownedDays: 3_652, occupiedDays: 3_470, finalPeriodDays: 182, fraction: 1 });
  });

  it('a period to the sale (no end) runs to the disposal date', () => {
    const r = privateResidenceRelief({ use: 'second_home', purchaseDate: '2010-04-06', periods: [{ fromDate: '2025-04-06', toDate: null }], ...at2030 });
    // lived in 6 April 2025 to 6 April 2030: 1,826 days of 7,305; the final period is inside it
    expect(r).toMatchObject({ occupiedDays: 1_826, finalPeriodDays: 0 });
    expect(r.fraction).toBeCloseTo(1_826 / 7_305, 12);
  });

  it('the final period follows its setting', () => {
    const period = { use: 'buy_to_let' as const, purchaseDate: '2010-04-06', periods: [{ fromDate: '2010-04-06', toDate: '2015-04-06' }], disposalDate: '2030-04-06' };
    // 18 months from 6 October 2028: 547 days
    expect(privateResidenceRelief({ ...period, finalPeriodMonths: 18 }).finalPeriodDays).toBe(547);
    expect(privateResidenceRelief({ ...period, finalPeriodMonths: 0 }).finalPeriodDays).toBe(0);
  });
});

describe('the sale', () => {
  it('the base cost is the purchase price, its costs and improvements; unknown without a price', () => {
    expect(propertyBaseCost({ purchasePrice: 200_000, purchaseCosts: 5_000, capitalImprovements: 15_000 })).toBe(220_000);
    expect(propertyBaseCost({ purchasePrice: 200_000, purchaseCosts: null, capitalImprovements: null })).toBe(200_000);
    expect(propertyBaseCost({ purchasePrice: null, purchaseCosts: 5_000, capitalImprovements: 15_000 })).toBeNull();
  });

  it('relief takes the same share of a loss as it would of a gain', () => {
    const prr = { basis: 'periods' as const, fraction: 0.25, ownedDays: 0, occupiedDays: 0, finalPeriodDays: 0 };
    const r = propertySale({ value: 300_000, params: { price: null, saleCostsRate: 0 }, year: 2030, cost: 340_000, prr, rates: flat });
    expect(r).toMatchObject({ gainBeforeRelief: -40_000, relief: -10_000, gain: -30_000 });
  });
});

describe('the inputs', () => {
  const base = { caseId: '00000000-0000-4000-8000-0000000000c1', scenarioId: '00000000-0000-4000-8000-0000000000d1', propertyId: '00000000-0000-4000-8000-0000000000e1', personId: null };
  it('a price and sale costs are optional', () => {
    expect(PropertySaleParamsSchema.safeParse({ price: null, saleCostsRate: null }).success).toBe(true);
    expect(PropertySaleParamsSchema.safeParse({ price: 450_000, saleCostsRate: 0.015 }).success).toBe(true);
    expect(PropertySaleParamsSchema.safeParse({ price: 0, saleCostsRate: null }).success).toBe(false);
    expect(PropertySaleParamsSchema.safeParse({ price: null, saleCostsRate: 0.25 }).success).toBe(false);
    expect(ScenarioEventSaveSchema.safeParse({ ...base, eventType: 'property_sale', triggerValue: 2030, params: { price: null, saleCostsRate: null } }).success).toBe(true);
  });

  it('periods need a purchase date, and must be in order without overlapping', () => {
    const prop = {
      caseId: base.caseId, clientId: base.caseId, name: 'Home', propertyUse: 'main_residence', value: 500_000, valueAsAt: '2026-06-01',
      owners: [{ personId: base.propertyId, share: 1 }], purchaseDate: '2010-04-06',
    };
    const ok = (periods: { fromDate: string; toDate: string | null }[], over = {}) => PropertySaveSchema.safeParse({ ...prop, residencePeriods: periods, ...over }).success;
    expect(ok([{ fromDate: '2010-04-06', toDate: '2015-04-06' }, { fromDate: '2020-01-01', toDate: null }])).toBe(true);
    expect(ok([{ fromDate: '2010-04-06', toDate: '2015-04-06' }], { purchaseDate: null })).toBe(false);
    expect(ok([{ fromDate: '2009-01-01', toDate: '2015-04-06' }])).toBe(false); // before the purchase
    expect(ok([{ fromDate: '2015-04-06', toDate: '2012-01-01' }])).toBe(false); // ends before it starts
    expect(ok([{ fromDate: '2010-04-06', toDate: '2016-01-01' }, { fromDate: '2015-01-01', toDate: null }])).toBe(false); // overlap
    expect(ok([{ fromDate: '2010-04-06', toDate: null }, { fromDate: '2020-01-01', toDate: null }])).toBe(false); // only the last runs to the sale
  });
});

// --- in the projection ---

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const joint = [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }];
/** A property with no growth, so its value is the same every year. */
const property = (id: string, value: number, over: Partial<PropertyFacts> = {}): PropertyFacts => ({
  id, name: `House ${id}`, propertyUse: 'buy_to_let', value, valueAsAt: '2026-06-01', growthRate: 0, jointTenancy: false,
  owners: [{ personId: 'p1', share: 1 }], purchasePrice: 200_000, purchaseDate: '2010-04-06', purchaseCosts: 5_000, capitalImprovements: 15_000,
  residencePeriods: [], ...over,
});
const rent = (propertyId: string, amount: number): ProjectIncome => ({
  id: `rent-${propertyId}`, personId: null, incomeType: 'rental', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: null, selfEmployment: null,
  rental: { propertyAssetId: propertyId, voidMonths: 0, annualExpenses: 0 },
});
const sale = (id: string, propertyId: string, year: number, params: { price?: number | null; saleCostsRate?: number | null } = {}): ScenarioChoice => ({
  id, eventType: 'property_sale', statePensionId: null, dbPensionId: null, propertyId, triggerKind: 'tax_year', triggerValue: year,
  params: { price: null, saleCostsRate: null, ...params },
});
const facts = (properties: PropertyFacts[], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes: [], properties, ...over,
});
const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number, id: string) => yr(p, year).assets.find((a) => a.assetId === propertyAssetId(id));
const reserve = (p: Projection, year: number, pid = 'p1') => yr(p, year).assets.find((a) => a.assetId === cashReserveId(pid))!;
const who = (p: Projection, year: number, pid = 'p1') => yr(p, year).people.find((x) => x.personId === pid)!;
const line = (p: Projection, year: number, id: string) => yr(p, year).lines.find((l) => l.id === `${year}:${id}`);

describe('in the projection', () => {
  it('a buy-to-let sold at its value: costs off, proceeds to the reserve, the gain recorded, the rent stops', () => {
    // £300,000 less 2% (£6,000) = £294,000; base cost £200,000 + £5,000 + £15,000 = £220,000; gain £74,000, no relief
    const p = run(facts([property('h', 300_000)], { incomes: [rent('h', 12_000)] }), [sale('s', 'h', 2028)]);
    expect(line(p, 2027, 'income:rental:rent-h:p1')?.amount).toBe(12_000);
    expect(asset(p, 2028, 'h')).toMatchObject({ opening: 300_000, growth: 0, charges: 6_000, transfersOut: 294_000, closing: 0 });
    expect(asset(p, 2028, 'h')!.property!.sale).toMatchObject({ price: 300_000, saleCosts: 6_000, netProceeds: 294_000, cost: 220_000, relief: 0, gain: 74_000 });
    expect(who(p, 2028).capitalGains).toEqual([{
      propertyId: 'h', assetId: propertyAssetId('h'), saleId: 's', proceeds: 294_000, cost: 220_000, gain: 74_000, gainBeforeRelief: 74_000, relief: 0,
    }]);
    expect(reserve(p, 2028).transfersIn).toBe(294_000);
    expect(line(p, 2028, 'income:rental:rent-h:p1')).toBeUndefined();
    expect(asset(p, 2029, 'h')).toBeUndefined();
    expect(line(p, 2028, 'asset:property:h:sale:s')!.explanation).toContain('so there’s no private residence relief');
    expect(line(p, 2028, 'asset:property:h:sale:s')!.explanation).toContain('due within 60 days');
  });

  it('at a price entered, with its own sale costs', () => {
    // £320,000 less 1.5% (£4,800) = £315,200; the value moves £20,000 to the price; gain £95,200
    const p = run(facts([property('h', 300_000)]), [sale('s', 'h', 2027, { price: 320_000, saleCostsRate: 0.015 })]);
    expect(asset(p, 2027, 'h')).toMatchObject({ opening: 300_000, growth: 20_000, charges: 4_800, transfersOut: 315_200, closing: 0 });
    expect(who(p, 2027).capitalGains![0]).toMatchObject({ proceeds: 315_200, gain: 95_200 });
  });

  it('a joint main residence: each owner’s half, all of it relieved', () => {
    // £500,000 less £10,000 = £490,000; less £220,000 = £270,000, all relieved; £245,000 each to the reserves
    const p = run(facts([property('h', 500_000, { propertyUse: 'main_residence', owners: joint })], { people: [ann, bob] }), [sale('s', 'h', 2030)]);
    for (const pid of ['p1', 'p2']) {
      expect(who(p, 2030, pid).capitalGains).toEqual([{
        propertyId: 'h', assetId: propertyAssetId('h'), saleId: 's', proceeds: 245_000, cost: 110_000, gain: 0, gainBeforeRelief: 135_000, relief: 135_000,
      }]);
      expect(reserve(p, 2030, pid).transfersIn).toBe(245_000);
    }
    expect(line(p, 2030, 'asset:property:h:sale:s')!.explanation).not.toContain('60 days');
  });

  it('lived in, then let: relief for the years lived in and the final 9 months', () => {
    // £400,000 less £8,000 = £392,000; bought for £150,000 on 6 April 2010: £242,000 before relief. Lived in to
    // 6 April 2015, sold 6 April 2030: relief 2,100 ÷ 7,305 of it; each owner half
    const f = facts([property('h', 400_000, {
      owners: joint, purchasePrice: 150_000, purchaseCosts: null, capitalImprovements: null, residencePeriods: [{ fromDate: '2010-04-06', toDate: '2015-04-06' }],
    })], { people: [ann, bob] });
    const p = run(f, [sale('s', 'h', 2030)]);
    const g = who(p, 2030, 'p2').capitalGains![0];
    expect(g.gainBeforeRelief).toBe(121_000);
    expect(g.relief).toBeCloseTo(121_000 * 2_100 / 7_305, 6);
    expect(g.gain).toBeCloseTo(121_000 * 5_205 / 7_305, 6);
    expect(line(p, 2030, 'asset:property:h:sale:s')!.explanation).toContain('1,826 days lived in as the main home and 274 more days of the final period out of 7,305 days owned');
  });

  it('a loss', () => {
    // £300,000 less £6,000 less a £350,000 cost: a £56,000 loss
    const p = run(facts([property('h', 300_000, { purchasePrice: 350_000, purchaseCosts: null, capitalImprovements: null })]), [sale('s', 'h', 2026)]);
    expect(who(p, 2026).capitalGains![0]).toMatchObject({ gain: -56_000, gainBeforeRelief: -56_000 });
    expect(line(p, 2026, 'note:p1:capital-gain:s')!.label).toBe('Capital loss: House h');
  });

  it('without a purchase price: the proceeds are paid, no gain is worked out, and it warns', () => {
    const p = run(facts([property('h', 300_000, { purchasePrice: null })]), [sale('s', 'h', 2027)]);
    expect(who(p, 2027).capitalGains![0]).toMatchObject({ proceeds: 294_000, cost: 0, gain: 0, costUnknown: true });
    expect(reserve(p, 2027).transfersIn).toBe(294_000);
    expect(p.warnings).toContain('House h is sold in 2027/28 but has no purchase price, so its gain isn’t worked out. Add the purchase price to the property.');
  });

  it('a share passing on death is rebased to its value then', () => {
    // Ann's final year is 2027/28; her half of £300,000 is taken on at £150,000, so the cost goes from £220,000 to
    // £110,000 + £150,000 = £260,000, all Bob's. Sold in 2029/30: £294,000 less £260,000 = £34,000
    const f = facts([property('h', 300_000, { owners: joint })], { people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 61 }, { personId: 'p2', ageAtDeath: 90 }] });
    const p = run(f, [sale('s', 'h', 2029)]);
    expect(line(p, 2027, 'asset:property:h:share-passes:p1')!.explanation).toContain('the base cost goes from £220,000.00 to £260,000.00');
    expect(who(p, 2029, 'p2').capitalGains).toEqual([{
      propertyId: 'h', assetId: propertyAssetId('h'), saleId: 's', proceeds: 294_000, cost: 260_000, gain: 34_000, gainBeforeRelief: 34_000, relief: 0,
    }]);
  });

  it('warns about two main residences, and a sale outside the projection', () => {
    const f = facts([property('a', 300_000, { propertyUse: 'main_residence' }), property('b', 200_000, { propertyUse: 'main_residence' })]);
    const p = run(f, [sale('s', 'a', 2020)]);
    expect(p.warnings).toContain('House a and House b are both marked as a main residence. A person, or a married couple, can only have one main residence at a time for private residence relief (TCGA 1992 s222), so check which it is.');
    expect(p.warnings.some((w) => w.startsWith('The sale of House a in 2020/21 is outside the projection'))).toBe(true);
    expect(asset(p, 2027, 'a')).toBeDefined();
  });
});
