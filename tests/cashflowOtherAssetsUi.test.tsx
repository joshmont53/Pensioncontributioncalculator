// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OtherAssetSave } from '@calc/core/cashflow';
import { OtherAssetForm } from '../src/app/cashflow/components/OtherAssetForm';
import { fakeRepository, makeCase, makeCashAccount, makeClient, makeOtherAsset, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, dialog, openAsset, pick, pressed, renderAssetForm, set } from './cashflow/assetPanel';

// FAT-107: businesses, cars, art and other assets, and Premium Bonds, on the Add asset page and the Assets page.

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
const button = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const toggle = (name: string | RegExp) => fireEvent.click(screen.getByRole('switch', { name }));

describe('adding an other asset', () => {
  it('a car: the board’s form, a sale on step 3, and both saved', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Car/ }));
    expect(screen.getByText('Other · Car')).toBeTruthy();
    expect(pressed('Category')).toBe('Car');
    expect(screen.getByRole('region', { name: 'The asset' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Ownership and inheritance tax' })).toBeTruthy();
    // a car is always exempt: no wasting switch, no business relief
    expect(screen.queryByRole('switch', { name: /wasting asset/ })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Business relief applies' })).toBeNull();
    set('Name', 'Classic car');
    set('Value', '18,000');
    pick('Owner', 'Bob');
    const preview = within(screen.getByRole('complementary', { name: 'Preview' }));
    expect(await preview.findByText('£18,000')).toBeTruthy();
    expect(preview.getByText('Held at value')).toBeTruthy();
    expect(preview.getByText('Not drawn on in a shortfall unless a sale is planned')).toBeTruthy();

    button('Continue');
    expect(await screen.findByText('An optional sale in a scenario. Otherwise it is held at its value. You can skip this and add plans later from the record.')).toBeTruthy();
    expect(card('Sale in each scenario').getByText('New. Capital gains tax applies unless it is a wasting asset or a car.')).toBeTruthy();
    pick('Scenario', 'Retire early');
    fireEvent.click(card('Sale in each scenario').getByRole('button', { name: 'Add sale' }));
    expect(card('Sale in each scenario').getByText(/A car is exempt from capital gains tax\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tax year'), { target: { value: '2030' } });
    set(/^Price/, '15000');
    fireEvent.click(within(card('Sale in each scenario').getByRole('form')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Edit the sale of Classic car' })).toBeTruthy();

    button('Check and save');
    const check = within(screen.getByRole('region', { name: 'Check and save' }));
    expect(check.getByText('Classic car')).toBeTruthy();
    expect(check.getByText('Project its value')).toBeTruthy();
    expect(check.getByText('1 plan in scenarios')).toBeTruthy();
    button('Save asset');
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    const car = fake.db.otherAssets.find((a) => a.name === 'Classic car')!;
    expect(car).toMatchObject({ kind: 'car', value: 18_000, projectValue: false, owners: [{ personId: bob.id, share: 1 }] });
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'asset_sale', assetId: car.id, scenarioId: retire.id, triggerValue: 2030, params: { price: 15_000, saleCostsRate: null } });
    expect(await screen.findByRole('heading', { name: 'Edit: Classic car' })).toBeTruthy();
  });

  it('a business is projected at the setting, with the business relief switch', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Business/ }));
    expect(screen.getByRole('switch', { name: 'Project its value' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Negative for things that lose value. Blank: the business growth setting.')).toBeTruthy();
    toggle('Business relief applies');
    set('Value', '120,000');
    pick('Owner', 'Ann');
    expect(within(screen.getByRole('complementary', { name: 'Preview' })).getByText('Projected')).toBeTruthy();
    button('Continue');
    await screen.findByRole('region', { name: 'Sale in each scenario' });
    button('Check and save');
    button('Save asset');
    await waitFor(() => expect(fake.db.otherAssets).toHaveLength(1));
    expect(fake.db.otherAssets[0]).toMatchObject({ kind: 'business', projectValue: true, growthRate: null, businessRelief: true });
  });

  it('Premium Bonds: a cash account with the Tax-free pill, one owner', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Premium Bonds/ }));
    expect(pressed('Tax')).toBe('Tax-free (Premium Bonds)');
    expect(screen.queryByRole('button', { name: 'Joint' })).toBeNull();
    expect(within(screen.getByRole('complementary', { name: 'Preview' })).getByText('Tax-free (Premium Bonds)')).toBeTruthy();
    set('Balance', '30,000');
    pick('Owner', 'Ann');
    button('Continue');
    await screen.findByText(/Moves to other accounts/);
    button('Check and save');
    expect(within(screen.getByRole('region', { name: 'Check and save' })).getAllByText('Tax-free (Premium Bonds)').length).toBeGreaterThan(0);
    button('Save asset');
    await waitFor(() => expect(fake.db.cashAccounts).toHaveLength(2));
    expect(fake.db.cashAccounts[1]).toMatchObject({ name: 'Premium Bonds', isPremiumBonds: true, isCashIsa: false, balance: 30_000 });
  });
});

describe('on the Assets page', () => {
  it('lists other assets under Other, opens one to edit, and deletes it with its sales', async () => {
    const car = makeOtherAsset(model, bob.id, { name: 'Classic car', value: 18_000 });
    const sale = makeScenarioEvent(base, { eventType: 'asset_sale', assetId: car.id, triggerKind: 'tax_year', triggerValue: 2030, params: { price: null, saleCostsRate: null } });
    const fake = fakeRepository(data({ otherAssets: [car], scenarioEvents: [sale] }));
    renderCashFlow(`${at}/assets`, fake);
    const group = await screen.findByRole('region', { name: 'Other' });
    expect(within(group).getByText('Car · held at value')).toBeTruthy();
    expect(within(group).getByText('Base: Sell in 2030/31 at its value then')).toBeTruthy();
    await openAsset('Open Classic car, Bob');
    expect(dialog().getByText('Assets · Other asset')).toBeTruthy();
    set('Value', '17,000');
    fireEvent.click(dialog().getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.otherAssets[0].value).toBe(17_000));

    await openAsset('Open Classic car, Bob');
    fireEvent.click(dialog().getByRole('button', { name: /^Delete/ }));
    expect(await screen.findByText(/with its sales in every scenario/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete asset' }));
    await waitFor(() => expect(fake.db.otherAssets).toHaveLength(0));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('the form on its own', () => {
  const people = [ann, bob];
  it('a projected car needs a growth rate', async () => {
    const f = renderAssetForm((p) => <OtherAssetForm {...p} caseId={model.id} clientId={household.id} valuationDate="2026-06-01" people={people} label="Add" preset={{ kind: 'car', name: 'Car' }} />);
    set('Value', '10000');
    pick('Owner', 'Ann');
    toggle('Project its value');
    f.save();
    expect(await screen.findByText('Enter the growth rate to project its value')).toBeTruthy();
    expect(f.onSave).not.toHaveBeenCalled();
    set(/^Growth a year/, '-10');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved<OtherAssetSave>()).toMatchObject({ kind: 'car', growthRate: -0.1, projectValue: true, isWasting: false });
  });

  it('art: the wasting switch and the base cost; switching category drops what no longer applies', async () => {
    const f = renderAssetForm((p) => <OtherAssetForm {...p} caseId={model.id} clientId={household.id} valuationDate="2026-06-01" people={people} label="Add" preset={{ kind: 'art', name: 'Paintings' }} />);
    set('Value', '12000');
    set(/^Base cost/, '4000');
    pick('Owner', 'Joint');
    toggle(/A wasting asset/);
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.saved<OtherAssetSave>()).toMatchObject({ kind: 'art', baseCost: 4000, isWasting: true, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
    pick('Category', 'Business');
    expect(screen.queryByRole('switch', { name: /A wasting asset/ })).toBeNull();
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.saved<OtherAssetSave>()).toMatchObject({ kind: 'business', isWasting: false, businessRelief: false });
  });
});
