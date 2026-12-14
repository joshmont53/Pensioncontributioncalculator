import { describe, expect, it } from 'vitest';
import {
  capitalGainsTax, cashReserveId, checkInvariants, formatViolations, project,
  type CaseFacts, type CgtSettings, type ProjectIncome, type ProjectPerson, type Projection, type PropertyFacts, type ScenarioChoice,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-91: capital gains tax (TCGA 1992 ss1H, 2, 3, 4), agreed with the adviser on 2026-12-09. This year's losses come
// off this year's gains in full; losses brought forward only down to the annual exempt amount; then the exempt amount.
// The taxable gain is at 18% within the basic rate band left after taxable income, 24% above. Every figure is
// worked by hand.

const S: CgtSettings = { annualExemptAmount: 3_000, basicRate: 0.18, higherRate: 0.24 };
const cgt = (gains: number[], taxableIncome: number, lossesBroughtForward = 0, basicRateLimit = 37_700) =>
  capitalGainsTax({ gains, lossesBroughtForward, taxableIncome, basicRateLimit }, S);

describe('the rates and the basic rate band', () => {
  it('a gain straddling the band edge: the band left at 18%, the rest at 24%', () => {
    // £20,000 − £3,000 = £17,000 taxable; band left £37,700 − £30,000 = £7,700 at 18% = £1,386; £9,300 at 24% = £2,232
    const r = cgt([20_000], 30_000);
    expect(r).toMatchObject({ taxableGains: 17_000, basicRateBandLeft: 7_700, exemptUsed: 3_000, exemptLeft: 0 });
    expect(r.basic).toEqual({ amount: 7_700, rate: 0.18, tax: 1_386 });
    expect(r.higher.amount).toBe(9_300);
    expect(r.higher.tax).toBeCloseTo(2_232, 9);
    expect(r.tax).toBeCloseTo(3_618, 9);
  });

  it('within the band: all at 18%', () => {
    // £10,000 − £3,000 = £7,000 at 18% = £1,260
    expect(cgt([10_000], 10_000).tax).toBeCloseTo(1_260, 9);
  });

  it('income already past the band: all at 24%', () => {
    expect(cgt([10_000], 50_000)).toMatchObject({ basicRateBandLeft: 0, basic: { amount: 0 } });
    expect(cgt([10_000], 50_000).tax).toBeCloseTo(1_680, 9);
  });

  it('exactly at the band edge', () => {
    // £37,700 of taxable income: nothing left in the band
    expect(cgt([13_000], 37_700).basic.amount).toBe(0);
    // £27,700: £10,000 left, exactly the taxable gain
    const r = cgt([13_000], 27_700);
    expect(r.basic.amount).toBe(10_000);
    expect(r.higher.amount).toBe(0);
  });

  it('an extended band (relief at source contributions, Gift Aid) leaves more at 18%', () => {
    // band £37,700 + £2,350 = £40,050; £37,700 of income leaves £2,350; £10,000 taxable: £2,350 at 18%, £7,650 at 24%
    const r = cgt([13_000], 37_700, 0, 40_050);
    expect(r.basic.amount).toBe(2_350);
    expect(r.higher.amount).toBe(7_650);
  });

  it('a gain within the exempt amount: no tax, and what’s left of it', () => {
    expect(cgt([2_500], 30_000)).toMatchObject({ tax: 0, taxableGains: 0, exemptUsed: 2_500, exemptLeft: 500 });
  });

  it('follows its settings', () => {
    const r = capitalGainsTax({ gains: [20_000], lossesBroughtForward: 0, taxableIncome: 30_000, basicRateLimit: 37_700 }, { annualExemptAmount: 6_000, basicRate: 0.1, higherRate: 0.2 });
    // £14,000 taxable: £7,700 at 10% = £770, £6,300 at 20% = £1,260
    expect(r.tax).toBeCloseTo(2_030, 9);
  });
});

describe('losses', () => {
  it('this year’s losses come off in full, even where that wastes the exempt amount', () => {
    // £5,000 − £4,000 = £1,000: £1,000 of the exempt amount used, £2,000 of it wasted
    expect(cgt([5_000, -4_000], 30_000)).toMatchObject({ gains: 5_000, losses: 4_000, netGains: 1_000, exemptUsed: 1_000, exemptLeft: 2_000, tax: 0, lossesCarriedForward: 0 });
  });

  it('losses more than the gains are carried forward', () => {
    expect(cgt([2_000, -5_000], 30_000, 1_000)).toMatchObject({ netGains: 0, broughtForwardUsed: 0, tax: 0, lossesCarriedForward: 4_000 });
  });

  it('losses brought forward come off only down to the exempt amount', () => {
    // £10,000 − £7,000 brought forward = £3,000, the exempt amount; £13,000 carried forward
    expect(cgt([10_000], 30_000, 20_000)).toMatchObject({ broughtForwardUsed: 7_000, exemptUsed: 3_000, taxableGains: 0, tax: 0, lossesCarriedForward: 13_000 });
  });

  it('none brought forward are used on gains within the exempt amount', () => {
    expect(cgt([2_000], 30_000, 5_000)).toMatchObject({ broughtForwardUsed: 0, lossesCarriedForward: 5_000 });
  });

  it('all brought forward used, then the rest taxed', () => {
    // £20,000 − £4,000 − £3,000 = £13,000 at 18% (income £10,000) = £2,340
    const r = cgt([20_000], 10_000, 4_000);
    expect(r).toMatchObject({ broughtForwardUsed: 4_000, taxableGains: 13_000, lossesCarriedForward: 0 });
    expect(r.tax).toBeCloseTo(2_340, 9);
  });

  it('can’t be negative', () => {
    expect(() => cgt([1_000], 0, -1)).toThrow();
    expect(() => cgt([1_000], -1)).toThrow();
  });
});

describe('each disposal’s share', () => {
  it('the losses, exempt amount and tax are shared out by the gains', () => {
    // gains £6,000 and £2,000, a £1,000 loss: £7,000 net; £3,000 exempt; £4,000 at 18% (income £0) = £720.
    // The £6,000 gain is three-quarters: £750 of the loss, £2,250 exempt, £3,000 taxable, £540 tax
    const r = cgt([6_000, 2_000, -1_000], 0);
    expect(r.disposals[0]).toMatchObject({ gain: 6_000, lossesUsed: 750, exemptUsed: 2_250, taxable: 3_000 });
    expect(r.disposals[0].tax).toBeCloseTo(540, 9);
    expect(r.disposals[1]).toMatchObject({ lossesUsed: 250, exemptUsed: 750, taxable: 1_000 });
    expect(r.disposals[2]).toEqual({ gain: -1_000, lossesUsed: 0, broughtForwardUsed: 0, exemptUsed: 0, taxable: 0, tax: 0 });
    expect(r.disposals.reduce((t, d) => t + d.tax, 0)).toBeCloseTo(r.tax, 9);
  });
});

// --- in the projection ---

const CASE = '00000000-0000-4000-8000-0000000000c1';
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
/** A buy-to-let with no growth: base cost £200,000 + £5,000 + £15,000 = £220,000. */
const property = (id: string, value: number): PropertyFacts => ({
  id, name: `House ${id}`, propertyUse: 'buy_to_let', value, valueAsAt: '2026-06-01', growthRate: 0, jointTenancy: false,
  owners: [{ personId: 'p1', share: 1 }], purchasePrice: 200_000, purchaseDate: '2010-04-06', purchaseCosts: 5_000, capitalImprovements: 15_000, residencePeriods: [],
});
const income = (amount: number): ProjectIncome => ({
  id: 'other', personId: 'p1', incomeType: 'other_taxable', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: null, selfEmployment: null, rental: null,
});
const sale = (id: string, propertyId: string, year: number): ScenarioChoice => ({
  id, eventType: 'property_sale', statePensionId: null, dbPensionId: null, propertyId, triggerKind: 'tax_year', triggerValue: year,
  params: { price: null, saleCostsRate: null },
});
const run = (properties: PropertyFacts[], events: ScenarioChoice[], over: Partial<CaseFacts> = {}): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }],
    incomes: [], properties, ...over,
  };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const who = (p: Projection, year: number) => yr(p, year).people.find((x) => x.personId === 'p1')!;
const reserve = (p: Projection, year: number) => yr(p, year).assets.find((a) => a.assetId === cashReserveId('p1'))!;

describe('in the projection', () => {
  it('a gain on £30,000 of income: taxed across the band, paid from the cash reserve, outside net income', () => {
    // £300,000 less 2% = £294,000; gain £74,000 − £3,000 = £71,000 taxable. Taxable income £30,000 − £12,570 = £17,430,
    // leaving £20,270 of the band: £20,270 at 18% = £3,648.60; £50,730 at 24% = £12,175.20; £15,823.80
    const p = run([property('h', 300_000)], [sale('s', 'h', 2028)], { incomes: [income(30_000)] });
    const py = who(p, 2028);
    expect(py.capitalGainsTax).toBeCloseTo(15_823.8, 6);
    expect(py.taxDetail!.capitalGainsTax).toMatchObject({ gains: 74_000, exemptUsed: 3_000, taxableGains: 71_000, basicRateBandLeft: 20_270 });
    expect(py.netIncome).toBeCloseTo(30_000 - py.tax, 6);
    expect(yr(p, 2028).household.capitalGainsTax).toBeCloseTo(15_823.8, 6);
    // the reserve gets the proceeds and the income after tax, less the CGT
    expect(reserve(p, 2028).contributions).toBeCloseTo(py.netIncome - 15_823.8, 6);
    expect(yr(p, 2028).lines.find((l) => l.id === '2028:tax:p1:capital-gains-tax')!.explanation)
      .toBe('£74,000.00 of gains less £3,000.00 of the £3,000.00 annual exempt amount: £71,000.00 taxable, £20,270.00 at 18% and £50,730.00 at 24% (£20,270.00 of the basic rate band was left after income).');
    // no CGT in other years
    expect(who(p, 2027).capitalGainsTax).toBeUndefined();
  });

  it('a gain with no other income: the personal allowance isn’t set against it', () => {
    // £71,000 taxable: £37,700 at 18% = £6,786; £33,300 at 24% = £7,992; £14,778. More than the year's income, so
    // the reserve pays it from the proceeds
    const p = run([property('h', 300_000)], [sale('s', 'h', 2028)]);
    expect(who(p, 2028).capitalGainsTax).toBeCloseTo(14_778, 6);
    expect(reserve(p, 2028).withdrawals).toBeCloseTo(14_778, 6);
  });

  it('a loss is carried forward and used against a later gain, down to the exempt amount', () => {
    // 2027: £150,000 less 2% = £147,000, a £73,000 loss. 2029: a £74,000 gain; £71,000 of the loss, £3,000 exempt, no tax;
    // £2,000 carried forward
    const p = run([property('a', 150_000), property('b', 300_000)], [sale('s1', 'a', 2027), sale('s2', 'b', 2029)]);
    expect(who(p, 2027).taxDetail!.capitalGainsTax).toMatchObject({ losses: 73_000, tax: 0, lossesCarriedForward: 73_000 });
    expect(who(p, 2029).taxDetail!.capitalGainsTax).toMatchObject({ lossesBroughtForward: 73_000, broughtForwardUsed: 71_000, exemptUsed: 3_000, tax: 0, lossesCarriedForward: 2_000 });
  });

  it('losses brought forward from before the case', () => {
    // £74,000 − £10,000 − £3,000 = £61,000 taxable, no other income: £37,700 at 18%, £23,300 at 24%
    const p = run([property('h', 300_000)], [sale('s', 'h', 2028)], { profiles: [{ personId: 'p1', ageAtDeath: 90, capitalLossesBf: 10_000 }] });
    expect(who(p, 2028).taxDetail!.capitalGainsTax).toMatchObject({ broughtForwardUsed: 10_000, taxableGains: 61_000 });
    expect(who(p, 2028).capitalGainsTax).toBeCloseTo(37_700 * 0.18 + 23_300 * 0.24, 6);
  });
});
