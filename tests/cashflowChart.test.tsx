// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { cashReserveId, deathTaxYear, project, statePensionAge, taxYearOf } from '@calc/core/cashflow';
import { chartRows, lifeEvents, yearSummary } from '../src/app/cashflow/projection';
import { formatPounds } from '../src/app/format';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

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

/** Gross income, the reserves' interest included (FAT-109): the fixture's only savings income. */
const grossOf = (y: { people: readonly { grossIncome: number }[] }) => y.people.reduce((t, x) => t + x.grossIncome, 0);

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
      expect(r.gross).toBeCloseTo(grossOf(y), 8);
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
    // Bob's CPI-linked pension is level in today's money (Ann's salary is nil after 2045/46); the rest is the reserves' interest
    expect(real[25].gross).toBeCloseTo(grossOf(p.years[25]) / p.years[25].cpiIndex, 6);
    expect(p.years[25].household.externalIncome / p.years[25].cpiIndex).toBeCloseTo(18_000, 6);
  });

  it('drops a client from the ages after their final year', () => {
    const rows = chartRows(p, [ann, bob], 'nominal');
    // Bob reaches 85 on 10 January 2063, in 2062/63
    expect(rows.find((r) => r.year === 2063)!.ages).toBe('Ann 82');
  });
});

describe('a year’s summary (key figures and the selected year)', () => {
  const p = engine();
  const reserves = (y: (typeof p.years)[number]) =>
    y.assets.filter((a) => a.assetId === cashReserveId(ann.id) || a.assetId === cashReserveId(bob.id)).reduce((t, a) => t + a.closing, 0);

  it('is the engine’s figures for every year, in either money', () => {
    for (const basis of ['nominal', 'real'] as const) {
      p.years.forEach((y) => {
        const k = basis === 'real' ? y.cpiIndex : 1;
        const s = yearSummary(y, [ann, bob], basis);
        expect(s.gross).toBeCloseTo(grossOf(y) / k, 8);
        expect(s.tax).toBeCloseTo(y.household.tax / k, 8);
        expect(s.net).toBeCloseTo(y.people.reduce((t, x) => t + x.netIncome, 0) / k, 8);
        expect(s.saved).toBeCloseTo(y.household.assetContributions / k, 8);
        expect(s.drawn).toBeCloseTo(y.household.assetWithdrawals / k, 8);
        expect(s.unfunded).toBeCloseTo(y.household.unfundedShortfall / k, 8);
        expect(s.reserves).toBeCloseTo(reserves(y) / k, 8);
        if (grossOf(y) > 0) expect(s.taxRate).toBeCloseTo(y.household.tax / grossOf(y), 10);
        else expect(s.taxRate).toBeNull();
      });
    }
  });

  it('2026/27 by hand: £78,000 gross, £15,728.60 tax and NI (20.2%), all of the net saved', () => {
    const s = yearSummary(p.years[0], [ann, bob], 'nominal');
    expect(s).toMatchObject({ label: '2026/27', ages: 'Ann 45, Bob 48', gross: 78_000 });
    expect(s.tax).toBeCloseTo(11_432 + 3_210.6 + 1_086, 6);
    expect(s.taxRate).toBeCloseTo(15_728.6 / 78_000, 10);
    expect(s.saved).toBeCloseTo(78_000 - 15_728.6, 6); // no spending until Phase 4
    expect(s.drawn).toBe(0);
  });

  it('has no tax rate in a year with no income', () => {
    const y = { ...p.years[0], people: p.years[0].people.map((x) => ({ ...x, grossIncome: 0, tax: 0, netIncome: 0 })) };
    expect(yearSummary(y, [ann, bob], 'nominal').taxRate).toBeNull();
  });
});

describe('life events under the chart', () => {
  const last = deathTaxYear(ann.dateOfBirth!, 90);

  it('marks each client’s State Pension age and final year, in order', () => {
    const events = lifeEvents([{ person: ann, ageAtDeath: 90 }, { person: bob, ageAtDeath: 85 }], 2026, last);
    expect(events.map((e) => [e.year, e.text])).toEqual([
      [taxYearOf(statePensionAge(bob.dateOfBirth!).date!), 'Bob’s State Pension age'],
      [2048, 'Ann’s State Pension age'], // 68 on 15 June 2048
      [2062, 'Bob’s final year'], // 85 on 10 January 2063
      [last, 'Ann’s final year'],
    ]);
  });

  it('leaves out a State Pension age after the final year, and anything outside the projection', () => {
    expect(lifeEvents([{ person: ann, ageAtDeath: 66 }], 2026, 2070).map((e) => e.kind)).toEqual(['finalYear']);
    expect(lifeEvents([{ person: ann, ageAtDeath: 90 }], 2050, 2060)).toEqual([]);
    expect(lifeEvents([{ person: { ...ann, dateOfBirth: null }, ageAtDeath: 90 }], 2026, 2070)).toEqual([]);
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
      // spending and tax (no spending: the tax), nothing drawn, nothing unpaid (FAT-105, FAT-195)
      formatPounds(y.household.outgoings + y.household.tax), '—', '—', '—',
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
    expect(row('2036/37').getAllByRole('cell')[1].textContent).toBe(formatPounds(grossOf(p) / p.cpiIndex));
    expect(row('2036/37').getAllByRole('cell')[1].textContent).not.toBe(nominal);
    expect(row('2026/27').getAllByRole('cell')[1].textContent).toBe('£78,000');
  });

  /** A figure's value and note in a key-figure tile or the year panel. */
  const figure = (scope: ReturnType<typeof within>, label: string) =>
    within(scope.getByText(label).parentElement!).queryAllByText(/./).slice(1).map((e) => e.textContent);

  it('heads the screen with the CashFlow board’s four tiles, from the engine (FAT-191)', async () => {
    await open();
    expect(screen.getByText(/^2026\/27 to \d{4}\/\d{2} · Ann to \d+, Bob to \d+$/)).toBeTruthy();
    const tiles = within(screen.getByRole('region', { name: 'Key figures' }));
    const years = engine().years;
    // no spending yet, so nothing goes unfunded
    expect(years.some((y) => y.household.unfundedShortfall > 0)).toBe(false);
    expect(figure(tiles, 'Shortfall starts')).toEqual(['Never', 'Spending covered every year']);
    // the fixture holds only the cash reserves, which start empty
    expect(figure(tiles, 'Net worth today')).toEqual(['£0', 'Including the home, after the mortgage']);
    const peak = Math.max(...years.map((y) => y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.closing, 0)));
    expect(peak).toBeGreaterThan(1e6);
    expect(figure(tiles, 'Peak liquid savings')).toEqual([`£${(peak / 1e6).toFixed(1)}m`, 'Pensions, investments and cash']);
    expect(figure(tiles, 'IHT at second death')).toEqual(['Not yet', 'Estates and inheritance tax arrive in Phase 8']);

    // in today's money the peak is divided by that year's CPI index
    fireEvent.click(screen.getByRole('button', { name: 'Today’s money' }));
    const realPeak = Math.max(...years.map((y) => y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.closing, 0) / y.cpiIndex));
    const shown = figure(within(screen.getByRole('region', { name: 'Key figures' })), 'Peak liquid savings')[0];
    expect(shown).toBe(realPeak >= 1e6 ? `£${(realPeak / 1e6).toFixed(1)}m` : `£${Math.round(realPeak / 1e3).toLocaleString('en-GB')}k`);
  });

  it('shows the first year under the chart until another is selected', async () => {
    await open();
    const panel = within(screen.getByRole('region', { name: 'Selected year 2026/27' }));
    expect(panel.getByText('Ann 45, Bob 48')).toBeTruthy();
    expect((panel.getByRole('button', { name: 'Previous year' }) as HTMLButtonElement).disabled).toBe(true);
    expect(panel.getByText('Surplus saved to cash reserves')).toBeTruthy();
  });

  it('selecting a year shows it under the chart in today’s money, steps through years, and opens the full drill-down', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Today’s money' }));
    showTable();
    fireEvent.click(screen.getByRole('button', { name: '2030/31' }));
    expect(currentSearch()).toBe('?money=real&year=2030');
    const y = engine().years.find((x) => x.year === 2030)!;
    const reserves = y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.closing, 0);
    let panel = within(screen.getByRole('region', { name: 'Selected year 2030/31' }));
    expect(panel.getByText('Ann 49, Bob 52')).toBeTruthy();
    expect(figure(panel, 'Money in')[0]).toBe(formatPounds(grossOf(y) / y.cpiIndex));
    expect(figure(panel, 'Tax and NI')[0]).toBe(formatPounds(y.household.tax / y.cpiIndex));
    expect(figure(panel, 'Cash reserves at year end')).toEqual([
      formatPounds(reserves / y.cpiIndex), `${formatPounds(y.household.assetContributions / y.cpiIndex)} saved this year`,
    ]);

    fireEvent.click(panel.getByRole('button', { name: 'Next year' }));
    expect(currentSearch()).toBe('?money=real&year=2031');
    panel = within(screen.getByRole('region', { name: 'Selected year 2031/32' }));
    fireEvent.click(panel.getByRole('button', { name: 'Full drill-down' }));
    await screen.findByRole('tablist', { name: 'Year detail' });
    expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}/years/2031`);
    expect(screen.getByText(/Today’s money \(inflation-adjusted/)).toBeTruthy();
  });

  it('shows clients’ ages under the chart, with what the projection assumes', async () => {
    await open();
    const people = within(screen.getByRole('list', { name: 'People' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(people).toEqual([
      'Ann Smith (A) · to age 90 · final year 2070/71',
      'Bob Smith (B) · to age 85 · final year 2062/63',
    ]);
    const events = within(screen.getByRole('list', { name: 'Life events' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(events).toContain('Ann’s State Pension age: 2048/49');
  });

  it('lists what was left out, folded away under a count', async () => {
    await open();
    const tray = within(screen.getByRole('region', { name: 'Projection warnings' }));
    expect(tray.getByText(/A rental income \(“Flat”\) has no property in the case/)).toBeTruthy();
    expect(tray.getByText(/^1 thing worth checking/)).toBeTruthy();
  });

  it('an empty case still has a chart, with no warnings', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data({ incomes: [] }));
    await screen.findByRole('heading', { name: 'Cash flow' });
    expect(screen.queryByRole('region', { name: 'Projection warnings' })).toBeNull();
    showTable();
    expect(row('2026/27').getAllByRole('cell').slice(1).map((c) => c.textContent)).toEqual(['£0', '£0', '£0', '£0', '—', '—', '—']);
  });
});
