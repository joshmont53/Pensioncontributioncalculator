// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { formatPounds } from '../src/app/format';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, makeStatePension, type FakeData } from './cashflow/fakeRepository';
import { currentPath, currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-153: the client workspace. Sidebar (household, cases, scenarios, Plan, Facts, Settings)
// and, since FAT-185, every section on a full page of its own in the workspace.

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
  // gross, tax and net; spending and tax, drawn and shortfall (FAT-105) follow
  return within(row).getAllByRole('cell', { hidden: true }).slice(1, 4).map((c) => c.textContent);
}

describe('the sidebar', () => {
  it('shows the household, the open case and scenario, Plan, Facts and Settings', async () => {
    await open();
    expect(sidebar().getByText('Smith household')).toBeTruthy();
    expect(sidebar().getByText('Ann 46 · Bob 48')).toBeTruthy();
    expect(sidebar().getByRole('button', { name: 'Case: Model 2026' })).toBeTruthy();
    expect(within(sidebar().getByRole('navigation', { name: 'Scenarios' })).getByRole('link', { name: /^Base/ }).getAttribute('aria-current')).toBe('page');
    expect(plan().getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cash flow', 'GoalsPhase 7b', 'Compare scenariosPhase 7', 'Stress testsPhase 8c', 'Draw order']);
    expect(facts().getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'People2', 'Income1', 'Pensions0', 'Contributions0', 'Spending0', 'Assets0', 'TransfersBase · 0', 'Liabilities0', 'Protection0',
    ]);
    expect(sidebar().getByRole('link', { name: 'Settings and assumptions' }).getAttribute('href')).toBe(`${at}/assumptions`);
  });

  it('every section is a link to its page in this tab', async () => {
    await open();
    expect(facts().getByRole('link', { name: /^Income/ }).getAttribute('href')).toBe(`${at}/income`);
    expect(facts().getByRole('link', { name: /^Spending/ }).getAttribute('href')).toBe(`${at}/spending`);
    expect(plan().getByRole('link', { name: 'Cash flow' }).getAttribute('href')).toBe(at);
    expect(plan().getByRole('link', { name: /^Stress tests/ }).getAttribute('href')).toBe(`${at}/stress-tests`);
    // the Draw order page (FAT-113), under Stress tests
    expect(plan().getByRole('link', { name: 'Draw order' }).getAttribute('href')).toMatch(new RegExp(`^${at}/draw-order`));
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

describe('section pages', () => {
  it('a section for a later phase opens a page that names the phase', async () => {
    await open(`${at}/goals`);
    expect(screen.getByRole('heading', { level: 1, name: 'Goals' })).toBeTruthy();
    expect(screen.getByText('Arrives in Phase 7b')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Plan' })).getByRole('link', { name: /^Goals/ }).getAttribute('aria-current')).toBe('page');
  });

  it("an unknown section address says the page wasn't found", async () => {
    await open(`${at}/nonsense`);
    expect(screen.getByText('Page not found')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the cash flow' }).getAttribute('href')).toBe(at);
  });

  it('Income is a page; the chart shows the change after saving there', async () => {
    const fake = await open(`${at}/income`);
    const page = within(screen.getByRole('region', { name: 'Income' }));
    fireEvent.click(page.getByRole('button', { name: 'Open Acme Ltd, Ann Smith' }));
    const panel = within(screen.getByRole('dialog', { name: 'Acme Ltd, Ann Smith' }));
    fireEvent.change(panel.getByLabelText('Amount (£)'), { target: { value: '80000' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.incomes[0].amount).toBe(80_000));

    fireEvent.click(plan().getByRole('link', { name: 'Cash flow' }));
    await screen.findByRole('region', { name: 'Cash flow' });
    // the engine's figures for the saved data
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: fake.db.incomes }, { id: base.id, caseId: model.id }, { overrides: [] });
    const y = p.years[0];
    const net = y.people.reduce((t, x) => t + x.netIncome, 0);
    await waitFor(() => expect(figures('2026/27')).toEqual([formatPounds(y.household.externalIncome), formatPounds(y.household.tax), formatPounds(net)]));
    expect(figures('2026/27')[0]).toBe('£80,000');
  });

  it('old ?panel= addresses open the page', async () => {
    await open(`${at}?panel=income`);
    await waitFor(() => expect(currentPath()).toBe(`${at}/income`));
    expect(currentSearch()).toBe('');
    cleanup();
    await open(`${at}?panel=expenditure`);
    await waitFor(() => expect(currentPath()).toBe(`${at}/spending`));
  });

  it('the redirect keeps the rest of the address', async () => {
    await open(`${at}?money=real&panel=people`);
    await waitFor(() => expect(currentPath()).toBe(`${at}/people`));
    expect(currentSearch()).toBe('?money=real');
  });

  it('an old ?panel= on a case address reaches the page', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}?panel=income`, data());
    await waitFor(() => expect(currentPath()).toBe(`${at}/income`));
  });

  it('?panel= with no case', async () => {
    const newcomer = makeClient({ name: 'Jones household' });
    const jo = makePerson(newcomer.id, { firstName: 'Jo', isClient: true, sex: 'female', dateOfBirth: '1985-01-01' });
    const home = `/cash-flow/clients/${newcomer.id}`;
    await open(`${home}?panel=people`, { clients: [newcomer], people: [jo] });
    await waitFor(() => expect(currentPath()).toBe(`${home}/people`));
    cleanup();
    await open(`${home}?panel=income`, { clients: [newcomer], people: [jo] });
    await waitFor(() => expect(currentSearch()).toBe(''));
    expect(currentPath()).toBe(home);
    cleanup();
    await open(`${at}?panel=foo&money=real`);
    await waitFor(() => expect(currentSearch()).toBe('?money=real'));
    expect(currentPath()).toBe(at);
  });

  it("today's money and the picked year survive a visit to a fact page", async () => {
    await open(`${at}?money=real&year=2040`);
    fireEvent.click(facts().getByRole('link', { name: /^Income/ }));
    await screen.findByRole('heading', { level: 1, name: 'Income' });
    expect(currentPath()).toBe(`${at}/income`);
    fireEvent.click(plan().getByRole('link', { name: 'Cash flow' }));
    await screen.findByRole('region', { name: 'Cash flow' });
    expect(currentPath()).toBe(at);
    expect(new URLSearchParams(currentSearch()).get('money')).toBe('real');
    expect(new URLSearchParams(currentSearch()).get('year')).toBe('2040');
  });

  it('opening a pension from Income goes to the Pensions page', async () => {
    const sp = makeStatePension(model, ann.id, { forecastWeekly: 221.2, weeklyAsAt: '2026-11-01' });
    await open(`${at}/income`, data({ statePensions: [sp] }));
    fireEvent.click(screen.getByRole('button', { name: /^Open State Pension, Ann Smith, in Pensions/ }));
    await waitFor(() => expect(currentPath()).toBe(`${at}/pensions`));
    expect(currentSearch()).toBe(`?pension=${sp.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pensions' })).toBeTruthy();
  });

  it('People shows each client’s State Pension age and age at death in this case', async () => {
    await open(`${at}/people`);
    const page = within(screen.getByRole('region', { name: 'People' }));
    const row = within(page.getByRole('button', { name: 'Open Ann Smith' }));
    expect(row.getByText(/^Born 15 June 1980 · 46 · /)).toBeTruthy();
    expect(row.getByText('Life expectancy 90 (set by adviser)')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(page.getByRole('button', { name: 'Open Ann Smith' }));
    const box = within(within(screen.getByRole('dialog', { name: 'Edit: Ann Smith' })).getByRole('region', { name: 'Life expectancy in this case' }));
    expect(box.getByText(/State Pension age 68, on 15 June 2048$/)).toBeTruthy(); // born after 5 April 1978: 68 (Pensions Act 2007)
    expect(within(box.getByRole('group', { name: 'Life expectancy' })).getByRole('button', { name: 'Set my own' }).getAttribute('aria-pressed')).toBe('true');
    expect((box.getByLabelText('Age at death') as HTMLInputElement).value).toBe('90');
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
