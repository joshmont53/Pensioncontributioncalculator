// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { deathTaxYear, onsAgeAtDeath, taxYearLabel } from '@calc/core/cashflow';
import { makeCase, makeClient, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-48: the scenario screen's year axis and life expectancy (laid out as in FAT-154).

afterEach(cleanup);
beforeAll(() => {
  // jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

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

// The main screen (FAT-154): the chart's figures table has a row per projected year, with the
// clients' ages; the life events sit under the chart. Life expectancy is edited in Settings and
// in the People panel.
function figuresTable() {
  if (!screen.queryByRole('table', { name: 'Cash flow figures', hidden: true })) {
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table', hidden: true }));
  }
  return within(screen.getByRole('table', { name: 'Cash flow figures', hidden: true }));
}
const yearRows = () => figuresTable().getAllByRole('row', { hidden: true }).slice(1);
const yearOf = (row: HTMLElement) => within(row).getByRole('rowheader', { hidden: true }).textContent;
const lastYear = () => yearOf(yearRows().at(-1)!);
const agesIn = (y: number) => within(yearRows().find((r) => yearOf(r) === taxYearLabel(y))!).getAllByRole('cell', { hidden: true })[0].textContent;
const events = () => within(screen.getByRole('list', { name: 'Life events', hidden: true })).getAllByRole('listitem', { hidden: true }).map((li) => li.textContent);
const panel = () => within(screen.getByRole('region', { name: 'Life expectancy' }));
const personRow = (name: string) => within(panel().getByRole('listitem', { name }));

async function open(d: FakeData = data(), scenarioId = base.id) {
  const fake = renderCashFlow(at(scenarioId), d);
  await screen.findByRole('region', { name: 'Cash flow' });
  return fake;
}
async function openSettings(d: FakeData = data()) {
  const fake = renderCashFlow(`${at()}/assumptions`, d);
  fireEvent.click(await screen.findByRole('tab', { name: 'Life expectancy' }));
  await screen.findByRole('region', { name: 'Life expectancy' });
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
    expect(yearOf(yearRows()[0])).toBe('2026/27');
    expect(agesIn(2026)).toBe('Ann 61, Bob 63'); // clients only
    expect(lastYear()).toBe(taxYearLabel(end));
    expect(yearRows()).toHaveLength(end - 2026 + 1);
  });

  it('marks each client’s final year and State Pension age under the chart, and shows no age after death', async () => {
    await open();
    const bobEnd = deathTaxYear(bob.dateOfBirth!, bobOns);
    const annEnd = deathTaxYear(ann.dateOfBirth!, annOns);
    expect(events()).toEqual(expect.arrayContaining([
      `Bob’s final year: ${taxYearLabel(bobEnd)}`,
      `Ann’s final year: ${taxYearLabel(annEnd)}`,
      'Ann’s State Pension age: 2032/33', // 67 on 6 Apr 2032
      'Bob’s State Pension age: 2029/30', // 67 on 1 Oct 2029
    ]));
    expect(agesIn(bobEnd + 1)).not.toMatch(/Bob/);
    // the people line under the chart says what the projection assumes
    const people = within(screen.getByRole('list', { name: 'People' }));
    expect(people.getByText(new RegExp(`Bob Smith \\(B\\) · to age ${bobOns} \\(ONS\\) · final year ${taxYearLabel(bobEnd).replace('/', '\\/')}`))).toBeTruthy();
  });

  it('leaves the life expectancy panel and the timeline table off the main screen', async () => {
    await open();
    expect(screen.queryByRole('region', { name: 'Life expectancy' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Timeline' })).toBeNull();
  });

  it('Settings shows the ONS default for each client, with its source', async () => {
    await openSettings();
    expect(personRow('Ann').getByText(`to age ${annOns}`)).toBeTruthy();
    expect(personRow('Bob').getByText(`to age ${bobOns}`)).toBeTruthy();
    expect(panel().queryByRole('listitem', { name: 'Kit' })).toBeNull(); // only clients
    expect(panel().getByRole('link', { name: /Office for National Statistics/ }).getAttribute('href')).toMatch(/^https:\/\/www\.ons\.gov\.uk\//);
    expect(panel().getByText(/2024-based/)).toBeTruthy();
  });

  it('an override saved on the People page moves the chart; "Use ONS default" clears it', async () => {
    const fake = renderCashFlow(`${at()}/people`, data());
    const people = within(await screen.findByRole('region', { name: 'People' }));
    fireEvent.click(people.getByRole('button', { name: 'Open Ann Smith' }));
    const panel = within(screen.getByRole('dialog', { name: 'Edit: Ann Smith' }));
    fireEvent.click(panel.getByRole('button', { name: 'Set my own' }));
    fireEvent.change(panel.getByLabelText('Age at death'), { target: { value: '99' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenCalledWith({ caseId: model.id, clientId: household.id, personId: ann.id, ageAtDeath: 99 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(people.getByRole('button', { name: 'Open Ann Smith' })).getByText('Life expectancy 99 (set by adviser)')).toBeTruthy();
    // the chart, a click away in the sidebar, runs to the year Ann turns 99
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Plan' })).getByRole('link', { name: 'Cash flow' }));
    await waitFor(() => expect(lastYear()).toBe(taxYearLabel(2064))); // turns 99 on 6 Apr 2064
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^People/ }));
    fireEvent.click(within(await screen.findByRole('region', { name: 'People' })).getByRole('button', { name: 'Open Ann Smith' }));

    const again = within(screen.getByRole('dialog', { name: 'Edit: Ann Smith' }));
    expect((again.getByLabelText('Age at death') as HTMLInputElement).value).toBe('99');
    fireEvent.click(again.getByRole('button', { name: 'ONS default' }));
    fireEvent.click(again.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenLastCalledWith(expect.objectContaining({ personId: ann.id, ageAtDeath: null })));
    expect(await within(await screen.findByRole('button', { name: 'Open Ann Smith' })).findByText(`Life expectancy ${annOns} (ONS)`)).toBeTruthy();
  });

  it('an override saves in Settings too', async () => {
    const fake = await openSettings();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    await waitFor(() => expect(personRow('Ann').getByText('99 (set for Model 2026)')).toBeTruthy());
    expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenCalledWith({ caseId: model.id, clientId: household.id, personId: ann.id, ageAtDeath: 99 });
  });

  it('loads a saved override', async () => {
    const d = data({ profiles: [makeProfile(model, bob.id, { ageAtDeath: 100 })] });
    await open(d);
    expect(lastYear()).toBe(taxYearLabel(2062)); // turns 100 on 1 Oct 2062
    cleanup();
    await openSettings(d);
    expect(personRow('Bob').getByText('100 (set for Model 2026)')).toBeTruthy();
    expect((screen.getByLabelText('Age at death for Bob') as HTMLInputElement).value).toBe('100');
  });

  it('refuses an age before the first projected year or over 125', async () => {
    const fake = await openSettings();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    expect(await personRow('Ann').findByText('Ann reaches 61 in 2026/27, so the age must be at least 61.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Age at death for Ann'), { target: { value: '126' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save age at death for Ann' }));
    expect(await personRow('Ann').findByText('Age must be 125 or less')).toBeTruthy();
    expect(fake.repo.profiles.setAgeAtDeath).not.toHaveBeenCalled();
  });

  it('asks for a date of birth and sex when they are missing', async () => {
    await openSettings(data({ people: [{ ...ann, sex: null }, { ...bob, dateOfBirth: null }] }));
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
