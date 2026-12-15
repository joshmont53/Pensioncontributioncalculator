// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText, taxBandPicture, yearCash } from '../src/app/cashflow/drilldown';
import { planSummary } from '../src/app/cashflow/dcWithdrawals';
import {
  fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { findSurplusCard } from './cashflow/drillDown';

// FAT-68: DC withdrawal plans under each pot in Pensions, and what they pay in the year drill-down.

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
// 60 on 6 April 2026, the projection's first day: can draw on the pot from the start
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const pot = makeDcPension(model, ann.id, { fundValue: 200_000 });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], dcPensions: [{ ...pot }], ...over,
});
const at = (s = base) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(within(screen.getByRole('region', { name: 'Withdrawals in each scenario' })).getByLabelText(label), { target: { value } });
const card = () => within(screen.getByRole('region', { name: 'Withdrawals in each scenario' }));
/** Opens the pot's panel, and its withdrawals card on the scenario's pill. */
const plansBox = async (scenarioName = 'Base') => {
  fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
  if ((within(card().getByRole('group', { name: 'Scenario' })).getByRole('button', { name: scenarioName })).getAttribute('aria-pressed') !== 'true') {
    fireEvent.click(within(card().getByRole('group', { name: 'Scenario' })).getByRole('button', { name: scenarioName }));
  }
  return card();
};
const pick = (group: string, option: string) => fireEvent.click(within(card().getByRole('group', { name: group })).getByRole('button', { name: option }));
const saveForm = () => fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Save' }));
const drawdown = (s = base, params: Record<string, unknown> = {}) => makeScenarioEvent(s, {
  eventType: 'dc_drawdown', personId: ann.id, dcPensionId: pot.id, triggerKind: 'age', triggerValue: 60,
  params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 20_000, endAge: null, increase: 'none', increaseRate: null, ...params },
});

describe('summaries', () => {
  it('say what each plan does', () => {
    expect(planSummary(drawdown(base, { endAge: 75, increase: 'cpi' }))).toBe('Drawdown from 60: crystallise the whole pot, then £20,000 a year to 75, rising with CPI');
    expect(planSummary(drawdown(base, { crystallise: 'none', annualIncome: 5_000, increase: 'fixed', increaseRate: 0.02 }))).toBe('Drawdown from 60: £5,000 a year, rising 2% a year');
    expect(planSummary({ eventType: 'dc_ufpls', triggerValue: 57, params: { annualAmount: 10_000, endAge: null, increase: 'none', increaseRate: null } }))
      .toBe('UFPLS from 57: £10,000 a year, a quarter tax-free');
    expect(planSummary({ eventType: 'dc_tfc_only', triggerValue: 57, params: { crystallise: 'amount', crystalliseAmount: 40_000 } }))
      .toBe('Tax-free cash from 57: crystallise £40,000 and take the tax-free cash');
    expect(planSummary({ eventType: 'dc_small_pot', triggerValue: 60, params: {} }))
      .toBe('Small pot lump sum at 60: the whole pot in one payment, a quarter of it tax-free');
  });
});

describe('under each pot in Pensions', () => {
  it('adds a small pot lump sum (FAT-160): just an age', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at()}/pensions`, fake);
    const box = await plansBox();
    fireEvent.click(box.getByRole('button', { name: 'Add withdrawal' }));
    pick('Type', 'Small pot');
    expect(card().queryByRole('group', { name: 'Crystallise when it starts' })).toBeNull();
    expect(card().queryByLabelText(/Ends at age/)).toBeNull();
    expect(card().getByText('Small pot: the whole pot as one lump sum, 25% tax-free; up to three in a lifetime.')).toBeTruthy();
    set('Starts at age', '61');
    saveForm();
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      eventType: 'dc_small_pot', dcPensionId: pot.id, triggerKind: 'age', triggerValue: 61, params: {},
    })));
    expect(await card().findByText('Small pot lump sum at 61: the whole pot in one payment, a quarter of it tax-free')).toBeTruthy();
  });

  it('the base scenario has withdrawals too: adds a drawdown plan', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at()}/pensions`, fake);
    const box = await plansBox();
    expect(box.getByText('None in Base.')).toBeTruthy();
    fireEvent.click(box.getByRole('button', { name: 'Add withdrawal' }));
    expect(within(card().getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Drawdown' }).getAttribute('aria-pressed')).toBe('true');
    set('Starts at age', '60');
    set(/^Ends at age/, '75');
    set(/^Income a year/, '20,000');
    pick('Increases', 'Fixed rate');
    set('Increase a year', '2');
    saveForm();
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      scenarioId: base.id, eventType: 'dc_drawdown', personId: ann.id, dcPensionId: pot.id, triggerKind: 'age', triggerValue: 60,
      params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 20_000, endAge: 75, increase: 'fixed', increaseRate: 0.02 },
    });
    expect(await screen.findByText('Drawdown from 60: crystallise the whole pot, then £20,000 a year to 75, rising 2% a year')).toBeTruthy();
  });

  it('UFPLS and tax-free cash only show just their own fields', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at()}/pensions`, fake);
    fireEvent.click((await plansBox()).getByRole('button', { name: 'Add withdrawal' }));
    pick('Type', 'Lump sums (UFPLS)');
    expect(card().queryByRole('group', { name: 'Crystallise when it starts' })).toBeNull();
    set('Starts at age', '57');
    set('Amount a year', '10000');
    saveForm();
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'dc_ufpls', triggerValue: 57, params: { annualAmount: 10_000, endAge: null, increase: 'none', increaseRate: null } });

    await waitFor(() => expect(card().queryByRole('form')).toBeNull());
    fireEvent.click(card().getByRole('button', { name: 'Add withdrawal' }));
    pick('Type', 'Tax-free cash only');
    expect(card().queryByLabelText(/Ends at age/)).toBeNull();
    expect(card().queryByLabelText(/Income a year/)).toBeNull();
    expect(card().queryByLabelText('Amount a year')).toBeNull();
    expect(within(card().getByRole('group', { name: 'Crystallise when it starts' })).queryByRole('button', { name: 'None' })).toBeNull();
    set('Starts at age', '58');
    pick('Crystallise when it starts', 'An amount');
    set('Amount to crystallise', '40000');
    saveForm();
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(2));
    expect(fake.db.scenarioEvents[1]).toMatchObject({ eventType: 'dc_tfc_only', triggerValue: 58, params: { crystallise: 'amount', crystalliseAmount: 40_000 } });
  });

  it('says what’s wrong and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at()}/pensions`, fake);
    fireEvent.click((await plansBox()).getByRole('button', { name: 'Add withdrawal' }));
    set('Starts at age', '60');
    set(/^Ends at age/, '55');
    pick('Crystallise when it starts', 'None');
    pick('Increases', 'Fixed rate');
    const form = () => within(card().getByRole('form'));
    saveForm();
    expect(await form().findByText('Enter the income a year, or something to crystallise')).toBeTruthy();
    expect(form().getByText('Enter the increase')).toBeTruthy();
    expect(form().getByText('The end age can’t be before the start age')).toBeTruthy();
    set('Starts at age', '30');
    saveForm();
    expect(await form().findByText('The start age must be 40 or more')).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });

  it('edits and deletes a plan', async () => {
    const plan = drawdown();
    const fake = fakeRepository(data({ scenarioEvents: [plan] }));
    renderCashFlow(`${at()}/pensions`, fake);
    const summary = 'Drawdown from 60: crystallise the whole pot, then £20,000 a year';
    fireEvent.click((await plansBox()).getByRole('button', { name: `Edit ${summary}` }));
    expect((card().getByLabelText(/^Income a year/) as HTMLInputElement).value).toBe('20000');
    set(/^Income a year/, '25000');
    saveForm();
    await waitFor(() => expect(fake.db.scenarioEvents[0].params).toMatchObject({ annualIncome: 25_000 }));
    expect(fake.db.scenarioEvents[0].id).toBe(plan.id);

    fireEvent.click(await card().findByRole('button', { name: 'Edit Drawdown from 60: crystallise the whole pot, then £25,000 a year' }));
    fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Delete' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('It’s removed from Base only.');
    fireEvent.click(screen.getByRole('button', { name: 'Delete withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('each scenario has its own plans', async () => {
    renderCashFlow(`${at(early)}/pensions`, data({ scenarioEvents: [drawdown(base)] }));
    const box = await plansBox('Retire early');
    expect(box.getByText('None in Retire early.')).toBeTruthy();
    fireEvent.click(within(box.getByRole('group', { name: 'Scenario' })).getByRole('button', { name: 'Base' }));
    expect(card().getByText(/^Drawdown from 60/)).toBeTruthy();
  });

  it('deleting the pot says its withdrawals go too, and removes them', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [drawdown(base), drawdown(early)] }));
    renderCashFlow(`${at()}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('with its withdrawals in every scenario');
    fireEvent.click(screen.getByRole('button', { name: 'Delete pension' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });
});

describe('in the year drill-down', () => {
  const run = () => project(
    { caseRecord: model, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], incomes: [], dcPensions: [pot] },
    { id: base.id, caseId: model.id, isBase: true, events: [drawdown()] }, { overrides: [] },
  ).years[0];

  it('drawdown income is taxed pension income; the tax-free cash is tax-free', () => {
    const y = run();
    const rows = incomeSourceRows(y, [], [ann]);
    expect(rows.map((r) => [r.category, r.description, r.amount, r.treatment.label])).toEqual([
      ['Tax-free cash', 'Acme SIPP', 50_000, 'Tax-free'],
      ['DC pension', 'Acme SIPP', 20_000, 'Income tax · pension, no NI'],
    ]);
    expect(nonSavingsText(y, rows, ann.id)).toBe('DC pension £20,000 = £20,000 non-savings income');
    expect(taxBandPicture(y, rows, ann.id)!.taxFreeParts).toEqual([{ label: 'Tax-free cash, Acme SIPP', amount: 50_000 }]);
  });

  it('counts withdrawals in gross income, and only the cash reserves as saved', () => {
    // 70,000 in, less (20,000 − 12,570) × 20% = 1,486 tax: 68,514 saved
    expect(yearCash(run())).toEqual({ gross: 70_000, tax: 1_486, net: 68_514, kept: 0, keptIn: 'cash accounts', reinvested: 0, saved: 68_514, drawn: 0, paidIn: 0, accountsPaid: 0, topUps: 0, lisaPaid: 0, lisaCharge: 0, subscribed: 0, inflows: 0 });
  });

  it('shows the year on the Summary and the pot’s card', async () => {
    renderCashFlow(`${at()}/years/2026`, data({ scenarioEvents: [drawdown()] }));
    const summary = await findSurplusCard();
    expect(summary.getByText('£70,000')).toBeTruthy();
    expect(summary.getAllByText('+£68,514').map((e) => e.tagName)).toEqual(['P', 'SPAN']); // the headline figure and the last row
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('group', { name: 'Ann’s Acme SIPP' }));
    // 200,000 − 70,000 = 130,000 × 1.05 = 136,500, all of it crystallised
    expect(card.getByText('Fully crystallised')).toBeTruthy();
    // the £70,000 out: £50,000 tax-free cash on crystallising, and £20,000 income
    expect(card.getByText('Income drawn this year').nextSibling!.textContent).toBe('£20,000');
    expect(card.getByText('Tax-free cash this year').nextSibling!.textContent).toBe('£50,000');
    expect(card.getByText('Tax-free cash taken').nextSibling!.textContent).toBe('£50,000 in 2026/27');
    expect(card.getAllByText('£136,500').length).toBeGreaterThanOrEqual(1);
  });
});
