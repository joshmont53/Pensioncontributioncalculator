// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { project, type IncomeWithDetails } from '@calc/core/cashflow';
import { incomeSourceRows, taxBandPicture } from '../src/app/cashflow/drilldown';
import { TaxBandChart } from '../src/app/cashflow/components/TaxBandChart';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-61: the income-and-tax-bands bar. Its zones must be the engine's band
// breakdown, laid end to end, at each band edge. 2026/27 rUK: allowance
// £12,570, basic rate band £37,700, taper from £100,000 (gone at £125,140),
// additional rate on taxable income over £125,140.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];

function firstYear(incomes: IncomeWithDetails[]) {
  const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes }, { id: base.id, caseId: model.id }, { overrides: [] });
  const y = p.years[0];
  return { y, rows: incomeSourceRows(y, incomes) };
}
/** Ann's picture for a salary of `amount` in 2026/27. */
function annOn(amount: number) {
  const { y, rows } = firstYear([makeIncome(model, ann.id, { amount })]);
  return taxBandPicture(y, rows, ann.id)!;
}
const zones = (pic: ReturnType<typeof annOn>) => pic.zones.map((z) => [z.kind, z.from, z.to]);

describe('the bands, at each edge', () => {
  it('£12,570: all within the allowance', () => {
    const pic = annOn(12_570);
    expect(zones(pic)).toEqual([['nil', 0, 12_570]]);
    expect(pic.thresholds).toEqual([0, 12_570]);
    expect(pic.taper).toBeNull();
    expect(pic.taxedTo).toBe(12_570);
  });

  it('£50,270: fills the basic rate band exactly', () => {
    const pic = annOn(50_270);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 50_270]]);
    expect(pic.thresholds).toEqual([0, 12_570]);
  });

  it('£60,000: £9,730 at the higher rate', () => {
    const pic = annOn(60_000);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 50_270], ['higher', 50_270, 60_000]]);
    expect(pic.zones.map((z) => z.rate)).toEqual([0, 0.2, 0.4]);
    expect(pic.thresholds).toEqual([0, 12_570, 50_270]);
  });

  it('£100,000: the full allowance, no taper yet', () => {
    const pic = annOn(100_000);
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 50_270], ['higher', 50_270, 100_000]]);
    expect(pic.taper).toBeNull();
  });

  it('£110,000: the allowance falls to £7,570 and the taper shows over £100,000 to £110,000', () => {
    const pic = annOn(110_000);
    expect(zones(pic)).toEqual([['nil', 0, 7_570], ['basic', 7_570, 45_270], ['higher', 45_270, 110_000]]);
    expect(pic.taper).toEqual({ from: 100_000, to: 110_000, effective: expect.closeTo(0.6) });
    expect(pic.thresholds).toEqual([0, 7_570, 45_270, 100_000]);
  });

  it('£125,140: no allowance left; the taper spans £100,000 to £125,140', () => {
    const pic = annOn(125_140);
    expect(zones(pic)).toEqual([['basic', 0, 37_700], ['higher', 37_700, 125_140]]);
    expect(pic.taper).toEqual({ from: 100_000, to: 125_140, effective: expect.closeTo(0.6) });
    expect(pic.thresholds).toEqual([0, 37_700, 100_000]);
  });

  it('£150,000: £24,860 at the additional rate; the taper stops at £125,140', () => {
    const pic = annOn(150_000);
    expect(zones(pic)).toEqual([['basic', 0, 37_700], ['higher', 37_700, 125_140], ['additional', 125_140, 150_000]]);
    expect(pic.taper).toEqual({ from: 100_000, to: 125_140, effective: expect.closeTo(0.6) });
    expect(pic.thresholds).toEqual([0, 37_700, 100_000, 125_140]);
  });

  it('the bar ends at the person’s total income', () => {
    for (const amount of [12_570, 60_000, 150_000]) expect(annOn(amount).end).toBe(amount);
  });

  it('the zones are the engine’s tax: each band’s width × rate adds up to its income tax', () => {
    for (const amount of [12_570, 50_270, 60_000, 110_000, 125_140, 150_000]) {
      const { y, rows } = firstYear([makeIncome(model, ann.id, { amount })]);
      const pic = taxBandPicture(y, rows, ann.id)!;
      const tax = pic.zones.reduce((t, z) => t + (z.to - z.from) * (z.rate ?? 0), 0);
      expect(tax).toBeCloseTo(y.people.find((p) => p.personId === ann.id)!.taxDetail!.incomeTax.tax, 6);
    }
  });
});

describe('income outside the bands', () => {
  const salary = makeIncome(model, ann.id, { amount: 30_000 });
  const dividends = makeIncome(model, ann.id, { incomeType: 'company_dividend', description: 'Smith Ltd', amount: 4_000, escalationType: 'none' });
  const trade = makeIncome(model, bob.id, { incomeType: 'self_employment', description: 'Joinery', amount: 20_000, escalationType: 'earnings', selfEmployment: { usesTradingAllowance: true } });

  it('dividends follow the other income: the dividend allowance, then the dividend rates (FAT-76)', () => {
    const { y, rows } = firstYear([salary, dividends]);
    const pic = taxBandPicture(y, rows, ann.id)!;
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 30_000], ['dividendsNil', 30_000, 30_500], ['dividends', 30_500, 34_000]]);
    expect(pic.zones.slice(2).map((z) => [z.part, z.rate])).toEqual([['dividendAllowance', 0], ['ordinary', 0.1075]]);
    expect(pic.gross).toBe(34_000);
    expect(pic.savingsTo).toBe(30_000);
    expect(pic.taxedTo).toBe(34_000);
  });

  it('the trading allowance is tax-free, after the taxable profit', () => {
    const { y, rows } = firstYear([trade]);
    const pic = taxBandPicture(y, rows, bob.id)!;
    expect(zones(pic)).toEqual([['nil', 0, 12_570], ['basic', 12_570, 19_000], ['taxFree', 19_000, 20_000]]);
    expect(pic.taxFreeParts).toEqual([{ label: 'Trading allowance', amount: 1_000 }]);
    expect(pic.taxedTo).toBe(19_000);
  });

  it('no picture for someone with no income', () => {
    const { y, rows } = firstYear([salary]);
    expect(taxBandPicture(y, rows, bob.id)).toBeNull();
  });
});

describe('the bar', () => {
  const avatar = () => null;
  function draw(incomes: IncomeWithDetails[], k = 1) {
    const { y, rows } = firstYear(incomes);
    render(<TaxBandChart year={y} rows={rows} clients={[ann, bob]} k={k} avatar={avatar} />);
  }

  it('draws a zone per band, with its rate and the thresholds', () => {
    draw([makeIncome(model, ann.id, { amount: 110_000 })]);
    const bar = within(screen.getByRole('group', { name: 'Ann’s income and tax bands' }));
    expect(screen.queryByRole('group', { name: /Bob/ })).toBeNull();
    const svg = bar.getByRole('img', { name: 'Income £110,000 across the tax bands' });
    expect([...svg.querySelectorAll('[data-zone]')].map((e) => e.getAttribute('data-zone'))).toEqual(['nil', 'basic', 'higher', 'taper']);
    for (const t of ['0%', '20%', '40%', '£7,570', '£45,270', '£100,000', 'Total income', '60% effective: allowance taper']) expect(bar.getByText(t)).toBeTruthy();
    expect(screen.getByText('Allowance taper (60% effective rate)')).toBeTruthy();
  });

  it('shows a band’s figures on hover', () => {
    draw([makeIncome(model, ann.id, { amount: 60_000 })]);
    fireEvent.mouseMove(document.querySelector('[data-zone="higher"]')!);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('40% — Higher rate');
    expect(tip.textContent).toContain('£9,730 of income, £50,270 to £60,000');
    expect(tip.textContent).toContain('Tax: £3,892');
  });

  it('marks taxable income where tax-free income follows', () => {
    draw([makeIncome(model, bob.id, { incomeType: 'self_employment', description: 'Joinery', amount: 20_000, escalationType: 'none', selfEmployment: { usesTradingAllowance: true } })]);
    const bar = within(screen.getByRole('group', { name: 'Bob’s income and tax bands' }));
    expect(bar.getByText('Income liable to tax')).toBeTruthy();
    expect(bar.getByText('£19,000')).toBeTruthy();
    fireEvent.mouseMove(document.querySelector('[data-zone="taxFree"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('Trading allowance: £1,000');
  });

  it('every bar is the same length: £0 at the left end, each person’s total at the right', () => {
    // £12,570 and £150,000: very different incomes, the same bar (jsdom has no layout, so the width is the 900px fallback)
    draw([makeIncome(model, ann.id, { amount: 150_000 }), makeIncome(model, bob.id, { amount: 12_570 })]);
    const groups = ['Ann', 'Bob'].map((n) => screen.getByRole('group', { name: `${n}’s income and tax bands` }));
    const totals = groups.map((g) => Number(g.querySelector('[data-marker="total"]')!.getAttribute('x1')));
    const starts = groups.map((g) => Number(g.querySelector('[data-zone]')!.getAttribute('x')));
    const ends = groups.map((g) => Math.max(...[...g.querySelectorAll('[data-zone]')].map((z) => Number(z.getAttribute('x')) + Number(z.getAttribute('width')))));
    expect(totals).toEqual([876, 876]);
    expect(starts).toEqual([24, 24]);
    expect(ends[0]).toBeCloseTo(876, 6);
    expect(ends[1]).toBeCloseTo(876, 6);
  });

  it('a sliver of a band can still be hovered', () => {
    // £125,500: £360 at the additional rate, about 2px of the bar
    draw([makeIncome(model, ann.id, { amount: 125_500 })]);
    expect(Number(document.querySelector('[data-zone="additional"]')!.getAttribute('width'))).toBeLessThan(8);
    fireEvent.mouseMove(document.querySelector('[data-hit="additional"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('45% — Additional rate');
  });

  it('divides by the CPI index in today’s money', () => {
    draw([makeIncome(model, ann.id, { amount: 60_000 })], 1.02);
    expect(screen.getByRole('img', { name: `Income £58,824 across the tax bands` })).toBeTruthy();
  });
});

describe('on the drill-down', () => {
  it('sits in Income detail', async () => {
    const data: FakeData = {
      clients: [household], people: [ann, bob], cases: [model], scenarios: [base], profiles,
      incomes: [makeIncome(model, ann.id, { amount: 60_000 })],
    };
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}/years/2026`, data);
    await screen.findByRole('tablist', { name: 'Year detail' });
    fireEvent.click(screen.getByRole('tab', { name: 'Income detail' }));
    expect(within(screen.getByRole('region', { name: 'Income and tax bands' })).getByRole('img', { name: 'Income £60,000 across the tax bands' })).toBeTruthy();
  });
});
