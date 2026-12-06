// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { deathTaxYear, onsAgeAtDeath, taxYearLabel } from '@calc/core/cashflow';
import { makeCase, makeClient, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-48: the scenario screen's year axis and the life expectancy panel.

afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1965-04-06' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1962-10-01' });
const kid = makePerson(household.id, { firstName: 'Kit', lastName: 'Smith', dateOfBirth: '2001-04-07' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const early = makeScenario(model.id, { name: 'Retire at 60', isBase: false, sortOrder: 1 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }, { ...kid }], cases: [{ ...model }],
  scenarios: [{ ...base }, { ...early }], ...over,
});

const annOns = onsAgeAtDeath(ann.dateOfBirth!, 'female', model.valuationDate)!.ageAtDeath;
const bobOns = onsAgeAtDeath(bob.dateOfBirth!, 'male', model.valuationDate)!.ageAtDeath;

const at = (scenarioId = base.id) => `/cash-flow/cases/${model.id}/scenarios/${scenarioId}`;
const table = () => within(screen.getByRole('table', { name: 'Timeline' }));
const yearRows = () => table().getAllByRole('row').slice(1);
const lastYear = () => within(yearRows().at(-1)!).getAllByRole('cell')[0].textContent;
const yearRow = (y: number) => within(table().getByRole('row', { name: new RegExp(`^${taxYearLabel(y).replace('/', '\\/')}`) }));
const panel = () => within(screen.getByRole('region', { name: 'Life expectancy' }));
const personRow = (name: string) => within(panel().getByRole('listitem', { name }));

async function open(d: FakeData = data(), scenarioId = base.id) {
  const fake = renderCashFlow(at(scenarioId), d);
  await screen.findByRole('table', { name: 'Timeline' });
  return fake;
}

describe('scenario timeline', () => {
  it('lists each current scenario in the sidebar and switches between them', async () => {
    await open();
    const tabs = within(screen.getByRole('navigation', { name: 'Scenarios' }));
    expect(tabs.getByRole('link', { name: /^Base/ }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(tabs.getByRole('link', { name: 'Retire at 60' }));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${early.id}`));
  });

  it('runs from the first tax year to the last client’s final year, with ages on 6 April', async () => {
    await open();
    const end = Math.max(deathTaxYear(ann.dateOfBirth!, annOns), deathTaxYear(bob.dateOfBirth!, bobOns));
    expect(within(yearRows()[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['2026/27', '61', '63', '24', '']);
    expect(lastYear()).toBe(taxYearLabel(end));
    expect(yearRows()).toHaveLength(end - 2026 + 1);
    expect(table().getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Tax year', 'Ann', 'Bob', 'Kit', 'Notes']);
  });

  it('marks each client’s final year and shows no age after it', async () => {
    await open();
    const bobEnd = deathTaxYear(bob.dateOfBirth!, bobOns);
    expect(yearRow(bobEnd).getByText('Bob’s final year')).toBeTruthy();
    expect(yearRow(bobEnd + 1).getAllByRole('cell')[2].textContent).toBe('–');
  });

  it('shows the ONS default for each client, with its source', async () => {
    await open();
    expect(personRow('Ann').getByText(`ONS: age ${annOns}`)).toBeTruthy();
    expect(personRow('Bob').getByText(`ONS: age ${bobOns}`)).toBeTruthy();
    expect(panel().queryByRole('listitem', { name: 'Kit' })).toBeNull(); // only clients
    expect(panel().getByRole('link', { name: /Office for National Statistics/ }).getAttribute('href')).toMatch(/^https:\/\/www\.ons\.gov\.uk\//);
    expect(panel().getByText(/2024-based/)).toBeTruthy();
  });

  it('an override saves for the case and moves the axis straight away; "Use ONS default" clears it', async () => {
    const fake = await open();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    await waitFor(() => expect(lastYear()).toBe(taxYearLabel(2064))); // turns 99 on 6 Apr 2064
    expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenCalledWith({ caseId: model.id, clientId: household.id, personId: ann.id, ageAtDeath: 99 });
    expect(personRow('Ann').getByText('Override: age 99')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Use ONS default for Ann' }));
    await waitFor(() => expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenLastCalledWith(expect.objectContaining({ personId: ann.id, ageAtDeath: null })));
    await waitFor(() => expect(personRow('Ann').queryByText('Override: age 99')).toBeNull());
    expect((screen.getByLabelText('Age at death for Ann') as HTMLInputElement).value).toBe('');
  });

  it('loads a saved override', async () => {
    await open(data({ profiles: [makeProfile(model, bob.id, { ageAtDeath: 100 })] }));
    expect(personRow('Bob').getByText('Override: age 100')).toBeTruthy();
    expect((screen.getByLabelText('Age at death for Bob') as HTMLInputElement).value).toBe('100');
    expect(lastYear()).toBe(taxYearLabel(2062)); // turns 100 on 1 Oct 2062
  });

  it('refuses an age before the first projected year or over 125', async () => {
    const fake = await open();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    expect(await personRow('Ann').findByText('Ann reaches 61 in 2026/27, so the age must be at least 61.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '126' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    expect(await personRow('Ann').findByText('Age must be 125 or less')).toBeTruthy();
    expect(fake.repo.profiles.setAgeAtDeath).not.toHaveBeenCalled();
  });

  it('asks for a date of birth and sex when they are missing', async () => {
    await open(data({ people: [{ ...ann, sex: null }, { ...bob, dateOfBirth: null }] }));
    expect(personRow('Ann').getByText('Add Ann’s sex to see the ONS figure.')).toBeTruthy();
    expect(personRow('Bob').getByText('Add Bob’s date of birth to work out ages and life expectancy.')).toBeTruthy();
    expect((screen.getByLabelText('Age at death for Bob') as HTMLInputElement).disabled).toBe(true);
  });

  it('says when the scenario is not in this case', async () => {
    renderCashFlow(at('00000000-0000-4000-8000-999999999999'), data());
    expect(await screen.findByText('Scenario not found')).toBeTruthy();
  });
});

describe('case page', () => {
  it('links each scenario to its timeline', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}`, data());
    const link = await screen.findByRole('link', { name: 'Retire at 60' });
    fireEvent.click(link);
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${early.id}`));
  });
});
