// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  makeCase, makeCashAccount, makeClient, makeDcPension, makeInvestment, makeOutgoing, makeOverride, makePerson, makeProfile, makeProperty, makeScenario,
  type FakeData,
} from './cashflow/fakeRepository';
import type { FundingLimit, ScenarioFundingOrder } from '@calc/core/cashflow';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';
import { goalCard, isBest, moveRow, newPlans, orderLines, orderRows, rankStrategies, type DrawPlan, type StrategyOutcome } from '../src/app/cashflow/drawOrder';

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
    // custom: the saved list, for plans still there, then the plans not on it, all of it, in the tie-break order
    expect(orderLines('custom', plans, people, [{ planId: 'x', limit: 'all' }, { planId: 'g', limit: 'all' }]).map((l) => `${l.planId}:${l.limit}`))
      .toEqual(['g:all', 'c:all', 'i:all', 'p:all']);
    expect(newPlans([{ planId: 'g', limit: 'all' }], plans)).toEqual(new Set(['c', 'p', 'i']));
    // with no list yet, Custom is the Standard order, and nothing is new
    expect(orderLines('custom', plans, people, [])).toEqual(orderLines('tax_efficient', plans, people, []));
    expect(newPlans([], plans).size).toBe(0);
  });

  it('the strategies ranked by what matters most, with the best for each', () => {
    const o = (tax: number, unpaidFrom: number | null, estate: number): StrategyOutcome => ({ tax, unpaid: unpaidFrom ? 1_000 : 0, unpaidFrom, estate });
    const all: ['std' | 'isa' | 'pen', StrategyOutcome][] = [['std', o(316_900, 2075, 212_000)], ['isa', o(303_300, 2074, 236_000)], ['pen', o(281_600, 2073, 168_000)]];
    const names = { std: 'Standard order', isa: 'ISA First', pen: 'Pension First' };
    const money = (n: number) => `£${Math.round(n).toLocaleString('en-GB')}`;
    expect(rankStrategies(all, 'last').map(([k]) => k)).toEqual(['std', 'isa', 'pen']);
    expect(rankStrategies(all, 'tax').map(([k]) => k)).toEqual(['pen', 'isa', 'std']);
    expect(rankStrategies(all, 'estate').map(([k]) => k)).toEqual(['isa', 'std', 'pen']);
    expect(goalCard(all, 'last', (k) => names[k], money)).toEqual({ best: 'Standard order', why: 'All spending paid until 2074/75, a year longer than ISA First.' });
    expect(goalCard(all, 'tax', (k) => names[k], money).why).toBe('£281,600 of tax and CGT, £21,700 less than ISA First, but savings run out in 2073/74.');
    expect(goalCard(all, 'estate', (k) => names[k], money).why).toBe('£236,000 left at the end of the plan, £24,000 more than Standard order.');
    expect(isBest(all[0][1], all.map(([, x]) => x), 'last')).toBe(true);
    // when every strategy pays all spending, none is "best" at it
    const paid = all.map(([k, x]): ['std' | 'isa' | 'pen', StrategyOutcome] => [k, { ...x, unpaidFrom: null }]);
    expect(isBest(paid[0][1], paid.map(([, x]) => x), 'last')).toBe(false);
    expect(goalCard(paid, 'last', (k) => names[k], money)).toEqual({ best: 'No difference', why: 'Every strategy does the same here.' });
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
    // the sidebar's Plan section marks the page open
    const plan = within(screen.getByRole('navigation', { name: 'Plan' }));
    expect(plan.getByRole('link', { name: 'Draw order' }).getAttribute('aria-current')).toBe('page');
    expect(plan.getByRole('link', { name: 'Cash flow' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Standard order' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Adviser default' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/^Standard order: the adviser default/)).toBeTruthy();
    expect(screen.getByText(/^Uses each year’s allowances first/)).toBeTruthy();
    expect(screen.getByText(/The least tax each year, not always over the whole plan/)).toBeTruthy();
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

  it('leaving out a plan, and putting it back at the end', async () => {
    const fake = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Leave out Stocks ISA' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toMatchObject([{ assetId: isa.id, excluded: true }]));
    // off the order, and listed to put back
    expect(fake.db.scenarioFundingOrder.some((o) => o.assetId === isa.id)).toBe(false);
    const leftOut = () => within(screen.getByRole('region', { name: 'Left out' }));
    await waitFor(() => expect(leftOut().getByText('Stocks ISA')).toBeTruthy());
    expect(order().some((t) => t?.startsWith('Stocks ISA'))).toBe(false);
    fireEvent.click(leftOut().getByRole('button', { name: 'Put back at the end: Stocks ISA' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toHaveLength(0));
    await waitFor(() => expect(order().at(-1)).toBe('Stocks ISAAll of it'));
    expect(fake.db.scenarioFundingOrder.sort((a, b) => a.position - b.position).at(-1)).toMatchObject({ assetId: isa.id, drawLimit: 'all' });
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

  it('each scenario has its own page; which strategy suits it, by what matters most', async () => {
    const fake = await open();
    const suits = within(screen.getByRole('region', { name: 'Which strategy suits Base' }));
    // the six strategies (Custom only once there's a custom order), best first for the goal chosen
    await waitFor(() => expect(suits.queryAllByText('Working it out…')).toHaveLength(0));
    expect(suits.getAllByRole('row')).toHaveLength(7);
    expect(suits.getByRole('radio', { name: /^Savings last longest/ }).getAttribute('aria-checked')).toBe('true');
    expect(suits.getByText('In use')).toBeTruthy();
    expect(suits.getByText('Left to pass on, before inheritance tax')).toBeTruthy();
    fireEvent.click(suits.getByRole('radio', { name: /^Least tax over the plan/ }));
    const firstRow = () => suits.getAllByRole('row')[1].querySelector('th')?.textContent;
    const card = suits.getByRole('radio', { name: /^Least tax over the plan/ });
    await waitFor(() => expect(card.getAttribute('aria-checked')).toBe('true'));
    expect(card.textContent).toContain(firstRow()?.replace('In use', ''));
    // a goal only sorts: the strategy changes when one is used
    expect(fake.db.overrides).toHaveLength(0);
    fireEvent.click(suits.getByRole('button', { name: 'Use ISA First for Base' }));
    await waitFor(() => expect(fake.db.overrides[0]).toMatchObject({ scope: 'scenario', key: 'funding.strategy', value: 1 }));
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Scenario' })).getByRole('tab', { name: 'Retire later' }));
    await waitFor(() => expect(currentPath()).toBe(at(later.id)));
  });
});

describe('Custom', () => {
  const customOn = makeOverride({ scope: 'case', caseId: model.id, scenarioId: null, key: 'funding.strategy', value: 6 });
  const t = '2026-12-01T00:00:00Z';
  const owner = '00000000-0000-4000-8000-000000000000';
  const saved = (lines: [string, FundingLimit][]): ScenarioFundingOrder[] => lines.map(([assetId, drawLimit], position) => ({ ownerId: owner, caseId: model.id, scenarioId: base.id, assetId, drawLimit, position, createdAt: t, updatedAt: t }));

  it('chosen in Settings with no order yet, it starts from every plan in the Standard order', async () => {
    await open(data({ overrides: [customOn] }));
    expect(screen.getByRole('radio', { name: 'Custom' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Custom for Base, started from the Standard order with all 5 plans the clients can draw on.')).toBeTruthy();
    expect(order()).toEqual([
      'Easy saverAbove what it keeps', 'Acme SIPPUp to the personal allowance left', 'Share portfolioUp to the £3,000 CGT exempt amount', 'Stocks ISAAll of it',
      'Share portfolioAll of it', 'Acme SIPPWithin the basic rate band', 'Acme SIPPAll of it',
    ]);
    expect(within(screen.getByRole('region', { name: 'Left out' })).getByText(/^Nothing yet/)).toBeTruthy();
  });

  it('a plan added since the order was set is at the end, marked New, until it’s kept or moved', async () => {
    const fake = await open(data({ overrides: [customOn], scenarioFundingOrder: saved([[saver.id, 'all'], [fixed.id, 'all'], [sipp.id, 'all'], [isa.id, 'all']]) }));
    expect(order().at(-1)).toBe('Share portfolioAll of itNew');
    fireEvent.click(screen.getByRole('button', { name: 'keep it here' }));
    await waitFor(() => expect(fake.db.scenarioFundingOrder.map((o) => o.assetId)).toContain(gia.id));
    await waitFor(() => expect(screen.queryByText('New')).toBeNull());
  });

  it('a plan on several lines: each but its last can be removed as a step; its last leaves it out', async () => {
    const fake = await open(data({ overrides: [customOn], scenarioFundingOrder: saved([[saver.id, 'all'], [sipp.id, 'personalAllowance'], [isa.id, 'all'], [gia.id, 'all'], [sipp.id, 'all']]) }));
    expect(screen.getByRole('button', { name: 'Leave out Acme SIPP' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove this step: Acme SIPP' }));
    await waitFor(() => expect(fake.db.scenarioFundingOrder.filter((o) => o.assetId === sipp.id)).toHaveLength(1));
    expect(fake.db.scenarioFundingOrder.find((o) => o.assetId === sipp.id)?.drawLimit).toBe('all');
    expect(fake.db.scenarioFundingPlans).toHaveLength(0);
  });

  it('adds a step for a plan, with its limit, at the end', async () => {
    const fake = await open(data({ overrides: [customOn] }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add a step' }));
    fireEvent.change(screen.getByLabelText('Plan', { selector: '#add-plan' }), { target: { value: sipp.id } });
    fireEvent.change(screen.getByLabelText('Draw', { selector: '#add-limit' }), { target: { value: 'basicRate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add at the end' }));
    await waitFor(() => expect(fake.db.scenarioFundingOrder.sort((a, b) => a.position - b.position).at(-1)).toMatchObject({ assetId: sipp.id, drawLimit: 'basicRate' }));
  });

  it('starts again from a strategy, with every plan put back', async () => {
    const fake = await open(data({
      overrides: [customOn], scenarioFundingOrder: saved([[gia.id, 'all'], [sipp.id, 'all']]),
      scenarioFundingPlans: [{ ownerId: owner, caseId: model.id, scenarioId: base.id, assetId: isa.id, excluded: true, putBack: false, keepAtLeast: null, createdAt: t, updatedAt: t }],
    }));
    fireEvent.change(screen.getByLabelText('Start again from'), { target: { value: 'isa_first' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    await waitFor(() => expect(fake.db.scenarioFundingPlans).toHaveLength(0));
    expect(fake.db.scenarioFundingOrder.sort((a, b) => a.position - b.position).map((o) => o.assetId)).toEqual([saver.id, fixed.id, isa.id, gia.id, sipp.id]);
  });
});
