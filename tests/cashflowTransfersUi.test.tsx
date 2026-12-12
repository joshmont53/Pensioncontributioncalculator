// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { dcPensionSummary } from '../src/app/cashflow/dcPensions';
import { transferSummary, transfersFor } from '../src/app/cashflow/transfers';
import { fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-173: pension transfers on screen. Under each pot, in a scenario; into any of the holder's plans, existing or new.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1974-03-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false, sortOrder: 1 });
const old = makeDcPension(model, ann.id, { provider: 'Old plan', fundValue: 100_000, growthRate: 0, annualCharge: 0 });
const work = makeDcPension(model, ann.id, { provider: 'Work plan', fundValue: 50_000 });
const bobs = makeDcPension(model, bob.id, { provider: 'Bob plan', fundValue: 30_000 });
const newSipp = makeDcPension(model, ann.id, { provider: 'New SIPP', pensionType: 'sipp', fundValue: 0, growthRate: 0, annualCharge: 0, scenarioId: consolidate.id });
const ALL = { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false };
const transfer = (params: Record<string, unknown>, year = 2027) =>
  makeScenarioEvent(consolidate, { eventType: 'transfer', assetId: old.id, targetAssetId: newSipp.id, triggerKind: 'tax_year', triggerValue: year, params: { ...ALL, ...params } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...consolidate }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  dcPensions: [{ ...old }, { ...work }, { ...bobs }, { ...newSipp }], ...over,
});
const at = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const card = () => within(screen.getByRole('region', { name: 'Transfers in each scenario' }));
const set = (label: string | RegExp, value: string) => fireEvent.change(card().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(card().getByRole('group', { name: group })).getByRole('button', { name: option }));
const saveForm = () => fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Save' }));
const pots = [old, newSipp];

describe('transfer summaries', () => {
  it('says everything moved, with each cost', () => {
    const e = transfer({ exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1500 }, feeFrom: 'cash', monthsOutOfMarket: 3 });
    expect(transferSummary(e, pots)).toBe('Transfer everything to New SIPP in 2027/28 · exit charge 2% · adviser fee £1,500 from cash · 3 months out of the market · contributions follow');
  });

  it('says the amount of a part transfer', () => {
    expect(transferSummary(transfer({ amount: 20_000 }), pots)).toBe('Transfer £20,000 to New SIPP in 2027/28');
  });

  it('finds a pot’s transfers out in one scenario', () => {
    const e = transfer({});
    expect(transfersFor([e], consolidate.id, old.id)).toEqual([e]);
    expect(transfersFor([e], base.id, old.id)).toEqual([]);
    expect(transfersFor([e], consolidate.id, newSipp.id)).toEqual([]);
  });
});

describe('transfers under a pot', () => {
  const group = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension (Old plan), Ann Smith' }));
    expect(within(card().getByRole('group', { name: 'Scenario' })).getByRole('button', { name: 'Consolidate' }).getAttribute('aria-pressed')).toBe('true');
    return card();
  };

  it('offers the holder’s other plans, existing and new, and saves a transfer', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click((await group()).getByRole('button', { name: 'Add transfer' }));
    const to = [...(card().getByLabelText('To') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(to).toEqual(['Work plan', 'New SIPP (new in Consolidate)']);
    for (const label of ['Tax year', 'Months out of the market']) expect(card().getByLabelText(label)).toBeTruthy();
    for (const group of ['Transfer', 'Exit charge', 'Adviser fee', 'Fee paid from']) expect(card().getByRole('group', { name: group })).toBeTruthy();
    expect((card().getByRole('switch', { name: 'Contributions follow the money after a full transfer' })).getAttribute('aria-checked')).toBe('true');
    set('To', newSipp.id);
    set('Tax year', '2027');
    saveForm();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      eventType: 'transfer', assetId: old.id, targetAssetId: newSipp.id, triggerKind: 'tax_year', triggerValue: 2027,
      params: expect.objectContaining({ amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false }),
    })));
  });

  it('saves a part transfer with a fee from cash, without the contributions switch', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click((await group()).getByRole('button', { name: 'Add transfer' }));
    set('To', work.id);
    pick('Transfer', 'An amount');
    expect(card().queryByRole('switch', { name: /Contributions follow the money/ })).toBeNull();
    set('Amount', '20,000');
    pick('Adviser fee', '£');
    set('Adviser fee amount', '1500');
    pick('Fee paid from', 'Cash');
    saveForm();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      assetId: old.id, targetAssetId: work.id,
      params: expect.objectContaining({ amount: 20_000, adviserFee: { basis: 'amount', value: 1500 }, feeFrom: 'cash' }),
    })));
  });

  it('offers a block transfer only for everything into a new plan from a protected pot', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...old, tfcRate: 0.4 }, { ...work }, { ...newSipp }] }));
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click((await group()).getByRole('button', { name: 'Add transfer' }));
    set('To', work.id);
    expect(card().queryByRole('switch', { name: /Block transfer/ })).toBeNull();
    set('To', newSipp.id);
    expect(card().getByRole('switch', { name: 'Block transfer: keeps protected tax-free cash and pension age' })).toBeTruthy();
    expect(card().getByText('Everything, into a new plan with nothing else transferred in')).toBeTruthy();
    pick('Transfer', 'An amount');
    expect(card().queryByRole('switch', { name: /Block transfer/ })).toBeNull();
  });

  it('never offers a block transfer from an unprotected pot', async () => {
    renderCashFlow(`${at(consolidate)}/pensions`, fakeRepository(data()));
    fireEvent.click((await group()).getByRole('button', { name: 'Add transfer' }));
    set('To', newSipp.id);
    expect(card().queryByRole('switch', { name: /Block transfer/ })).toBeNull();
  });

  it('lists a saved transfer with its summary', async () => {
    renderCashFlow(`${at(consolidate)}/pensions`, fakeRepository(data({ scenarioEvents: [transfer({})] })));
    expect((await group()).getByText('Transfer everything to New SIPP in 2027/28 · contributions follow')).toBeTruthy();
  });
});

describe('the guaranteed annuity rate', () => {
  it('saves the switch and shows it in the summary', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(base)}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension (Old plan), Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'More detail ▾' }));
    fireEvent.click(screen.getByRole('switch', { name: /Guaranteed annuity rate/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.repo.dcPensions.save).toHaveBeenCalledWith(old.id, expect.objectContaining({ hasGuaranteedAnnuityRate: true })));
    expect(dcPensionSummary({ ...old, hasGuaranteedAnnuityRate: true })).toMatch(/ · guaranteed annuity rate$/);
  });
});

describe('in the year drill-down', () => {
  const moved = () => data({ scenarioEvents: [transfer({ adviserFee: { basis: 'rate', value: 0.01 } }, 2026)] });

  it('shows what left the old pot and what arrived in the new one', async () => {
    renderCashFlow(`${at(consolidate)}/years/2026`, moved());
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const from = within(await screen.findByRole('region', { name: 'Ann’s Old plan' }));
    expect(from.getByText('Transferred out to New SIPP')).toBeTruthy();
    expect(from.getByText('-£100,000')).toBeTruthy();
    expect(from.getByText('£1,000 adviser fee taken from it')).toBeTruthy();
    expect(from.queryByText('Passes on at death')).toBeNull();
    const into = within(screen.getByRole('region', { name: 'Ann’s New SIPP' }));
    expect(into.getByText('Transferred in from Old plan')).toBeTruthy();
    expect(into.getByText('+£99,000')).toBeTruthy();
    expect(into.queryByText('Inherited')).toBeNull();
  });

  it('puts an adviser fee paid from cash in the outflows', async () => {
    renderCashFlow(`${at(consolidate)}/years/2026`, data({ scenarioEvents: [transfer({ adviserFee: { basis: 'amount', value: 1500 }, feeFrom: 'cash' }, 2026)] }));
    const outflows = within(await screen.findByRole('region', { name: 'Outflows by category' }));
    expect(outflows.getByText('Adviser fees')).toBeTruthy();
    expect(outflows.getByText('£1,500')).toBeTruthy();
    expect(outflows.queryByText('Gift Aid donations')).toBeNull();
    expect(screen.getAllByText('Adviser fees; spending from Phase 4').length).toBeGreaterThan(0);
  });
});
