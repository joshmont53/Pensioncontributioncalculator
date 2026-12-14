// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { resolveYearConfig, type Person, type ProjectionYear } from '@calc/core/cashflow';
import { YearDrillDown } from '../src/app/cashflow/components/YearDrillDown';
import { ViewPreferencesProvider } from '../src/app/cashflow/data/ViewPreferencesProvider';
import { fakeRepository } from './cashflow/fakeRepository';
import { madeByModel } from '../src/app/cashflow/outflow';
import { chartRows, barRow } from '../src/app/cashflow/projection';
import { plansDrawn, shortfallWorking } from '../src/app/cashflow/shortfall';
import { formatPounds } from '../src/app/format';
import { projectFunding, richHousehold } from './cashflow/fundingHousehold';

// FAT-116 (board ShortfallWorking) and FAT-195: the year drill-down shows how a shortfall was funded, step by step, from
// the engine's record of the year's draws. Ann (tests/cashflow/fundingHousehold.ts) has no income and £60,000 of
// spending; Standard order draws her SIPP, general account and ISA in 2026/27, and leaves spending unpaid from 2031/32.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const projection = projectFunding(richHousehold());
const ann = { ...richHousehold().facts.people[0], clientId: 'c', createdAt: '', updatedAt: '' } as unknown as Person;
const at = (y: number) => projection.years.find((x) => x.year === y)!;
const settings = (y: number) => resolveYearConfig(y, { overrides: [] }).values as Record<string, unknown>;
const money = (v: number) => formatPounds(v);
const name = () => 'Ann';

function open(year: ProjectionYear, tab: string) {
  render(
    <MemoryRouter>
      <ViewPreferencesProvider userId="u" repository={() => fakeRepository().repository}>
      <YearDrillDown
        year={year} people={[ann]} incomes={[]} years={projection.years} settings={settings(year.year)} scenarioName="Base"
        basis="nominal" onBasisChange={() => {}} firstYear={2026} onBack={() => {}} drawOrderHref="/draw-order"
      />
      </ViewPreferencesProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('tab', { name: tab }));
}

describe('the working (FAT-116)', () => {
  it('one row per line of the order, each with what it took, the tax on it, what it raised and the gap left', () => {
    const w = shortfallWorking(at(2026), money, name, settings(2026))!;
    expect(w.strategy).toBe('Standard order');
    expect(w.rows.map((r) => [r.step, r.plan, Math.round(r.taken), Math.round(r.tax), Math.round(r.net)])).toEqual([
      ['Pension up to the personal allowance left', 'Ann’s SIPP', 16760, 0, 16760],
      ['General accounts up to the CGT exempt amount', 'Ann’s General account', 9000, 0, 9000],
      ['ISAs', 'Ann’s ISA', 30000, 0, 30000],
      ['General accounts, the rest', 'Ann’s General account', 4511, 271, 4240],
    ]);
    expect(w.rows[0].how).toBe('£4,190 tax-free, £12,570 taxable, with no tax');
    expect(w.rows[1].how).toBe('£9,000 sold: 33.3% of it is gain, so a £3,000 gain, all exempt');
    // the gap closes on the last line
    expect(w.rows.at(-1)!.left).toBeCloseTo(0, 0);
    expect(w.unpaid).toBe(0);
  });

  it('the Income detail tab opens with the shortfall, its working, the chart’s bar and the system-made transactions', () => {
    open(at(2026), 'Income detail');
    const s = within(screen.getByRole('region', { name: 'Shortfall' }));
    expect(s.getByText('Spending and tax not covered by regular income. All of it funded from savings; nothing unpaid.')).toBeTruthy();
    expect(s.getByText('The working, step by step (Standard order)')).toBeTruthy();
    const rows = within(s.getByRole('table', { name: 'The working, step by step' })).getAllByRole('row');
    expect(rows).toHaveLength(6); // the header, four lines, the total
    expect(within(rows[4]).getByText('£271')).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: 'Hide working ▴' }));
    expect(s.queryByRole('table')).toBeNull();
    // nothing unpaid, so no "Spending not paid"
    expect(screen.queryByRole('region', { name: 'Spending not paid' })).toBeNull();
    const sys = within(screen.getByRole('region', { name: 'System-made transactions' }));
    expect(sys.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Pension withdrawal', 'Sale of holdings', 'Withdrawal']);
    expect(screen.getByRole('region', { name: 'The year on the chart' })).toBeTruthy();
    // the tab's own cards follow, unchanged
    expect(screen.getByText('Income and tax bands')).toBeTruthy();
    fireEvent.click(sys.getByRole('button', { name: 'Outflow detail →' }));
    expect(screen.getByRole('tabpanel', { name: 'Outflow detail' })).toBeTruthy();
  });

  it('the pension draw is an income row marked Auto; the rows still add up to the engine’s line', () => {
    open(at(2026), 'Income detail');
    const table = within(screen.getByRole('table', { name: 'Income sources' }));
    expect(table.getAllByText('Auto')).toHaveLength(2); // its taxable part and its tax-free part
    expect(table.getAllByText('Drawn to cover the shortfall')).toHaveLength(2);
  });

  it('a year savings ran out: what wasn’t paid, discretionary first', () => {
    const y = at(2031);
    open(y, 'Income detail');
    const np = within(screen.getByRole('region', { name: 'Spending not paid' }));
    const f = y.household.funding!;
    expect(np.getByText(`Spending not paid: ${money(f.unpaidDiscretionary + f.unpaidEssential)}`)).toBeTruthy();
    expect(np.getByText(`${money(f.unpaidDiscretionary)} of £15,000`)).toBeTruthy();
    expect(np.getByText('£0 of £45,000')).toBeTruthy();
    // cash below what it keeps is its own step
    expect(within(screen.getByRole('table', { name: 'The working, step by step' })).getByText('1. Pension up to the personal allowance left')).toBeTruthy();
    expect(screen.getByText(/Cash below what it keeps/)).toBeTruthy();
  });

  it('a year with no shortfall shows the tab as before', () => {
    const y = projection.years.find((x) => !shortfallWorking(x, money, name, settings(x.year)))!;
    if (!y) return;
    open(y, 'Income detail');
    expect(screen.queryByRole('region', { name: 'Shortfall' })).toBeNull();
  });
});

describe('where else the draws show (FAT-116)', () => {
  it('the Summary lists each plan drawn, in order, then the draw order with its link', () => {
    open(at(2026), 'Summary');
    expect(screen.getByText('Drawn from savings, in order')).toBeTruthy();
    expect(screen.getByText('1. Ann’s SIPP')).toBeTruthy();
    expect(screen.getByText('2. Ann’s General account')).toBeTruthy();
    expect(screen.getByText('3. Ann’s ISA')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See the draw order →' }).getAttribute('href')).toBe('/draw-order');
  });

  it('each plan’s panel shows what was taken and its place in the order', () => {
    open(at(2026), 'Assets & liabilities');
    const isa = within(screen.getByRole('group', { name: 'ISA' }));
    expect(isa.getByText('Drawn to cover the shortfall: £30,000')).toBeTruthy();
    expect(isa.getByText(/3rd this year, after Ann’s SIPP and Ann’s General account/)).toBeTruthy();
  });

  it('the Outflow tab’s system-made transactions: the plans drawn, then what wasn’t paid, split', () => {
    const rows = madeByModel(at(2031), [{ id: 'ann', firstName: 'Ann' }], money, settings(2031));
    expect(rows[0]).toMatchObject({ what: 'Pension withdrawal', from: 'Ann’s SIPP', to: 'Cash' });
    expect(rows.map((r) => r.what)).toContain('Discretionary not paid');
    expect(plansDrawn(at(2026), money, name, settings(2026)).map((p) => p.place)).toEqual([1, 2, 3]);
  });
});

describe('the chart (FAT-195)', () => {
  it('red only for spending not paid, discretionary then essential; cash accounts drawn are in "Drawn from savings"', () => {
    const rows = chartRows(projection, [ann], 'nominal');
    const r31 = rows.find((r) => r.year === 2031)!;
    expect(r31.unpaidDiscretionary).toBeCloseTo(at(2031).household.funding!.unpaidDiscretionary, 6);
    expect(r31.unpaidEssential).toBeCloseTo(0, 6);
    // the £5,000 Ann's easy access account keeps, drawn below its floor
    expect(r31.drawn).toBeGreaterThanOrEqual(5000 - 0.01);
    const r32 = barRow(rows.find((r) => r.year === 2032)!);
    expect(r32.notPaidDiscretionary).toBeCloseTo(15_000, 0);
    expect(r32.notPaidEssential).toBeCloseTo(45_000, 0);
  });
});
