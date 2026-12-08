// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { project, type IncomeWithDetails } from '@calc/core/cashflow';
import { incomeSourceRows, taxBandPicture } from '../src/app/cashflow/drilldown';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-76: company dividends in the year drill-down: their treatment, their
// zones on the band bar, and the tax card's dividend section. 2026/27 rUK:
// allowance £12,570 (tapered over £100,000), basic rate band £37,700, dividend
// allowance £500, dividend rates 10.75% / 35.75% / 39.35%.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 })];
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;

const salary = (amount: number) => makeIncome(model, ann.id, { amount, escalationType: 'none' });
const dividends = (amount: number) => makeIncome(model, ann.id, { incomeType: 'company_dividend', description: 'Smith Ltd', amount, escalationType: 'none' });
const firstYear = (incomes: IncomeWithDetails[]) => {
  const y = project({ caseRecord: model, people: [ann], profiles, incomes }, { id: base.id, caseId: model.id, isBase: true }, { overrides: [] }).years[0];
  return { y, pic: taxBandPicture(y, incomeSourceRows(y, incomes, [ann]), ann.id)! };
};
const parts = (pic: ReturnType<typeof firstYear>['pic']) => pic.zones.map((z) => [z.kind, z.part ?? null, z.from, z.to, z.rate]);

describe('the band bar', () => {
  it('director, £12,570 salary + £50,000 dividends: the dividend allowance, then ordinary and upper rates', () => {
    const { y, pic } = firstYear([salary(12_570), dividends(50_000)]);
    expect(parts(pic)).toEqual([
      ['nil', null, 0, 12_570, 0],
      ['dividendsNil', 'dividendAllowance', 12_570, 13_070, 0],
      ['dividends', 'ordinary', 13_070, 50_270, 0.1075],
      ['dividends', 'upper', 50_270, 62_570, 0.3575],
    ]);
    expect(pic.thresholds).toEqual([0, 12_570, 50_270]);
    // the zones are the tax
    const zoneTax = pic.zones.reduce((t, z) => t + (z.to - z.from) * (z.rate ?? 0), 0);
    expect(zoneTax).toBeCloseTo(y.people[0].taxDetail!.dividendTax!.tax, 6);
    expect(zoneTax).toBeCloseTo(8_396.25, 6);
  });

  it('the taper: the allowance falls to £6,285 and the higher rate edge moves down to £43,985', () => {
    const { pic } = firstYear([salary(12_570), dividends(100_000)]);
    expect(parts(pic)).toEqual([
      ['nil', null, 0, 6_285, 0],
      ['basic', null, 6_285, 12_570, 0.2],
      ['dividendsNil', 'dividendAllowance', 12_570, 13_070, 0],
      ['dividends', 'ordinary', 13_070, 43_985, 0.1075],
      ['dividends', 'upper', 43_985, 112_570, 0.3575],
    ]);
    expect(pic.thresholds).toEqual([0, 6_285, 43_985, 100_000]);
    // dividends are in the taper, so its effective rate isn't a single figure
    expect(pic.taper).toEqual({ from: 100_000, to: 112_570, effective: null });
  });

  it('s25: £270 of the allowance at the start of the dividends; the higher rate starts after it', () => {
    const { pic } = firstYear([salary(50_000), dividends(10_000)]);
    expect(parts(pic)).toEqual([
      ['nil', null, 0, 12_300, 0],
      ['basic', null, 12_300, 50_000, 0.2],
      ['dividendsNil', 'allowance', 50_000, 50_270, 0],
      ['dividendsNil', 'dividendAllowance', 50_270, 50_770, 0],
      ['dividends', 'upper', 50_770, 60_000, 0.3575],
    ]);
    expect(pic.thresholds).toEqual([0, 12_300, 50_270]);
  });
});

describe('on the drill-down', () => {
  const data = (incomes: IncomeWithDetails[]): FakeData => ({
    clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, incomes,
  });

  it('director: the treatment, the tax card’s dividend section and the zones on the bar', async () => {
    renderCashFlow(`${at}/years/2026`, data([salary(12_570), dividends(50_000)]));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Income tax · dividends, no NI')).toBeTruthy();

    const card = within(screen.getByRole('region', { name: 'Total tax liability' }));
    expect(card.getByText('Dividend income tax')).toBeTruthy();
    expect(card.getByText('£50,000 dividends, taxed after all other income')).toBeTruthy();
    expect(card.getByText('Dividend allowance (0%)')).toBeTruthy();
    expect(card.getByText('on £500 of £500')).toBeTruthy();
    expect(card.getByText('Dividend ordinary rate (10.75%)')).toBeTruthy();
    expect(card.getByText('£3,999')).toBeTruthy();
    expect(card.getByText('Dividend upper rate (35.75%)')).toBeTruthy();
    expect(card.getByText('£4,397')).toBeTruthy();
    expect(card.getByText('Tax on non-savings income')).toBeTruthy();
    expect(card.getByText('Tax on dividends')).toBeTruthy();
    expect(card.getByText('No National Insurance')).toBeTruthy();
    expect(card.getAllByText('£8,396').length).toBeGreaterThanOrEqual(2); // tax on dividends, total income tax

    const bar = screen.getByRole('group', { name: 'Ann’s income and tax bands' });
    expect(bar.querySelector('[data-part="dividendAllowance"]')).toBeTruthy();
    expect(bar.querySelector('[data-zone="dividends"][data-part="upper"]')).toBeTruthy();
    expect(bar.querySelector('[data-edge="dividends"]')).toBeTruthy();
    fireEvent.mouseMove(bar.querySelector('[data-zone="dividends"][data-part="upper"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('35.75% — Dividend upper rate');
    expect(screen.getByRole('tooltip').textContent).toContain('Tax: £4,397');
    expect(screen.getByText('Dividends (taxed after all other income)')).toBeTruthy();
    expect(screen.queryByText(/Phase 3d/)).toBeNull();
  });

  it('says where the allowance went when some is set against dividends', async () => {
    renderCashFlow(`${at}/years/2026`, data([salary(50_000), dividends(10_000)]));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(card.getByText('£12,300 of the allowance used here; £270 against dividends, as that gives less tax (ITA 2007 s25)')).toBeTruthy();
    expect(card.getByText('Dividend allowance (0%)')).toBeTruthy();
    expect(card.getByText('on £270')).toBeTruthy(); // the personal allowance row in the dividend section
  });
});
