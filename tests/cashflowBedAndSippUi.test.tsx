// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { transferSummary } from '../src/app/cashflow/transfers';
import {
  fakeRepository, makeCase, makeClient, makeDcPension, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { openWorking } from './cashflow/drillDown';

// FAT-177: Bed and SIPP on screen: under a GIA, into its holder's pensions.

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
const plan = makeScenario(model.id, { name: 'Move', isBase: false, sortOrder: 1 });
const gia = makeInvestment(model, ann.id, { name: 'Share portfolio', value: 100_000, baseCost: 50_000, growthRate: 0 });
const sipp = makeDcPension(model, ann.id, { provider: 'Aviva SIPP', fundValue: 0, growthRate: 0, annualCharge: 0, scenarioId: plan.id });
const old = makeDcPension(model, ann.id, { provider: 'Old plan', fundValue: 50_000 });
const bobs = makeDcPension(model, bob.id, { provider: 'Bob plan', fundValue: 50_000 });
const PARAMS = { amount: 8_000, exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: false, blockTransfer: false, method: null, segments: null };
const bedAndSipp = makeScenarioEvent(plan, { eventType: 'transfer', assetId: gia.id, targetAssetId: sipp.id, triggerKind: 'tax_year', triggerValue: 2026, params: PARAMS });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...plan }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  investments: [{ ...gia }], dcPensions: [{ ...sipp }, { ...old }, { ...bobs }],
  incomes: [makeIncome(model, ann.id, { incomeType: 'employment', amount: 60_000 })], ...over,
});
const at = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: option }));
const pills = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').map((b) => b.textContent);
const options = (label = 'To') => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);

describe('the summary', () => {
  it('names a Bed and SIPP, as an amount or the most that gets tax relief', () => {
    const plans = [{ id: gia.id, name: gia.name, wrapper: 'gia' as const }, { id: sipp.id, provider: sipp.provider, wrapper: 'pension' as const }];
    expect(transferSummary(bedAndSipp, plans)).toBe('Bed and SIPP £8,000 net into Aviva SIPP in 2026/27');
    expect(transferSummary({ ...bedAndSipp, params: { ...PARAMS, amount: 'all' } }, plans)).toBe('Bed and SIPP the most that gets tax relief into Aviva SIPP in 2026/27');
  });
});

describe('under a GIA', () => {
  it('offers the holder’s pensions, and saves a Bed and SIPP', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(plan)}/assets`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Share portfolio, Ann' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Transfers in each scenario' })).getByRole('button', { name: 'Add transfer' }));
    expect(options()).toEqual(['Aviva SIPP (new in Move, Bed and SIPP)', 'Old plan (Bed and SIPP)']);
    expect(pills('Transfer')).toEqual(['The most that gets tax relief', 'An amount']);
    pick('Transfer', 'An amount');
    set('Amount', '8000');
    expect(screen.getByText(/The net contribution: the provider adds basic rate tax/)).toBeTruthy();
    fireEvent.click(within(within(screen.getByRole('region', { name: 'Transfers in each scenario' })).getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      assetId: gia.id, targetAssetId: sipp.id, params: expect.objectContaining({ amount: 8_000, method: null, redirectContributions: false }),
    })));
  });
});

describe('in the year drill-down', () => {
  it('shows the sale on the GIA, the contribution on the pension and in the contributions', async () => {
    renderCashFlow(`${at(plan)}/years/2026`, fakeRepository(data({ scenarioEvents: [bedAndSipp] })));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const from = within(await screen.findByRole('region', { name: /^Share portfolio/ }));
    expect(from.getByText('Bed and SIPP into Aviva SIPP')).toBeTruthy();
    expect(from.getByText('-£8,000')).toBeTruthy();
    const pot = within(screen.getByRole('region', { name: /Aviva SIPP/ }));
    expect(pot.getByText('Contributions')).toBeTruthy();
    expect(pot.getByText('+£10,000')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    openWorking(await screen.findByRole('region', { name: 'Tax relief on contributions' }));
    expect(await screen.findByText(/Aviva SIPP, Bed and SIPP from Share portfolio/)).toBeTruthy();
  });
});
