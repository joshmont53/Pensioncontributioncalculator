import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dcPensionAssetId, formatViolations, giftAidCharge, giftAidYear, project,
  type CaseFacts, type GiftAidFacts, type ProjectIncome, type Projection,
} from '@calc/core/cashflow';

// FAT-83: gross relief at source pension contributions and Gift Aid extend the
// basic and higher rate limits (FA 2004 s192(4), ITA 2007 s414(2)(b)) and come
// off adjusted net income (ITA 2007 s58); a Gift Aid charge makes the tax up to
// what the charities claim (ss423, 424). Figures worked by hand with the
// 2026/27 rates: allowance £12,570 tapering above £100,000, basic rate band
// £37,700 at 20%, higher rate to £125,140 at 40%, then 45%; Class 1 NI 8% from
// £12,570 to £50,270, then 2%. Pots grow at 0%.

const CASE = '00000000-0000-4000-8000-0000000000c3';
const ann = { id: 'ann', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1980-06-15', sex: 'female' as const, taxResidency: 'ruk' as const, isClient: true, dateOfDeath: null, archivedAt: null };
const job = (amount: number, over: Partial<ProjectIncome> = {}): ProjectIncome => ({
  id: 'job', personId: 'ann', incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null, ...over,
});
const dividends = (amount: number): ProjectIncome => ({ ...job(amount), id: 'div', incomeType: 'company_dividend', employment: null });
/** A gift received: cash to pay a contribution the income can't (FAT-105), and not relevant UK earnings. */
const gift = (amount: number): ProjectIncome => ({ ...job(amount), id: 'gift', incomeType: 'gift_received', employment: null });
const pot = { id: 'pot', personId: 'ann', provider: 'Acme', fundValue: 50_000, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
let n = 0;
const base = { personId: 'ann', employmentIncomeId: null, employerBasis: null, employerValue: null, frequency: 'annual' as const, startTaxYear: null, endTaxYear: null, escalationType: 'none' as const, escalationRate: null };
/** Relief at source, £ a year net. */
const ras = (net: number): GiftAidFacts => ({ ...base, id: `c${++n}`, assetId: 'pot', method: 'relief_at_source', employeeBasis: 'amount', employeeValue: net, employeeAmountIsNet: true });
/** Gift Aid, £ a year paid. */
const giftAid = (paid: number, over: Partial<GiftAidFacts> = {}): GiftAidFacts => ({
  ...base, id: `g${++n}`, assetId: null, charityName: 'Oxfam', method: 'gift_aid', employeeBasis: 'amount', employeeValue: paid, employeeAmountIsNet: true, ...over,
});
const facts = (incomes: ProjectIncome[], contributions: GiftAidFacts[], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'ann', ageAtDeath: 90 }],
  incomes, dcPensions: [pot], contributions, ...over,
});
const run = (f: CaseFacts): Projection => {
  const p = project(f, { id: 's', caseId: CASE }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const at = (f: CaseFacts, y = 2026) => {
  const yr = run(f).years.find((x) => x.year === y)!;
  return { yr, py: yr.people[0], d: yr.people[0].taxDetail!, pot: yr.assets.find((a) => a.assetId === dcPensionAssetId('pot'))!, reserve: yr.assets.find((a) => a.assetId.startsWith('cash-reserve:'))! };
};
const incomeTaxOf = (d: ReturnType<typeof at>['d']) => d.incomeTax.tax + (d.savingsTax?.tax ?? 0) + (d.dividendTax?.tax ?? 0) + (d.propertyTax?.tax ?? 0);

describe('Gift Aid on its own', () => {
  it('£800 paid is £1,000 grossed up at 20%: the charity claims £200', () => {
    const g = giftAidYear([giftAid(800)], 2026, 2026, () => 0, 0.2);
    expect(g.paid).toBe(800);
    expect(g.gross).toBeCloseTo(1_000, 10);
    expect(g.taxTreatedAsDeducted).toBeCloseTo(200, 10);
  });

  it('£20 a month in 2026/27 money from 2027/28, rising 3% a year: nothing in 2026/27, £247.20 in 2027/28, £254.62 in 2028/29', () => {
    const c = giftAid(20, { frequency: 'monthly', startTaxYear: 2027, escalationType: 'fixed', escalationRate: 0.03 });
    expect(giftAidYear([c], 2026, 2026, () => 0, 0.2).donations).toEqual([]);
    expect(giftAidYear([c], 2027, 2026, () => 0, 0.2).paid).toBeCloseTo(247.2, 10);
    expect(giftAidYear([c], 2028, 2026, () => 0, 0.2).paid).toBeCloseTo(254.616, 10);
  });

  it('pension contributions aren’t Gift Aid', () => {
    expect(giftAidYear([ras(800)], 2026, 2026, () => 0, 0.2).donations).toEqual([]);
  });

  it('the charge is what takes the tax up to the tax claimed, never below 0', () => {
    expect(giftAidCharge(200, 86)).toBeCloseTo(114, 10);
    expect(giftAidCharge(200, 0)).toBe(200);
    expect(giftAidCharge(200, 500)).toBe(0);
  });
});

describe('the £110,000 earner (the ticket’s case)', () => {
  // without: adjusted net income £110,000, allowance £12,570 − £5,000 = £7,570; taxable £102,430:
  // 37,700 × 20% + 64,730 × 40% = 7,540 + 25,892 = £33,432
  it('without contributions: £33,432 of income tax, £5,000 of allowance lost', () => {
    const { d } = at(facts([job(110_000)], []));
    expect(d.incomeTax.personalAllowanceLost).toBeCloseTo(5_000, 8);
    expect(d.incomeTax.tax).toBeCloseTo(33_432, 8);
    expect(d.bandExtension).toBeUndefined();
  });

  // £8,000 net relief at source is £10,000 gross: adjusted net income £100,000, so the whole £12,570 allowance;
  // taxable £97,430; basic rate band £47,700: 47,700 × 20% + 49,730 × 40% = 9,540 + 19,892 = £29,432
  it('£8,000 net relief at source restores the allowance and extends the bands: £29,432 (£4,000 less)', () => {
    const { d, py, pot: a, reserve, yr } = at(facts([job(110_000)], [ras(8_000)]));
    expect(d.incomeTax.adjustedNetIncome).toBeCloseTo(100_000, 8);
    expect(d.incomeTax.personalAllowanceLost).toBeCloseTo(0, 8);
    expect(d.incomeTaxSettings.basicRateLimit).toBeCloseTo(47_700, 8);
    expect(d.incomeTaxSettings.additionalRateThreshold).toBeCloseTo(135_140, 8);
    expect(d.bandExtension).toEqual({ reliefAtSource: 10_000, giftAid: 0, total: 10_000 });
    expect(d.incomeTax.tax).toBeCloseTo(29_432, 8);
    // £10,000 into the pot for £4,000 of net cost: £8,000 paid less £4,000 of tax saved
    expect(a.contributions).toBeCloseTo(10_000, 8);
    // NI on £110,000: 3,016 + 59,730 × 2% = 4,210.60
    expect(py.tax).toBeCloseTo(29_432 + 4_210.6, 8);
    expect(reserve.contributions).toBeCloseTo(110_000 - 29_432 - 4_210.6 - 8_000, 8);
    expect(yr.lines.find((l) => l.id === '2026:note:ann:band-extension')!.explanation).toContain('£47,700.00 (£37,700.00 extended by £10,000.00)');
  });

  it('£8,000 of Gift Aid does the same for the tax; the £8,000 goes to the charity', () => {
    const { d, py, pot: a, reserve, yr } = at(facts([job(110_000)], [giftAid(8_000)]));
    expect(d.incomeTax.adjustedNetIncome).toBeCloseTo(100_000, 8);
    expect(d.bandExtension).toEqual({ reliefAtSource: 0, giftAid: 10_000, total: 10_000 });
    expect(d.incomeTax.tax).toBeCloseTo(29_432, 8);
    expect(d.giftAid!.charge).toBe(0);
    expect(a.contributions).toBe(0);
    expect(yr.household.outgoings).toBeCloseTo(8_000, 8);
    expect(reserve.contributions).toBeCloseTo(110_000 - 29_432 - 4_210.6 - 8_000, 8);
    expect(py.tax).toBeCloseTo(29_432 + 4_210.6, 8);
  });

  it('both together add up: £4,000 of each is £5,000 + £5,000 gross', () => {
    const { d } = at(facts([job(110_000)], [ras(4_000), giftAid(4_000)]));
    expect(d.bandExtension!.total).toBeCloseTo(10_000, 8);
    expect(d.incomeTax.tax).toBeCloseTo(29_432, 8);
  });
});

describe('additional rate', () => {
  // £150,000, £16,000 net (£20,000 gross): allowance nil either way (adjusted net income £130,000 > £125,140).
  // Without: 37,700 × 20% + 87,440 × 40% + 24,860 × 45% = 7,540 + 34,976 + 11,187 = £53,703
  // With: bands +£20,000: 57,700 × 20% + 87,440 × 40% + 4,860 × 45% = 11,540 + 34,976 + 2,187 = £48,703 (25% of £20,000 less)
  it('£20,000 gross relief at source on £150,000: £5,000 less tax', () => {
    expect(at(facts([job(150_000)], [])).d.incomeTax.tax).toBeCloseTo(53_703, 8);
    const { d } = at(facts([job(150_000)], [ras(16_000)]));
    expect(d.incomeTax.personalAllowance).toBe(0);
    expect(d.incomeTax.tax).toBeCloseTo(48_703, 8);
  });
});

describe('the extended bands carry through to savings and dividends', () => {
  const cash = { id: 'c1', name: 'Saver', accountType: 'easy_access' as const, balance: 40_000, valueAsAt: '2026-06-01', interestRate: 0.05, isCashIsa: false, owners: [{ personId: 'ann', share: 1 }] };

  // £52,000 salary and £2,000 interest. Without: non-savings 39,430 taxable: 7,540 + 1,730 × 40% = 8,232; a higher rate
  // taxpayer, so a £500 savings allowance: 1,500 × 40% = 600. Total £8,832.
  // With £4,000 net (£5,000 gross) relief at source: bands to £42,700: non-savings 39,430 × 20% = 7,886; savings end at
  // 41,430, inside the basic rate band, so the £1,000 allowance: 1,000 × 20% = 200. Total £8,086.
  it('a basic rate taxpayer again: the £1,000 personal savings allowance, and savings at 20%', () => {
    const without = at(facts([job(52_000)], [], { cashAccounts: [cash] })).d;
    expect(without.savingsTax!.personalSavingsAllowance.allowance).toBe(500);
    expect(incomeTaxOf(without)).toBeCloseTo(8_832, 8);
    const d = at(facts([job(52_000)], [ras(4_000)], { cashAccounts: [cash] })).d;
    expect(d.savingsTax!.personalSavingsAllowance.allowance).toBe(1_000);
    expect(d.savingsTax!.tax).toBeCloseTo(200, 8);
    expect(incomeTaxOf(d)).toBeCloseTo(8_086, 8);
  });

  // £45,000 salary and £10,000 dividends, £4,000 of Gift Aid (£5,000 gross): bands to £42,700. Non-savings 32,430 × 20% =
  // 6,486; dividends from 32,430: £500 at 0%, then 9,500 at 10.75% to 42,430, all inside the band = 1,021.25. Total £7,507.25.
  it('dividends at the ordinary rate inside the extended band', () => {
    const d = at(facts([job(45_000), dividends(10_000)], [giftAid(4_000)])).d;
    expect(d.dividendTax!.tax).toBeCloseTo(1_021.25, 8);
    expect(incomeTaxOf(d)).toBeCloseTo(7_507.25, 8);
    expect(incomeTaxOf(at(facts([job(45_000), dividends(10_000)], [])).d)).toBeGreaterThan(7_507.25 + 1_000);
  });
});

describe('the relief limit', () => {
  it('only relief at source within the limit extends the bands: £4,000 net on £2,000 of pay extends by £3,600', () => {
    // the gift pays for it: a contribution the clients choose is cut back if nothing can pay it (FAT-105)
    const { d } = at(facts([job(2_000), gift(10_000)], [ras(4_000)]));
    expect(d.bandExtension!.reliefAtSource).toBeCloseTo(3_600, 8);
  });
});

describe('the Gift Aid charge (ITA 2007 ss423, 424)', () => {
  it('a non-taxpayer: £960 of Gift Aid on £10,000 of pay is charged the £240 the charity claims', () => {
    const { d, py, reserve, yr } = at(facts([job(10_000)], [giftAid(80, { frequency: 'monthly' })]));
    expect(d.giftAid!.gross).toBeCloseTo(1_200, 8);
    expect(d.giftAid!.charge).toBeCloseTo(240, 8);
    expect(py.tax).toBeCloseTo(240, 8);
    expect(reserve.contributions).toBeCloseTo(10_000 - 240 - 960, 8);
    expect(yr.lines.find((l) => l.id === '2026:tax:ann:gift-aid-charge')!.amount).toBeCloseTo(240, 8);
  });

  it('paying some tax: £86 on £13,000 against £200 claimed, so £114 is charged', () => {
    const { d, py } = at(facts([job(13_000)], [giftAid(800)]));
    expect(d.incomeTax.tax).toBeCloseTo(86, 8);
    expect(d.giftAid!.charge).toBeCloseTo(114, 8);
    // NI (13,000 − 12,570) × 8% = 34.40
    expect(py.tax).toBeCloseTo(200 + 34.4, 8);
  });

  it('no income at all: the whole £200 is charged, and the shortfall is unfunded', () => {
    const { py, yr } = at(facts([], [giftAid(800)]));
    expect(py.tax).toBeCloseTo(200, 8);
    expect(yr.household.unfundedShortfall).toBeCloseTo(1_000, 8);
  });

  it('relief at source alone is never charged: the provider’s top-up isn’t clawed back from a non-taxpayer', () => {
    const { py } = at(facts([job(10_000)], [ras(800)]));
    expect(py.tax).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// FAT-84: how much of the tax figures is relief, contribution by contribution.
// ---------------------------------------------------------------------------
describe('the relief each contribution gives', () => {
  const workplace = (method: 'salary_sacrifice' | 'net_pay', share: number): GiftAidFacts => ({
    ...base, id: `w${++n}`, assetId: 'pot', employmentIncomeId: 'job', method, employeeBasis: 'percent', employeeValue: share, employeeAmountIsNet: false,
  });

  it('relief at source on £110,000: £2,000 added by the provider and £4,000 more through self-assessment', () => {
    const { d } = at(facts([job(110_000)], [ras(8_000)]));
    expect(d.relief!.reliefAtSource!.paid).toBeCloseTo(8_000, 8);
    expect(d.relief!.reliefAtSource!.gross).toBeCloseTo(10_000, 8);
    expect(d.relief!.reliefAtSource!.basicRateAdded).toBeCloseTo(2_000, 8);
    expect(d.relief!.reliefAtSource!.higherRate).toBeCloseTo(4_000, 8); // 33,432 − 29,432
  });

  it('Gift Aid on £110,000: the charity claims £2,000; £4,000 more through self-assessment', () => {
    const { d } = at(facts([job(110_000)], [giftAid(8_000)]));
    expect(d.relief!.giftAid).toEqual({ paid: 8_000, gross: expect.closeTo(10_000, 8), claimedByCharity: expect.closeTo(2_000, 8), higherRate: expect.closeTo(4_000, 8) });
  });

  // relief at source first: £5,000 gross alone gives adjusted net income £105,000, allowance £10,070, taxable £99,930,
  // band £42,700: 8,540 + 57,230 × 40% = 31,432. So relief at source 33,432 − 31,432 = 2,000; Gift Aid 31,432 − 29,432 = 2,000
  it('both together: relief at source is taken first, then Gift Aid', () => {
    const { d } = at(facts([job(110_000)], [ras(4_000), giftAid(4_000)]));
    expect(d.relief!.reliefAtSource!.higherRate).toBeCloseTo(2_000, 8);
    expect(d.relief!.giftAid!.higherRate).toBeCloseTo(2_000, 8);
  });

  it('a basic rate taxpayer gets nothing more than the provider’s top-up', () => {
    const { d } = at(facts([job(30_000)], [ras(800)]));
    expect(d.relief!.reliefAtSource!.basicRateAdded).toBeCloseTo(200, 8);
    expect(d.relief!.reliefAtSource!.higherRate).toBeCloseTo(0, 8);
  });

  // £60,000, 5% given up: tax on 57,000 is 10,232, on 60,000 11,432; NI on 57,000 3,150.60, on 60,000 3,210.60
  it('salary sacrifice of £3,000 on £60,000: £1,200 of income tax and £60 of NI saved', () => {
    const { d } = at(facts([job(60_000)], [workplace('salary_sacrifice', 0.05)]));
    expect(d.relief!.salarySacrifice!.amount).toBeCloseTo(3_000, 8);
    expect(d.relief!.salarySacrifice!.incomeTax).toBeCloseTo(1_200, 8);
    expect(d.relief!.salarySacrifice!.ni).toBeCloseTo(60, 8);
    expect(d.relief!.netPay).toBeUndefined();
  });

  it('net pay of £3,000 on £60,000: £1,200 of income tax saved, no NI', () => {
    const { d } = at(facts([job(60_000)], [workplace('net_pay', 0.05)]));
    expect(d.relief!.netPay).toEqual({ amount: expect.closeTo(3_000, 8), incomeTax: expect.closeTo(1_200, 8) });
    expect(d.relief!.salarySacrifice).toBeUndefined();
  });

  it('no contributions, no relief figures', () => {
    expect(at(facts([job(60_000)], [])).d.relief).toBeUndefined();
  });
});
