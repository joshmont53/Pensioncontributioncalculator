// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText, taxBandPicture } from '../src/app/cashflow/drilldown';
import { rentalText } from '../src/app/cashflow/incomes';
import { propertySummary } from '../src/app/cashflow/properties';
import { fakeRepository, makeCase, makeClient, makeIncome, makeLiability, makePerson, makeProfile, makeProperty, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, dialog, moreDetail, openAsset, pick, pressed, renderAssetForm, saveChanges, set } from './cashflow/assetPanel';
import { PropertyForm } from '../src/app/cashflow/components/PropertyForm';
import { findTaxWorking } from './cashflow/drillDown';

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
const form = () => screen.getByRole('form');
const asset = { caseId: model.id, clientId: household.id, valuationDate: '2026-06-01', people: [ann, bob], label: 'Add property' };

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
    const f = renderAssetForm((p) => <PropertyForm {...asset} {...p} />);
    set('Name', '14 Mill Lane');
    expect(pressed('Use')).toBe('Buy-to-let');
    set('Value', '£325,000');
    expect((screen.getByLabelText('Valued at') as HTMLInputElement).value).toBe('2026-06-01');
    pick('Owner', 'Joint');
    expect(pressed('Held as')).toBe('Tenants in common');
    set('Ann’s share', '70');
    moreDetail();
    set(/^Purchase price/, '210,000');
    set(/^Purchase date/, '2016-04-01');
    set(/^Purchase costs/, '9,500');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({
      name: '14 Mill Lane', propertyUse: 'buy_to_let', value: 325_000, growthRate: null, jointTenancy: false,
      purchasePrice: 210_000, purchaseDate: '2016-04-01', purchaseCosts: 9_500,
      owners: [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: expect.closeTo(0.3, 9) }],
    });
  });

  it('has no mortgage interest of its own: it comes from the mortgage on Liabilities (FAT-102)', async () => {
    const f = renderAssetForm((p) => <PropertyForm {...asset} {...p} />);
    set('Name', 'Flat 9');
    set('Value', '200000');
    pick('Owner', 'Ann');
    moreDetail();
    expect(screen.queryByLabelText(/Mortgage interest/)).toBeNull();
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).not.toHaveProperty('annualFinanceCosts');
  });

  it('a preset fills the fields (the Add asset page’s product)', () => {
    renderAssetForm((p) => <PropertyForm {...asset} {...p} preset={{ propertyUse: 'holiday_let', name: 'Holiday let' }} />);
    expect(pressed('Use')).toBe('Holiday let');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Holiday let');
  });

  it('records each client’s finance costs brought forward (FAT-80), on the client in People (FAT-186)', async () => {
    const fake = fakeRepository(data({ properties: [joint()] }));
    renderCashFlow(`${at}/people`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ann Smith' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Brought forward from before 2026/27' })).getByRole('button', { name: 'More detail ▾' }));
    const s24 = (value: string) => fireEvent.change(screen.getByLabelText('Finance costs (Section 24) (optional)'), { target: { value } });
    const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));
    s24('-5');
    save();
    expect(await screen.findByText('The finance costs brought forward can’t be negative')).toBeTruthy();
    s24('2,500');
    save();
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.section24FinanceCostsBf).toBe(2_500));
    expect(fake.db.profiles.find((p) => p.personId === bob.id)?.section24FinanceCostsBf).toBe(0);
  });

  it('joint tenants own equal shares: no share to enter', async () => {
    const f = renderAssetForm((p) => <PropertyForm {...asset} {...p} />);
    set('Name', 'The Cottage');
    pick('Use', 'Main home');
    set('Value', '600000');
    set(/^Growth a year/, '2.5');
    pick('Owner', 'Joint');
    pick('Held as', 'Joint tenants');
    expect(screen.queryByLabelText('Ann’s share')).toBeNull();
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({
      propertyUse: 'main_residence', growthRate: 0.025, jointTenancy: true,
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    });
  });

  it('says what’s wrong and saves nothing', async () => {
    const f = renderAssetForm((p) => <PropertyForm {...asset} {...p} />);
    f.save();
    await waitFor(() => expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('Choose who owns it')).toBeTruthy();
    set('Name', 'Flat 2');
    set('Value', '200000');
    pick('Owner', 'Ann');
    set(/^Growth a year/, '25');
    set(/^Purchase date/, '2027-01-01');
    f.save();
    expect(await screen.findByText('Growth must be 20% or less')).toBeTruthy();
    // the purchase section opens to show its error
    expect(screen.getByText('The purchase date can’t be after the valuation date (a future purchase is a plan, not a fact)')).toBeTruthy();
    expect(screen.getByLabelText(/^Purchase date/).closest('[hidden]')).toBeNull();
    pick('Owner', 'Joint');
    set('Ann’s share', '100');
    f.save();
    expect(await screen.findByText('Enter a share between 0% and 100%')).toBeTruthy();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it('edits, and deletes once the rent is gone', async () => {
    const house = joint();
    const rent = rentFor(house.id);
    const fake = fakeRepository(data({ properties: [house], incomes: [rent] }));
    renderCashFlow(`${at}/assets`, fake);
    const row = await screen.findByRole('button', { name: 'Open 14 Mill Lane, Joint' });
    expect(row.textContent).toContain('Buy-to-let');

    await openAsset('Open 14 Mill Lane, Joint');
    expect(card('Linked records').getByText('Rent from it: Mill Lane rent, on Income')).toBeTruthy();
    expect(pressed('Owner')).toBe('Joint');
    expect((screen.getByLabelText('Ann’s share') as HTMLInputElement).value).toBe('70');
    set('Value', '275000');
    saveChanges();
    await waitFor(() => expect(fake.db.properties[0].value).toBe(275_000));
    expect(fake.db.properties[0].id).toBe(house.id);

    // the rent points at it, so it can't go: nothing is deleted quietly
    await openAsset('Open 14 Mill Lane, Joint');
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText('It has rental income under Income, which must be deleted first.')).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Delete property' }));
    expect(await screen.findByText('This property has rental income. Delete the rent (under Income) first.')).toBeTruthy();
    expect(fake.db.properties).toHaveLength(1);
    expect(fake.db.incomes).toHaveLength(1);

    fake.db.incomes.length = 0;
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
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
    const card = await findTaxWorking();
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
    // Ann: £30,000 salary, £6,300 of property income; 70% of £5,000 interest = £3,500 × 20% = £700 off. The interest is
    // on an interest-only mortgage on it, £100,000 at 5% (FAT-102)
    const salary = makeIncome(model, ann.id, { amount: 30_000, escalationType: 'none' });
    const mortgage = makeLiability(model, ann.id, {
      category: 'mortgage', name: 'Mill Lane mortgage', balance: 100_000, balanceAsAt: '2026-06-01', interestRate: 0.05, securedOnAssetId: house.id,
      repaymentType: 'interest_only', termEnd: '2045-03-01', monthlyPayment: null, owners: house.owners,
    });
    renderCashFlow(`${at}/years/2026`, data({ properties: [house], incomes: [salary, rent], liabilities: [mortgage] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = await findTaxWorking();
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
