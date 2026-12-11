// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { formatPounds } from '../src/app/format';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-153: the client workspace. Sidebar (household, cases, scenarios, facts, Settings),
// slide-over editors that leave the chart in view, and sections on pages of their own.

beforeAll(() => {
  // jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026, status: 'active' });
const base = makeScenario(model.id, { name: 'Base' });
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd', amount: 60_000, endTaxYear: 2045 });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [ann, bob], cases: [model], scenarios: [base], incomes: [salary], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;

const sidebar = () => within(screen.getByRole('complementary', { name: 'Client' }));
const facts = () => within(screen.getByRole('navigation', { name: 'Facts' }));
const plan = () => within(screen.getByRole('navigation', { name: 'Plan' }));
async function open(path = at, d: FakeData = data()) {
  const fake = renderCashFlow(path, d);
  // hidden: a slide-over opened by the address hides the page behind it from screen readers
  await screen.findByRole('complementary', { name: 'Client', hidden: true });
  return fake;
}
/** The chart's figures table (it stays on the page, behind an open slide-over). */
function figuresTable() {
  if (!screen.queryByRole('table', { name: 'Cash flow figures', hidden: true })) {
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table', hidden: true }));
  }
  return within(screen.getByRole('table', { name: 'Cash flow figures', hidden: true }));
}
/** The chart's figures for a tax year: [gross, tax, net]. */
function figures(label: string) {
  const row = figuresTable().getByRole('button', { name: label, hidden: true }).closest('tr')!;
  return within(row).getAllByRole('cell', { hidden: true }).slice(1).map((c) => c.textContent);
}

describe('the sidebar', () => {
  it('shows the household, the open case and scenario, Plan, Facts and Settings', async () => {
    await open();
    expect(sidebar().getByText('Smith household')).toBeTruthy();
    expect(sidebar().getByText('Ann 46 · Bob 48')).toBeTruthy();
    expect(sidebar().getByRole('button', { name: 'Case: Model 2026' })).toBeTruthy();
    expect(within(sidebar().getByRole('navigation', { name: 'Scenarios' })).getByRole('link', { name: /^Base/ }).getAttribute('aria-current')).toBe('page');
    expect(plan().getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cash flow', 'GoalsPhase 7b', 'Compare scenariosPhase 7', 'Stress testsPhase 8c']);
    expect(facts().getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'People2', 'Income1', 'Pensions0', 'Contributions0', 'SpendingPhase 4', 'Assets0', 'TransfersNext in this update', 'Liabilities0', 'ProtectionPhase 4',
    ]);
    expect(sidebar().getByRole('link', { name: 'Settings and assumptions' }).getAttribute('href')).toBe(`${at}/assumptions`);
  });

  it('every section is a link to its page in this tab', async () => {
    await open();
    expect(facts().getByRole('link', { name: /^Income/ }).getAttribute('href')).toBe(`${at}/income`);
    expect(facts().getByRole('link', { name: /^Spending/ }).getAttribute('href')).toBe(`${at}/spending`);
    expect(plan().getByRole('link', { name: 'Cash flow' }).getAttribute('href')).toBe(at);
    expect(plan().getByRole('link', { name: /^Stress tests/ }).getAttribute('href')).toBe(`${at}/stress-tests`);
    for (const link of sidebar().getAllByRole('link')) expect(link.getAttribute('target')).toBeNull();
    expect(sidebar().queryByRole('link', { name: /new tab/i })).toBeNull();
  });

  it("marks the page you're on", async () => {
    await open();
    expect(plan().getByRole('link', { name: 'Cash flow' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    await open(`${at}/years/2026`);
    expect(plan().getByRole('link', { name: 'Cash flow' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    await open(`${at}/income`);
    expect(facts().getByRole('link', { name: /^Income/ }).getAttribute('aria-current')).toBe('page');
    expect(plan().getByRole('link', { name: 'Cash flow' }).getAttribute('aria-current')).toBeNull();
  });

  it("with no case, People opens the household's page and the rest need a case", async () => {
    const newcomer = makeClient({ name: 'Jones household' });
    const jo = makePerson(newcomer.id, { firstName: 'Jo', lastName: 'Jones', isClient: true, sex: 'female', dateOfBirth: '1985-01-01' });
    await open(`/cash-flow/clients/${newcomer.id}`, { clients: [newcomer], people: [jo] });
    expect(facts().getByRole('link', { name: /^People/ }).getAttribute('href')).toBe(`/cash-flow/clients/${newcomer.id}/people`);
    expect(facts().queryByRole('link', { name: /^Income/ })).toBeNull();
    expect(facts().getByText('Income').closest('li')!.textContent).toBe('IncomeNeeds a case');
  });

  it('collapses and expands, and remembers it in this browser', async () => {
    await open();
    fireEvent.click(sidebar().getByRole('button', { name: 'Collapse sidebar' }));
    expect(sidebar().queryByText('Smith household')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Facts' })).toBeNull();
    expect(localStorage.getItem('cashflow.sidebar.collapsed')).toBe('1');
    // the chart is still there
    expect(screen.getByRole('region', { name: 'Cash flow' })).toBeTruthy();

    cleanup();
    await open();
    expect(sidebar().getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();
    fireEvent.click(sidebar().getByRole('button', { name: 'Expand sidebar' }));
    expect(sidebar().getByText('Smith household')).toBeTruthy();
    expect(localStorage.getItem('cashflow.sidebar.collapsed')).toBe('0');
  });

});

describe('slide-over editors', () => {
  it('opens Income beside the chart, and the chart updates when an income is saved', async () => {
    const fake = await open(`${at}?panel=income`);
    const [, , netBefore] = figures('2026/27');
    const panel = within(await screen.findByRole('dialog', { name: 'Income' }));

    fireEvent.click(panel.getByRole('button', { name: 'Edit Acme Ltd, Ann Smith' }));
    fireEvent.change(panel.getByLabelText('Amount (£)'), { target: { value: '80000' } });
    fireEvent.click(within(panel.getByRole('form', { name: 'Edit Acme Ltd, Ann Smith' })).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.incomes[0].amount).toBe(80_000));

    // the engine's figures for the saved data
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: fake.db.incomes }, { id: base.id, caseId: model.id }, { overrides: [] });
    const y = p.years[0];
    const net = y.people.reduce((t, x) => t + x.netIncome, 0);
    await waitFor(() => expect(figures('2026/27')).toEqual([formatPounds(y.household.externalIncome), formatPounds(y.household.tax), formatPounds(net)]));
    expect(figures('2026/27')[0]).toBe('£80,000');
    expect(figures('2026/27')[2]).not.toBe(netBefore);
    // the panel is still open
    expect(screen.getByRole('dialog', { name: 'Income' })).toBeTruthy();
  });

  it('closing the panel keeps the rest of the address (e.g. today’s money)', async () => {
    await open(`${at}?money=real&panel=people`);
    expect(await screen.findByRole('dialog', { name: 'People' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'People' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'People' })).toBeNull());
    expect(currentSearch()).toBe('?money=real');
  });

  it('People shows each client’s State Pension age and age at death in this case', async () => {
    await open(`${at}?panel=people`);
    const panel = within(await screen.findByRole('dialog', { name: 'People' }));
    expect(panel.getByText('46 · born 15 Jun 1980 · to age 90')).toBeTruthy();
    fireEvent.click(panel.getByRole('button', { name: 'Edit Ann Smith' }));
    const box = within(panel.getByRole('region', { name: 'Ann in Model 2026' }));
    expect(box.getByText('68, on 15 Jun 2048')).toBeTruthy(); // born after 5 April 1978: 68 (Pensions Act 2007)
    expect(box.getByText('90 (set by you)')).toBeTruthy();
  });
});

describe('the projection uses the household as before', () => {
  it('leaves archived people out, exactly as the engine does without them', async () => {
    const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith', isClient: false, dateOfBirth: '2010-01-01', archivedAt: '2026-01-01T00:00:00Z' });
    await open(at, data({ people: [ann, bob, cat] }));
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [salary] }, { id: base.id, caseId: model.id }, { overrides: [] });
    const y = p.years[0];
    expect(figures('2026/27')).toEqual([
      formatPounds(y.household.externalIncome), formatPounds(y.household.tax), formatPounds(y.people.reduce((t, x) => t + x.netIncome, 0)),
    ]);
    expect(figuresTable().getAllByRole('row').length - 1).toBe(p.years.length); // one row per projected year
  });
});

describe('old addresses', () => {
  it('a case address opens its base scenario', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}`, data());
    await waitFor(() => expect(currentPath()).toBe(at));
  });

  it('a client address opens the current case’s base scenario', async () => {
    renderCashFlow(`/cash-flow/clients/${household.id}`, data());
    await waitFor(() => expect(currentPath()).toBe(at));
  });
});
