// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-199: a client's retirement age in each scenario on People, and incomes that end "at retirement" on Income
// (boards RetirePeople and RetireIncome).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1981-03-14', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1978-06-02', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const early = makeScenario(model.id, { name: 'Ann retires at 58', isBase: false, sortOrder: 1 });
const downsize = makeScenario(model.id, { name: 'Downsize at 70', isBase: false, sortOrder: 2 });
const age = (scenarioId: string, personId: string, retirementAge: number) => ({
  ownerId: model.ownerId, caseId: model.id, clientId: household.id, scenarioId, personId, retirementAge, createdAt: '2026-12-01', updatedAt: '2026-12-01',
});
const salary = makeIncome(model, ann.id, { description: 'Salary at Example Ltd', amount: 62_000, endAtRetirement: true, employment: { bonusAmount: 3_000 } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }, { ...downsize }],
  profiles: [makeProfile(model, ann.id), makeProfile(model, bob.id)],
  retirementAges: [age(base.id, ann.id, 60), age(early.id, ann.id, 58)],
  incomes: [salary],
  ...over,
});
const open = (page: 'people' | 'income', over: Partial<FakeData> = {}, scenarioId = base.id) => {
  const fake = fakeRepository(data(over));
  renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${scenarioId}/${page}`, fake);
  return fake;
};
const dialog = () => screen.getByRole('dialog');
const card = () => within(within(dialog()).getByRole('region', { name: 'Retirement in each scenario' }));
const tab = (name: string) => fireEvent.click(within(card().getByRole('group', { name: 'Scenario' })).getByRole('button', { name }));
const items = () => card().queryAllByRole('listitem').map((li) => li.firstElementChild!.textContent);

describe('People: retirement in each scenario', () => {
  it('tags each client’s row with their age in the open scenario', async () => {
    open('people');
    expect(within(await screen.findByRole('button', { name: 'Open Ann Smith' })).getByText('Retires at 60 in this scenario')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Open Bob Smith' })).getByText('No retirement age')).toBeTruthy();
  });

  it('shows Base’s age, a scenario’s own and one that uses Base’s, as on the board', async () => {
    open('people');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    expect(card().getByText(/Incomes set to end “At retirement” stop here.*Used by: Salary at Example Ltd\./)).toBeTruthy();
    expect(items()).toEqual(['Retires at 60 · last working tax year 2040/41']);
    expect(card().getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(card().getByRole('button', { name: 'Copy Ann’s retirement age to another scenario' })).toBeTruthy();
    tab('Ann retires at 58');
    expect(items()).toEqual(['Retires at 58 · last working tax year 2038/39 (Base: 60)']);
    expect(card().getByRole('button', { name: 'Use Base’s retirement age in Ann retires at 58' })).toBeTruthy();
    expect(card().getByRole('button', { name: 'Set for this scenario' })).toBeTruthy();
    tab('Downsize at 70');
    expect(items()).toEqual(['Retires at 60, as in Base · last working tax year 2040/41']);
  });

  it('setting an age in one scenario changes only that scenario', async () => {
    const fake = open('people');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    tab('Downsize at 70');
    fireEvent.click(card().getByRole('button', { name: 'Set for this scenario' }));
    fireEvent.change(card().getByLabelText(/Retires at \(age\)/), { target: { value: '67' } });
    expect(card().getByText('Ages are taken on 6 April, as everywhere else. Ann is 67 on 6 April 2048, so her last working tax year is 2047/48.')).toBeTruthy();
    fireEvent.click(within(card().getByRole('form', { name: 'Downsize at 70: Ann’s retirement age' })).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.repo.retirementAges.set).toHaveBeenCalledWith(downsize.id, { personId: ann.id, retirementAge: 67 }));
    expect(fake.db.retirementAges.map((r) => [r.scenarioId, r.retirementAge])).toEqual(expect.arrayContaining([[base.id, 60], [early.id, 58], [downsize.id, 67]]));
    expect(fake.db.retirementAges).toHaveLength(3);
  });

  it('refuses an age that isn’t whole years from 16 to 100', async () => {
    const fake = open('people');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    fireEvent.click(card().getByRole('button', { name: 'Change' }));
    fireEvent.change(card().getByLabelText(/Retires at \(age\)/), { target: { value: '12' } });
    fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Save' }));
    expect(await card().findByText('The retirement age must be 16 or more')).toBeTruthy();
    expect(fake.repo.retirementAges.set).not.toHaveBeenCalled();
  });

  it('Use Base takes the scenario’s own away; Copy to another scenario copies it', async () => {
    const fake = open('people');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    tab('Ann retires at 58');
    fireEvent.click(card().getByRole('button', { name: 'Copy Ann’s retirement age to another scenario' }));
    const copy = within(screen.getByRole('dialog', { name: 'Copy to another scenario' }));
    fireEvent.click(copy.getByRole('button', { name: 'Downsize at 70' }));
    fireEvent.click(copy.getByRole('button', { name: 'Copy retirement age' }));
    await waitFor(() => expect(fake.repo.retirementAges.set).toHaveBeenCalledWith(downsize.id, { personId: ann.id, retirementAge: 58 }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Copy to another scenario' })).toBeNull());
    fireEvent.click(card().getByRole('button', { name: 'Use Base’s retirement age in Ann retires at 58' }));
    await waitFor(() => expect(fake.repo.retirementAges.set).toHaveBeenCalledWith(early.id, { personId: ann.id, retirementAge: null }));
    expect(fake.db.retirementAges.some((r) => r.scenarioId === early.id)).toBe(false);
  });

  it('isn’t on someone who isn’t a client', async () => {
    const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith' });
    open('people', { people: [{ ...ann }, { ...bob }, { ...cat }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Open Cat Smith' }));
    expect(within(dialog()).queryByRole('region', { name: 'Retirement in each scenario' })).toBeNull();
  });
});

describe('Income: ends at retirement', () => {
  const panelSave = () => fireEvent.click(within(dialog()).getByRole('button', { name: /^(Save|Save changes)$/ }));
  const ends = () => within(screen.getByRole('group', { name: 'Ends' }));

  it('a row says when it ends in the open scenario', async () => {
    open('income', {}, early.id);
    const row = await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' });
    expect(within(row).getByText(/ends at retirement \(58 in this scenario\)/)).toBeTruthy();
  });

  it('At retirement shows the age and last tax year in each scenario, with no last tax year to choose', async () => {
    open('income');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' }));
    expect(ends().getByRole('button', { name: 'At retirement' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByLabelText(/^Last tax year/)).toBeNull();
    const table = within(screen.getByRole('table', { name: 'Ann’s retirement in each scenario' }));
    const rows = table.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(rows).toEqual([['Base', '60', '2040/41'], ['Ann retires at 58', '58', '2038/39'], ['Downsize at 70', '60 (as Base)', '2040/41']]);
  });

  it('saves the choice, with no last tax year, and back again', async () => {
    const fake = open('income');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' }));
    fireEvent.click(ends().getByRole('button', { name: 'In a tax year' }));
    fireEvent.change(screen.getByLabelText(/^Last tax year/), { target: { value: '2045' } });
    panelSave();
    await waitFor(() => expect(fake.db.incomes[0]).toMatchObject({ endAtRetirement: false, endTaxYear: 2045 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' }));
    fireEvent.click(ends().getByRole('button', { name: 'At retirement' }));
    panelSave();
    await waitFor(() => expect(fake.db.incomes[0]).toMatchObject({ endAtRetirement: true, endTaxYear: null }));
  });

  it('warns when the person has no retirement age in any scenario', async () => {
    open('income', { retirementAges: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' }));
    expect(screen.getByText('Ann has no retirement age in any scenario, so this keeps running until her death. Set one on People, under Retirement in each scenario.')).toBeTruthy();
  });

  it('isn’t offered for a one-off', async () => {
    open('income');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Salary at Example Ltd, Ann Smith' }));
    fireEvent.change(screen.getByLabelText('How often'), { target: { value: 'one_off' } });
    expect(screen.queryByRole('group', { name: 'Ends' })).toBeNull();
  });
});
