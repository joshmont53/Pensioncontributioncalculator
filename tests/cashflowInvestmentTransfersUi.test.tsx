// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { transferSummary } from '../src/app/cashflow/transfers';
import {
  fakeRepository, makeCase, makeCashAccount, makeClient, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-174: investment transfers on screen: under an investment or a cash ISA, into the plans the move is allowed to.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1974-03-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const plan = makeScenario(model.id, { name: 'Bed and ISA', isBase: false, sortOrder: 1 });
const gia = makeInvestment(model, ann.id, { name: 'Share portfolio', value: 50_000, baseCost: 30_000, growthRate: 0 });
const otherGia = makeInvestment(model, ann.id, { name: 'Platform GIA', value: 0, baseCost: 0 });
const isa = makeInvestment(model, ann.id, { name: 'Vanguard ISA', wrapper: 'isa', value: 0, baseCost: null, growthRate: 0, scenarioId: plan.id });
const lisa = makeInvestment(model, ann.id, { name: 'Moneybox LISA', wrapper: 'lisa', value: 5_000, baseCost: null });
const vct = makeInvestment(model, ann.id, { name: 'Octopus VCT', wrapper: 'vct', value: 10_000, baseCost: 10_000 });
const bobIsa = makeInvestment(model, bob.id, { name: 'Bob ISA', wrapper: 'isa', value: 0, baseCost: null });
const cashIsa = makeCashAccount(model, ann.id, { name: 'Cash ISA', isCashIsa: true, balance: 8_000 });
const PARAMS = { amount: 20_000, exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null };
const bedAndIsa = makeScenarioEvent(plan, { eventType: 'transfer', assetId: gia.id, targetAssetId: isa.id, triggerKind: 'tax_year', triggerValue: 2026, params: PARAMS });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...plan }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  investments: [{ ...gia }, { ...otherGia }, { ...isa }, { ...lisa }, { ...vct }, { ...bobIsa }], cashAccounts: [{ ...cashIsa }], ...over,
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
const options = () => [...(screen.getByLabelText('To') as HTMLSelectElement).options].map((o) => o.textContent);

describe('transfer summaries', () => {
  it('names a Bed and ISA, and how a GIA moves to a GIA', () => {
    const plans = [{ id: gia.id, name: gia.name, wrapper: 'gia' as const }, { id: isa.id, name: isa.name, wrapper: 'isa' as const }, { id: otherGia.id, name: otherGia.name, wrapper: 'gia' as const }];
    expect(transferSummary(bedAndIsa, plans)).toBe('Bed and ISA £20,000 to Vanguard ISA in 2026/27');
    const cash = { ...bedAndIsa, targetAssetId: otherGia.id, params: { ...PARAMS, method: 'cash' } };
    expect(transferSummary(cash, plans)).toBe('Transfer £20,000 to Platform GIA in 2026/27 · in cash');
    const fill = { ...bedAndIsa, params: { ...PARAMS, amount: 'all' } };
    expect(transferSummary(fill, plans)).toBe('Bed and ISA the rest of the ISA allowance to Vanguard ISA in 2026/27');
  });
});

describe('transfers under an investment', () => {
  it('offers the owner’s ISAs and GIAs, and saves a Bed and ISA', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click((await group('Share portfolio')).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['Platform GIA', 'Vanguard ISA (new in Bed and ISA)']);
    expect(screen.queryByRole('switch', { name: /Contributions follow the money/ })).toBeNull();
    set('To', otherGia.id);
    expect(screen.getByLabelText('Method')).toBeTruthy();
    set('To', isa.id);
    expect(screen.queryByLabelText('Method')).toBeNull();
    expect(pills('Transfer')).toEqual(['The rest of the ISA allowance', 'An amount']);
    pick('Transfer', 'An amount');
    set('Amount', '20000');
    transferSave();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      eventType: 'transfer', assetId: gia.id, targetAssetId: isa.id, params: expect.objectContaining({ amount: 20_000, method: null }),
    })));
  });

  it('saves the method of a GIA to GIA move', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click((await group('Share portfolio')).getByRole('button', { name: 'Add transfer' }));
    set('To', otherGia.id);
    pick('Method', 'In cash');
    transferSave();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      targetAssetId: otherGia.id, params: expect.objectContaining({ method: 'cash' }),
    })));
  });

  it('a cash ISA can move into the owner’s ISA', async () => {
    renderCashFlow(`${at(plan)}/assets`, fakeRepository(data()));
    fireEvent.click((await group('Cash ISA')).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['Vanguard ISA (new in Bed and ISA)']);
  });

  it('a Lifetime ISA can move to an ISA or a cash ISA', async () => {
    renderCashFlow(`${at(plan)}/assets`, fakeRepository(data()));
    fireEvent.click((await group('Moneybox LISA')).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['Vanguard ISA (new in Bed and ISA)', 'Cash ISA']);
  });

  it('a VCT has no transfers', async () => {
    renderCashFlow(`${at(plan)}/assets`, fakeRepository(data()));
    const card = await group('Octopus VCT');
    expect(card.getByText(/Nothing can be transferred out of a VCT, EIS or SEIS\./)).toBeTruthy();
    expect(card.queryByRole('button', { name: 'Add transfer' })).toBeNull();
  });
});

describe('in the year drill-down', () => {
  it('shows the Bed and ISA on both cards', async () => {
    renderCashFlow(`${at(plan)}/years/2026`, fakeRepository(data({ scenarioEvents: [bedAndIsa] })));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const from = within(await screen.findByRole('region', { name: /^Share portfolio/ }));
    expect(from.getByText('Transferred out to Vanguard ISA')).toBeTruthy();
    expect(from.getByText('-£20,000')).toBeTruthy();
    expect(from.getByText('Bed and ISA: £8,000 gain')).toBeTruthy();
    // the GIA sells more at the end of the year to pay the CGT: £900 ÷ 0.928
    expect(from.getByText('Sold for the capital gains tax')).toBeTruthy();
    expect(from.getByText('-£970')).toBeTruthy();
    expect(from.queryByText('Passes on at death')).toBeNull();
    const into = within(screen.getByRole('region', { name: /^Vanguard ISA/ }));
    expect(into.getByText('Transferred in from Share portfolio')).toBeTruthy();
    expect(into.getByText('+£20,000')).toBeTruthy();
  });
});
