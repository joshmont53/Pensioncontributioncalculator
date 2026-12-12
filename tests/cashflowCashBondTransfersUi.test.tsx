// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { transferSummary } from '../src/app/cashflow/transfers';
import {
  fakeRepository, makeBond, makeCase, makeCashAccount, makeClient, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-175: cash and bond transfers on screen.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1960-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1960-04-06', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const plan = makeScenario(model.id, { name: 'Move', isBase: false, sortOrder: 1 });
const saver = makeCashAccount(model, ann.id, { name: 'Easy saver', balance: 40_000 });
const saver2 = makeCashAccount(model, ann.id, { name: 'Saver two', balance: 0 });
const cashIsa = makeCashAccount(model, ann.id, { name: 'Cash ISA', isCashIsa: true, balance: 0 });
const isa = makeInvestment(model, ann.id, { name: 'Vanguard ISA', wrapper: 'isa', value: 0, baseCost: null, growthRate: 0, scenarioId: plan.id });
const old = makeBond(model, ann.id, { name: 'Old bond', value: 100_000, growthRate: 0, premiums: [{ date: '2010-07-01', amount: 60_000, segments: 100 }] });
const fresh = makeBond(model, ann.id, { name: 'New bond', value: 0, growthRate: 0, premiums: [], scenarioId: plan.id });
const bobNew = makeBond(model, bob.id, { name: 'Bob bond', value: 0, growthRate: 0, premiums: [], scenarioId: plan.id });
const bobOld = makeBond(model, bob.id, { name: 'Bob old bond', value: 10_000 });
const PARAMS = { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: false, blockTransfer: false, method: 'surrender', segments: null };
const surrender = makeScenarioEvent(plan, { eventType: 'transfer', assetId: old.id, targetAssetId: fresh.id, triggerKind: 'tax_year', triggerValue: 2027, params: PARAMS });
const assign = makeScenarioEvent(plan, { eventType: 'transfer', assetId: old.id, targetAssetId: bobNew.id, triggerKind: 'tax_year', triggerValue: 2027, params: { ...PARAMS, method: 'assign_to_spouse', feeFrom: 'cash' } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...plan }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  investments: [{ ...isa }], cashAccounts: [{ ...saver }, { ...saver2 }, { ...cashIsa }], bonds: [{ ...old }, { ...fresh }, { ...bobNew }, { ...bobOld }], ...over,
});
const at = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: option }));
const pills = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').map((b) => b.textContent);
const group = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Open ${name}, `) }));
  return within(screen.getByRole('region', { name: 'Transfers in each scenario' }));
};
const transferSave = () => fireEvent.click(within(within(screen.getByRole('region', { name: 'Transfers in each scenario' })).getByRole('form')).getByRole('button', { name: 'Save' }));
const options = (label = 'To') => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);
const submit = () => transferSave();

describe('transfer summaries', () => {
  it('names a surrender, an assignment and cash paid into an ISA', () => {
    const plans = [{ id: old.id, name: old.name }, { id: fresh.id, name: fresh.name }, { id: bobNew.id, name: bobNew.name },
      { id: saver.id, name: saver.name, wrapper: 'cash' as const }, { id: isa.id, name: isa.name, wrapper: 'isa' as const }];
    expect(transferSummary(surrender, plans)).toBe('Surrender to move to New bond in 2027/28');
    expect(transferSummary({ ...surrender, params: { ...PARAMS, segments: 20 } }, plans)).toBe('Surrender to move to New bond in 2027/28 · 20 segments');
    expect(transferSummary(assign, plans)).toBe('Assign to Bob bond in 2027/28');
    const pay = { ...surrender, assetId: saver.id, targetAssetId: isa.id, triggerValue: 2026, params: { ...PARAMS, amount: 15_000, method: null } };
    expect(transferSummary(pay, plans)).toBe('Pay £15,000 into Vanguard ISA in 2026/27');
  });
});

describe('transfers under a cash account', () => {
  it('offers the ISAs and the accounts with the same owners, and pays into an ISA', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click((await group('Easy saver')).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['Vanguard ISA (new in Move)', 'Saver two', 'Cash ISA']);
    set('To', isa.id);
    expect(pills('Transfer')).toEqual(['The rest of the ISA allowance', 'An amount']);
    pick('Transfer', 'An amount');
    set('Amount', '15000');
    submit();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      assetId: saver.id, targetAssetId: isa.id, params: expect.objectContaining({ amount: 15_000, method: null }),
    })));
  });
});

describe('transfers under a bond', () => {
  it('offers a surrender into a bond with the same owners, or an assignment to the other client’s new bond', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click((await group('Old bond')).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['New bond (new in Move)', 'Bob bond (assign to Bob)']);
    expect(screen.queryByLabelText('Transfer')).toBeNull();
    expect(screen.getByLabelText('Segments bought')).toBeTruthy();
    submit();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      assetId: old.id, targetAssetId: fresh.id, params: expect.objectContaining({ amount: 'all', method: 'surrender', segments: null }),
    })));
  });

  it('an assignment has no segments, exit charge or months out of the market, and its fee is from cash', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click((await group('Old bond')).getByRole('button', { name: 'Add transfer' }));
    set('To', bobNew.id);
    for (const label of ['Segments bought', 'Exit charge', 'Months out of the market', 'Fee paid from']) expect(screen.queryByLabelText(label)).toBeNull();
    submit();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      targetAssetId: bobNew.id, params: expect.objectContaining({ amount: 'all', method: 'assign_to_spouse', feeFrom: 'cash' }),
    })));
  });
});

describe('in the year drill-down', () => {
  const open = async (events: typeof surrender[]) => {
    renderCashFlow(`${at(plan)}/years/2027`, fakeRepository(data({ scenarioEvents: events })));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
  };

  it('shows a surrender on both bonds', async () => {
    await open([surrender]);
    const from = within(await screen.findByRole('region', { name: /^Old bond/ }));
    expect(from.getByText('Surrendered to move to New bond')).toBeTruthy();
    expect(from.getByText('-£100,000')).toBeTruthy();
    expect(from.queryByText('Surrendered')).toBeNull();
    expect(from.queryByText('Passes on at death')).toBeNull();
    const into = within(screen.getByRole('region', { name: /^New bond/ }));
    expect(into.getByText('Premium from Old bond')).toBeTruthy();
    expect(into.getByText('+£100,000')).toBeTruthy();
  });

  it('shows cash paid into an ISA as a payment, on both sides', async () => {
    const pay = makeScenarioEvent(plan, { eventType: 'transfer', assetId: saver.id, targetAssetId: isa.id, triggerKind: 'tax_year', triggerValue: 2027, params: { ...PARAMS, amount: 15_000, method: null } });
    await open([pay]);
    const from = within(await screen.findByRole('region', { name: /^Easy saver/ }));
    expect(from.getByText('Paid into Vanguard ISA')).toBeTruthy();
    expect(from.queryByText(/Transferred out/)).toBeNull();
    const into = within(screen.getByRole('region', { name: /^Vanguard ISA/ }));
    expect(into.getByText('Paid in from Easy saver')).toBeTruthy();
  });

  it('shows an assignment on both bonds', async () => {
    await open([assign]);
    const from = within(await screen.findByRole('region', { name: /^Old bond/ }));
    expect(from.getByText('Assigned to Bob bond')).toBeTruthy();
    expect(from.queryByText('Passes on at death')).toBeNull();
    const into = within(screen.getByRole('region', { name: /^Bob bond/ }));
    expect(into.getByText('Assigned from Old bond')).toBeTruthy();
    expect(into.getByText('+£100,000')).toBeTruthy();
  });
});
