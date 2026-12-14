// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { chartRows, yearSummary } from '../src/app/cashflow/projection';
import { fakeRepository, makeCase, makeClient, makePerson, makeProfile, makeProperty, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { taxWorking } from './cashflow/drillDown';

// FAT-91: capital gains tax in the chart, the year panel, the drill-down (income sources, tax card, surplus) and the
// capital losses brought forward, on each client in People (FAT-186).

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles: profiles.map((p) => ({ ...p })), ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;

// Ann's buy-to-let, no growth: £300,000 less 2% = £294,000; base cost £220,000; gain £74,000. No other income, so
// £71,000 taxable: £37,700 at 18% = £6,786; £33,300 at 24% = £7,992; CGT £14,778
const flat = makeProperty(model, ann.id, { name: '14 Mill Lane', value: 300_000, growthRate: 0, purchasePrice: 200_000, purchaseDate: '2010-04-06', purchaseCosts: 5_000, capitalImprovements: 15_000 });
const sale = makeScenarioEvent(base, { eventType: 'property_sale', propertyId: flat.id, triggerKind: 'tax_year', triggerValue: 2027, params: { price: null, saleCostsRate: null } });

describe('the chart and the year panel', () => {
  it('stacks the proceeds less the CGT, and the CGT with tax and NI', () => {
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], properties: [flat] }, { id: base.id, caseId: model.id, isBase: true, events: [sale] }, { overrides: [] });
    const row = chartRows(p, [ann, bob], 'nominal')[1];
    expect(row.sales).toBe(294_000);
    expect(row.cgt).toBeCloseTo(14_778, 6);
    expect(row.salesAfterCgt).toBeCloseTo(294_000 - 14_778, 6);
    expect(row.taxWithCgt).toBeCloseTo(14_778, 6);
    expect(yearSummary(p.years[1], [ann, bob], 'nominal').cgt).toBeCloseTo(14_778, 6);
  });

  it('names CGT in the key and gives it a column in the table', async () => {
    renderCashFlow(at, data({ properties: [flat], scenarioEvents: [sale] }));
    const key = within(await screen.findByRole('list', { name: 'Key' }));
    expect(key.getByText('Tax, NI and CGT')).toBeTruthy();
    expect(key.getByText('Asset sales after CGT (capital)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Cash flow figures' }));
    expect(table.getByRole('columnheader', { name: 'Capital gains tax' })).toBeTruthy();
    const cgtColumn = table.getAllByRole('columnheader').findIndex((h) => h.textContent === 'Capital gains tax');
    expect(table.getAllByRole('row').some((r) => r.children[cgtColumn]?.textContent === '£14,778')).toBe(true);
  });
});

describe('the year drill-down', () => {
  it('shows the CGT on the sale row, the person’s total, and the tax card section', async () => {
    renderCashFlow(`${at}/years/2027`, data({ properties: [flat], scenarioEvents: [sale] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Gain £74,000 (cost £220,000); £3,000 of the annual exempt amount; CGT £14,778')).toBeTruthy();
    expect(table.getByText('Ann’s capital gains tax')).toBeTruthy();
    expect(table.getByText('£3,000 of the £3,000 annual exempt amount used, £0 left')).toBeTruthy();

    const card = taxWorking();
    expect(card.getByText('Taxable gains')).toBeTruthy();
    expect(card.getByText('£71,000')).toBeTruthy();
    expect(card.getByText('Basic rate (18%)')).toBeTruthy();
    expect(card.getByText('£6,786')).toBeTruthy();
    expect(card.getByText('Higher rate (24%)')).toBeTruthy();
    expect(card.getByText('£7,992')).toBeTruthy();
    expect(card.getByText('Combined capital gains tax')).toBeTruthy();
  });

  it('counts the CGT as paid from the cash reserve in the surplus', async () => {
    renderCashFlow(`${at}/years/2027`, data({ properties: [flat], scenarioEvents: [sale] }));
    const summary = within(await screen.findByRole('tabpanel', { name: 'Summary' }));
    expect(summary.getAllByText('Capital gains tax').length).toBeGreaterThan(0);
    expect(summary.getAllByText('-£14,778').length).toBeGreaterThan(0);
  });
});

describe('capital losses brought forward', () => {
  /** Open a client's panel and unfold "Brought forward" (FAT-186: a section of their form, saved with it). */
  const openOn = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Open ${name}` }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Brought forward from before 2026/27' })).getByRole('button', { name: 'More detail ▾' }));
  };
  const losses = (value: string) => fireEvent.change(screen.getByLabelText('Capital losses (optional)'), { target: { value } });
  const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));

  it('are entered per client in People', async () => {
    const fake = fakeRepository(data({ properties: [flat] }));
    renderCashFlow(`${at}/people`, fake);
    await openOn('Ann Smith');
    expect((screen.getByLabelText('Capital losses (optional)') as HTMLInputElement).value).toBe('');
    losses('12,000');
    save();
    await waitFor(() => expect(fake.db.profiles.find((p) => p.personId === ann.id)?.capitalLossesBf).toBe(12_000));
    expect(fake.db.profiles.find((p) => p.personId === bob.id)?.capitalLossesBf).toBe(0);
    await openOn('Ann Smith');
    expect((screen.getByLabelText('Capital losses (optional)') as HTMLInputElement).value).toBe('12000');
  });

  it('refuses a negative figure', async () => {
    const fake = fakeRepository(data({ properties: [flat] }));
    renderCashFlow(`${at}/people`, fake);
    await openOn('Ann Smith');
    losses('-5');
    save();
    expect(await screen.findByText('The losses brought forward can’t be negative')).toBeTruthy();
    expect(fake.repo.profiles.setCapitalLossesBroughtForward).not.toHaveBeenCalled();
  });
});
