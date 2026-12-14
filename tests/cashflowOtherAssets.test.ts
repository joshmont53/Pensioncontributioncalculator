import { describe, expect, it } from 'vitest';
import {
  cashAccountAssetId, checkInvariants, formatViolations, otherAssetId, otherAssetSale, project,
  type CaseFacts, type OtherAssetFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';
import { incomeSourceRows } from '../src/app/cashflow/drilldown';
import { assetGroups } from '../src/app/cashflow/yearSummary';

// FAT-107: a business, car, art and collectables or something else, and Premium Bonds. Rulings, 13 December 2026: held
// at today's value unless projected (own rate; a business: the business growth setting, 2%); never drawn on in a
// shortfall; a sale in a scenario sells all of it on 6 April. CGT: a car is exempt (TCGA 1992 s263), as is a wasting
// asset (s45); art is a chattel (s262: £6,000 exemption, gain at most 5/3 of the excess, a loss as if sold for £6,000).
// Premium Bonds' prizes are tax-free (ITTOIA 2005 s693). Figures worked by hand; the reserves earn nothing here.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const salary: ProjectIncome = {
  id: 'pay', personId: 'p1', incomeType: 'employment', description: null, amount: 30_000, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
};
const asset = (id: string, over: Partial<OtherAssetFacts> = {}): OtherAssetFacts => ({
  id, kind: 'car', name: `Asset ${id}`, value: 18_000, valueAsAt: '2026-06-01', growthRate: null, projectValue: false, baseCost: null, isWasting: false,
  businessRelief: false, owners: [{ personId: 'p1', share: 1 }], ...over,
});
const facts = (otherAssets: OtherAssetFacts[], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes: [salary], otherAssets, ...over,
});
const sale = (assetId: string, year: number, params: { price?: number | null; saleCostsRate?: number | null } = {}): ScenarioChoice => ({
  id: `sale-${assetId}`, eventType: 'asset_sale', assetId, triggerKind: 'tax_year', triggerValue: year, params: { price: null, saleCostsRate: null, ...params },
} as unknown as ScenarioChoice);
const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: events.length === 0, events }, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const row = (p: Projection, year: number, id: string) => y(p, year).assets.find((a) => a.assetId === otherAssetId(id));
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);
const ann_ = (p: Projection, year: number) => y(p, year).people.find((x) => x.personId === 'p1')!;

describe('held at value, or projected', () => {
  it('held at today’s value when its value isn’t projected, and never liquid', () => {
    const p = run(facts([asset('car')]));
    for (const year of [2026, 2030, 2040]) expect(row(p, year, 'car')).toMatchObject({ opening: 18_000, growth: 0, closing: 18_000, liquid: false });
    expect(row(p, 2026, 'car')!.otherAsset).toMatchObject({ kind: 'car', growthRate: 0, rateSource: 'held' });
    expect(line(p, 2026, `asset:${otherAssetId('car')}:growth`)).toBeUndefined();
    expect(line(p, 2026, 'note:other-asset-value:car')?.explanation).toBe('The value of £18,000.00 (1 June 2026) is taken as the value on 6 April 2026. Its value isn’t projected: it’s held at this value.');
  });

  it('a car losing 10% a year: £18,000, £16,200, £14,580', () => {
    const p = run(facts([asset('car', { projectValue: true, growthRate: -0.1 })]));
    expect(row(p, 2026, 'car')).toMatchObject({ opening: 18_000, growth: -1_800, closing: 16_200 });
    expect(row(p, 2027, 'car')!.closing).toBeCloseTo(14_580, 9);
    expect(line(p, 2026, `asset:${otherAssetId('car')}:growth`)?.explanation).toBe('-10% (its own rate) on £18,000.00, the value on 6 April.');
  });

  it('a business with no rate of its own grows at the business growth setting (2%)', () => {
    const p = run(facts([asset('biz', { kind: 'business', value: 120_000, projectValue: true })]));
    expect(row(p, 2026, 'biz')).toMatchObject({ growth: 2_400, closing: 122_400 });
    expect(row(p, 2026, 'biz')!.otherAsset).toMatchObject({ growthRate: 0.02, rateSource: 'setting' });
  });
});

describe('a sale in a scenario', () => {
  it('a business sold at its value in 2028/29: the gain taxed at 18% and 24% above the salary, the proceeds to the reserve', () => {
    // 2028/29: £120,000 × 1.02² = £124,848; less the £1,000 base cost, a gain of £123,848; less the £3,000 annual exempt
    // amount, £120,848. Ann's salary leaves £37,700 − £17,430 = £20,270 of the basic rate band: £20,270 × 18% = £3,648.60;
    // £100,578 × 24% = £24,138.72. CGT £27,787.32.
    const p = run(facts([asset('biz', { kind: 'business', value: 120_000, projectValue: true, baseCost: 1_000 })]), [sale('biz', 2028)]);
    expect(row(p, 2028, 'biz')).toMatchObject({ opening: 124_848, closing: 0, charges: 0 });
    expect(row(p, 2028, 'biz')!.growth).toBeCloseTo(0, 9);
    expect(row(p, 2028, 'biz')!.transfersOut).toBeCloseTo(124_848, 6);
    expect(row(p, 2029, 'biz')).toBeUndefined();
    const g = ann_(p, 2028).capitalGains!;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ otherAssetId: 'biz', cost: 1_000 });
    expect(g[0].gain).toBeCloseTo(123_848, 6);
    expect(ann_(p, 2028).capitalGainsTax).toBeCloseTo(27_787.32, 6);
    expect(line(p, 2028, `asset:${otherAssetId('biz')}:sale:sale-biz`)?.explanation).toBe(
      'Sold at the start of the year for £124,848.00 (its value on 6 April), leaving £124,848.00 for Ann Smith’s cash reserve. The base cost is £1,000.00, so the gain is £123,848.00. Business Asset Disposal Relief isn’t modelled yet.',
    );
  });

  it('a car sold for a price, less costs: no capital gains tax', () => {
    // £15,000 less 5% (£750) = £14,250 to the reserve
    const p = run(facts([asset('car', { baseCost: 30_000 })]), [sale('car', 2027, { price: 15_000, saleCostsRate: 0.05 })]);
    expect(row(p, 2027, 'car')).toMatchObject({ opening: 18_000, growth: -3_000, charges: 750, transfersOut: 14_250, closing: 0 });
    expect(ann_(p, 2027).capitalGains).toBeUndefined();
    expect(line(p, 2027, `asset:${otherAssetId('car')}:sale:sale-car`)?.explanation).toMatch(/A car is exempt from capital gains tax \(TCGA 1992 s263\)\.$/);
  });

  it('a wasting asset is exempt; without a base cost a taxable one has a warning and no gain', () => {
    const wasting = run(facts([asset('boat', { kind: 'other_asset', isWasting: true, baseCost: 1 })]), [sale('boat', 2027)]);
    expect(ann_(wasting, 2027).capitalGains).toBeUndefined();
    const noCost = run(facts([asset('x', { kind: 'other_asset' })]), [sale('x', 2027)]);
    expect(noCost.warnings).toContain('Asset x is sold in 2027/28 but has no base cost, so its gain isn’t worked out. Add the base cost to the asset.');
    expect(ann_(noCost, 2027).capitalGains![0]).toMatchObject({ gain: 0, costUnknown: true });
  });

  it('jointly owned: the proceeds and gain split by the shares', () => {
    const p = run(facts([asset('art', { kind: 'art', value: 20_000, baseCost: 4_000, owners: [{ personId: 'p1', share: 0.6 }, { personId: 'p2', share: 0.4 }] })], { people: [ann, bob] }), [sale('art', 2026)]);
    // £20,000 − £4,000 = £16,000; 5/3 × £14,000 = £23,333 is more, so no marginal relief: Ann £9,600, Bob £6,400
    expect(ann_(p, 2026).capitalGains![0].gain).toBeCloseTo(9_600, 9);
    expect(y(p, 2026).people.find((x) => x.personId === 'p2')!.capitalGains![0].gain).toBeCloseTo(6_400, 9);
  });
});

describe('art: the chattels rules (TCGA 1992 s262)', () => {
  const sell = (price: number, cost: number, saleCostsRate: number | null = null) =>
    otherAssetSale({ kind: 'art', isWasting: false, value: price, cost, params: { price, saleCostsRate }, chattelsExemption: 6_000 });

  it('sold for £6,000 or less: no gain', () => {
    expect(sell(5_000, 1_000)).toMatchObject({ exempt: 'chattel', gain: 0, gainBeforeRelief: 4_000 });
    expect(sell(6_000, 1_000)).toMatchObject({ exempt: 'chattel', gain: 0 });
  });

  it('just over: the gain is at most 5/3 of the excess', () => {
    // £9,000 − £1,000 = £8,000; 5/3 × £3,000 = £5,000
    expect(sell(9_000, 1_000)).toMatchObject({ exempt: null, gainBeforeRelief: 8_000, relief: 3_000, gain: 5_000 });
    // £30,000 − £1,000 = £29,000; 5/3 × £24,000 = £40,000 is more: no relief
    expect(sell(30_000, 1_000)).toMatchObject({ gain: 29_000, relief: 0 });
  });

  it('a loss on a sale below £6,000 is worked out as if it sold for £6,000', () => {
    // sold for £4,000 having cost £7,000: a loss of £1,000 (£6,000 − £7,000), not £3,000
    expect(sell(4_000, 7_000)).toMatchObject({ gain: -1_000, gainBeforeRelief: -3_000, relief: 2_000 });
    // cost less than £6,000: no loss at all
    expect(sell(4_000, 5_000).gain).toBeCloseTo(0, 9);
  });

  it('in the projection: the line explains the 5/3 limit', () => {
    const p = run(facts([asset('art', { kind: 'art', value: 9_000, baseCost: 1_000 })]), [sale('art', 2026)]);
    expect(ann_(p, 2026).capitalGains![0]).toMatchObject({ gain: 5_000, gainBeforeRelief: 8_000, relief: 3_000 });
    expect(line(p, 2026, `asset:${otherAssetId('art')}:sale:sale-art`)?.explanation).toMatch(
      /The base cost is £1,000\.00, so the gain would be £8,000\.00; as a chattel it’s limited to 5\/3 of the £3,000\.00 over the exemption: £5,000\.00 \(TCGA 1992 s262\(2\)\)\.$/,
    );
  });
});

describe('on a death', () => {
  it('a client’s share passes to the survivor, rebased to its value then', () => {
    // Bob dies at 63 (2029/30); his half of the joint business passes to Ann, its cost rebased: £500 + half of the value
    const bobShort = { ...facts([asset('biz', { kind: 'business', value: 100_000, baseCost: 1_000, owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] })], { people: [ann, bob] }) };
    bobShort.profiles = [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 63 }];
    const p = run(bobShort);
    const passes = y(p, 2029).lines.find((l) => l.id === `2029:asset:${otherAssetId('biz')}:share-passes:p2`);
    expect(passes?.label).toBe('Bob Smith’s share of Asset biz passes to Ann Smith');
    expect(passes?.amount).toBe(50_000);
    expect(row(p, 2030, 'biz')!.otherAsset!.owners).toEqual([{ personId: 'p1', share: 1 }]);
  });
});

describe('Premium Bonds', () => {
  it('the prizes are tax-free, at the rate entered, and stay in the account', () => {
    // £30,000 × 3.6% = £1,080, tax-free: no savings tax, and it isn't taxable income
    const pb = { id: 'pb', name: 'Premium Bonds', accountType: 'easy_access' as const, balance: 30_000, valueAsAt: '2026-06-01', interestRate: 0.036, isCashIsa: false, isPremiumBonds: true, owners: [{ personId: 'p1', share: 1 }] };
    const p = run(facts([], { cashAccounts: [pb] }));
    const l = line(p, 2026, 'income:premium-bonds-prizes:pb:p1');
    expect(l).toMatchObject({ label: 'Premium Bonds prizes: Premium Bonds', explanation: '3.6% (the prize rate entered) on £30,000.00, the balance on 6 April. It stays in the account. Tax-free (Premium Bonds prizes).' });
    expect(l!.amount).toBeCloseTo(1_080, 9);
    expect(ann_(p, 2026).taxDetail?.savingsTax).toBeUndefined();
    expect(y(p, 2026).assets.find((a) => a.assetId === cashAccountAssetId('pb'))).toMatchObject({ closing: expect.closeTo(31_080, 9) });
    expect(y(p, 2026).assets.find((a) => a.assetId === cashAccountAssetId('pb'))!.cashAccount!.isPremiumBonds).toBe(true);
  });
});

describe('in the year drill-down', () => {
  it('other assets are a group of their own; Premium Bonds prizes are a tax-free income row', () => {
    const pb = { id: 'pb', name: 'NS&I', accountType: 'easy_access' as const, balance: 30_000, valueAsAt: '2026-06-01', interestRate: 0.036, isCashIsa: false, isPremiumBonds: true, owners: [{ personId: 'p1', share: 1 }] };
    const p = run(facts([asset('car')], { cashAccounts: [pb], incomes: [] }));
    const groups = assetGroups(y(p, 2026));
    expect(groups.find((g) => g.key === 'other')).toMatchObject({ label: 'Other assets', closing: 18_000 });
    expect(groups.find((g) => g.key === 'cash')!.assets.map((a) => a.assetId)).toContain(cashAccountAssetId('pb'));
    const prize = incomeSourceRows(y(p, 2026), []).find((r) => r.cashAccountId === 'pb')!;
    expect(prize).toMatchObject({ incomeType: 'premium_bonds_prizes', category: 'Premium Bonds prizes', description: 'NS&I', treatment: { label: 'Tax-free (Premium Bonds)', tone: 'free' } });
    expect(prize.escalation).toBe('Prize rate 3.6%, stays in the account');
  });
});
