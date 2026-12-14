// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  makeCase, makeCashAccount, makeClient, makeDcPension, makeInvestment, makeOutgoing, makeOverride, makePerson, makeProfile, makeProperty, makeScenario,
  type FakeData,
} from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';
import { moveRow, orderLines, orderRows, type DrawPlan } from '../src/app/cashflow/drawOrder';

// FAT-113: a scenario's Draw order page (the DrawOrder board).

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
// Ann, 66 in 2026: her pension can be drawn; she has retired, with no income
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1960-03-01', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id, { name: 'Base' });
const later = makeScenario(model.id, { name: 'Retire later', isBase: false, sortOrder: 1 });
const saver = makeCashAccount(model, ann.id, { name: 'Easy saver', balance: 30_000, keepAtLeast: 5_000 });
const fixed = makeCashAccount(model, ann.id, { name: 'Fixed bond', accountType: 'fixed_term', balance: 20_000, endDate: '2029-01-01' });
const sipp = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 200_000, crystallisedValue: 0 });
const isa = makeInvestment(model, ann.id, { name: 'Stocks ISA', wrapper: 'isa', value: 40_000, baseCost: 0 });
const gia = makeInvestment(model, ann.id, { name: 'Share portfolio', wrapper: 'gia', value: 60_000, baseCost: 40_000 });
const home = makeProperty(model, ann.id, { name: 'Family home', propertyUse: 'main_residence' });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }, { ...later }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })],
  cashAccounts: [{ ...saver }, { ...fixed }], dcPensions: [{ ...sipp }], investments: [{ ...isa }, { ...gia }], properties: [{ ...home }],
  outgoings: [makeOutgoing(model, { amount: 40_000, escalationType: 'none' })],
  ...over,
});
const at = (scenarioId = base.id) => `/cash-flow/cases/${model.id}/scenarios/${scenarioId}/draw-order`;
async function open(d: FakeData = data(), scenarioId = base.id) {
  const fake = renderCashFlow(at(scenarioId), d);
  await screen.findByRole('heading', { name: /^Draw order in/ });
  return fake;
}
const order = () => within(screen.getByRole('list', { name: 'The order, plan by plan' })).getAllByRole('listitem').map((li) => li.querySelector('p')?.textContent);
const notDrawn = () => within(screen.getByRole('region', { name: 'Not drawn' }));

describe('the order (helpers)', () => {
  const plan = (id: string, kind: DrawPlan['kind'], name: string): DrawPlan => ({ id, kind, name, owners: [{ personId: 'a', share: 1 }], meta: '', tax: '' });
  const plans = [plan('c', 'cash', 'Cash'), plan('p', 'pension', 'SIPP'), plan('g', 'gia', 'GIA'), plan('i', 'isa', 'ISA')];
  const people = [{ id: 'a', isClient: true }];

  it('a strategy’s steps, plan by plan', () => {
    expect(orderLines('isa_first', plans, people, []).map((l) => `${l.planId}:${l.limit}`)).toEqual(['c:all', 'i:all', 'g:all', 'p:all']);
    expect(orderLines('tax_efficient', plans, people, []).map((l) => `${l.planId}:${l.limit}`))
      .toEqual(['c:all', 'p:personalAllowance', 'g:cgtExempt', 'i:all', 'g:all', 'p:basicRate', 'p:all']);
    // custom: the saved list, for plans still there
    expect(orderLines('custom', plans, people, [{ planId: 'x', limit: 'all' }, { planId: 'g', limit: 'all' }])).toEqual([{ planId: 'g', limit: 'all' }]);
  });

  it('moving a row leaves the lines not shown where they were', () => {
    const lines = orderLines('isa_first', plans, people, []);
    const rows = orderRows(lines, plans, 'isa_first');
    // the ISA is not shown (say, held back): moving the GIA above the cash swaps their places; the ISA keeps its own
    const shown = rows.filter((r) => r.lines[0].planId !== 'i');
    expect(moveRow(lines, shown, 1, 0).map((l) => l.planId)).toEqual(['g', 'i', 'c', 'p']);
  });
});

describe('the Draw order page', () => {
  it('shows the strategy, where it’s set, and the order plan by plan', async () => {
    await open();
    expect(screen.getByRole('radio', { name: 'Tax Efficient' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Adviser default' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/^Tax Efficient: the adviser default/)).toBeTruthy();
    // the fixed term is held back until it ends, so isn't in the order
    expect(order()).toEqual([
      'Easy saverAbove what it keeps', 'Acme SIPPUp to the personal allowance left', 'Share portfolioUp to the £3,000 CGT exempt amount', 'Stocks ISAAll of it',
      'Share portfolioAll of it', 'Acme SIPPWithin the basic rate band', 'Acme SIPPAll of it',
    ]);
    expect(notDrawn().getByText('Family home')).toBeTruthy();
    expect(notDrawn().getByText('Fixed bond')).toBeTruthy();
    expect(notDrawn().getByText(/held back until 2029\/30/)).toBeTruthy();
    expect((screen.getByLabelText('Keep at least') as HTMLInputElement).value).toBe('5000');
  });

  it('a strategy chosen from the adviser default is this scenario’s', async () => {
    const fake = await open();
    fireEvent.click(screen.getByRole('radio', { name: 'ISA First' }));
    await waitFor(() => expect(fake.db.overrides).toHaveLength(1));
    expect(fake.db.overrides[0]).toMatchObject({ scope: 'scenario', scenarioId: base.id, key: 'funding.strategy', value: 1 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'This scenario' }).getAttribute('aria-pressed')).toBe('true'));
    expect(order()[1]).toBe('Stocks ISAAll of it');
  });

  it('Set it for: the case, then back to the adviser default', async () => {
    const fake = await open(data({ overrides: [makeOverride({ scope: 'scenario', caseId: model.id, scenarioId: base.id, key: 'funding.strategy', value: 2 })] }));
    fireEvent.click(screen.getByRole('button', { name: 'This case' }));
    await waitFor(() => expect(fake.db.overrides.map((o) => `${o.scope}:${o.value}`)).toEqual(['case:2']));
    await waitFor(() => expect(screen.getByText(/set for this case/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Adviser default' }));
    await waitFor(() => expect(fake.db.overrides).toHaveLength(0));
  });

  it('moving a plan makes the strategy Custom, from the order shown', async () => {
    const fake = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Move Stocks ISA up' }));
    await waitFor(() => expect(fake.db.scenarioFundingOrder.length).toBeGreaterThan(0));
    expect(fake.db.overrides[0]).toMatchObject({ scope: 'scenario', key: 'funding.strategy', value: 6 });
    // the fixed term keeps its place in the custom order, though it isn't shown
    expect(fake.db.scenarioFundingOrder.sort((a, b) => a.position - b.position).map((o) => o.assetId))
      .toEqual([saver.id, fixed.id, sipp.id, isa.id, gia.id, gia.id, sipp.id, sipp.id]);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Custom' }).getAttribute('aria-checked')).toBe('true'));
    expect(order()[2]).toBe('Stocks ISAAll of it');
    // custom lines say how much they draw
    expect(screen.getAllByLabelText('Draw').length).toBeGreaterThan(0);
  });

  it('leaving out a plan, and putting it back', async () => {
    const fake = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Leave out Stocks ISA' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toMatchObject([{ assetId: isa.id, excluded: true }]));
    await waitFor(() => expect(notDrawn().getByText('You left it out of Base.')).toBeTruthy());
    expect(order().some((t) => t?.startsWith('Stocks ISA'))).toBe(false);
    fireEvent.click(notDrawn().getByRole('button', { name: 'Put back: Stocks ISA' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toHaveLength(0));
  });

  it('draws on a held-back plan; changes what an account keeps, for this scenario', async () => {
    const fake = await open();
    fireEvent.click(notDrawn().getByRole('button', { name: 'Draw on it: Fixed bond' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toMatchObject([{ assetId: fixed.id, putBack: true }]));
    await waitFor(() => expect(order().some((t) => t?.startsWith('Fixed bond'))).toBe(true));
    const keep = screen.getAllByLabelText('Keep at least')[0];
    fireEvent.change(keep, { target: { value: '8,000' } });
    fireEvent.blur(keep);
    await waitFor(() => expect(fake.db.scenarioFundingPlans.find((p) => p.assetId === saver.id)?.keepAtLeast).toBe(8_000));
  });

  it('each scenario has its own page; the strategies compared', async () => {
    await open();
    const compared = within(screen.getByRole('region', { name: 'Strategies compared' }));
    expect(compared.getByText('Savings left when Ann is 90')).toBeTruthy();
    await waitFor(() => expect(compared.getAllByRole('row')).toHaveLength(8));
    await waitFor(() => expect(compared.queryByText('Working it out…')).toBeNull());
    expect(compared.getByText('Shown once you change the order')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Scenario' })).getByRole('tab', { name: 'Retire later' }));
    await waitFor(() => expect(currentPath()).toBe(at(later.id)));
  });
});
