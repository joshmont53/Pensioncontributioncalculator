// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText } from '../src/app/cashflow/drilldown';
import { rentalText } from '../src/app/cashflow/incomes';
import { propertySummary } from '../src/app/cashflow/properties';
import { fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeProfile, makeProperty, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-78: property in the Assets section, rental income linked to it, and both in the year drill-down.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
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
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = () => screen.getByRole('form');
const addProperty = async () => fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add property' }));

const joint = (over = {}) => makeProperty(model, ann.id, {
  name: '14 Mill Lane', owners: [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: 0.3 }], ...over,
});
// £1,000 a month, 1 void month, £2,000 expenses: £12,000 − £1,000 − £2,000 = £9,000 profit; Ann 70% £6,300, Bob 30% £2,700
const rentFor = (propertyAssetId: string) => makeIncome(model, null, {
  incomeType: 'rental', description: 'Mill Lane rent', amount: 1_000, frequency: 'monthly', escalationType: 'rental',
  rental: { propertyAssetId, voidMonths: 1, annualExpenses: 2_000 },
});

describe('helpers', () => {
  it('summarise a property and a rental', () => {
    expect(propertySummary(makeProperty(model, ann.id), [ann, bob]))
      .toBe('Buy-to-let · £250,000 (1 June 2026) · growth at the property growth setting · Ann Smith');
    expect(propertySummary(joint({ propertyUse: 'main_residence', growthRate: 0.025, purchasePrice: 180_000, purchaseDate: '2015-03-20' }), [ann, bob]))
      .toBe('Main residence · £250,000 (1 June 2026) · growth 2.5% a year · bought for £180,000 (20 March 2015) · Joint: Ann Smith 70%, Bob Smith 30%');
    expect(propertySummary(joint({ jointTenancy: true, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] }), [ann, bob]))
      .toContain('Joint: Ann Smith 50%, Bob Smith 50% (joint tenants)');
    expect(rentalText({ voidMonths: 1, annualExpenses: 2_000 }, '14 Mill Lane')).toBe('From 14 Mill Lane · 1 void month a year · £2,000 expenses a year');
    expect(rentalText({ voidMonths: null, annualExpenses: 0 }, '14 Mill Lane')).toBe('From 14 Mill Lane · void months from the setting · no expenses');
  });
});

describe('property in the Assets section', () => {
  it('adds a property owned 70/30 as tenants in common', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await addProperty();
    set('Name or address', '14 Mill Lane');
    expect((screen.getByLabelText('Use') as HTMLSelectElement).value).toBe('buy_to_let');
    set('Value (£)', '£325,000');
    expect((screen.getByLabelText('As at') as HTMLInputElement).value).toBe('2026-06-01');
    set('Owner', 'joint');
    expect((screen.getByLabelText('Held as') as HTMLSelectElement).value).toBe('in_common');
    set('Ann Smith’s share (%)', '70');
    set('Purchase price (£, optional)', '210,000');
    set('Purchase date (optional)', '2016-04-01');
    set('Purchase costs (£, optional)', '9,500');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(fake.db.properties).toHaveLength(1));
    expect(fake.db.properties[0]).toMatchObject({
      name: '14 Mill Lane', propertyUse: 'buy_to_let', value: 325_000, growthRate: null, jointTenancy: false,
      purchasePrice: 210_000, purchaseDate: '2016-04-01', purchaseCosts: 9_500,
      owners: [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: expect.closeTo(0.3, 9) }],
    });
    const row = await screen.findByRole('listitem', { name: '14 Mill Lane property' });
    expect(row.textContent).toContain('Joint');
    expect(row.textContent).toContain('bought for £210,000 (1 April 2016)');
  });

  it('joint tenants own equal shares: no share to enter', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await addProperty();
    set('Name or address', 'The Cottage');
    set('Use', 'main_residence');
    set('Value (£)', '600000');
    set('Growth (% a year, optional)', '2.5');
    set('Owner', 'joint');
    set('Held as', 'joint');
    expect(screen.queryByLabelText('Ann Smith’s share (%)')).toBeNull();
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(fake.db.properties).toHaveLength(1));
    expect(fake.db.properties[0]).toMatchObject({
      propertyUse: 'main_residence', growthRate: 0.025, jointTenancy: true,
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    });
    expect((await screen.findByRole('listitem', { name: 'The Cottage property' })).textContent).toContain('(joint tenants)');
  });

  it('says what’s wrong and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await addProperty();
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(screen.getByLabelText('Name or address').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Owner').getAttribute('aria-invalid')).toBe('true');
    set('Name or address', 'Flat 2');
    set('Value (£)', '200000');
    set('Owner', ann.id);
    set('Growth (% a year, optional)', '25');
    set('Purchase date (optional)', '2027-01-01');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    expect(await within(form()).findByText('Growth must be 20% or less')).toBeTruthy();
    expect(within(form()).getByText('The purchase date can’t be after the valuation date (a future purchase is a plan, not a fact)')).toBeTruthy();
    set('Owner', 'joint');
    set('Ann Smith’s share (%)', '100');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    expect(await within(form()).findByText('Enter a share between 0% and 100%')).toBeTruthy();
    expect(fake.db.properties).toHaveLength(0);
  });

  it('edits, and deletes once the rent is gone', async () => {
    const house = joint();
    const rent = rentFor(house.id);
    const fake = fakeRepository(data({ properties: [house], incomes: [rent] }));
    renderCashFlow(`${at}/assets`, fake);
    const row = await screen.findByRole('listitem', { name: '14 Mill Lane property' });
    expect(row.textContent).toContain('Let');
    expect(row.textContent).toContain('Rental income under Income: Mill Lane rent');

    fireEvent.click(within(row).getByRole('button', { name: 'Edit 14 Mill Lane property' }));
    expect((screen.getByLabelText('Owner') as HTMLSelectElement).value).toBe('joint');
    expect((screen.getByLabelText('Ann Smith’s share (%)') as HTMLInputElement).value).toBe('70');
    set('Value (£)', '275000');
    fireEvent.click(within(form()).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.properties[0].value).toBe(275_000));
    expect(fake.db.properties[0].id).toBe(house.id);

    // the rent points at it, so it can't go: nothing is deleted quietly
    fireEvent.click(await screen.findByRole('button', { name: 'Edit 14 Mill Lane property' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 14 Mill Lane property' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('It has rental income under Income, which must be deleted first.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete property' }));
    expect(await screen.findByText('This property has rental income. Delete the rent (under Income) first.')).toBeTruthy();
    expect(fake.db.properties).toHaveLength(1);
    expect(fake.db.incomes).toHaveLength(1);

    fake.db.incomes.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Delete 14 Mill Lane property' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete property' }));
    await waitFor(() => expect(fake.db.properties).toHaveLength(0));
  });

  it('counts properties in the sidebar', async () => {
    renderCashFlow(at, data({ properties: [makeProperty(model, ann.id), makeProperty(model, bob.id)] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('button', { name: /^Assets/ }).textContent).toBe('Assets2');
  });
});

describe('rental income', () => {
  const incomeSection = () => screen.findByRole('region', { name: 'Income' });

  it('is added against a property, not a person, monthly and rising with rental growth', async () => {
    const house = joint();
    const fake = fakeRepository(data({ properties: [house] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    set('Type of income', 'rental');
    expect(screen.queryByLabelText('Received by')).toBeNull();
    expect((screen.getByLabelText('How often') as HTMLSelectElement).value).toBe('monthly');
    expect((screen.getByLabelText('How it increases') as HTMLSelectElement).value).toBe('rental');
    const often = [...(screen.getByLabelText('How often') as HTMLSelectElement).options].map((o) => o.value);
    expect(often).not.toContain('one_off');
    set('Property', house.id);
    set('Description (optional)', 'Mill Lane rent');
    set('Amount (£)', '1,000');
    set('Void months a year (optional)', '1');
    set('Expenses a year (£, optional)', '2,000');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add income' }));
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0]).toMatchObject({
      personId: null, incomeType: 'rental', amount: 1_000, frequency: 'monthly', escalationType: 'rental',
      rental: { propertyAssetId: house.id, voidMonths: 1, annualExpenses: 2_000 },
    });
    const row = await within(await incomeSection()).findByRole('listitem', { name: /Mill Lane rent/ });
    expect(row.textContent).toContain('From 14 Mill Lane · 1 void month a year · £2,000 expenses a year');
  });

  it('picks the only property; with more, one must be chosen', async () => {
    const fake = fakeRepository(data({ properties: [joint(), makeProperty(model, bob.id, { name: 'Flat 2' })] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    set('Type of income', 'rental');
    set('Amount (£)', '900');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add income' }));
    expect(await within(form()).findByText('Choose the property')).toBeTruthy();
    expect(fake.db.incomes).toHaveLength(0);
  });

  it('only rent can rise with rental growth', async () => {
    renderCashFlow(`${at}/income`, data({ properties: [joint()] }));
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    const ways = () => [...(screen.getByLabelText('How it increases') as HTMLSelectElement).options].map((o) => o.value);
    expect(ways()).not.toContain('rental');
    set('Type of income', 'rental');
    expect(ways()).toContain('rental');
  });
});

describe('in the year drill-down', () => {
  const house = joint();
  const rent = rentFor(house.id);
  const run = () => project(
    { caseRecord: model, people: [ann, bob], profiles, incomes: [rent], properties: [house] },
    { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
  ).years[0];

  it('lists each owner’s share of the rental profit, taxed as non-savings income with no NI', () => {
    const y = run();
    expect(incomeSourceRows(y, [rent], [ann, bob]).map((r) => [r.personId, r.category, r.description, r.amount, r.treatment.label])).toEqual([
      [ann.id, 'Rental profit', '14 Mill Lane, Mill Lane rent (joint, 70% share)', 6_300, 'Income tax · property, no NI'],
      [bob.id, 'Rental profit', '14 Mill Lane, Mill Lane rent (joint, 30% share)', 2_700, 'Income tax · property, no NI'],
    ]);
    expect(nonSavingsText(y, incomeSourceRows(y, [rent], [ann, bob]), ann.id)).toContain('Rental profit');
  });

  it('shows the profit in Income detail and the property on the Assets tab', async () => {
    renderCashFlow(`${at}/years/2026`, data({ properties: [house], incomes: [rent] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getAllByText('Rental profit')).toHaveLength(2);
    expect(table.getByText('14 Mill Lane, Mill Lane rent (joint, 70% share)')).toBeTruthy();
    expect(table.getAllByText('Income tax · property, no NI')).toHaveLength(2);

    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    // £250,000 growing 3% (the property growth setting) = £7,500
    const card = within(await screen.findByRole('region', { name: '14 Mill Lane (buy-to-let)' }));
    expect(card.getByText('£250,000')).toBeTruthy();
    expect(card.getByText('+£7,500')).toBeTruthy();
    expect(card.getByText('£257,500')).toBeTruthy();
    expect(card.getByText('3% (setting)')).toBeTruthy();
    expect(card.getByText('Joint: Ann 70%, Bob 30%')).toBeTruthy();
  });
});
