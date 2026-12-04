// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { scenarioNameTaken, sortScenarios, suggestDuplicateName } from '../src/app/cashflow/scenarios';
import { makeCase, makeClient, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-47: scenarios inside a case.

afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const model = makeCase(household.id, { name: 'Model 2026' });
const base = makeScenario(model.id, { name: 'Base', description: 'Current plan' });
const early = makeScenario(model.id, { name: 'Retire at 60', isBase: false, sortOrder: 1, description: 'Early retirement' });
const shelved = makeScenario(model.id, { name: 'Old idea', isBase: false, sortOrder: 2, archivedAt: '2026-06-01T00:00:00Z' });
const data = (): FakeData => ({ clients: [{ ...household }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }, { ...shelved }] });

const at = `/cash-flow/cases/${model.id}`;
const section = () => within(screen.getByRole('region', { name: 'Scenarios' }));
const rows = () => section().getAllByRole('listitem').map((li) => li.getAttribute('aria-label'));
const row = (name: string) => within(section().getByRole('listitem', { name }));
const dialog = () => within(screen.getByRole('dialog'));
const setName = (v: string) => fireEvent.change(screen.getByLabelText('Scenario name'), { target: { value: v } });

async function openCase(d: FakeData = data()) {
  const fake = renderCashFlow(at, d);
  await screen.findByRole('heading', { name: 'Model 2026' });
  return fake;
}

describe('helpers', () => {
  const list = [base, early, shelved];
  it('compares names like the database: ignoring case and spaces, and archived scenarios', () => {
    expect(scenarioNameTaken('  retire AT 60 ', list)).toBe(true);
    expect(scenarioNameTaken('Retire at 60', list, early.id)).toBe(false); // itself
    expect(scenarioNameTaken('old idea', list)).toBe(false); // archived
  });
  it('suggests a free name for a duplicate', () => {
    expect(suggestDuplicateName('Retire at 60', list)).toBe('Retire at 60 (copy)');
    const withCopy = [...list, makeScenario(model.id, { name: 'Retire at 60 (copy)', isBase: false })];
    expect(suggestDuplicateName('Retire at 60', withCopy)).toBe('Retire at 60 (copy 2)');
  });
  it('lists the base first, then by order', () => {
    expect(sortScenarios([shelved, early, base]).map((s) => s.name)).toEqual(['Base', 'Retire at 60', 'Old idea']);
  });
});

describe('scenarios on the case page', () => {
  it('lists current scenarios, base first; archived ones on request', async () => {
    await openCase();
    expect(rows()).toEqual(['Base', 'Retire at 60']);
    expect(row('Base').getByText('Current plan')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Show archived (1)'));
    expect(rows()).toEqual(['Base', 'Retire at 60', 'Old idea']);
  });

  it('creates a scenario at the end of the list', async () => {
    const fake = await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'New scenario' }));
    setName('Downsize at 75');
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: 'Sell the house' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Create scenario' }));
    await waitFor(() => expect(rows()).toEqual(['Base', 'Retire at 60', 'Downsize at 75']));
    // after every existing scenario, archived "Old idea" (sort order 2) included
    expect(fake.repo.scenarios.create).toHaveBeenCalledWith({ caseId: model.id, name: 'Downsize at 75', description: 'Sell the house', sortOrder: 3 });
  });

  it('checks names before saving: required and unique within the case', async () => {
    const fake = await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'New scenario' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Create scenario' }));
    expect(await screen.findByText('Scenario name is required')).toBeTruthy();
    setName('  retire at 60 ');
    fireEvent.click(dialog().getByRole('button', { name: 'Create scenario' }));
    expect(await screen.findByText('This case already has a scenario with that name.')).toBeTruthy();
    setName('Old idea'); // archived names can be reused
    fireEvent.click(dialog().getByRole('button', { name: 'Create scenario' }));
    await waitFor(() => expect(fake.repo.scenarios.create).toHaveBeenCalledTimes(1));
  });

  it('renames a scenario (keeping its own name is fine)', async () => {
    const fake = await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Retire at 60' }));
    expect((screen.getByLabelText('Scenario name') as HTMLInputElement).value).toBe('Retire at 60');
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: '' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.repo.scenarios.update).toHaveBeenCalledWith(early.id, { name: 'Retire at 60', description: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Retire at 60' }));
    setName('Retire at 62');
    fireEvent.click(dialog().getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(rows()).toEqual(['Base', 'Retire at 62']));
  });

  it('duplicates with a suggested name; the copy goes at the end and shows where it came from', async () => {
    const fake = await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Retire at 60' }));
    expect((screen.getByLabelText('Scenario name') as HTMLInputElement).value).toBe('Retire at 60 (copy)');
    expect(dialog().getByText(/never the base/)).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(rows()).toEqual(['Base', 'Retire at 60', 'Retire at 60 (copy)']));
    expect(fake.repo.scenarios.duplicate).toHaveBeenCalledWith(early.id, { name: 'Retire at 60 (copy)' });
    const copy = row('Retire at 60 (copy)');
    expect(copy.getByText('Early retirement')).toBeTruthy();
    expect(copy.getByText('Copied from Retire at 60')).toBeTruthy();
    expect(copy.queryByText('Base')).toBeNull();
  });

  it('makes another scenario the base after confirmation', async () => {
    const fake = await openCase();
    expect(row('Base').queryByRole('button', { name: 'Make Base the base' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make Retire at 60 the base' }));
    expect(screen.getByText('Retire at 60 becomes the base. Base becomes an ordinary scenario.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Make base' }));
    await waitFor(() => expect(rows()).toEqual(['Retire at 60', 'Base']));
    expect(fake.repo.scenarios.setBase).toHaveBeenCalledWith(early.id);
    expect(row('Retire at 60').getByText('Base')).toBeTruthy();
    // the old base can now be archived
    expect((screen.getByRole('button', { name: 'Archive Base' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('the base scenario cannot be archived', async () => {
    await openCase();
    const archiveBase = screen.getByRole('button', { name: 'Archive Base' }) as HTMLButtonElement;
    expect(archiveBase.disabled).toBe(true);
    expect(archiveBase.getAttribute('title')).toBe('Make another scenario the base first');
    expect(screen.getByText(/The base scenario can't be archived/)).toBeTruthy();
  });

  it('archives after confirmation and restores', async () => {
    const fake = await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'Archive Retire at 60' }));
    expect(screen.getByText(/won’t be copied when the case is cloned/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Archive scenario' }));
    await waitFor(() => expect(rows()).toEqual(['Base']));
    fireEvent.click(screen.getByLabelText('Show archived (2)'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore Retire at 60' }));
    await waitFor(() => expect(fake.db.scenarios.find((s) => s.id === early.id)?.archivedAt).toBeNull());
    expect(row('Retire at 60').queryByText('Archived')).toBeNull();
  });

  it('shows a database refusal in the section (e.g. restoring a clashing name)', async () => {
    const fake = await openCase();
    fake.repo.scenarios.restore.mockRejectedValueOnce(new RepositoryError('conflict', 'This case already has a scenario with that name.'));
    fireEvent.click(screen.getByLabelText('Show archived (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore Old idea' }));
    expect(await section().findByRole('alert')).toBeTruthy();
    expect(section().getByText('This case already has a scenario with that name.')).toBeTruthy();
  });
});
