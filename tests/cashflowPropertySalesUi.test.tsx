// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { capitalSourceNote, capitalSourceRows } from '../src/app/cashflow/drilldown';
import { propertySaleSummary, propertySummary } from '../src/app/cashflow/properties';
import { fakeRepository, makeCase, makeClient, makePerson, makeProfile, makeProperty, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-90: a property's purchase details and the periods lived in, its sale in the open scenario, and the sale in the
// year drill-down with private residence relief.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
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

// Lived in for five years, then let: partly relieved.
const flat = (over = {}) => makeProperty(model, ann.id, {
  name: '14 Mill Lane', purchasePrice: 150_000, purchaseDate: '2016-04-06', purchaseCosts: 5_000, capitalImprovements: 15_000,
  residencePeriods: [{ fromDate: '2016-04-06', toDate: '2021-04-06' }],
  owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }], ...over,
});
const saleOf = (propertyId: string, year: number, params: Record<string, unknown> = {}) =>
  makeScenarioEvent(base, { eventType: 'property_sale', propertyId, triggerKind: 'tax_year', triggerValue: year, params: { price: null, saleCostsRate: null, ...params } });

describe('helpers', () => {
  it('summarise the purchase details and a sale', () => {
    const s = propertySummary(flat(), [ann, bob]);
    expect(s).toContain('£15,000 of improvements');
    expect(s).toContain('lived in 6 April 2016 to 6 April 2021');
    expect(propertySaleSummary(saleOf('p', 2030))).toBe('Sell in 2030/31 at its projected value, with sale costs at the setting');
    expect(propertySaleSummary(saleOf('p', 2030, { price: 300_000, saleCostsRate: 0.015 }))).toBe('Sell in 2030/31 for £300,000, with 1.5% sale costs');
  });
});

describe('the property form', () => {
  it('records improvements and the periods lived in', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add property' }));
    set('Name or address', '14 Mill Lane');
    set('Value (£)', '250,000');
    set('Owner', ann.id);
    set('Purchase price (£, optional)', '150,000');
    set('Purchase date (optional)', '2016-04-06');
    set('Capital improvements (£, optional)', '15,000');
    fireEvent.click(screen.getByRole('button', { name: 'Add a period' }));
    set('Period 1: from', '2016-04-06');
    set('Period 1: to', '2021-04-06');
    fireEvent.click(screen.getByRole('button', { name: 'Add a period' }));
    set('Period 2: from', '2019-01-01');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    expect(await screen.findByText('Periods must be in date order and not overlap')).toBeTruthy();
    expect(fake.db.properties).toHaveLength(0);

    set('Period 2: from', '2024-04-06');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(fake.db.properties).toHaveLength(1));
    expect(fake.db.properties[0]).toMatchObject({
      capitalImprovements: 15_000,
      residencePeriods: [{ fromDate: '2016-04-06', toDate: '2021-04-06' }, { fromDate: '2024-04-06', toDate: null }],
    });
  });
});

describe('a sale in the open scenario', () => {
  it('needs the purchase price first', async () => {
    renderCashFlow(`${at}/assets`, data({ properties: [flat({ purchasePrice: null, purchaseDate: null, residencePeriods: [] })] }));
    const group = within(await screen.findByRole('group', { name: `Sale of 14 Mill Lane in ${base.name}` }));
    expect((group.getByRole('button', { name: 'Add sale' }) as HTMLButtonElement).disabled).toBe(true);
    expect(group.getByText(/first enter the purchase price/)).toBeTruthy();
  });

  it('adds, edits and deletes a sale', async () => {
    const house = flat();
    const fake = fakeRepository(data({ properties: [house] }));
    renderCashFlow(`${at}/assets`, fake);
    const group = () => within(screen.getByRole('group', { name: `Sale of 14 Mill Lane in ${base.name}` }));
    await screen.findByRole('group', { name: `Sale of 14 Mill Lane in ${base.name}` });
    fireEvent.click(group().getByRole('button', { name: 'Add sale' }));
    const year = screen.getByLabelText('Tax year') as HTMLSelectElement;
    expect([...year.options].find((o) => o.value === '2030')?.textContent).toBe('2030/31 · Ann 54, Bob 57');
    set('Tax year', '2030');
    set('Sale costs (% of the price, optional)', '1.5');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'property_sale', propertyId: house.id, triggerValue: 2030, params: { price: null, saleCostsRate: 0.015 } });
    expect(await screen.findByText('Sell in 2030/31 at its projected value, with 1.5% sale costs')).toBeTruthy();

    fireEvent.click(group().getByRole('button', { name: 'Edit the sale of 14 Mill Lane' }));
    set('Price (£, optional)', '300,000');
    fireEvent.click(within(form()).getByRole('button', { name: 'Save sale' }));
    expect(await screen.findByText('Sell in 2030/31 for £300,000, with 1.5% sale costs')).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(1);

    fireEvent.click(group().getByRole('button', { name: 'Delete the sale of 14 Mill Lane' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('warns that deleting the property deletes its sales', async () => {
    const house = flat();
    renderCashFlow(`${at}/assets`, data({ properties: [house], scenarioEvents: [saleOf(house.id, 2030)] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit 14 Mill Lane property' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 14 Mill Lane property' }));
    expect(within(await screen.findByRole('alertdialog')).getByText(/every scenario in it, with its sales\./)).toBeTruthy();
  });
});

describe('the year drill-down', () => {
  const house = flat();
  const sale = saleOf(house.id, 2031);

  it('lists each owner’s share as a property sale, with the relief', () => {
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], properties: [house] }, { id: base.id, caseId: model.id, isBase: true, events: [sale] }, { overrides: [] });
    const y = p.years.find((x) => x.year === 2031)!;
    const rows = capitalSourceRows(y);
    expect(rows.map((r) => [r.personId, r.kind, r.description])).toEqual([
      [ann.id, 'property', '14 Mill Lane (joint, 50% share)'],
      [bob.id, 'property', '14 Mill Lane (joint, 50% share)'],
    ]);
    const r = rows[0];
    expect(r.cost).toBe(85_000);
    expect(r.relief).toBeGreaterThan(0);
    expect(r.gain).toBeCloseTo(r.gainBeforeRelief! - r.relief!, 6);
    const money = (v: number) => `£${Math.round(v)}`;
    expect(capitalSourceNote(r, money)).toMatch(/^Gain £\d+ less private residence relief £\d+ \(\d+(\.\d+)?%\) = £\d+ \(cost £85000\); £3000 of the annual exempt amount; CGT £\d+$/);
    expect(capitalSourceNote({ ...r, cost: null }, money)).toBe('No purchase price, so the gain isn’t known');
  });

  it('shows the sale in Income detail and on the property’s card', async () => {
    renderCashFlow(`${at}/years/2031`, data({ properties: [house], scenarioEvents: [sale] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Asset sales · capital, not income')).toBeTruthy();
    expect(table.getAllByText('Property sale')).toHaveLength(2);
    expect(table.getAllByText(/less private residence relief/)).toHaveLength(2);

    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: '14 Mill Lane (buy-to-let)' }));
    expect(card.getByText('Sold')).toBeTruthy();
    expect(card.getByText('at its projected value')).toBeTruthy();
    expect(card.getByText('£170,000')).toBeTruthy(); // base cost: 150,000 + 5,000 + 15,000
    expect(card.getByText('Private residence relief')).toBeTruthy();
    expect(card.getByText(/days lived in \+ \d+ days of the final period, of \d+ owned/)).toBeTruthy();
    expect(card.getByText('Chargeable gain')).toBeTruthy();
  });
});
