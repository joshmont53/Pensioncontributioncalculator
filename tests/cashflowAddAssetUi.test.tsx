// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeRepository, makeCase, makeCashAccount, makeClient, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, pick, pressed, set } from './cashflow/assetPanel';

// FAT-188: the Add asset page, as the AddAsset board.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1973-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const retire = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...retire }], profiles,
  cashAccounts: [makeCashAccount(model, ann.id, { name: 'Current', balance: 5_000 })], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const tile = (name: RegExp) => screen.getByRole('button', { name });
const button = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** Continue submits the step 2 form, which moves on once it's checked. */
const next = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const stepNow = () => screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')?.textContent;

/** Picks an ISA and fills in what's needed. */
async function isaDetails() {
  fireEvent.click(await screen.findByRole('button', { name: /^Stocks and shares ISA/ }));
  set('Name', 'Ann’s ISA');
  set('Value', '12,000');
  pick('Owner', 'Ann');
}

describe('the Add asset page', () => {
  it('has the board’s header, steps and products; later tickets’ products are disabled', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Add an asset' })).toBeTruthy();
    expect(screen.getByText('Smith household · Model 2026. Facts are the same in every scenario; step 3 is what happens to it in each one.')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['1What it is', '2Details', '3In each scenario', '4Check and save']);
    for (const name of [/^Premium Bonds/, /^Business/, /^Car/, /^Art and collectables/, /^Something else/]) {
      expect((tile(name) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(tile(/^Business/).getAttribute('title')).toBe('Arrives in FAT-107');
    expect(screen.getByRole('link', { name: /^A pension ↗/ }).getAttribute('href')).toBe(`${at}/pensions`);
    expect(screen.getByRole('link', { name: /^A mortgage, loan or card ↗/ }).getAttribute('href')).toBe(`${at}/liabilities`);
    // the sidebar keeps Assets current
    expect(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Assets/ }).getAttribute('aria-current')).toBe('page');
  });

  it('a product opens step 2 with its type set, and the preview follows the typing', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    fireEvent.click(await screen.findByRole('button', { name: /^Stocks and shares ISA/ }));
    expect(stepNow()).toContain('Details');
    expect(screen.getByText('Investments · Stocks and shares ISA')).toBeTruthy();
    expect(pressed('Account type')).toBe('Stocks and shares ISA');
    const preview = within(screen.getByRole('complementary', { name: 'Preview' }));
    expect(preview.getByText('Not yet valued')).toBeTruthy();
    set('Value', '12,000');
    expect(await preview.findByText('£12,000')).toBeTruthy();
    expect(preview.getByText('£5,000 → £17,000')).toBeTruthy();
    expect(preview.getByText('1 → 2')).toBeTruthy();
    expect(preview.getByText('Tax-free')).toBeTruthy();
  });

  it('Continue with a blank name stays on step 2 with the error', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    fireEvent.click(await screen.findByRole('button', { name: /^Stocks and shares ISA/ }));
    set('Name', '');
    button('Continue');
    expect(await screen.findByText('Name is required')).toBeTruthy();
    expect(stepNow()).toContain('Details');
  });

  it('a sale added on step 3 in a second scenario is saved with the new asset’s id after it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets/new`, fake);
    await isaDetails();
    button('Continue');
    expect(await screen.findByText('What happens to it in each scenario. You can skip this and add plans later from the record.')).toBeTruthy();
    // payments into an ISA are added on Contributions once it's saved (FAT-103)
    expect(screen.getByRole('region', { name: 'Paying in, in each scenario' }).textContent).toContain('Once it’s saved, add payments on Contributions.');
    pick('Scenario', 'Retire early');
    fireEvent.click(card('Sales in each scenario').getByRole('button', { name: 'Add sale' }));
    set('Amount a year', '3000');
    fireEvent.click(within(card('Sales in each scenario').getByRole('form')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Edit Sell £3,000 in 2026/27' })).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(0); // nothing is saved before step 4

    button('Check and save');
    const check = within(screen.getByRole('region', { name: 'Check and save' }));
    expect(check.getByText('Ann’s ISA')).toBeTruthy();
    expect(check.getByText('1 plan in scenarios')).toBeTruthy();
    button('Save asset');
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    const isa = fake.db.investments.find((i) => i.name === 'Ann’s ISA')!;
    expect(isa).toMatchObject({ wrapper: 'isa', value: 12_000 });
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'investment_sale', investmentId: isa.id, scenarioId: retire.id });
    // back on Assets, with the asset open
    expect(await screen.findByRole('heading', { name: 'Edit: Ann’s ISA' })).toBeTruthy();
  });

  it('a plan that fails lands on Assets with the asset open and the message', async () => {
    const fake = fakeRepository(data());
    fake.repo.scenarioEvents.save.mockRejectedValueOnce(new Error('the network went away'));
    renderCashFlow(`${at}/assets/new`, fake);
    await isaDetails();
    button('Continue');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add sale' }))[0]);
    set('Amount a year', '3000');
    fireEvent.click(within(card('Sales in each scenario').getByRole('form')).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: /^Edit Sell £3,000/ });
    button('Check and save');
    button('Save asset');
    expect(await screen.findByText(/^The asset is saved; 1 plan didn’t save:/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Edit: Ann’s ISA' })).toBeTruthy();
    expect(fake.db.investments.some((i) => i.name === 'Ann’s ISA')).toBe(true);
  });

  it('going back from step 4 to step 2 keeps what was typed', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    await isaDetails();
    button('Continue');
    await next('Check and save');
    expect(stepNow()).toContain('Check and save');
    fireEvent.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: /Details/ }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Ann’s ISA');
  });

  it('"Save and add another" saves, then starts again at step 1', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Main home/ }));
    set('Name', 'The Cottage');
    set('Value', '400000');
    pick('Owner', 'Joint');
    pick('Held as', 'Joint tenants');
    button('Continue');
    await screen.findByRole('region', { name: 'Linked records' });
    expect(card('Linked records').getByText('Rent from it: add on Income (Rental), linked to this property')).toBeTruthy();
    expect(card('Linked records').getByText('A mortgage on it: add on Liabilities, linked to this property')).toBeTruthy();
    button('Check and save');
    expect(screen.getByText('No plans in scenarios yet: add them now or later from the record.')).toBeTruthy();
    button('Save and add another');
    await waitFor(() => expect(fake.db.properties).toHaveLength(1));
    expect(fake.db.properties[0]).toMatchObject({ name: 'The Cottage', propertyUse: 'main_residence', jointTenancy: true });
    await waitFor(() => expect(stepNow()).toContain('What it is'));
  });
});

describe('a Lifetime ISA on step 3', () => {
  it('“Paying in” says payments are added once it’s saved', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    fireEvent.click(await screen.findByRole('button', { name: /^Lifetime ISA/ }));
    set('Value', '8,000');
    pick('Owner', 'Ann');
    button('Continue');
    expect((await screen.findByRole('region', { name: 'Paying in, in each scenario' })).textContent).toContain('Once it’s saved, add payments on Contributions.');
    expect(card('Paying in, in each scenario').queryByRole('button', { name: 'Add on Contributions' })).toBeNull();
  });
});

describe('the step pills', () => {
  it('from step 2, a later step’s pill checks the form and goes to that step', async () => {
    renderCashFlow(`${at}/assets/new`, data());
    await isaDetails();
    button('Continue');
    await screen.findByRole('region', { name: 'Sales in each scenario' });
    fireEvent.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: /Details/ }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: /Check and save/ }));
    await waitFor(() => expect(stepNow()).toContain('Check and save'));
  });
});
