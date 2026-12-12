// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { suggestCloneName, taxYearChoices } from '../src/app/cashflow/cases';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { fakeRepository, makeCase, makeClient, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-46: cases (create, edit, archive, clone), now from the workspace's case switcher (FAT-153).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const model2026 = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026, status: 'active', notes: 'Annual review' });
const base = makeScenario(model2026.id, { name: 'Base', description: 'Current plan' });
const early = makeScenario(model2026.id, { name: 'Retire at 60', isBase: false, sortOrder: 1 });
const shelved = makeScenario(model2026.id, { name: 'Old idea', isBase: false, sortOrder: 2, archivedAt: '2026-06-01T00:00:00Z' });

const data = (): FakeData => ({
  clients: [{ ...household }],
  cases: [{ ...model2026 }],
  scenarios: [{ ...base }, { ...early }, { ...shelved }],
});
const clientAt = `/cash-flow/clients/${household.id}`;
const caseAt = (id: string) => `/cash-flow/cases/${id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialog = () => screen.getByRole('dialog');
const selectedText = (label: string) => {
  const el = screen.getByLabelText(label) as HTMLSelectElement;
  return el.options[el.selectedIndex].textContent;
};

describe('helpers', () => {
  it.each([
    ['Model 2026', 'Model 2027'],
    ['2026 review', '2027 review'],
    ['Plan 2026 (2027 update)', 'Plan 2026 (2028 update)'],
    ['Smith review', 'Smith review (copy)'],
    ['Model 12026', 'Model 12026 (copy)'],
  ])('suggestCloneName(%s) → %s', (name, expected) => expect(suggestCloneName(name)).toBe(expected));

  it('offers tax years from two before to three after', () => {
    expect(taxYearChoices(2026)).toEqual([2024, 2025, 2026, 2027, 2028, 2029]);
  });
});

/** Opens the sidebar's case switcher. */
const caseMenu = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /^Case: / }));
  return within(await screen.findByRole('menu', { name: /^Case: / }));
};
const scenarioNames = () =>
  within(screen.getByRole('navigation', { name: 'Scenarios' })).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'));
const scenarioAt = (caseId: string, scenarioId: string) => `${caseAt(caseId)}/scenarios/${scenarioId}`;
/** The line under the heading on the cash flow page (FAT-191): "2026/27 to 2070/71 · Ann to 90". The case's details are in the case menu. */
const spanLine = () => screen.getByText(/^\d{4}\/\d{2} to \d{4}\/\d{2}/);

describe('the case switcher', () => {
  it('lists cases newest first, with status, and the open case’s dates and where it was cloned from', async () => {
    const copy = makeCase(household.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027, clonedFromCaseId: model2026.id });
    const copyBase = makeScenario(copy.id);
    renderCashFlow(caseAt(copy.id), { ...data(), cases: [{ ...model2026 }, copy], scenarios: [...data().scenarios!, copyBase] });
    const menu = await caseMenu();
    const items = menu.getAllByRole('menuitem').filter((i) => i.tagName === 'A');
    expect(items.map((i) => i.textContent)).toEqual(['Model 2027 (open)Draft', 'Model 2026Active']);
    expect(menu.getByText('Valued 15 Nov 2027 · from 2027/28 · cloned from Model 2026')).toBeTruthy();
  });

  it('switches to another case’s base scenario', async () => {
    const copy = makeCase(household.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027 });
    const copyBase = makeScenario(copy.id);
    renderCashFlow(caseAt(model2026.id), { ...data(), cases: [{ ...model2026 }, copy], scenarios: [...data().scenarios!, copyBase] });
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: /^Model 2027/ }));
    await waitFor(() => expect(currentPath()).toBe(scenarioAt(copy.id, copyBase.id)));
  });

  it('lists archived cases separately, and restores one', async () => {
    const old = makeCase(household.id, { name: 'Model 2024', valuationDate: '2024-12-01', startTaxYear: 2024, archivedAt: '2025-01-01T00:00:00Z' });
    const oldBase = makeScenario(old.id);
    const fake = renderCashFlow(clientAt, { ...data(), cases: [{ ...model2026 }, old], scenarios: [...data().scenarios!, oldBase] });
    await waitFor(() => expect(currentPath()).toBe(scenarioAt(model2026.id, base.id))); // the current case, not the archived one
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: /^Model 2024.*Archived$/ }));
    expect(await screen.findByText(/Model 2024 was archived on 1 Jan 2025/)).toBeTruthy();
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Restore Model 2024' }));
    await waitFor(() => expect(fake.db.cases.find((c) => c.id === old.id)?.archivedAt).toBeNull());
    await waitFor(() => expect(screen.queryByText(/Model 2024 was archived/)).toBeNull());
  });
});

describe('creating a case', () => {
  const openNew = async () => fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'New case' }));

  it('suggests a name, today as the valuation date, and its tax year', async () => {
    renderCashFlow(clientAt, data());
    await openNew();
    expect((screen.getByLabelText('Case name') as HTMLInputElement).value).toBe('Model 2026');
    expect((screen.getByLabelText('Valuation date') as HTMLInputElement).value).toBe('2026-12-04');
    expect(selectedText('First projected tax year')).toBe('2026/27');
  });

  it('moves the tax year with the valuation date (5/6 April), until the year is chosen by hand', async () => {
    renderCashFlow(clientAt, data());
    await openNew();
    set('Valuation date', '2027-04-05');
    expect(selectedText('First projected tax year')).toBe('2026/27');
    set('Valuation date', '2027-04-06');
    expect(selectedText('First projected tax year')).toBe('2027/28');
    set('First projected tax year', '2028');
    set('Valuation date', '2026-12-01');
    expect(selectedText('First projected tax year')).toBe('2028/29');
  });

  it('requires a name', async () => {
    const fake = renderCashFlow(clientAt, data());
    await openNew();
    set('Case name', ' ');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create case' }));
    expect(await screen.findByText('Case name is required')).toBeTruthy();
    expect(fake.repo.cases.create).not.toHaveBeenCalled();
  });

  it('creates the case with a Base scenario and opens it', async () => {
    const fake = renderCashFlow(clientAt, data());
    await openNew();
    set('Case name', 'Model 2026 (second opinion)');
    set('Notes (optional)', 'From the new fact-find');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create case' }));

    expect(await screen.findByRole('button', { name: 'Case: Model 2026 (second opinion)' })).toBeTruthy();
    expect(fake.repo.cases.create).toHaveBeenCalledWith({
      clientId: household.id, name: 'Model 2026 (second opinion)', valuationDate: '2026-12-04', startTaxYear: 2026, notes: 'From the new fact-find',
    });
    const created = fake.db.cases.at(-1)!;
    const createdBase = fake.db.scenarios.find((x) => x.caseId === created.id)!;
    await waitFor(() => expect(currentPath()).toBe(scenarioAt(created.id, createdBase.id)));
    expect(scenarioNames()).toEqual(['Base']);
  });

  it('can create the first case for a client with none', async () => {
    const fake = renderCashFlow(clientAt, { clients: [{ ...household }] });
    expect(await screen.findByText('No case yet.')).toBeTruthy();
    await openNew();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create case' }));
    expect(await screen.findByRole('button', { name: 'Case: Model 2026' })).toBeTruthy();
    expect(fake.db.cases).toHaveLength(1);
  });
});

describe('a case in the workspace', () => {
  it('opens on its base scenario, with its details, current scenarios and notes', async () => {
    renderCashFlow(caseAt(model2026.id), data());
    await waitFor(() => expect(currentPath()).toBe(scenarioAt(model2026.id, base.id)));
    expect(await screen.findByRole('heading', { name: 'Base' })).toBeTruthy();
    expect(screen.getByText('Current plan')).toBeTruthy();
    expect(spanLine().textContent).toMatch(/^2026\/27 to \d{4}\/\d{2}/);
    expect(scenarioNames()).toEqual(['Base', 'Retire at 60']);
    const menu = await caseMenu();
    expect(menu.getByText('Annual review')).toBeTruthy();
    expect(menu.getAllByRole('menuitem').find((i) => i.tagName === 'A')!.textContent).toBe('Model 2026 (open)Active');
    expect(menu.getByText(/^Valued 1 Dec 2026 · from 2026\/27/)).toBeTruthy();
  });

  it.each([
    ['an unknown id', '00000000-0000-4000-8000-999999999999'],
    ['a malformed id', 'nope'],
  ])('says "Case not found" for %s', async (_, id) => {
    renderCashFlow(caseAt(id), data());
    expect(await screen.findByText('Case not found')).toBeTruthy();
  });

  it('edits name, dates, status and notes', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Edit Model 2026' }));
    expect(selectedText('Status')).toBe('Active');
    expect(within(screen.getByLabelText('Status')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Draft', 'Active']);
    set('Case name', 'Model 2026 v2');
    set('Status', 'draft');
    set('Notes (optional)', '');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('button', { name: 'Case: Model 2026 v2' })).toBeTruthy();
    expect(fake.repo.cases.update).toHaveBeenCalledWith(model2026.id, {
      name: 'Model 2026 v2', valuationDate: '2026-12-01', startTaxYear: 2026, status: 'draft', notes: null,
    });
  });

  it('archives after confirmation and returns to the client, which then has no current case', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Archive Model 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive case' }));
    expect(await screen.findByText('No case yet.')).toBeTruthy();
    expect(currentPath()).toBe(clientAt);
    expect(fake.db.cases[0].archivedAt).not.toBeNull();
  });

  it('shows a banner on an archived case and restores it', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), { ...data(), cases: [{ ...model2026, archivedAt: '2026-11-01T10:00:00Z' }] });
    expect(await screen.findByText(/Model 2026 was archived on 1 Nov 2026/)).toBeTruthy();
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Restore Model 2026' }));
    await waitFor(() => expect(screen.queryByText(/Model 2026 was archived/)).toBeNull());
    expect(fake.db.cases[0].archivedAt).toBeNull();
  });
});

describe('cloning a case', () => {
  it('suggests the next year’s name and today’s date, then opens an independent draft copy', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Clone Model 2026' }));
    expect(within(dialog()).getByText(/The original is not changed/)).toBeTruthy();
    expect((screen.getByLabelText('Case name') as HTMLInputElement).value).toBe('Model 2027');
    expect((screen.getByLabelText('Valuation date') as HTMLInputElement).value).toBe('2026-12-04');
    expect(screen.queryByLabelText('Notes (optional)')).toBeNull(); // notes are copied
    set('Valuation date', '2027-11-15');
    expect(selectedText('First projected tax year')).toBe('2027/28');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Clone case' }));

    expect(await screen.findByRole('button', { name: 'Case: Model 2027' })).toBeTruthy();
    expect(fake.repo.cases.clone).toHaveBeenCalledWith(model2026.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027 });
    const copy = fake.db.cases.at(-1)!;
    await waitFor(() => expect(currentPath()).toMatch(new RegExp(`^${caseAt(copy.id)}/scenarios/`)));
    expect(scenarioNames()).toEqual(['Base', 'Retire at 60']);
    const menu = await caseMenu();
    expect(menu.getByText('Annual review')).toBeTruthy();
    expect(menu.getAllByRole('menuitem').filter((i) => i.tagName === 'A')[0].textContent).toBe('Model 2027 (open)Draft');
    expect(menu.getByText(/· cloned from Model 2026$/)).toBeTruthy();

    // the original is untouched
    expect(fake.db.cases.find((c) => c.id === model2026.id)).toMatchObject({ name: 'Model 2026', status: 'active' });
    expect(fake.db.scenarios.filter((s) => s.caseId === model2026.id)).toHaveLength(3);
  });

  it('keeps the dialog open and explains a failure', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fake.repo.cases.clone.mockRejectedValueOnce(new RepositoryError('not_found', 'Record not found.'));
    fireEvent.click((await caseMenu()).getByRole('menuitem', { name: 'Clone Model 2026' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Clone case' }));
    expect(await within(dialog()).findByText('Record not found.')).toBeTruthy();
    expect(currentPath()).toBe(scenarioAt(model2026.id, base.id));
  });
});

it('fakeRepository clone mirrors clone_case (copies current and base scenarios only)', async () => {
  const fake = fakeRepository(data());
  const copy = await fake.repo.cases.clone(model2026.id, { name: 'M', valuationDate: '2027-01-01' });
  expect(copy.startTaxYear).toBe(2026);
  expect(fake.db.scenarios.filter((s) => s.caseId === copy.id).map((s) => [s.name, s.clonedFromScenarioId])).toEqual([
    ['Base', base.id],
    ['Retire at 60', early.id],
  ]);
});
