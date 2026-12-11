// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { fakeRepository, makeCase, makeClient, makePerson, makeProfile, makeRelationship, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-45: people and relationships, now in the workspace's People section (FAT-153), opened here on its own page.

beforeEach(() => {
  // Ages are worked out from today: pin it (only Date, so async waits still work).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const at = `/cash-flow/clients/${household.id}/people`;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** A person's row on the page (FAT-186: rows open the record panel). */
const card = (name: string) => screen.getByRole('button', { name: `Open ${name}` });
const openPerson = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: `Open ${name}` }));
const dialog = () => screen.getByRole('dialog');
/** The record panel's Save ("Save changes", or "Add person" when adding), which submits the person's form. */
const panelSave = () => fireEvent.click(within(dialog()).getByRole('button', { name: /^(Save changes|Add person)$/ }));
const closePanel = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** A choice pill (FAT-186 follow-up: sex, tax residency, life expectancy and protection are pills). */
const pick = (group: string, option: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: option }));
const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
/** The person's form in the panel, e.g. "Add person" or "Edit Cat Smith". */
const form = (name: string) => screen.getByRole('form', { name });
const CLIENT = 'Client: modelled in the cash flow';
/** The relationships card on the open person's panel. */
const relCard = () => within(screen.getByRole('region', { name: 'Relationships' }));
/** Each relationship as the card words it from this person's side. */
const rels = () => relCard().queryAllByRole('listitem').map((li) => li.firstElementChild!.textContent);

function open(data: FakeData = {}) {
  const fake = fakeRepository({ clients: [{ ...household }], ...data });
  renderCashFlow(at, fake);
  return fake;
}

async function addPerson(f: { first: string; last?: string; client?: boolean; dob?: string; sex?: string }) {
  fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
  if (f.client) fireEvent.click(screen.getByLabelText(CLIENT));
  set('First name', f.first);
  if (f.last) set('Last name (optional)', f.last);
  if (f.dob) set(/^Date of birth/, f.dob);
  if (f.sex) pick('Sex', f.sex);
  panelSave();
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Add person' })).toBeNull());
}

/** On the open person's panel: "{them} is the {type} of {related}". */
async function addRelationship(type: string, related: string) {
  fireEvent.click(await relCard().findByRole('button', { name: 'Add relationship' }));
  const f = within(screen.getByRole('form', { name: 'Add relationship' }));
  const of = f.getByLabelText('of') as HTMLSelectElement;
  fireEvent.change(f.getByLabelText(/ is the$/), { target: { value: type } });
  const option = [...of.options].find((o) => o.textContent === related);
  if (option) fireEvent.change(of, { target: { value: option.value } });
}
const relSave = () => fireEvent.click(within(screen.getByRole('form', { name: /relationship$/ })).getByRole('button', { name: 'Save' }));

describe('people', () => {
  it('shows each person as on the board, with roles worked out from the data and age today', async () => {
    const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1965-12-05', sex: 'female' });
    const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith', dateOfBirth: '1995-02-01', taxResidency: 'scotland' });
    const gus = makePerson(household.id, { firstName: 'Gus', dateOfBirth: '1930-01-01', dateOfDeath: '2020-03-03', sex: 'male' });
    open({ people: [ann, cat, gus], relationships: [makeRelationship(household.id, ann.id, cat.id, { relationshipType: 'parent' })] });

    const a = await screen.findByRole('button', { name: 'Open Ann Smith' });
    expect(within(a).getByText('Client')).toBeTruthy();
    expect(within(a).getByText('Born 5 December 1965 · 60 · female · rest of the UK')).toBeTruthy(); // birthday is tomorrow

    expect(within(card('Cat Smith')).getByText('31 · child')).toBeTruthy();
    expect(within(card('Gus')).getByText('Died 3 March 2020')).toBeTruthy(); // no age for someone who has died

    fireEvent.click(card('Cat Smith'));
    expect(within(dialog()).getByRole('heading', { name: 'Edit: Cat Smith' })).toBeTruthy();
    expect(within(dialog()).getByText('People · Person')).toBeTruthy();
    expect(pressed('Income tax residency')).toEqual(['Scotland']);
    expect(pressed('Sex')).toEqual([]);
  });

  it('a client needs a date of birth and sex; others do not', async () => {
    const fake = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    expect(screen.getByLabelText('Date of birth (optional)')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(CLIENT));
    expect(screen.getByLabelText('Date of birth')).toBeTruthy();
    set('First name', 'Ann');
    panelSave();
    expect(await screen.findByText('A client needs a date of birth')).toBeTruthy();
    expect(screen.getByText(/A client needs a sex/)).toBeTruthy();
    expect(fake.repo.people.create).not.toHaveBeenCalled();
  });

  it('adding shows the Person tile and says relationships come once saved', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    expect(within(screen.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /Person/ })).toBeTruthy();
    expect(within(dialog()).getByText('Once it’s saved, add here: relationships.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Relationships' })).toBeNull();
  });

  it('enters a two-client household with two children, and relationships between them', async () => {
    const fake = open();
    await addPerson({ first: 'Ann', last: 'Smith', client: true, dob: '1965-04-06', sex: 'Female' });
    await addPerson({ first: 'Bob', last: 'Smith', client: true, dob: '1963-11-20', sex: 'Male' });
    await addPerson({ first: 'Cat', last: 'Smith', dob: '1995-02-01' });
    await addPerson({ first: 'Dan', last: 'Smith' });

    expect(fake.db.people.map((p) => [p.firstName, p.isClient, p.dateOfBirth, p.sex])).toEqual([
      ['Ann', true, '1965-04-06', 'female'],
      ['Bob', true, '1963-11-20', 'male'],
      ['Cat', false, '1995-02-01', null],
      ['Dan', false, null, null],
    ]);
    expect(fake.repo.people.create).toHaveBeenCalledWith({
      clientId: household.id, firstName: 'Dan', lastName: 'Smith', dateOfBirth: null, sex: null,
      taxResidency: 'ruk', isClient: false, dateOfDeath: null, notes: '',
    });

    await openPerson('Ann Smith');
    await addRelationship('spouse', 'Bob Smith');
    set('Start date (optional)', '2001-05-05');
    relSave();
    await waitFor(() => expect(rels()).toEqual(['Spouse of Bob Smith, since 5 May 2001']));
    await addRelationship('parent', 'Cat Smith');
    relSave();
    await waitFor(() => expect(rels()).toHaveLength(2));
    expect(rels()[1]).toBe('Parent of Cat Smith');
    expect(fake.db.relationships).toHaveLength(2);
    closePanel();

    await openPerson('Dan Smith');
    await addRelationship('stepchild', 'Bob Smith');
    relSave();
    await waitFor(() => expect(rels()).toEqual(['Stepchild of Bob Smith']));
    closePanel();
    // seen from the other side
    await openPerson('Bob Smith');
    expect(rels()).toEqual(['Spouse of Ann Smith, since 5 May 2001', 'Step-parent of Dan Smith']);
    await openPerson('Cat Smith');
    expect(rels()).toEqual(['Child of Ann Smith']);
    closePanel();
    // roles follow from the relationships
    expect(within(card('Cat Smith')).getByText(/child/)).toBeTruthy();
    expect(within(card('Dan Smith')).getByText(/child/)).toBeTruthy();
  });

  it('blocks a third client before saving', async () => {
    const fake = open({
      people: [
        makePerson(household.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1965-04-06', sex: 'female' }),
        makePerson(household.id, { firstName: 'Bob', isClient: true, dateOfBirth: '1963-11-20', sex: 'male' }),
      ],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    fireEvent.click(screen.getByLabelText(CLIENT));
    set('First name', 'Third');
    set('Date of birth', '1980-01-01');
    pick('Sex', 'Male');
    panelSave();
    expect(await screen.findByText('A household can have at most 2 clients. Untick "Client" on someone else first.')).toBeTruthy();
    expect(fake.repo.people.create).not.toHaveBeenCalled();
  });

  it('explains that Scottish tax is not calculated yet', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    pick('Income tax residency', 'Scotland');
    expect(screen.getByText(/Scottish income tax isn't calculated yet/)).toBeTruthy();
  });

  it('edits a person (the household is not sent again)', async () => {
    const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith' });
    const fake = open({ people: [cat] });
    await openPerson('Cat Smith');
    expect((screen.getByLabelText('First name') as HTMLInputElement).value).toBe('Cat');
    set('First name', 'Catherine');
    set('Date of birth (optional)', '1995-02-01');
    panelSave();
    expect(await screen.findByRole('button', { name: 'Open Catherine Smith' })).toBeTruthy();
    const [id, patch] = fake.repo.people.update.mock.calls[0];
    expect(id).toBe(cat.id);
    expect(patch).not.toHaveProperty('clientId');
    expect(patch).toMatchObject({ firstName: 'Catherine', dateOfBirth: '1995-02-01' });
  });

  it('archives after confirmation, keeps relationships, and restores', async () => {
    const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1965-04-06', sex: 'female' });
    const eve = makePerson(household.id, { firstName: 'Eve' });
    const fake = open({ people: [ann, eve], relationships: [makeRelationship(household.id, eve.id, ann.id, { relationshipType: 'executor' })] });

    await openPerson('Eve');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive person' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Eve' })).toBeNull());
    await openPerson('Ann');
    expect(rels()).toEqual(['Executor: Eve (archived)']);
    closePanel();
    expect(fake.db.relationships).toHaveLength(1);

    fireEvent.click(screen.getByLabelText('Show archived (1)'));
    await openPerson('Eve');
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Eve' }));
    await waitFor(() => expect(rels()).toEqual(['Executor of Ann']));
    expect(fake.db.people.find((p) => p.id === eve.id)?.archivedAt).toBeNull();
  });

  it('shows a database refusal at the top of the section', async () => {
    const bob = makePerson(household.id, { firstName: 'Bob', isClient: true, dateOfBirth: '1963-11-20', sex: 'male', archivedAt: '2026-01-01T00:00:00Z' });
    const fake = open({ people: [bob] });
    fake.repo.people.restore.mockRejectedValueOnce(
      new RepositoryError('constraint', 'A household can have at most two clients. Untick "Client" on someone else first.'),
    );
    fireEvent.click(await screen.findByLabelText('Show archived (1)'));
    await openPerson('Bob');
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Bob' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/at most two clients/);
  });
});

describe('relationships', () => {
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1965-04-06', sex: 'female' });
  const bob = makePerson(household.id, { firstName: 'Bob', isClient: true, dateOfBirth: '1963-11-20', sex: 'male' });
  const cat = makePerson(household.id, { firstName: 'Cat' });
  const data = (): FakeData => ({
    people: [ann, bob, cat],
    relationships: [
      makeRelationship(household.id, bob.id, ann.id, { relationshipType: 'spouse', startDate: '2001-05-05' }),
      makeRelationship(household.id, ann.id, cat.id, { relationshipType: 'parent' }),
    ],
  });
  /** Relationships are on each person's panel (FAT-186). */
  const openOn = async (d: FakeData, who = 'Ann') => {
    const fake = open(d);
    await openPerson(who);
    return fake;
  };

  it('needs at least two people', async () => {
    await openOn({ people: [ann] });
    expect(await screen.findByText('Add at least two people to record how they are related.')).toBeTruthy();
    expect((relCard().getByRole('button', { name: 'Add relationship' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('lists each relationship from this person’s side, with Edit', async () => {
    await openOn(data());
    expect(rels()).toEqual(['Spouse of Bob, since 5 May 2001', 'Parent of Cat']);
    expect(relCard().getByRole('button', { name: 'Edit: Bob is the spouse of Ann' })).toBeTruthy();
  });

  it('requires a person and a type; the button reads Close while the form is open', async () => {
    const fake = await openOn(data());
    fireEvent.click(await relCard().findByRole('button', { name: 'Add relationship' }));
    expect(relCard().getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(within(screen.getByRole('form', { name: 'Add relationship' })).getByText('Ann is the')).toBeTruthy();
    relSave();
    expect(await screen.findByText('Choose a person')).toBeTruthy();
    expect(screen.getByText('Choose a relationship type')).toBeTruthy();
    expect(fake.repo.relationships.create).not.toHaveBeenCalled();
  });

  it('offers everyone but this person', async () => {
    await openOn(data());
    fireEvent.click(await relCard().findByRole('button', { name: 'Add relationship' }));
    const of = screen.getByLabelText('of') as HTMLSelectElement;
    expect([...of.options].map((o) => o.textContent)).toEqual(['Choose…', 'Bob', 'Cat']);
  });

  it.each([
    ['Cat', 'cohabiting_partner', 'Ann', 'Ann already has a current partner (Bob). Add an end date to that relationship first.'],
    ['Cat', 'child', 'Ann', 'Cat and Ann already have a parent/child relationship.'],
    ['Cat', 'parent', 'Ann', 'Cat and Ann already have a parent/child relationship.'],
    ['Ann', 'spouse', 'Bob', 'This relationship has already been recorded'],
  ])('blocks "%s is the %s of %s"', async (person, type, related, message) => {
    const fake = await openOn(data(), person);
    await addRelationship(type, related);
    relSave();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fake.repo.relationships.create).not.toHaveBeenCalled();
  });

  it('blocks an end date before the start date', async () => {
    await openOn(data(), 'Bob');
    await addRelationship('sibling', 'Cat');
    set('Start date (optional)', '2000-01-02');
    set('End date (optional)', '2000-01-01');
    relSave();
    expect(await screen.findByText('End date cannot be before start date')).toBeTruthy();
  });

  it('shows the database message if it refuses', async () => {
    const fake = await openOn(data(), 'Bob');
    fake.repo.relationships.create.mockRejectedValueOnce(
      new RepositoryError('constraint', 'Each person can have only one current partner. Add an end date to the existing partnership first.'),
    );
    await addRelationship('sibling', 'Cat');
    relSave();
    expect((await within(dialog()).findByRole('alert')).textContent).toMatch(/only one current partner/);
  });

  it('edits type, dates and notes but not the people', async () => {
    const fake = await openOn(data());
    fireEvent.click(relCard().getByRole('button', { name: 'Edit: Bob is the spouse of Ann' }));
    const f = within(screen.getByRole('form', { name: 'Edit relationship' }));
    expect(f.getByText('Bob is the')).toBeTruthy();
    expect((f.getByLabelText('of') as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(f.getByLabelText('End date (optional)'), { target: { value: '2024-01-31' } });
    fireEvent.change(f.getByLabelText('Notes (optional)'), { target: { value: 'Divorced' } });
    relSave();
    await waitFor(() => expect(rels()[0]).toBe('Spouse of Bob, 5 May 2001 – 31 Jan 2024 · DivorcedEnded'));
    expect(fake.repo.relationships.update).toHaveBeenCalledWith(expect.any(String), {
      relationshipType: 'spouse', startDate: '2001-05-05', endDate: '2024-01-31', notes: 'Divorced',
    });
  });

  it('after a partnership ends, a new current partner is allowed', async () => {
    const d = data();
    d.relationships![0] = { ...d.relationships![0], endDate: '2024-01-31' };
    const fake = await openOn(d, 'Bob');
    await addRelationship('cohabiting_partner', 'Cat');
    relSave();
    await waitFor(() => expect(fake.repo.relationships.create).toHaveBeenCalled());
    await waitFor(() => expect(rels()).toContain('Cohabiting partner of Cat'));
  });

  it('deletes after confirmation', async () => {
    const fake = await openOn(data());
    fireEvent.click(relCard().getByRole('button', { name: 'Edit: Ann is the parent of Cat' }));
    fireEvent.click(button('Delete: Ann is the parent of Cat'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('Cancel'));
    expect(fake.repo.relationships.delete).not.toHaveBeenCalled();
    fireEvent.click(button('Delete: Ann is the parent of Cat'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete relationship' }));
    await waitFor(() => expect(rels()).toEqual(['Spouse of Bob, since 5 May 2001']));
    expect(fake.db.relationships).toHaveLength(1);
  });
});

describe('the facts layout (FAT-186)', () => {
  const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
  const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1964-01-01', sex: 'male' });
  const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith' });
  const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
  const base = makeScenario(model.id);
  const inCase = (over: Partial<FakeData> = {}) => {
    const fake = fakeRepository({
      clients: [{ ...household }], people: [{ ...ann }, { ...bob }, { ...cat }], cases: [{ ...model }], scenarios: [{ ...base }],
      profiles: [makeProfile(model, ann.id), makeProfile(model, bob.id, { ageAtDeath: 85, mpaaTriggeredOn: '2022-05-01' })], ...over,
    });
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}/people`, fake);
    return fake;
  };

  /** Unfold a "More detail" section of the panel. */
  const more = (section: RegExp) => fireEvent.click(within(screen.getByRole('region', { name: section })).getByRole('button', { name: 'More detail ▾' }));

  it('groups clients and family and others, with counts', async () => {
    inCase();
    const clients = within(await screen.findByRole('region', { name: 'Clients' }));
    expect(clients.getByText('2')).toBeTruthy();
    expect(clients.getByRole('button', { name: 'Open Ann Smith' })).toBeTruthy();
    const others = within(screen.getByRole('region', { name: 'Family and others' }));
    expect(others.getByText('1')).toBeTruthy();
    expect(others.getByRole('button', { name: 'Open Cat Smith' })).toBeTruthy();
  });

  it('has the board’s notes under the list', async () => {
    inCase();
    expect(await screen.findByText('Case-level details (case name, valuation date, first projected tax year, status) stay in the case settings.')).toBeTruthy();
    expect(screen.getByText(/Click a record to edit it\. Facts are the same in every scenario/)).toBeTruthy();
  });

  it("a client's row shows life expectancy and the MPAA as tags", async () => {
    inCase();
    const a = within(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    expect(a.getByText(/^Life expectancy \d+ \(ONS\)$/)).toBeTruthy();
    expect(a.getByText('MPAA not triggered')).toBeTruthy();
    const b = within(screen.getByRole('button', { name: 'Open Bob Smith' }));
    expect(b.getByText('Life expectancy 85 (set by adviser)')).toBeTruthy();
    expect(b.getByText('MPAA triggered 1 May 2022')).toBeTruthy();
  });

  it('the panel sits beside the list, which stays usable', async () => {
    inCase();
    await openPerson('Ann Smith');
    expect(within(dialog()).getByRole('heading', { name: 'Edit: Ann Smith' })).toBeTruthy();
    expect(within(dialog()).getByText('The type can’t change once saved.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Bob Smith' }));
    expect(within(dialog()).getByRole('heading', { name: 'Edit: Bob Smith' })).toBeTruthy();
  });

  it('life expectancy: ONS by default, or set your own; one Save saves it', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    expect(pressed('Life expectancy')).toEqual(['ONS default']);
    expect(within(dialog()).getByText(/ONS 2024-based cohort tables: Ann \d+, in \d{4}\/\d{2}/)).toBeTruthy();
    pick('Life expectancy', 'Set my own');
    set('Age at death', '88');
    panelSave();
    await waitFor(() => expect(fake.repo.profiles.setAgeAtDeath).toHaveBeenCalledWith(expect.objectContaining({ personId: ann.id, ageAtDeath: 88 })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fake.repo.profiles.setPensionAllowances).not.toHaveBeenCalled();
    expect(fake.repo.profiles.setSection24BroughtForward).not.toHaveBeenCalled();
    expect(fake.repo.profiles.setCapitalLossesBroughtForward).not.toHaveBeenCalled();
  });

  it('pension allowances are under More detail; one Save saves them', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    expect(within(screen.getByRole('region', { name: /Pension allowances before 2026\/27/ })).getByText('No lifetime allowance: abolished April 2024.')).toBeTruthy();
    more(/Pension allowances before 2026\/27/);
    set('MPAA triggered on (optional)', '2022-05-01');
    pick('Protection', 'IP 2016');
    panelSave();
    expect(await screen.findByText('Enter the protected amount on the certificate')).toBeTruthy();
    set('Protected amount', '1,250,000');
    panelSave();
    await waitFor(() => expect(fake.repo.profiles.setPensionAllowances).toHaveBeenCalledWith(expect.objectContaining({
      personId: ann.id, mpaaTriggeredOn: '2022-05-01', pensionProtection: 'ip2016', protectedAmount: 1_250_000,
    })));
    expect(fake.repo.profiles.setAgeAtDeath).not.toHaveBeenCalled();
    expect(await within(await screen.findByRole('button', { name: 'Open Ann Smith' })).findByText('MPAA triggered 1 May 2022')).toBeTruthy();
  });

  it('brought-forward figures are under More detail; only what changed is saved', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    more(/Brought forward from before 2026\/27/);
    set('Capital losses (optional)', '12,000');
    set('First name', 'Annie');
    panelSave();
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.capitalLossesBf).toBe(12_000));
    expect(fake.repo.people.update).toHaveBeenCalledWith(ann.id, expect.objectContaining({ firstName: 'Annie' }));
    expect(fake.repo.profiles.setSection24BroughtForward).not.toHaveBeenCalled();
  });

  it('a mistake anywhere stops the whole save', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    set('First name', 'Annie');
    pick('Life expectancy', 'Set my own');
    set('Age at death', '200');
    panelSave();
    expect(await within(dialog()).findByText(/^Age must be \d+ or less$/)).toBeTruthy();
    expect(fake.repo.people.update).not.toHaveBeenCalled();
    expect(fake.repo.profiles.setAgeAtDeath).not.toHaveBeenCalled();
  });

  it('relationships on a person are only theirs', async () => {
    inCase({ relationships: [makeRelationship(household.id, ann.id, cat.id, { relationshipType: 'parent' }), makeRelationship(household.id, bob.id, cat.id, { relationshipType: 'parent' })] });
    await openPerson('Ann Smith');
    expect(rels()).toEqual(['Parent of Cat Smith']);
  });

  it("an archived person's panel offers Restore and no Archive", async () => {
    open({ people: [makePerson(household.id, { firstName: 'Eve', archivedAt: '2026-01-01T00:00:00Z' })] });
    fireEvent.click(await screen.findByLabelText('Show archived (1)'));
    await openPerson('Eve');
    expect(within(dialog()).getByRole('button', { name: 'Restore Eve' })).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Archive' })).toBeNull();
  });

  it('Import from a fact-find is there but disabled', async () => {
    open();
    expect((await screen.findByRole('button', { name: 'Import from a fact-find' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("without a case, a client's panel has no case sections", async () => {
    open({ people: [{ ...ann }] });
    await openPerson('Ann Smith');
    expect(screen.getByRole('form', { name: 'Edit Ann Smith' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Pension allowances before/ })).toBeNull();
    expect(screen.queryByRole('region', { name: /Brought forward from before/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Life expectancy in this case' })).toBeNull();
  });
});
