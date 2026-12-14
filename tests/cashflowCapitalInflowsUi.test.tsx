// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { chartRows } from '../src/app/cashflow/projection';
import { incomeSourceRows, inflowRows } from '../src/app/cashflow/drilldown';
import { ChartTooltip } from '../src/app/cashflow/components/CashFlowChart';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { surplusCard } from './cashflow/drillDown';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-99: gifts, inheritances and protection payouts are capital inflows. The chart shows them as their own band,
// the year view keeps them out of gross income and lists them apart, and the form offers the protection payout type.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1970-06-15' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd', amount: 30_000, escalationType: 'none' });
const inheritance = makeIncome(model, ann.id, { incomeType: 'inheritance_received', description: 'From Aunt May', amount: 100_000, frequency: 'one_off', startTaxYear: 2027, escalationType: 'none' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 })];
const incomes = [salary, inheritance];
const data = (over: Partial<FakeData> = {}): FakeData => ({ clients: [household], people: [ann], cases: [model], scenarios: [base], incomes, profiles, ...over });
// the reserve earns nothing (FAT-109), so the gift adds nothing to the next year's income
const engine = () => project({ caseRecord: model, people: [ann], profiles, incomes }, { id: base.id, caseId: model.id }, { overrides: [NO_RESERVE_INTEREST] });
const cashFlowAt = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const card = (title: string) => within(screen.getByRole('region', { name: title }));

describe('the chart', () => {
  const rows = chartRows(engine(), [ann], 'nominal');
  const y = (year: number) => rows.find((r) => r.year === year)!;

  it('has the inflow as its own figure, outside gross and net income', () => {
    expect(y(2027).inflows).toBe(100_000);
    expect(y(2027).gross).toBe(y(2026).gross);
    expect(y(2027).net).toBe(y(2026).net);
    expect(y(2026).inflows).toBe(0);
  });

  it('names it in the tooltip, the key and the table', async () => {
    render(<ChartTooltip active payload={[{ payload: y(2027) }]} />);
    expect(screen.getByText('Gifts, inheritances and payouts')).toBeTruthy();
    expect(screen.getByText('£100,000')).toBeTruthy();
    expect(screen.getByText(/not income/)).toBeTruthy();
    cleanup();

    renderCashFlow(cashFlowAt, data());
    expect(within(await screen.findByRole('list', { name: 'Key' })).getByText('Gifts, inheritances and payouts (not income)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Cash flow figures' }));
    expect(table.getByRole('columnheader', { name: 'Gifts, inheritances and payouts' })).toBeTruthy();
  });

  it('the selected year’s “Money in” says what came in besides income', async () => {
    renderCashFlow(`${cashFlowAt}?year=2027`, data());
    const panel = await screen.findByRole('region', { name: 'Selected year 2027/28' });
    expect(within(panel).getByText('Gross income, plus £100,000 of gifts, inheritances and payouts')).toBeTruthy();
  });

  it('leaves the band out of the key when there are none', async () => {
    renderCashFlow(cashFlowAt, data({ incomes: [salary] }));
    expect(within(await screen.findByRole('list', { name: 'Key' })).queryByText(/Gifts, inheritances and payouts/)).toBeNull();
  });
});

describe('the year view', () => {
  const y2027 = engine().years.find((x) => x.year === 2027)!;

  it('lists inflows apart from the income sources', () => {
    expect(incomeSourceRows(y2027, incomes).map((r) => r.category)).toEqual(['Employment (PAYE)']);
    const rows = inflowRows(y2027, incomes);
    expect(rows.map((r) => [r.category, r.description, r.amount, r.treatment.label])).toEqual([['Inheritance received', 'From Aunt May', 100_000, 'Tax-free']]);
    expect(y2027.lines.find((l) => l.id === rows[0].lineId)!.amount).toBe(100_000);
  });

  it('shows an “Inflows · not income” section under the income sources, with a total', async () => {
    renderCashFlow(`${cashFlowAt}/years/2027`, data());
    await screen.findByRole('tablist', { name: 'Year detail' });
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const table = within(screen.getByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Inflows · not income')).toBeTruthy();
    expect(table.getByText('Inheritance received')).toBeTruthy();
    const total = table.getByText('Total gross income').closest('tr')!;
    expect(total.textContent).toContain('£30,000');
    expect(table.getByText('Total inflows').closest('tr')!.textContent).toContain('£100,000');
  });

  it('adds a row to the Summary card, and counts it in the surplus', async () => {
    renderCashFlow(`${cashFlowAt}/years/2027`, data());
    await screen.findByRole('tablist', { name: 'Year detail' });
    const summary = surplusCard();
    expect(summary.getByText('Gifts, inheritances and payouts').closest('div')!.parentElement!.textContent).toContain('+£100,000');
  });
});

describe('the income form', () => {
  it('offers a protection payout, with its hint', async () => {
    renderCashFlow(`${cashFlowAt}/income`, data({ incomes: [] }));
    fireEvent.click(within(await screen.findByRole('region', { name: 'Income' })).getByRole('button', { name: 'Add income' }));
    // a type tile (FAT-186)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Protection payout' }));
    expect(screen.getByText(/Group income protection paid through payroll is taxable: use Other taxable income/)).toBeTruthy();
    expect((screen.getByLabelText('How it increases') as HTMLSelectElement).value).toBe('none');
  });
});
