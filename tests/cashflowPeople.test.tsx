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
/** The record panel's Save, which submits the person's form. */
const panelSave = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
const closePanel = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialog = () => screen.getByRole('dialog');
/** The person's form in the panel, e.g. "Add person" or "Edit Cat Smith". */
const form = (name: string) => screen.getByRole('form', { name });

function open(data: FakeData = {}) {
  const fake = fakeRepository({ clients: [{ ...household }], ...data });
  renderCashFlow(at, fake);
  return fake;
}

async function addPerson(f: { first: string; last?: string; client?: boolean; dob?: string; sex?: string }) {
  fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
  if (f.client) fireEvent.click(screen.getByLabelText('Client (modelled in the cash flow)'));
  set('First name', f.first);
  if (f.last) set('Last name (optional)', f.last);
  if (f.dob) set(/^Date of birth/, f.dob);
  if (f.sex) set(/^Sex/, f.sex);
  panelSave();
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Add person' })).toBeNull());
}

async function addRelationship(person: string, type: string, related: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Add relationship' }));
  const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option') as HTMLOptionElement[];
  const idOf = (label: string, name: string) => options(label).find((o) => o.textContent === name)!.value;
  set('Person', idOf('Person', person));
  set('is the', type);
  set('of', idOf('of', related));
}

describe('people', () => {
  it('shows each person with roles worked out from the data and age today; the form has the rest', async () => {
    const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1965-12-05', sex: 'female' });
    const cat = makePerson(household.id, { firstName: 'Cat', lastName: 'Smith', dateOfBirth: '1995-02-01', taxResidency: 'scotland' });
    const gus = makePerson(household.id, { firstName: 'Gus', dateOfBirth: '1930-01-01', dateOfDeath: '2020-03-03', sex: 'male' });
    open({ people: [ann, cat, gus], relationships: [makeRelationship(household.id, ann.id, cat.id, { relationshipType: 'parent' })] });

    const a = await screen.findByRole('button', { name: 'Open Ann Smith' });
    expect(within(a).getByText('Client')).toBeTruthy();
    expect(within(a).getByText('60 · born 5 Dec 1965')).toBeTruthy(); // birthday is tomorrow; no case, so no age at death

    const c = card('Cat Smith');
    expect(within(c).getByText('Child')).toBeTruthy();
    expect(within(c).getByText('31 · born 1 Feb 1995 · not modelled')).toBeTruthy();

    const g = card('Gus');
    expect(within(g).getByText('Contact')).toBeTruthy();
    expect(within(g).getByText('Deceased')).toBeTruthy();
    expect(within(g).getByText('Died 3 Mar 2020')).toBeTruthy(); // no age for someone who has died

    fireEvent.click(c);
    const f = within(form('Edit Cat Smith'));
    expect((f.getByLabelText('Income tax residency') as HTMLSelectElement).value).toBe('scotland');
    expect((f.getByLabelText('Sex (optional)') as HTMLSelectElement).value).toBe('');
  });

  it('a client needs a date of birth and sex; others do not', async () => {
    const fake = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    expect(screen.getByLabelText('Date of birth (optional)')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Client (modelled in the cash flow)'));
    expect(screen.getByLabelText('Date of birth')).toBeTruthy();
    set('First name', 'Ann');
    panelSave();
    expect(await screen.findByText('A client needs a date of birth')).toBeTruthy();
    expect(screen.getByText(/A client needs a sex/)).toBeTruthy();
    expect(fake.repo.people.create).not.toHaveBeenCalled();
  });

  it('enters a two-client household with two children, and relationships between them', async () => {
    const fake = open();
    await addPerson({ first: 'Ann', last: 'Smith', client: true, dob: '1965-04-06', sex: 'female' });
    await addPerson({ first: 'Bob', last: 'Smith', client: true, dob: '1963-11-20', sex: 'male' });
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
    await addRelationship('Ann Smith', 'spouse', 'Bob Smith');
    expect(screen.getByText('Ann Smith is the spouse of Bob Smith')).toBeTruthy(); // live preview
    set('Start date (optional)', '2001-05-05');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add relationship' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ann Smith' })).toBeTruthy()); // back on Ann's panel

    await addRelationship('Ann Smith', 'parent', 'Cat Smith');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add relationship' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ann Smith' })).toBeTruthy()); // back on Ann's panel

    await addRelationship('Dan Smith', 'stepchild', 'Bob Smith');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add relationship' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ann Smith' })).toBeTruthy()); // back on Ann's panel

    expect(await screen.findByText('Ann Smith is the spouse of Bob Smith')).toBeTruthy();
    expect(screen.getByText('since 5 May 2001')).toBeTruthy();
    expect(screen.getByText('Ann Smith is the parent of Cat Smith')).toBeTruthy();
    expect(screen.queryByText('Dan Smith is the stepchild of Bob Smith')).toBeNull(); // on Ann's panel, only hers
    expect(fake.db.relationships).toHaveLength(3);
    closePanel();
    await openPerson('Bob Smith');
    expect(await screen.findByText('Dan Smith is the stepchild of Bob Smith')).toBeTruthy();
    closePanel();
    // roles follow from the relationships
    expect(within(card('Cat Smith')).getByText('Child')).toBeTruthy();
    expect(within(card('Dan Smith')).getByText('Child')).toBeTruthy();
  });

  it('blocks a third client before saving', async () => {
    const fake = open({
      people: [
        makePerson(household.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1965-04-06', sex: 'female' }),
        makePerson(household.id, { firstName: 'Bob', isClient: true, dateOfBirth: '1963-11-20', sex: 'male' }),
      ],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    fireEvent.click(screen.getByLabelText('Client (modelled in the cash flow)'));
    set('First name', 'Third');
    set('Date of birth', '1980-01-01');
    set('Sex', 'male');
    panelSave();
    expect(await screen.findByText('A household can have at most 2 clients. Untick "Client" on someone else first.')).toBeTruthy();
    expect(fake.repo.people.create).not.toHaveBeenCalled();
  });

  it('explains that Scottish tax is not calculated yet', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    set('Income tax residency', 'scotland');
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
    expect(screen.getByText('Eve (archived) is the executor of Ann')).toBeTruthy();
    closePanel();
    expect(fake.db.relationships).toHaveLength(1);

    fireEvent.click(screen.getByLabelText('Show archived (1)'));
    await openPerson('Eve');
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Eve' }));
    expect(await screen.findByText('Eve is the executor of Ann')).toBeTruthy();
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
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: /Add relationship|Save changes/ }));

  it('needs at least two people', async () => {
    await openOn({ people: [ann] });
    expect(await screen.findByText('Add at least two people to record how they are related.')).toBeTruthy();
    expect((button('Add relationship') as HTMLButtonElement).disabled).toBe(true);
  });

  it('requires both people and a type', async () => {
    const fake = await openOn(data());
    fireEvent.click(await screen.findByRole('button', { name: 'Add relationship' }));
    save();
    expect(await screen.findAllByText('Choose a person')).toHaveLength(2);
    expect(screen.getByText('Choose a relationship type')).toBeTruthy();
    expect(fake.repo.relationships.create).not.toHaveBeenCalled();
  });

  it.each([
    ['Cat', 'cohabiting_partner', 'Ann', 'Ann already has a current partner (Bob). Add an end date to that relationship first.'],
    ['Cat', 'child', 'Ann', 'Cat and Ann already have a parent/child relationship.'],
    ['Cat', 'parent', 'Ann', 'Cat and Ann already have a parent/child relationship.'],
    ['Ann', 'spouse', 'Bob', 'This relationship has already been recorded'],
    ['Ann', 'sibling', 'Ann', 'Choose two different people'],
  ])('blocks "%s is the %s of %s"', async (person, type, related, message) => {
    const fake = await openOn(data());
    await addRelationship(person, type, related);
    save();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fake.repo.relationships.create).not.toHaveBeenCalled();
  });

  it('blocks an end date before the start date', async () => {
    await openOn(data());
    await addRelationship('Bob', 'sibling', 'Cat');
    set('Start date (optional)', '2000-01-02');
    set('End date (optional)', '2000-01-01');
    save();
    expect(await screen.findByText('End date cannot be before start date')).toBeTruthy();
  });

  it('shows the database message if it refuses', async () => {
    const fake = await openOn(data());
    fake.repo.relationships.create.mockRejectedValueOnce(
      new RepositoryError('constraint', 'Each person can have only one current partner. Add an end date to the existing partnership first.'),
    );
    await addRelationship('Bob', 'sibling', 'Cat');
    save();
    expect(await within(dialog()).findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/only one current partner/)).toBeTruthy();
  });

  it('edits type, dates and notes but not the people', async () => {
    const fake = await openOn(data());
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Bob is the spouse of Ann' }));
    expect((screen.getByLabelText('Person') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText('of') as HTMLSelectElement).disabled).toBe(true);
    set('End date (optional)', '2024-01-31');
    fireEvent.change(within(dialog()).getByLabelText('Notes (optional)'), { target: { value: 'Divorced' } });
    save();
    expect(await screen.findByText('5 May 2001 – 31 Jan 2024 · Divorced')).toBeTruthy();
    expect(screen.getByText('Ended')).toBeTruthy();
    expect(fake.repo.relationships.update).toHaveBeenCalledWith(expect.any(String), {
      relationshipType: 'spouse', startDate: '2001-05-05', endDate: '2024-01-31', notes: 'Divorced',
    });
  });

  it('after a partnership ends, a new current partner is allowed', async () => {
    const d = data();
    d.relationships![0] = { ...d.relationships![0], endDate: '2024-01-31' };
    const fake = await openOn(d, 'Bob');
    await addRelationship('Cat', 'cohabiting_partner', 'Bob');
    save();
    await waitFor(() => expect(fake.repo.relationships.create).toHaveBeenCalled());
    expect(await screen.findByText('Cat is the cohabiting partner of Bob')).toBeTruthy();
  });

  it('deletes after confirmation', async () => {
    const fake = await openOn(data());
    fireEvent.click(await screen.findByRole('button', { name: 'Delete: Ann is the parent of Cat' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('Cancel'));
    expect(fake.repo.relationships.delete).not.toHaveBeenCalled();
    fireEvent.click(button('Delete: Ann is the parent of Cat'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete relationship' }));
    await waitFor(() => expect(screen.queryByText('Ann is the parent of Cat')).toBeNull());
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

  it('groups clients and family and others, with counts', async () => {
    inCase();
    const clients = within(await screen.findByRole('region', { name: 'Clients' }));
    expect(clients.getByText('2')).toBeTruthy();
    expect(clients.getByRole('button', { name: 'Open Ann Smith' })).toBeTruthy();
    const others = within(screen.getByRole('region', { name: 'Family and others' }));
    expect(others.getByText('1')).toBeTruthy();
    expect(others.getByRole('button', { name: 'Open Cat Smith' })).toBeTruthy();
  });

  it("a client's row shows life expectancy and the MPAA as tags", async () => {
    inCase();
    const a = within(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    expect(a.getByText(/^Life expectancy \d+ \(ONS\)$/)).toBeTruthy();
    expect(a.getByText('MPAA not triggered')).toBeTruthy();
    const b = within(screen.getByRole('button', { name: 'Open Bob Smith' }));
    expect(b.getByText('Life expectancy 85 (set by you)')).toBeTruthy();
    expect(b.getByText('MPAA triggered 1 May 2022')).toBeTruthy();
  });

  it('pension allowances are under More detail on the client', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    fireEvent.click(screen.getByRole('button', { name: /Pension allowances before 2026\/27/ }));
    const f = within(form('Pension allowances, Ann Smith'));
    fireEvent.change(f.getByLabelText('MPAA triggered on (optional)'), { target: { value: '2022-05-01' } });
    fireEvent.click(f.getByRole('button', { name: 'Save allowances' }));
    await waitFor(() => expect(fake.repo.profiles.setPensionAllowances).toHaveBeenCalledWith(expect.objectContaining({ personId: ann.id, mpaaTriggeredOn: '2022-05-01' })));
    expect(await screen.findByText('Standard allowances, none used yet · MPAA triggered 1 May 2022')).toBeTruthy();
    // the form shows the saved figure, and the panel stays open
    expect((within(form('Pension allowances, Ann Smith')).getByLabelText('MPAA triggered on (optional)') as HTMLInputElement).value).toBe('2022-05-01');
  });

  it('brought-forward figures are under More detail on the client', async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    fireEvent.click(screen.getByRole('button', { name: /Brought forward from before 2026\/27/ }));
    const s24 = within(form('Finance costs brought forward'));
    expect(s24.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(s24.getByLabelText('Ann Smith (£)'), { target: { value: '2,500' } });
    fireEvent.click(s24.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.section24FinanceCostsBf).toBe(2_500));
    expect(await screen.findByText('Finance costs £2,500 · Capital losses none')).toBeTruthy();
    const cgt = within(form('Capital losses brought forward'));
    expect(cgt.getAllByRole('textbox')).toHaveLength(1);
  });

  it("saving one of a client's sections keeps what's typed in the others (review fix)", async () => {
    const fake = inCase();
    await openPerson('Ann Smith');
    fireEvent.click(screen.getByRole('button', { name: /Brought forward from before 2026\/27/ }));
    fireEvent.click(screen.getByRole('button', { name: /Pension allowances before 2026\/27/ }));
    const losses = () => within(form('Capital losses brought forward')).getByLabelText('Ann Smith (£)') as HTMLInputElement;
    const mpaa = () => within(form('Pension allowances, Ann Smith')).getByLabelText('MPAA triggered on (optional)') as HTMLInputElement;
    fireEvent.change(losses(), { target: { value: '12,000' } });
    fireEvent.change(mpaa(), { target: { value: '2022-05-01' } });
    const s24 = within(form('Finance costs brought forward'));
    fireEvent.change(s24.getByLabelText('Ann Smith (£)'), { target: { value: '4,000' } });
    fireEvent.click(s24.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.section24FinanceCostsBf).toBe(4_000));
    expect(await screen.findByText('Finance costs £4,000 · Capital losses none')).toBeTruthy();
    expect(losses().value).toBe('12,000');
    expect(mpaa().value).toBe('2022-05-01');
  });

  it("says each of a client's sections saves on its own (review fix)", async () => {
    inCase();
    await openPerson('Ann Smith');
    expect(within(dialog()).getByText(/Save at the bottom saves .*details.*Each section below has its own Save/)).toBeTruthy();
  });

  it("relationships on a person are only theirs", async () => {
    inCase({ relationships: [makeRelationship(household.id, ann.id, cat.id, { relationshipType: 'parent' }), makeRelationship(household.id, bob.id, cat.id, { relationshipType: 'parent' })] });
    await openPerson('Ann Smith');
    expect(screen.getByText('Ann Smith is the parent of Cat Smith')).toBeTruthy();
    expect(screen.queryByText('Bob Smith is the parent of Cat Smith')).toBeNull();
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
    expect(screen.queryByRole('button', { name: /Pension allowances before/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Brought forward from before/ })).toBeNull();
    expect(screen.queryByText('Life expectancy in this case')).toBeNull();
  });
});
