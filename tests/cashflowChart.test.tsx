// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { chartRows } from '../src/app/cashflow/projection';
import { formatPounds } from '../src/app/cashflow/format';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-59: the cash flow chart. Its figures must be the engine's, and the
// "today's money" toggle must divide by the engine's CPI index.

beforeAll(() => {
  // jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const salary = makeIncome(model, ann.id, { amount: 60_000, endTaxYear: 2045 });
const pension = makeIncome(model, bob.id, { incomeType: 'other_taxable', description: 'Pension', amount: 1_500, frequency: 'monthly', escalationType: 'cpi' });
const rent = makeIncome(model, null, { incomeType: 'rental', description: 'Flat', escalationType: 'cpi' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [household], people: [ann, bob], cases: [model], scenarios: [base], incomes: [salary, pension, rent], profiles, ...over,
});

const engine = () => project(
  { caseRecord: model, people: [ann, bob], profiles, incomes: [salary, pension, rent] },
  { id: base.id, caseId: model.id },
  { overrides: [] },
);

describe('chart rows', () => {
  const p = engine();

  it('are the engine’s figures, year by year', () => {
    const rows = chartRows(p, [ann, bob], 'nominal');
    expect(rows).toHaveLength(p.years.length);
    rows.forEach((r, i) => {
      const y = p.years[i];
      expect(r.year).toBe(y.year);
      expect(r.gross).toBe(y.household.externalIncome);
      expect(r.tax).toBe(y.household.tax);
      expect(r.net).toBeCloseTo(y.people.reduce((t, x) => t + x.netIncome, 0), 8);
    });
    expect(rows[0]).toMatchObject({ label: '2026/27', ages: 'Ann 45, Bob 48', agesShort: '45 / 48', gross: 78_000 });
  });

  it('today’s money divides each year by the CPI index (2% a year by default)', () => {
    const nominal = chartRows(p, [ann, bob], 'nominal');
    const real = chartRows(p, [ann, bob], 'real');
    expect(real[0]).toEqual(nominal[0]);
    expect(real[2].gross).toBeCloseTo(nominal[2].gross / 1.02 ** 2, 8);
    expect(real[2].net).toBeCloseTo(nominal[2].net / p.years[2].cpiIndex, 8);
    // Bob's CPI-linked pension is level in today's money (Ann's salary is nil after 2045/46)
    expect(real[25].gross).toBeCloseTo(18_000, 6);
  });

  it('drops a client from the ages after their final year', () => {
    const rows = chartRows(p, [ann, bob], 'nominal');
    // Bob reaches 85 on 10 January 2063, in 2062/63
    expect(rows.find((r) => r.year === 2063)!.ages).toBe('Ann 82');
  });
});

describe('the chart on the scenario screen', () => {
  const open = async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data());
    await screen.findByRole('heading', { name: 'Cash flow' });
  };
  const showTable = () => fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
  const row = (label: string) => within(within(screen.getByRole('table', { name: 'Cash flow figures' })).getByRole('row', { name: new RegExp(`^${label.replace('/', '\\/')}`) }));

  it('shows each year’s figures from the engine, rounded to the pound', async () => {
    await open();
    showTable();
    const y = engine().years[0];
    expect(row('2026/27').getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'Ann 45, Bob 48', formatPounds(y.household.externalIncome), formatPounds(y.household.tax), formatPounds(y.household.externalIncome - y.household.tax),
    ]);
    // Ann £60,000 salary: income tax £11,432 + NI £3,210.60; Bob £18,000: income tax £1,086
    expect(row('2026/27').getAllByRole('cell')[2].textContent).toBe('£15,729');
  });

  it('switches to today’s money', async () => {
    await open();
    showTable();
    const nominal = row('2036/37').getAllByRole('cell')[1].textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Today’s money' }));
    expect(screen.getByRole('button', { name: 'Today’s money' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/divided by CPI inflation since 2026\/27/)).toBeTruthy();
    const p = engine().years.find((y) => y.year === 2036)!;
    expect(row('2036/37').getAllByRole('cell')[1].textContent).toBe(formatPounds(p.household.externalIncome / p.cpiIndex));
    expect(row('2036/37').getAllByRole('cell')[1].textContent).not.toBe(nominal);
    expect(row('2026/27').getAllByRole('cell')[1].textContent).toBe('£78,000');
  });

  it('selecting a year opens its drill-down, keeping today’s money', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Today’s money' }));
    showTable();
    fireEvent.click(screen.getByRole('button', { name: '2030/31' }));
    await screen.findByRole('tablist', { name: 'Year detail' });
    expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}/years/2030`);
    expect(screen.getByText(/Today’s money \(inflation-adjusted/)).toBeTruthy();
  });

  it('lists what was left out', async () => {
    await open();
    expect(within(screen.getByRole('region', { name: 'Projection warnings' })).getByText(/Rental income \(“Flat”\) needs a property/)).toBeTruthy();
  });

  it('an empty case still has a chart, with no warnings', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data({ incomes: [] }));
    await screen.findByRole('heading', { name: 'Cash flow' });
    expect(screen.queryByRole('region', { name: 'Projection warnings' })).toBeNull();
    showTable();
    expect(row('2026/27').getAllByRole('cell').slice(1).map((c) => c.textContent)).toEqual(['£0', '£0', '£0']);
  });
});
