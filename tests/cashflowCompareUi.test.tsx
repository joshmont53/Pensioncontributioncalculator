// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import {
  makeCase, makeClient, makeDcPension, makeOutgoing, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-121: Compare scenarios, a page of its own under Plan, as the CompareP7 board.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
// 60 on 6 April 2026, the projection's first day
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const lean = makeScenario(model.id, { name: 'Spend less', isBase: false, sortOrder: 1 });
const copy = makeScenario(model.id, { name: 'Copy of Base', isBase: false, sortOrder: 2 });
const extra = makeScenario(model.id, { name: 'Downsize', isBase: false, sortOrder: 3 });
const fifth = makeScenario(model.id, { name: 'Retire later', isBase: false, sortOrder: 4 });
const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 200_000 });
const bills = makeOutgoing(model, { description: 'Household bills', amount: 30_000 });
const leaveOut = makeScenarioEvent(lean, { eventType: 'spending_change', outgoingId: bills.id, params: { change: 'left_out', amount: null } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [base, lean, copy, extra, fifth].map((s) => ({ ...s })),
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], dcPensions: [{ ...pot }], outgoings: [{ ...bills }], scenarioEvents: [{ ...leaveOut }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}/compare`;
const open = async (search = '') => {
  renderCashFlow(`${at}${search}`, data());
  await screen.findByRole('heading', { level: 1, name: 'Compare scenarios' });
};
const chips = () => within(screen.getByRole('list', { name: 'Scenarios compared' })).getAllByRole('listitem');
const chipNames = () => chips().map((c) => c.textContent!.replace(/[⋮×]/g, '').trim());
const table = () => within(screen.getByRole('table', { name: 'Key numbers by scenario' }));
const header = () => table().getAllByRole('columnheader').slice(1).map((h) => h.textContent);
/** A row's cells, scenario by scenario, without the screen-reader words. */
const row = (label: string) => {
  const tr = table().getByText(label).closest('tr')!;
  return within(tr).getAllByRole('cell').slice(1).map((c) => c.textContent!.replace(/ \((better|worse) than .*\)$/, ''));
};

describe('Compare scenarios', () => {
  it('is a page under Plan, no longer a placeholder', async () => {
    await open();
    expect(screen.queryByText(/Arrives in Phase/)).toBeNull();
    const link = within(screen.getByRole('navigation', { name: 'Plan' })).getByRole('link', { name: 'Compare scenarios' });
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it('starts with the open scenario and the next two, and the board’s rows', async () => {
    await open();
    expect(chipNames()).toEqual(['Base', 'Spend less', 'Copy of Base']);
    expect(header()).toEqual(['Base', 'Spend less', 'Copy of Base']);
    expect(table().getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].firstChild!.textContent)).toEqual([
      'Savings last to', 'First shortfall', 'Net assets at 65', 'Savings at 65', 'Net assets at 75', 'Savings at 75', 'Net assets at 85', 'Savings at 85',
      'Tax and NI over the plan', 'Left at the end of the plan',
    ]);
    expect(screen.getByRole('group', { name: 'At Ann’s ages' })).toBeTruthy();
  });

  it('each column is its own scenario’s projection: the same in any order, a copy the same as its original', async () => {
    await open();
    const baseEnd = row('Left at the end of the plan')[0];
    const leanEnd = row('Left at the end of the plan')[1];
    expect(row('Left at the end of the plan')[2]).toBe(baseEnd);
    // £30,000 a year from £200,000 runs short; with the bills left out it doesn't
    expect(row('Savings last to')[0]).toMatch(/^Age \d+$/);
    expect(row('Savings last to')[1]).toBe('The end of the plan');
    expect(row('First shortfall')[1]).toBe('Never');
    expect(row('First shortfall')[2]).toBe(row('First shortfall')[0]);
    // green better, red worse, and said for screen readers
    const cell = table().getByText('Savings last to').closest('tr')!.querySelectorAll('td')[2];
    expect(cell.textContent).toContain('(better than Base)');
    cleanup();
    await open(`?s=${lean.id},${base.id}`);
    expect(header()).toEqual(['Spend less', 'Base']);
    expect(row('Left at the end of the plan')).toEqual([leanEnd, baseEnd]);
    expect(table().getByText('Savings last to').closest('tr')!.querySelectorAll('td')[2].textContent).toContain('(worse than Spend less)');
  });

  it('says what’s different from the first', async () => {
    await open();
    const diff = within(screen.getByRole('region', { name: 'What’s different from Base' }));
    expect(diff.getByRole('heading', { name: 'Spend less' })).toBeTruthy();
    expect(diff.getByText(/^Household bills/)).toBeTruthy();
    expect(diff.getByText('Nothing different from Base.')).toBeTruthy();
  });

  it('adds, removes and reorders scenarios, kept in the page address', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add a scenario' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Downsize' }));
    expect(chipNames()).toEqual(['Base', 'Spend less', 'Copy of Base', 'Downsize']);
    // four at most
    expect(screen.queryByRole('button', { name: 'Add a scenario' })).toBeNull();
    expect(currentSearch()).toBe(`?s=${base.id},${lean.id},${copy.id},${extra.id}`);
    // the arrow keys move a column
    fireEvent.keyDown(chips()[0], { key: 'ArrowRight' });
    expect(chipNames()).toEqual(['Spend less', 'Base', 'Copy of Base', 'Downsize']);
    expect(header()).toEqual(['Spend less', 'Base', 'Copy of Base', 'Downsize']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Downsize' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Copy of Base' }));
    expect(chipNames()).toEqual(['Spend less', 'Base']);
    // two at least
    expect(screen.queryByRole('button', { name: /^Remove (Spend less|Base)$/ })).toBeNull();
    expect(currentSearch()).toBe(`?s=${lean.id},${base.id}`);
  });

  it('adds and removes ages', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove age 85' }));
    expect(table().queryByText('Net assets at 85')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add an age' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '70' }));
    expect(table().getByText('Net assets at 70')).toBeTruthy();
    expect(currentSearch()).toContain('ages=65,70,75');
  });

  it('switches the chart between net assets and cash flow', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Net assets' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Chart' })).getByRole('button', { name: 'Cash flow' }));
    expect(screen.getByRole('heading', { name: 'Cash flow' })).toBeTruthy();
    expect(screen.getByText(/Income after tax less spending, each year, in today’s money/)).toBeTruthy();
    expect(currentSearch()).toContain('chart=cashflow');
  });
});
