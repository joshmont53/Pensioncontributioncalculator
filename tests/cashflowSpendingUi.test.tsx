// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makeOutgoing, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, dialog, pick, pressed, saveChanges, set } from './cashflow/assetPanel';
import { outflowCategories, outflowNote } from '../src/app/cashflow/drilldown';

// FAT-100: the Spending page (boards Spending and FactSpending) and the Add spending page (board AddSpending).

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
const amy = makePerson(household.id, { firstName: 'Amy', lastName: 'Smith', isClient: false, dateOfBirth: '2005-03-01', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const retire = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
// Ann retires in 2035/36, Bob in 2037/38: the household from 2037
const jobs = [
  makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 50_000, frequency: 'annual', escalationType: 'none', endTaxYear: 2034, employment: { bonusAmount: 0 } }),
  makeIncome(model, bob.id, { incomeType: 'employment', description: 'BT', amount: 60_000, frequency: 'annual', escalationType: 'none', endTaxYear: 2036, employment: { bonusAmount: 0 } }),
];
const food = makeOutgoing(model, { description: 'Food and groceries', amount: 9_600, survivorShare: 0.7 });
const hols = makeOutgoing(model, {
  description: 'Holidays', amount: 8_000, isEssential: false, steps: [{ fromKind: 'retirement', fromTaxYear: null, fromAge: null, personId: null, amount: 9_000 }],
});
const car = makeOutgoing(model, { description: 'Replace the car', kind: 'repeating', category: 'asset_purchases', amount: 25_000, everyYears: 6 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }, { ...amy }], cases: [{ ...model }], scenarios: [{ ...base }, { ...retire }], profiles,
  incomes: jobs.map((j) => ({ ...j })), outgoings: [food, hols, car].map((o) => ({ ...o, steps: o.steps.map((s) => ({ ...s })) })), ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const button = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const stepNow = () => screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')?.textContent;

describe('the Spending page', () => {
  it('has the board’s header, tiles and groups, in today’s money', async () => {
    renderCashFlow(`${at}/spending`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Spending' })).toBeTruthy();
    expect(screen.getByText('What the household spends, today’s money. Mortgage payments, contributions and premiums come from their own tabs.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add spending' }).getAttribute('href')).toBe(`${at}/spending/new`);
    expect((screen.getByRole('button', { name: 'Import from a fact-find' }) as HTMLButtonElement).disabled).toBe(true);
    // £9,600 + £8,000 + £25,000 / 6
    expect(await screen.findByText('£21,767 a year')).toBeTruthy();
    expect(screen.getByText('£13,767')).toBeTruthy();
    expect(screen.getByText('63%')).toBeTruthy();
    // at retirement holidays rise to £9,000
    expect(screen.getByText('In retirement, from 2037')).toBeTruthy();
    expect(screen.getByText('£22,767 a year')).toBeTruthy();
    expect(screen.getAllByText('Essential').length).toBeGreaterThan(1); // the tile and the group
    expect(screen.getByText('Discretionary')).toBeTruthy();
    const row = screen.getByRole('button', { name: 'Open Holidays' });
    expect(row.textContent).toContain('Living costs · joint · CPI');
    expect(row.textContent).toContain('£8,000 a year');
    expect(row.textContent).toContain('£9,000 at retirement');
    expect(screen.getByRole('button', { name: 'Open Replace the car' }).textContent).toContain('Asset purchases · every 6 years');
    // the sidebar counts the items
    expect(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Spending/ }).textContent).toBe('Spending3');
  });

  it('the Table has the board’s columns', async () => {
    renderCashFlow(`${at}/spending`, data({ viewPreferences: [] }));
    await screen.findByRole('heading', { level: 1, name: 'Spending' });
    pick('View', 'Table');
    const table = await screen.findByRole('table', { name: 'Spending' });
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Item', 'Category', 'Type', 'A year', 'When', 'Changes', 'Rises with']);
    const car = within(table).getByRole('button', { name: 'Open Replace the car' }).closest('tr')!;
    expect([...car.querySelectorAll('td')].map((c) => c.textContent)).toEqual([
      'Replace the car', 'Asset purchases', 'Essential', '£4,167', 'Every 6 years', 'About £4,167 a year on average', 'CPI',
    ]);
    const foodRow = within(table).getByRole('button', { name: 'Open Food and groceries' }).closest('tr')!;
    expect(foodRow.textContent).toContain('Falls 30% after a death');
  });

  it('the Visual shows spending over time and by category', async () => {
    renderCashFlow(`${at}/spending`, data());
    await screen.findByRole('heading', { level: 1, name: 'Spending' });
    pick('View', 'Visual');
    expect(await screen.findByRole('heading', { name: 'Spending over time, today’s money' })).toBeTruthy();
    expect(screen.getByText('2037 retire')).toBeTruthy();
    const cats = within(screen.getByRole('region', { name: 'By category' }));
    expect(cats.getByText('Living costs')).toBeTruthy();
    expect(cats.getByText('£17,600')).toBeTruthy();
    expect(cats.getByText('Asset purchases')).toBeTruthy();
  });

  it('a record opens in the panel and saves every field', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Holidays' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Holidays' })).toBeTruthy();
    expect(dialog().getByText('Regular spending')).toBeTruthy();
    expect(pressed('Type')).toBe('Discretionary');
    expect(pressed('Paid by')).toBe('Joint');
    expect(pressed('How often')).toBe('Each year');
    set('Amount', '8,500');
    pick('Rises with', 'CPI + a margin');
    set('Margin or rate', '1');
    saveChanges();
    await waitFor(() => expect(fake.repo.outgoings.save).toHaveBeenCalled());
    expect(fake.repo.outgoings.save.mock.calls[0][0]).toBe(hols.id);
    expect(fake.repo.outgoings.save.mock.calls[0][1]).toMatchObject({
      kind: 'regular', amount: 8_500, frequency: 'annual', escalationType: 'cpi_plus', escalationRate: 0.01, personId: null,
      steps: [{ fromKind: 'retirement', amount: 9_000 }],
    });
  });

  it('checks the form: a fixed rate needs its rate, and an age its person on a joint item', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Food and groceries' }));
    pick('Rises with', 'A set rate');
    pick('Starts', 'An age');
    saveChanges();
    expect(await dialog().findByText('Enter the margin or rate')).toBeTruthy();
    expect(dialog().getByText('Enter the age')).toBeTruthy();
    expect(dialog().getByText('Choose whose age')).toBeTruthy();
    expect(fake.repo.outgoings.save).not.toHaveBeenCalled();
  });

  it('a difference in a scenario is saved as a spending change', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Replace the car' }));
    const diff = card('Different in a scenario');
    expect(diff.getByText('None in Base yet.')).toBeTruthy();
    fireEvent.click(within(diff.getByRole('group', { name: 'Scenario' })).getByRole('button', { name: 'Retire early' }));
    fireEvent.click(diff.getByRole('button', { name: 'Add a difference' }));
    fireEvent.click(within(diff.getByRole('group', { name: 'In this scenario' })).getByRole('button', { name: 'Stops earlier' }));
    fireEvent.change(diff.getByLabelText('From tax year'), { target: { value: '2040' } });
    fireEvent.click(within(diff.getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      scenarioId: retire.id, eventType: 'spending_change', outgoingId: car.id, triggerKind: 'tax_year', triggerValue: 2040, params: { change: 'earlier_stop', amount: null },
    });
    expect(await card('Different in a scenario').findByText('Replace the car stops from 2040/41')).toBeTruthy();
  });

  it('a scenario’s change counts in its figures', async () => {
    const leftOut = makeScenarioEvent({ id: base.id, caseId: model.id }, { eventType: 'spending_change', outgoingId: car.id, params: { change: 'left_out', amount: null } });
    renderCashFlow(`${at}/spending`, data({ scenarioEvents: [leftOut] }));
    expect(await screen.findByText('£17,600 a year')).toBeTruthy();
  });

  it('deletes an item, with its differences', async () => {
    const event = makeScenarioEvent({ id: retire.id, caseId: model.id }, { eventType: 'spending_change', outgoingId: car.id, params: { change: 'left_out', amount: null } });
    const fake = fakeRepository(data({ scenarioEvents: [event] }));
    renderCashFlow(`${at}/spending`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Replace the car' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect(screen.getByText(/with its differences in each scenario/)).toBeTruthy();
    button('Delete spending');
    await waitFor(() => expect(fake.db.outgoings.map((o) => o.description)).toEqual(['Food and groceries', 'Holidays']));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('the Add spending page', () => {
  it('has the board’s steps, quick starts and links elsewhere', async () => {
    renderCashFlow(`${at}/spending/new`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Add spending' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['1What it is', '2Details', '3Over time and scenarios', '4Check and save']);
    for (const g of ['Every year', 'Every few years', 'Once', 'Gifts']) expect(screen.getByRole('region', { name: g })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Every year' })).getAllByRole('button')).toHaveLength(7);
    expect(within(screen.getByRole('region', { name: 'Gifts' })).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['A giftStarts a seven-year clock for inheritance tax', 'Regular gifts from incomeExempt while there’s a surplus']);
    expect(screen.getByRole('link', { name: /^Mortgage or loan payments ↗/ }).getAttribute('href')).toBe(`${at}/liabilities`);
    expect(screen.getByRole('link', { name: /^Long-term care ↗/ }).getAttribute('href')).toBe(`${at}/stress-tests`);
    expect(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Spending/ }).getAttribute('aria-current')).toBe('page');
  });

  it('a quick start fills in step 2, the preview follows, and it saves with a difference after it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^Holidays/ }));
    expect(stepNow()).toContain('Details');
    expect(screen.getByText('Regular · Holidays')).toBeTruthy();
    expect((screen.getByLabelText('Description') as HTMLInputElement).value).toBe('Holidays');
    expect(pressed('Type')).toBe('Discretionary');
    const preview = within(screen.getByRole('complementary', { name: 'Preview' }));
    expect(preview.getByText('£8,000 a year')).toBeTruthy();
    expect(preview.getByText('£21,767 → £29,767')).toBeTruthy();
    set('Amount', '6,000');
    expect(await preview.findByText('£6,000 a year')).toBeTruthy();

    button('Continue');
    expect(await screen.findByText('How it changes over time, and anything different in a scenario.')).toBeTruthy();
    expect(stepNow()).toContain('Over time and scenarios');
    button('+ Add a change');
    fireEvent.change(screen.getByLabelText('Change 1 new amount'), { target: { value: '9000' } });
    const diff = card('Different in a scenario');
    fireEvent.click(within(diff.getByRole('group', { name: 'Scenario' })).getByRole('button', { name: 'Retire early' }));
    fireEvent.click(diff.getByRole('button', { name: 'Add a difference' }));
    fireEvent.change(diff.getByLabelText('Amount'), { target: { value: '10000' } });
    fireEvent.change(diff.getByLabelText('From tax year'), { target: { value: '2035' } });
    fireEvent.click(within(diff.getByRole('form')).getByRole('button', { name: 'Save' }));
    expect(await card('Different in a scenario').findByText('Holidays £10,000 a year from 2035/36')).toBeTruthy();
    expect(fake.db.outgoings).toHaveLength(3); // nothing is saved before step 4

    button('Check and save');
    const check = within(await screen.findByRole('region', { name: 'Check and save' }));
    expect(check.getByText('Retirement: £9,000')).toBeTruthy();
    expect(check.getByText('1 difference in scenarios')).toBeTruthy();
    button('Save spending');
    await waitFor(() => expect(fake.db.outgoings).toHaveLength(4));
    const saved = fake.db.outgoings[3];
    expect(saved).toMatchObject({ description: 'Holidays', amount: 6_000, isEssential: false, steps: [{ fromKind: 'retirement', amount: 9_000 }] });
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ outgoingId: saved.id, scenarioId: retire.id, triggerValue: 2035, params: { change: 'amount', amount: 10_000 } });
    expect(await screen.findByRole('heading', { name: 'Edit: Holidays' })).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe(`?item=${saved.id}`);
  });

  it('a gift needs who gets it, and saves its treatment', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending/new`, fake);
    fireEvent.click(await screen.findByRole('button', { name: /^A gift/ }));
    expect(pressed('How often')).toBe('Once');
    expect((screen.getByLabelText('Tax year') as HTMLSelectElement).value).toBe('2026');
    expect(pressed('Treatment')).toBe('Gift: starts a seven-year clock');
    button('Continue');
    expect(await screen.findByText('Choose who gets it')).toBeTruthy();
    expect(stepNow()).toContain('Details');
    set('To', amy.id);
    button('Continue');
    expect(await screen.findByText('How it changes over time, and anything different in a scenario.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Changes over time' })).toBeNull();
    button('Check and save');
    fireEvent.click(await screen.findByRole('button', { name: 'Save spending' }));
    await waitFor(() => expect(fake.db.outgoings).toHaveLength(4));
    expect(fake.db.outgoings[3]).toMatchObject({
      kind: 'gift', frequency: 'once', startKind: 'tax_year', startTaxYear: 2026, escalationType: 'none', gift: { recipientPersonId: amy.id, recipientName: null, treatment: 'pet' },
    });
  });
});

describe('the drill-down’s outflows', () => {
  it('list spending by category, then Gift Aid and fees', () => {
    const h = {
      outgoings: 13_000, adviserFeesFromCash: 1_000, spending: 11_000,
      spendingItems: [
        { outgoingId: 'a', description: 'Food', category: 'living_costs' as const, isEssential: true, kind: 'regular' as const, amount: 9_000 },
        { outgoingId: 'b', description: 'Fees', category: 'professional_fees' as const, isEssential: true, kind: 'regular' as const, amount: 2_000 },
      ],
    };
    expect(outflowCategories(h)).toEqual([
      { label: 'Living costs', amount: 9_000 }, { label: 'Professional fees', amount: 2_000 }, { label: 'Gift Aid donations', amount: 1_000 }, { label: 'Adviser fees', amount: 1_000 },
    ]);
    expect(outflowNote(h)).toBe('Spending, Gift Aid donations and adviser fees');
  });
});
