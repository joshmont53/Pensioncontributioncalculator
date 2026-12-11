// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText, taxBandPicture } from '../src/app/cashflow/drilldown';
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
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles: profiles.map((p) => ({ ...p })), ...over,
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

  it('takes mortgage interest for Section 24, but not for the home (FAT-80)', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await addProperty();
    set('Name or address', 'Flat 9');
    set('Value (£)', '200000');
    set('Owner', ann.id);
    expect(screen.getByText(/On a let home it isn’t taken off the rent: it gives a basic rate tax reduction \(Section 24\)/)).toBeTruthy();
    set('Mortgage interest a year (£, optional)', '6,000');
    set('Use', 'main_residence');
    expect(screen.queryByLabelText('Mortgage interest a year (£, optional)')).toBeNull();
    set('Use', 'buy_to_let');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(fake.db.properties).toHaveLength(1));
    expect(fake.db.properties[0].annualFinanceCosts).toBe(6_000);
    const row = await screen.findByRole('listitem', { name: 'Flat 9 property' });
    expect(row.textContent).toContain('£6,000 mortgage interest a year');
  });

  it('records each client’s finance costs brought forward (FAT-80), on the client in People (FAT-186)', async () => {
    const fake = fakeRepository(data({ properties: [joint()] }));
    renderCashFlow(`${at}/people`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Brought forward from before 2026/27' }));
    expect(screen.getByText('Finance costs none · Capital losses none')).toBeTruthy();
    const f = () => within(screen.getByRole('form', { name: 'Finance costs brought forward' }));
    fireEvent.change(f().getByLabelText('Ann Smith (£)'), { target: { value: '-5' } });
    fireEvent.click(f().getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The finance costs brought forward can’t be negative')).toBeTruthy();
    fireEvent.change(f().getByLabelText('Ann Smith (£)'), { target: { value: '2,500' } });
    fireEvent.click(f().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.section24FinanceCostsBf).toBe(2_500));
    expect(fake.db.profiles.find((p) => p.personId === bob.id)?.section24FinanceCostsBf).toBe(0);
    expect(await screen.findByText('Finance costs £2,500 · Capital losses none')).toBeTruthy();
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
    expect(within(facts).getByRole('link', { name: /^Assets/ }).textContent).toBe('Assets2');
  });
});

describe('rental income', () => {
  const incomeSection = () => screen.findByRole('region', { name: 'Income' });

  it('is added against a property, not a person, monthly and rising with rental growth', async () => {
    const house = joint();
    const fake = fakeRepository(data({ properties: [house] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rental income' })); // a type tile (FAT-186)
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
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0]).toMatchObject({
      personId: null, incomeType: 'rental', amount: 1_000, frequency: 'monthly', escalationType: 'rental',
      rental: { propertyAssetId: house.id, voidMonths: 1, annualExpenses: 2_000 },
    });
    const row = await within(await incomeSection()).findByRole('button', { name: /^Open Mill Lane rent/ });
    expect(row.textContent).toContain('From 14 Mill Lane · 1 void month a year · £2,000 expenses a year');
  });

  it('picks the only property; with more, one must be chosen', async () => {
    const fake = fakeRepository(data({ properties: [joint(), makeProperty(model, bob.id, { name: 'Flat 2' })] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rental income' })); // a type tile (FAT-186)
    set('Amount (£)', '900');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await within(form()).findByText('Choose the property')).toBeTruthy();
    expect(fake.db.incomes).toHaveLength(0);
  });

  it('can be a gross yield on the property’s value (FAT-163)', async () => {
    const house = joint();
    const fake = fakeRepository(data({ properties: [house] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rental income' })); // a type tile (FAT-186)
    set('Rent given as', 'yield');
    expect(screen.queryByLabelText('Amount (£)')).toBeNull();
    expect(screen.queryByLabelText('How often')).toBeNull();
    expect(screen.getByLabelText('How the expenses increase')).toBeTruthy();
    set('Gross yield (% a year)', '5');
    // £250,000 × 5%
    expect(screen.getByText(/^£12,500 a year on 14 Mill Lane’s £250,000 value/)).toBeTruthy();
    set('Gross yield (% a year)', '');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await within(form()).findByText('Enter the yield')).toBeTruthy();
    set('Gross yield (% a year)', '5');
    set('Description (optional)', 'Mill Lane rent');
    set('Expenses a year (£, optional)', '1,500');
    set('How the expenses increase', 'cpi');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0]).toMatchObject({ amount: 0, frequency: 'annual', escalationType: 'cpi', rental: { propertyAssetId: house.id, grossYield: 0.05, annualExpenses: 1_500 } });
    const row = await within(await incomeSection()).findByRole('button', { name: /^Open Mill Lane rent/ });
    expect(row.textContent).toContain('5% gross yield on the property’s value');
    expect(row.textContent).toContain('rises with the property’s value');
    expect(row.textContent).toContain('£1,500 expenses a year, rises with CPI');

    // editing shows the yield back
    fireEvent.click(row);
    expect((screen.getByLabelText('Rent given as') as HTMLSelectElement).value).toBe('yield');
    expect((screen.getByLabelText('Gross yield (% a year)') as HTMLInputElement).value).toBe('5');
  });

  it('offers rent-a-room only for a main residence (FAT-79)', async () => {
    const home = makeProperty(model, ann.id, { name: '3 Oak Road', propertyUse: 'main_residence' });
    const fake = fakeRepository(data({ properties: [joint(), home] }));
    renderCashFlow(`${at}/income`, fake);
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rental income' })); // a type tile (FAT-186)
    set('Property', fake.db.properties[0].id);
    expect(screen.queryByLabelText('Room in my home (a lodger)')).toBeNull();
    set('Property', home.id);
    fireEvent.click(screen.getByLabelText('Room in my home (a lodger)'));
    set('Description (optional)', 'Lodger');
    set('Amount (£)', '650');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0].rental).toMatchObject({ propertyAssetId: home.id, rentARoom: true });
    const row = await within(await incomeSection()).findByRole('button', { name: /^Open Lodger/ });
    expect(row.textContent).toContain('a room in the owners’ home (rent-a-room)');
  });

  it('only rent can rise with rental growth', async () => {
    renderCashFlow(`${at}/income`, data({ properties: [joint()] }));
    fireEvent.click(within(await incomeSection()).getByRole('button', { name: 'Add income' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Employment' }));
    const ways = () => [...(screen.getByLabelText('How it increases') as HTMLSelectElement).options].map((o) => o.value);
    expect(ways()).not.toContain('rental');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rental income' })); // a type tile (FAT-186)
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

  it('lists each owner’s share of the rental profit, taxed as property income with no NI', () => {
    const y = run();
    expect(incomeSourceRows(y, [rent], [ann, bob]).map((r) => [r.personId, r.category, r.description, r.amount, r.treatment.label])).toEqual([
      [ann.id, 'Rental profit', '14 Mill Lane, Mill Lane rent (joint, 70% share)', 6_300, 'Income tax · property, no NI'],
      [bob.id, 'Rental profit', '14 Mill Lane, Mill Lane rent (joint, 30% share)', 2_700, 'Income tax · property, no NI'],
    ]);
    // property income is its own part of the bar (FAT-79), not in the non-savings sum: Ann's £6,300 all within her allowance
    const rows = incomeSourceRows(y, [rent], [ann, bob]);
    expect(nonSavingsText(y, rows, ann.id)).toBeNull();
    const pic = taxBandPicture(y, rows, ann.id)!;
    expect(pic.zones.map((z) => [z.kind, z.part, z.from])).toEqual([['propertyNil', 'allowance', 0]]);
    expect(pic.zones[0].to).toBeCloseTo(6_300, 9);
    expect(pic.propertyTo).toBeCloseTo(6_300, 9);
    expect(pic.propertyRates).toBe(false);
  });

  it('taxes it after other income, in its own section of the tax card (FAT-79)', async () => {
    // Ann: £30,000 salary, £17,430 taxable at 20% = £3,486; then her £6,300 of property income at 20% (the main rates in 2026/27) = £1,260
    const salary = makeIncome(model, ann.id, { amount: 30_000, escalationType: 'none' });
    renderCashFlow(`${at}/years/2026`, data({ properties: [house], incomes: [salary, rent] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(card.getAllByText('Property income tax')).toHaveLength(2); // Ann and Bob
    expect(card.getByText('£6,300 property income, taxed after the other income, at the main rates (the property rates start in 2027/28); no National Insurance')).toBeTruthy();
    expect(card.getByText('Employment £30,000 = £30,000 non-savings income')).toBeTruthy();
    expect(card.getAllByText('Tax on property income')).toHaveLength(2);
    expect(card.getAllByText('£1,260')).toHaveLength(2); // the basic rate row and the section total
    expect(card.getByText('£4,746')).toBeTruthy(); // total income tax for Ann

    const bar = screen.getByRole('group', { name: 'Ann’s income and tax bands' });
    expect(bar.querySelector('[data-edge="property"]')).toBeTruthy();
    fireEvent.mouseMove(bar.querySelector('[data-zone="property"][data-part="basic"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('£6,300 of property income, £30,000 to £36,300');
    expect(screen.getByRole('tooltip').textContent).toContain('At the main rates, after other income');
    expect(screen.getByText('Property income (taxed after other income)')).toBeTruthy();
  });

  it('shows the Section 24 reduction on the tax card (FAT-80)', async () => {
    // Ann: £30,000 salary, £6,300 of property income; 70% of £5,000 interest = £3,500 × 20% = £700 off
    const salary = makeIncome(model, ann.id, { amount: 30_000, escalationType: 'none' });
    renderCashFlow(`${at}/years/2026`, data({ properties: [{ ...house, annualFinanceCosts: 5_000 }], incomes: [salary, rent] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(card.getAllByText('Finance cost relief (Section 24, 20%)')).toHaveLength(2);
    expect(card.getByText('−£700')).toBeTruthy();
    expect(card.getByText('£4,046')).toBeTruthy(); // Ann's total income tax: £3,486 + £1,260 − £700
  });

  it('from 2027/28, at the property rates', () => {
    const salary = makeIncome(model, ann.id, { amount: 30_000, escalationType: 'none' });
    const y = project(
      { caseRecord: model, people: [ann, bob], profiles, incomes: [salary, rent], properties: [house] },
      { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    ).years[1];
    const pic = taxBandPicture(y, incomeSourceRows(y, [salary, rent], [ann, bob]), ann.id)!;
    expect(pic.propertyRates).toBe(true);
    expect(pic.zones.filter((z) => z.kind === 'property').map((z) => [z.name, z.rate, z.from])).toEqual([['Property basic rate', 0.24, 30_000]]);
  });

  it('shows rent covered by the property allowance as tax-free', () => {
    // £50 a month, no voids or expenses: £600, all covered by Ann's £1,000 property allowance
    const small = makeProperty(model, ann.id, { name: 'Garage' });
    const garage = makeIncome(model, null, { incomeType: 'rental', amount: 50, frequency: 'monthly', escalationType: 'none', rental: { propertyAssetId: small.id, voidMonths: 0, annualExpenses: 0 } });
    const y = project(
      { caseRecord: model, people: [ann, bob], profiles, incomes: [garage], properties: [small] },
      { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    ).years[0];
    const pic = taxBandPicture(y, incomeSourceRows(y, [garage], [ann, bob]), ann.id)!;
    expect(pic.property).toBeNull();
    expect(pic.zones.map((z) => [z.kind, z.from, z.to])).toEqual([['taxFree', 0, 600]]);
    expect(pic.taxFreeParts).toEqual([{ label: 'Property allowance', amount: 600 }]);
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
