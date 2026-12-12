// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeBond, makeCase, makeCashAccount, makeClient, makeDcPension, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent,
  type FakeData,
} from './cashflow/fakeRepository';
import { currentPath, currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-189: the Transfers page (board Transfers), one scenario at a time.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1980-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1978-04-06', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const early = makeScenario(model.id, { name: 'Ann retires at 58', isBase: false, sortOrder: 1 });
const annWp = makeDcPension(model, ann.id, { provider: 'Ann workplace', fundValue: 150_000 });
const bobSipp = makeDcPension(model, bob.id, { provider: 'Bob SIPP', fundValue: 110_000 });
const annSipp = makeDcPension(model, ann.id, { provider: 'Ann new SIPP', fundValue: 0, scenarioId: base.id });
const annIsa = makeInvestment(model, ann.id, { name: 'Ann ISA', wrapper: 'isa', value: 30_000, baseCost: 0 });
const annIsa2 = makeInvestment(model, ann.id, { name: 'Ann ISA two', wrapper: 'isa', value: 1_000, baseCost: 0 });
const bobGia = makeInvestment(model, bob.id, { name: 'Bob GIA', wrapper: 'gia', value: 30_000, baseCost: 22_000 });
const bobGia2 = makeInvestment(model, bob.id, { name: 'Bob GIA two', wrapper: 'gia', value: 5_000, baseCost: 5_000 });
const bobVct = makeInvestment(model, bob.id, { name: 'Bob VCT', wrapper: 'vct', value: 20_000, baseCost: 0 });
const bobIsa = makeInvestment(model, bob.id, { name: 'Bob new ISA', wrapper: 'isa', value: 0, baseCost: 0, scenarioId: base.id });
const joint = [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }];
const jsav = makeCashAccount(model, ann.id, { name: 'Joint savings', balance: 25_000, owners: joint });
const cur = makeCashAccount(model, ann.id, { name: 'Current account', balance: 15_000, owners: joint });
const annBond = makeBond(model, ann.id, { name: 'Ann bond', value: 100_000 });
const annNewBond = makeBond(model, ann.id, { name: 'Ann new bond', value: 0, premiums: [], scenarioId: base.id });
const bobNewBond = makeBond(model, bob.id, { name: 'Bob new bond', value: 0, premiums: [], scenarioId: base.id });

const PARAMS = { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null };
const bedIsa = makeScenarioEvent(base, { eventType: 'transfer', assetId: bobGia.id, targetAssetId: bobIsa.id, personId: bob.id, triggerKind: 'tax_year', triggerValue: 2026, params: { ...PARAMS, amount: 20_000 } });
const payIn = makeScenarioEvent(base, { eventType: 'transfer', assetId: jsav.id, targetAssetId: annIsa.id, triggerKind: 'tax_year', triggerValue: 2027, params: { ...PARAMS, amount: 5_000 } });
const other = makeScenarioEvent(early, { eventType: 'transfer', assetId: cur.id, targetAssetId: jsav.id, triggerKind: 'tax_year', triggerValue: 2030, params: { ...PARAMS, amount: 10_000 } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  dcPensions: [{ ...annWp }, { ...bobSipp }, { ...annSipp }],
  investments: [{ ...annIsa }, { ...annIsa2 }, { ...bobGia }, { ...bobGia2 }, { ...bobVct }, { ...bobIsa }],
  cashAccounts: [{ ...jsav }, { ...cur }],
  bonds: [{ ...annBond }, { ...annNewBond }, { ...bobNewBond }],
  scenarioEvents: [{ ...bedIsa }, { ...payIn }, { ...other }],
  ...over,
});
const at = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const page = () => within(screen.getByRole('region', { name: /^Transfers in / }));
const drawer = () => within(screen.getByRole('dialog'));
const fromGroup = () => within(drawer().getByRole('group', { name: 'From' }));
const toGroup = () => within(drawer().getByRole('group', { name: 'To' }));
const from = (name: string) => fireEvent.click(fromGroup().getByRole('button', { name: new RegExp(`^${name}`) }));
const to = (name: string) => fireEvent.click(toGroup().getByRole('button', { name: new RegExp(`^${name}`) }));
const pick = (group: string, option: string) => fireEvent.click(within(drawer().getByRole('group', { name: group })).getByRole('button', { name: option }));
const set = (label: string | RegExp, value: string) => fireEvent.change(drawer().getByLabelText(label), { target: { value } });
const save = (label = 'Add transfer') => fireEvent.click(drawer().getByRole('button', { name: label }));
const openAdd = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Add transfer' }));
  return drawer();
};
const saved = (fake: ReturnType<typeof fakeRepository>, values: Record<string, unknown>, params: Record<string, unknown> = {}) =>
  waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
    ...values, eventType: 'transfer', scenarioId: base.id, params: expect.objectContaining(params),
  })));

describe('the page', () => {
  it('shows the open scenario’s transfers, as the board', async () => {
    renderCashFlow(`${at(base)}/transfers`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Transfers in Base' })).toBeTruthy();
    expect(page().getByText('Moving money between plans. Unlike the other facts, transfers belong to one scenario: each scenario has its own list.')).toBeTruthy();
    const tabs = within(page().getByRole('navigation', { name: 'Scenario' })).getAllByRole('link');
    expect(tabs.map((t) => t.textContent)).toEqual(['Base 2', 'Ann retires at 58 1']);
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect(tabs[1].getAttribute('href')).toBe(`${at(early)}/transfers`);
    expect(page().getByText('Follows the scenario open in the sidebar. Changes here affect Base only.')).toBeTruthy();
    expect(within(page().getByRole('region', { name: 'When' })).getByText('2 transfers in Base')).toBeTruthy();

    const row = within(page().getByRole('article', { name: 'Bed and ISA from Bob GIA to Bob new ISA in 2026/27' }));
    expect(row.getByText('General account · Bob · £30,000')).toBeTruthy();
    expect(row.getByText('New in Base')).toBeTruthy();
    expect(row.getByText('£20,000, net · 2026/27')).toBeTruthy();
    expect(row.getByText(/^Costs: None/)).toBeTruthy();
    expect(row.getByRole('button', { name: /^Copy to another scenario/ }).textContent).toBe('Copy to another scenario');
    expect(page().getByRole('article', { name: 'Pay into an ISA from Joint savings to Ann ISA in 2027/28' })).toBeTruthy();
    expect(page().queryByText(/Current account/)).toBeNull(); // another scenario's
    expect(page().getByText(/Regular payments in are on Contributions, not here\.$/)).toBeTruthy();
  });

  it('the Table view lists them too, and is remembered', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(base)}/transfers`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Table' }));
    const table = within(page().getByRole('table'));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Tax year', 'From', 'To', 'Type', 'Amount', 'Costs', 'Notes', 'Actions']);
    expect(table.getAllByRole('row')[1].textContent).toMatch(/^2026\/27Bob GIABob new ISABed and ISA£20,000, netNone/);
    await waitFor(() => expect(fake.repo.viewPreferences.set).toHaveBeenCalledWith('facts.transfers', 'table'));
  });

  it('the sidebar opens it, with the scenario and its count', async () => {
    renderCashFlow(at(base), data());
    const link = await screen.findByRole('link', { name: /^Transfers/ });
    expect(link.textContent).toBe('TransfersBase · 2');
    expect(link.getAttribute('href')).toBe(`${at(base)}/transfers`);
  });
});

describe('adding a transfer', () => {
  it('greys out the plans it can’t go to, with the reason', async () => {
    renderCashFlow(`${at(base)}/transfers`, data());
    await openAdd();
    expect(drawer().getByRole('heading', { name: 'Add a transfer to Base' })).toBeTruthy();
    expect(drawer().getByText('Only Base changes. Copy it to other scenarios once saved.')).toBeTruthy();
    from('Bob GIA General');
    const bobsIsa = toGroup().getByRole('button', { name: /^Bob new ISA/ });
    expect(bobsIsa.textContent).toContain('Bed and ISA');
    const annsIsa = toGroup().getByRole('button', { name: /^Ann ISA ISA/ });
    expect(annsIsa.getAttribute('aria-disabled')).toBe('true');
    expect(annsIsa.textContent).toContain('The ISA must belong to someone who owns the general account');
    expect(toGroup().queryByRole('button', { name: /^Bob VCT/ })).toBeNull();
    fireEvent.click(annsIsa);
    expect(drawer().getByText('Pick where the money goes to see the details.')).toBeTruthy();
    expect(toGroup().getByRole('link', { name: /^\+ A new plan in Base/ }).getAttribute('href')).toBe(`${at(base)}/assets/new?from=${bobGia.id}`);

    from('Bob VCT');
    expect(drawer().getByRole('note').textContent).toBe('Nothing can be transferred out of a VCT, EIS or SEIS. To take money out, add a sale on the holding.');
  });

  it('Bed and ISA: the kind, its fields and what happens', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Bob GIA General');
    to('Bob new ISA');
    expect(drawer().getByText('This is a Bed and ISA')).toBeTruthy();
    expect(drawer().getByText('Sells from the general account (with CGT), then pays into the ISA.')).toBeTruthy();
    expect(drawer().getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Amount and timing', 'Costs', 'What happens']);
    pick('Transfer', 'An amount');
    set('Amount into the ISA', '20000');
    const happen = within(drawer().getByRole('region', { name: 'What happens' }));
    expect(happen.getByText('£20,000 goes into Bob new ISA, using £20,000 of Bob’s £20,000 ISA allowance for 2026/27.')).toBeTruthy();
    expect(happen.getByText(/^Sells about £2\d,\d{3} of Bob GIA on 6 April 2026/)).toBeTruthy();
    save();
    await saved(fake, { assetId: bobGia.id, targetAssetId: bobIsa.id, personId: bob.id, triggerValue: 2026 }, { amount: 20_000, method: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a pension transfer: charges, fees and after the transfer', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Ann workplace');
    expect(toGroup().getByRole('button', { name: /^Bob SIPP/ }).textContent).toContain('Only into a pension of the same person');
    to('Ann new SIPP');
    expect(drawer().getByText('This is a Pension transfer')).toBeTruthy();
    expect(drawer().getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Amount and timing', 'Charges and fees', 'After the transfer', 'What happens']);
    pick('Transfer', 'All of it');
    pick('Exit charge', 'A rate');
    set('Charge', '2');
    pick('Adviser fee', 'An amount');
    set('Fee', '1500');
    pick('Fee paid from', 'Cash');
    set('Months out of the market', '3');
    set('Tax year', '2030');
    fireEvent.click(drawer().getByRole('switch', { name: /^Block transfer/ }));
    expect(within(drawer().getByRole('region', { name: 'What happens' })).getByText(/^The £1,500 fee is paid from cash/)).toBeTruthy();
    save();
    await saved(fake, { assetId: annWp.id, targetAssetId: annSipp.id, personId: ann.id, triggerValue: 2030 }, {
      amount: 'all', exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1500 }, feeFrom: 'cash', monthsOutOfMarket: 3, redirectContributions: true, blockTransfer: true,
    });
  });

  it('a block transfer needs everything, into a new plan', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [], dcPensions: [{ ...annWp }, { ...annSipp, scenarioId: null }] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Ann workplace');
    to('Ann new SIPP');
    pick('Transfer', 'All of it');
    fireEvent.click(drawer().getByRole('switch', { name: /^Block transfer/ }));
    save();
    expect(await drawer().findByText('Only for everything, into a plan new in Base with nothing else transferred in')).toBeTruthy();
    expect(fake.repo.scenarioEvents.save).not.toHaveBeenCalled();
  });

  it('Bed and SIPP, the most that gets tax relief', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Bob GIA General');
    to('Bob SIPP');
    expect(drawer().getByText('This is a Bed and SIPP')).toBeTruthy();
    expect(within(drawer().getByRole('group', { name: 'Pay in' })).getByRole('button', { name: 'The most that gets tax relief' }).getAttribute('aria-pressed')).toBe('true');
    save();
    await saved(fake, { assetId: bobGia.id, targetAssetId: bobSipp.id }, { amount: 'all' });
  });

  it('general account to general account, in cash', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Bob GIA General');
    to('Bob GIA two');
    expect(drawer().getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['How', 'Costs', 'What happens']);
    pick('Method', 'In cash');
    pick('Transfer', 'All of it');
    save();
    await saved(fake, { assetId: bobGia.id, targetAssetId: bobGia2.id }, { amount: 'all', method: 'cash' });
  });

  it('ISA to ISA, cash to cash and cash into an ISA', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Ann ISA ISA');
    to('Ann ISA two');
    expect(drawer().getByText('This is a ISA transfer')).toBeTruthy();
    pick('Transfer', 'All of it');
    save();
    await saved(fake, { assetId: annIsa.id, targetAssetId: annIsa2.id }, { amount: 'all' });

    await openAdd();
    from('Joint savings');
    to('Current account');
    expect(drawer().getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Amount and timing', 'What happens']);
    pick('Transfer', 'An amount');
    set('Amount', '1000');
    save();
    await saved(fake, { assetId: jsav.id, targetAssetId: cur.id, personId: null }, { amount: 1000 });

    await openAdd();
    from('Joint savings');
    to('Ann ISA two');
    expect(drawer().getByText('This is a Pay into an ISA')).toBeTruthy();
    pick('Transfer', 'An amount');
    set('Amount into the ISA', '5000');
    expect(within(drawer().getByRole('region', { name: 'What happens' })).getByText('⚠ Joint account: only Ann’s share is paid in.')).toBeTruthy();
    save();
    await saved(fake, { assetId: jsav.id, targetAssetId: annIsa2.id }, { amount: 5000 });
  });

  it('a bond: surrendered, or assigned to the other client', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Ann bond');
    to('Ann new bond');
    expect(drawer().getByText('This is a Bond to bond')).toBeTruthy();
    const surrender = within(drawer().getByRole('group', { name: 'Method' }));
    expect(surrender.getByRole('button', { name: 'Surrender into another bond' }).getAttribute('aria-pressed')).toBe('true');
    expect((surrender.getByRole('button', { name: 'Assign to the other client' }) as HTMLButtonElement).disabled).toBe(true);
    set(/^Segments in the new premium/, '20');
    save();
    await saved(fake, { assetId: annBond.id, targetAssetId: annNewBond.id }, { amount: 'all', method: 'surrender', segments: 20 });

    await openAdd();
    from('Ann bond');
    to('Bob new bond');
    expect(within(drawer().getByRole('group', { name: 'Method' })).getByRole('button', { name: 'Assign to the other client' }).getAttribute('aria-pressed')).toBe('true');
    expect(drawer().queryByRole('group', { name: 'Fee paid from' })).toBeNull();
    save();
    await saved(fake, { assetId: annBond.id, targetAssetId: bobNewBond.id }, { method: 'assign_to_spouse', feeFrom: 'cash' });
  });
});

describe('each transfer', () => {
  it('Edit opens it, saves changes and can delete it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(base)}/transfers`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Bed and ISA from Bob GIA to Bob new ISA in 2026/27' }));
    expect(drawer().getByRole('heading', { name: 'Edit a transfer in Base' })).toBeTruthy();
    expect(fromGroup().getByRole('button', { name: /^Bob GIA General/ }).getAttribute('aria-pressed')).toBe('true');
    expect((drawer().getByLabelText('Amount into the ISA') as HTMLInputElement).value).toBe('20000');
    set('Amount into the ISA', '15000');
    save('Save changes');
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(bedIsa.id, expect.objectContaining({ params: expect.objectContaining({ amount: 15_000 }) })));

    fireEvent.click(await screen.findByRole('button', { name: /^Edit: Bed and ISA/ }));
    fireEvent.click(drawer().getByRole('button', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/It’s removed from Base only\.$/)).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Delete transfer' }));
    await waitFor(() => expect(fake.repo.scenarioEvents.delete).toHaveBeenCalledWith(bedIsa.id));
  });

  it('copies to another scenario that has both plans', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(base)}/transfers`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Copy to another scenario: Bed and ISA/ }));
    let dialog = within(screen.getByRole('dialog', { name: 'Copy to another scenario' }));
    const choice = dialog.getByRole('button', { name: /^Ann retires at 58/ });
    expect(choice.getAttribute('aria-disabled')).toBe('true');
    expect(choice.textContent).toContain('Bob new ISA is new in Base, so it isn’t in this scenario');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: /^Copy to another scenario: Pay into an ISA/ }));
    dialog = within(screen.getByRole('dialog', { name: 'Copy to another scenario' }));
    expect(dialog.getByRole('button', { name: 'Ann retires at 58' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(dialog.getByRole('button', { name: 'Copy transfer' }));
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      scenarioId: early.id, assetId: jsav.id, targetAssetId: annIsa.id, triggerValue: 2027, params: expect.objectContaining({ amount: 5_000 }),
    })));
    expect(await screen.findByText('Copied to Ann retires at 58: Pay into an ISA from Joint savings to Ann ISA in 2027/28.')).toBeTruthy();
  });
});

describe('a new plan for a transfer', () => {
  it('comes back with the drawer open, from and to chosen', async () => {
    renderCashFlow(`${at(base)}/transfers?from=${bobGia.id}&to=${bobIsa.id}`, data({ scenarioEvents: [] }));
    expect(await screen.findByText('This is a Bed and ISA')).toBeTruthy();
    expect(toGroup().getByRole('button', { name: /^Bob new ISA/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(currentSearch()).toBe(''));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a pension source opens Pensions with a pot new in the scenario, then comes back with it chosen', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Bob SIPP');
    fireEvent.click(toGroup().getByRole('link', { name: /^\+ A new plan in Base/ }));
    expect(await screen.findByRole('heading', { name: 'Add pension' })).toBeTruthy();
    expect(currentPath()).toBe(`${at(base)}/pensions`);
    expect(screen.getByRole('switch', { name: /^A new plan in the open scenario \(Base\)/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByLabelText('Fund value')).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Whose pension' })).getByRole('button', { name: 'Bob' }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'Bob new SIPP' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add pension' }));
    await waitFor(() => expect(currentPath()).toBe(`${at(base)}/transfers`));
    const added = fake.db.dcPensions.find((d) => d.provider === 'Bob new SIPP')!;
    expect(added.scenarioId).toBe(base.id);
    expect(currentSearch()).toBe(`?from=${bobSipp.id}&to=${added.id}`);
    expect(await screen.findByText('This is a Pension transfer')).toBeTruthy();
  });

  it('an asset source opens Add asset with “new in this scenario” ticked, then comes back with it chosen', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [] }));
    renderCashFlow(`${at(base)}/transfers`, fake);
    await openAdd();
    from('Bob GIA General');
    fireEvent.click(toGroup().getByRole('link', { name: /^\+ A new plan in Base/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Add an asset' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Stocks and shares ISA/ }));
    expect(screen.getByRole('switch', { name: /^A new plan in the open scenario \(Base\)/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByLabelText('Value')).toBeNull();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bob ISA for Bed and ISA' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Owner' })).getByRole('button', { name: 'Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Check and save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save asset' }));
    await waitFor(() => expect(currentPath()).toBe(`${at(base)}/transfers`));
    const added = fake.db.investments.find((i) => i.name === 'Bob ISA for Bed and ISA')!;
    expect(added.scenarioId).toBe(base.id);
    expect(currentSearch()).toBe(`?from=${bobGia.id}&to=${added.id}`);
    expect(await screen.findByText('This is a Bed and ISA')).toBeTruthy();
  });
});
