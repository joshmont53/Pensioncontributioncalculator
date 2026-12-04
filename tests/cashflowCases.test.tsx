// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { suggestCloneName, taxYearChoices } from '../src/app/cashflow/cases';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { fakeRepository, makeCase, makeClient, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-46: cases (create, edit, archive, clone) and the case page.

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

describe('cases on the client page', () => {
  it('lists cases newest first, with status, dates and where they were cloned from', async () => {
    const copy = makeCase(household.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027, clonedFromCaseId: model2026.id });
    renderCashFlow(clientAt, { ...data(), cases: [{ ...model2026 }, copy] });
    const section = await screen.findByRole('region', { name: 'Cases' });
    const items = within(section).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'));
    expect(items).toEqual(['Model 2027', 'Model 2026']);
    const c = within(section).getByRole('listitem', { name: 'Model 2027' });
    expect(within(c).getByText('Draft')).toBeTruthy();
    expect(within(c).getByText('Valued 15 Nov 2027 · from 2027/28 · cloned from Model 2026')).toBeTruthy();
    expect(within(section).getByRole('listitem', { name: 'Model 2026' }).textContent).toContain('Active');
  });

  it('hides archived cases until asked, and restores them', async () => {
    const old = makeCase(household.id, { name: 'Model 2024', valuationDate: '2024-12-01', startTaxYear: 2024, archivedAt: '2025-01-01T00:00:00Z' });
    const fake = renderCashFlow(clientAt, { ...data(), cases: [{ ...model2026 }, old] });
    await screen.findByText('Model 2026');
    expect(screen.queryByText('Model 2024')).toBeNull();
    fireEvent.click(screen.getByLabelText('Show archived (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore Model 2024' }));
    await waitFor(() => expect(fake.db.cases.find((c) => c.id === old.id)?.archivedAt).toBeNull());
    expect(await screen.findByText('Model 2024')).toBeTruthy();
  });
});

describe('creating a case', () => {
  it('suggests a name, today as the valuation date, and its tax year', async () => {
    renderCashFlow(clientAt, data());
    fireEvent.click(await screen.findByRole('button', { name: 'New case' }));
    expect((screen.getByLabelText('Case name') as HTMLInputElement).value).toBe('Model 2026');
    expect((screen.getByLabelText('Valuation date') as HTMLInputElement).value).toBe('2026-12-04');
    expect(selectedText('First projected tax year')).toBe('2026/27');
  });

  it('moves the tax year with the valuation date (5/6 April), until the year is chosen by hand', async () => {
    renderCashFlow(clientAt, data());
    fireEvent.click(await screen.findByRole('button', { name: 'New case' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'New case' }));
    set('Case name', ' ');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create case' }));
    expect(await screen.findByText('Case name is required')).toBeTruthy();
    expect(fake.repo.cases.create).not.toHaveBeenCalled();
  });

  it('creates the case with a Base scenario and opens it', async () => {
    const fake = renderCashFlow(clientAt, data());
    fireEvent.click(await screen.findByRole('button', { name: 'New case' }));
    set('Case name', 'Model 2026 (second opinion)');
    set('Notes (optional)', 'From the new fact-find');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create case' }));

    expect(await screen.findByRole('heading', { name: 'Model 2026 (second opinion)' })).toBeTruthy();
    expect(fake.repo.cases.create).toHaveBeenCalledWith({
      clientId: household.id, name: 'Model 2026 (second opinion)', valuationDate: '2026-12-04', startTaxYear: 2026, notes: 'From the new fact-find',
    });
    const created = fake.db.cases.at(-1)!;
    expect(currentPath()).toBe(caseAt(created.id));
    expect(within(screen.getByRole('region', { name: 'Scenarios' })).getByRole('listitem', { name: 'Base' })).toBeTruthy();
  });
});

describe('case page', () => {
  it('shows the case, its current scenarios, and links back to the client', async () => {
    renderCashFlow(caseAt(model2026.id), data());
    expect(await screen.findByRole('heading', { name: 'Model 2026' })).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Valued 1 Dec 2026 · first projected tax year 2026/27')).toBeTruthy();
    expect(screen.getByText('Annual review')).toBeTruthy();
    const scenarios = screen.getByRole('region', { name: 'Scenarios' });
    expect(within(scenarios).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Base', 'Retire at 60']);
    expect(within(within(scenarios).getByRole('listitem', { name: 'Base' })).getByText('Current plan')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Smith household'));
    expect(await screen.findByRole('heading', { name: 'Smith household' })).toBeTruthy();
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
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(selectedText('Status')).toBe('Active');
    expect(within(screen.getByLabelText('Status')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Draft', 'Active']);
    set('Case name', 'Model 2026 v2');
    set('Status', 'draft');
    set('Notes (optional)', '');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Model 2026 v2' })).toBeTruthy();
    expect(fake.repo.cases.update).toHaveBeenCalledWith(model2026.id, {
      name: 'Model 2026 v2', valuationDate: '2026-12-01', startTaxYear: 2026, status: 'draft', notes: null,
    });
  });

  it('archives after confirmation and returns to the client page; restores from the case', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive case' }));
    expect(await screen.findByRole('heading', { name: 'Smith household' })).toBeTruthy();
    expect(currentPath()).toBe(clientAt);
    expect(screen.queryByText('Model 2026')).toBeNull();
    expect(fake.db.cases[0].archivedAt).not.toBeNull();
  });

  it('shows a banner on an archived case and restores it', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), { ...data(), cases: [{ ...model2026, archivedAt: '2026-11-01T10:00:00Z' }] });
    expect(await screen.findByText(/This case was archived on 1 Nov 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.queryByText(/This case was archived/)).toBeNull());
    expect(fake.db.cases[0].archivedAt).toBeNull();
  });
});

describe('cloning a case', () => {
  it('suggests the next year’s name and today’s date, then opens an independent draft copy', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fireEvent.click(await screen.findByRole('button', { name: 'Clone' }));
    expect(within(dialog()).getByText(/The original is not changed/)).toBeTruthy();
    expect((screen.getByLabelText('Case name') as HTMLInputElement).value).toBe('Model 2027');
    expect((screen.getByLabelText('Valuation date') as HTMLInputElement).value).toBe('2026-12-04');
    expect(screen.queryByLabelText('Notes (optional)')).toBeNull(); // notes are copied
    set('Valuation date', '2027-11-15');
    expect(selectedText('First projected tax year')).toBe('2027/28');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Clone case' }));

    expect(await screen.findByRole('heading', { name: 'Model 2027' })).toBeTruthy();
    expect(fake.repo.cases.clone).toHaveBeenCalledWith(model2026.id, { name: 'Model 2027', valuationDate: '2027-11-15', startTaxYear: 2027 });
    const copy = fake.db.cases.at(-1)!;
    expect(currentPath()).toBe(caseAt(copy.id));
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('Annual review')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Model 2026' })).toBeTruthy(); // "Cloned from"
    const scenarios = within(screen.getByRole('region', { name: 'Scenarios' }));
    expect(scenarios.getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Base', 'Retire at 60']);

    // the original is untouched
    expect(fake.db.cases.find((c) => c.id === model2026.id)).toMatchObject({ name: 'Model 2026', status: 'active' });
    expect(fake.db.scenarios.filter((s) => s.caseId === model2026.id)).toHaveLength(3);
  });

  it('keeps the dialog open and explains a failure', async () => {
    const fake = renderCashFlow(caseAt(model2026.id), data());
    fake.repo.cases.clone.mockRejectedValueOnce(new RepositoryError('not_found', 'Record not found.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Clone' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Clone case' }));
    expect(await within(dialog()).findByText('Record not found.')).toBeTruthy();
    expect(currentPath()).toBe(caseAt(model2026.id));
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
