import { describe, expect, it } from 'vitest';
import { checkRows, PRODUCTS, previewFor, previewTerms, type PreviewTerms } from '../src/app/cashflow/addAsset';
import { makeCase, makeClient, makePerson, makeOverride } from './cashflow/fakeRepository';

// FAT-188: the Add asset page's products, check step and preview.

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true });
const model = makeCase(household.id, { startTaxYear: 2026 });
const terms: PreviewTerms = { investmentReturn: 0.05, cashReturn: 0.03, propertyGrowth: 0.03, businessGrowth: 0.04, allowanceRateText: '5%', startYear: 2026 };
const gia = {
  caseId: model.id, clientId: household.id, name: 'Share portfolio', wrapper: 'gia' as const, value: 30_000, valueAsAt: '2026-04-01', baseCost: 22_000,
  growthRate: null, annualCharge: 0.004, yieldRate: 0.02, incomeTreatment: 'reinvest' as const,
  owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }], scenarioId: null,
};
const cash = {
  caseId: model.id, clientId: household.id, name: 'Savings', accountType: 'easy_access' as const, balance: 10_000, valueAsAt: '2026-04-01',
  interestRate: 0.035, isCashIsa: false, owners: [{ personId: ann.id, share: 1 }], scenarioId: null,
};

describe('the products', () => {
  it('are the board’s, every one available (FAT-107 added the last five)', () => {
    expect(PRODUCTS.map((p) => p.id)).toEqual(['ssisa', 'lisa', 'gia', 'vct', 'eis', 'seis', 'cur', 'sav', 'fix', 'cisa', 'pb', 'onb', 'offb', 'home', 'second', 'btl', 'hol', 'comm', 'over', 'bus', 'car', 'art', 'oth']);
    expect(PRODUCTS.filter((p) => p.later || p.kind == null)).toEqual([]);
    expect(PRODUCTS.find((p) => p.id === 'pb')).toMatchObject({ kind: 'cash', preset: { tax: 'pb' } });
    expect(PRODUCTS.filter((p) => p.group === 'Other assets').map((p) => [p.kind, (p.preset as { kind?: string }).kind])).toEqual([['other', 'business'], ['other', 'car'], ['other', 'art'], ['other', 'other_asset']]);
    expect(PRODUCTS.find((p) => p.id === 'comm')?.preset).toMatchObject({ propertyUse: 'commercial' });
  });
});

describe('checkRows', () => {
  it('lists every field by section; a joint owner names the first share', () => {
    const groups = checkRows('inv', gia, [ann, bob]);
    expect(groups.map((g) => g.title)).toEqual(['The account', 'Growth, charges and income', 'Ownership']);
    expect(groups[0].rows).toContainEqual({ l: 'Base cost', v: '£22,000' });
    expect(groups[1].rows).toContainEqual({ l: 'Growth a year', v: '—' });
    expect(groups[1].rows).toContainEqual({ l: 'Annual charge', v: '0.4%' });
    expect(groups[2].rows).toEqual([{ l: 'Owner', v: 'Joint, Ann 50%' }]);
  });

  it('a scenario switch reads Yes or No', () => {
    const groups = checkRows('cash', { ...cash, scenarioId: 's' }, [ann], { scenarioName: 'Retire early' });
    expect(groups.at(-1)).toEqual({ title: 'Scenario', rows: [{ l: 'A new plan in the open scenario (Retire early)', v: 'Yes' }] });
    expect(groups[0].rows.map((r) => r.l)).not.toContain('Balance');
  });
});

describe('previewFor', () => {
  it('grows cash at its rate: £10,000 at 3.5% is £39,593 in 2066', () => {
    const p = previewFor({ label: 'Savings account' }, 'cash', cash, [ann], terms, { count: 3, total: 500_000 });
    expect(p.bars).toHaveLength(9);
    expect(p.bars[8].year).toBe(2066);
    expect(Math.round(p.bars[8].value)).toBe(39_593);
    expect(p.bars[1].tip).toBe('2031/32 · £11,877');
    expect(p.note).toBe('Illustrative: 3.5% interest a year, before payments in, sales and transfers.');
    expect(p.facts).toEqual([{ l: 'Assets today', v: '£500,000 → £510,000' }, { l: 'Assets', v: '3 → 4' }]);
    expect(p.kind).toBe('Savings account · Ann');
  });

  it('a blank growth uses the setting, less the charge', () => {
    const p = previewFor({ label: 'General account' }, 'inv', gia, [ann, bob], terms, { count: 0, total: 0 });
    expect(p.note).toBe('Illustrative: 4.6% a year after charges (the investment return setting), before payments in, sales and transfers.');
    expect(p.bars[1].value).toBeCloseTo(30_000 * 1.046 ** 5, 6);
    expect(p.tags).toEqual(['CGT and dividend tax']);
  });

  it('before a value is typed it reads "Not yet valued"', () => {
    const p = previewFor({ label: 'Main home' }, 'prop', { propertyUse: 'main_residence' }, [ann], terms, { count: 0, total: 0 });
    expect(p.value).toBe('Not yet valued');
    expect(p.name).toBe('Main home');
    expect(p.where).toContain('No capital gains tax on a sale while it’s the main home');
  });

  it('the settings come from the case’s overrides', () => {
    const t = previewTerms(2026, [makeOverride({ scope: 'case', caseId: model.id, key: 'economic.cashReturn', value: 0.02 })], model.id, null, '5%');
    expect(t.cashReturn).toBe(0.02);
  });
});
