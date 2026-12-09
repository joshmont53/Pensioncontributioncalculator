// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { investmentSummary, saleSummary } from '../src/app/cashflow/investments';
import { saleYearLabel } from '../src/app/cashflow/components/InvestmentSales';
import { incomeSourceRows } from '../src/app/cashflow/drilldown';
import { fakeRepository, makeCase, makeClient, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-89: general investment accounts in the Assets section, their sales in the open scenario, and their dividends
// in the year drill-down.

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
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sale = (params: Record<string, unknown>, firstYear: number, investmentId: string) =>
  makeScenarioEvent(base, { eventType: 'investment_sale', investmentId, triggerKind: 'tax_year', triggerValue: firstYear, params: { sell: 'amount', amount: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params } });

describe('helpers', () => {
  it('summarise an investment and a sale', () => {
    expect(investmentSummary(makeInvestment(model, ann.id, { yieldRate: 0.02 }), [ann, bob]))
      .toBe('£100,000 (1 June 2026) · base cost £80,000 · growth at the investment return setting · 2% yield, reinvested · Ann Smith');
    expect(investmentSummary(makeInvestment(model, ann.id, { growthRate: 0.06, annualCharge: 0.005, incomeTreatment: 'distribute', yieldRate: 0.03, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] }), [ann, bob]))
      .toBe('£100,000 (1 June 2026) · base cost £80,000 · growth 6% a year · 3% yield, paid out · 0.5% charges · Joint: Ann Smith 50%, Bob Smith 50%');
    expect(saleSummary(sale({ amount: 10_000 }, 2027, 'i'))).toBe('Sell £10,000 in 2027/28');
    expect(saleSummary(sale({ amount: 10_000, endTaxYear: 2030, increase: 'cpi' }, 2027, 'i'))).toBe('Sell £10,000 a year, 2027/28 to 2030/31, rising with CPI');
    expect(saleSummary(sale({ sell: 'all' }, 2030, 'i'))).toBe('Sell everything in 2030/31');
  });
});

describe('the Assets section', () => {
  it('adds a joint general investment account', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add investment account' }));
    set('Provider or account name', 'Share portfolio');
    set('Owner', 'joint');
    set('Ann Smith’s share (%)', '60');
    set('Value (£)', '150,000');
    set('Base cost (£)', '90000');
    set('Yield (% a year, optional)', '2.5');
    set('Income', 'distribute');
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add investment' }));
    await waitFor(() => expect(fake.db.investments).toHaveLength(1));
    expect(fake.db.investments[0]).toMatchObject({
      name: 'Share portfolio', wrapper: 'gia', value: 150_000, valueAsAt: '2026-06-01', baseCost: 90_000, growthRate: null, annualCharge: null,
      yieldRate: 0.025, incomeTreatment: 'distribute', owners: [{ personId: ann.id, share: 0.6 }, { personId: bob.id, share: expect.closeTo(0.4, 9) }],
    });
    const row = await screen.findByRole('listitem', { name: 'Share portfolio investment account' });
    expect(row.textContent).toContain('GIA');
    expect(row.textContent).toContain('Joint');
  });

  it('a base cost is needed', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add investment account' }));
    set('Provider or account name', 'Share portfolio');
    set('Owner', ann.id);
    set('Value (£)', '150000');
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add investment' }));
    expect(await screen.findByText('Enter the base cost')).toBeTruthy();
    expect(fake.db.investments).toHaveLength(0);
  });

  it('adds a yearly sale in the open scenario, and deletes it', async () => {
    const inv = makeInvestment(model, ann.id);
    const fake = fakeRepository(data({ investments: [inv] }));
    renderCashFlow(`${at}/assets`, fake);
    const sales = await screen.findByRole('group', { name: `Sales from Share portfolio in ${base.name}` });
    expect(sales.textContent).toContain('None: the investment just grows.');
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    set('First tax year', '2027');
    set('Last tax year', '2030');
    set('Amount (£)', '12,000');
    set('Increases', 'cpi');
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'investment_sale', scenarioId: base.id, investmentId: inv.id, triggerKind: 'tax_year', triggerValue: 2027,
      params: { sell: 'amount', amount: 12_000, endTaxYear: 2030, increase: 'cpi', increaseRate: null },
    });
    const item = await screen.findByRole('listitem', { name: 'Sell £12,000 a year, 2027/28 to 2030/31, rising with CPI' });
    fireEvent.click(within(item).getByRole('button', { name: /^Delete/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('picks the years from dropdowns showing the owners’ ages on 6 April', async () => {
    const fake = fakeRepository(data({ investments: [makeInvestment(model, ann.id)] }));
    renderCashFlow(`${at}/assets`, fake);
    const sales = await screen.findByRole('group', { name: /^Sales from Share portfolio/ });
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    const first = screen.getByLabelText('First tax year') as HTMLSelectElement;
    const last = screen.getByLabelText('Last tax year') as HTMLSelectElement;
    expect(first.tagName).toBe('SELECT');
    // Ann (born 15 June 1975) is 51 on 6 April 2027; Bob isn't an owner, so his age isn't shown
    expect([...first.options].map((o) => o.text)).toContain('2027/28 · Ann 51');
    expect(last.value).toBe('');
    expect(last.options[0].text).toBe('Once only');
    set('Amount (£)', '5000');
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ triggerValue: Number(first.options[0].value), params: { endTaxYear: null } });
  });

  it('a year label leaves out owners without a date of birth', () => {
    expect(saleYearLabel(2030, [{ firstName: 'Ann', dateOfBirth: '1975-06-15' }, { firstName: 'Bob', dateOfBirth: '1973-02-01' }])).toBe('2030/31 · Ann 54, Bob 57');
    expect(saleYearLabel(2030, [{ firstName: 'Cat', dateOfBirth: null }])).toBe('2030/31');
  });

  it('the last year can’t be before the first', async () => {
    const fake = fakeRepository(data({ investments: [makeInvestment(model, ann.id)] }));
    renderCashFlow(`${at}/assets`, fake);
    const sales = await screen.findByRole('group', { name: /^Sales from Share portfolio/ });
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    set('First tax year', '2030');
    set('Last tax year', '2028');
    set('Amount (£)', '1000');
    fireEvent.click(within(sales).getByRole('button', { name: 'Add sale' }));
    expect(await screen.findByText('The last year can’t be before the first')).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });

  it('deleting the investment deletes its sales', async () => {
    const inv = makeInvestment(model, ann.id);
    const fake = fakeRepository(data({ investments: [inv], scenarioEvents: [sale({ sell: 'all' }, 2030, inv.id)] }));
    await fake.repo.investments.delete(inv.id);
    expect(fake.db.investments).toHaveLength(0);
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('the year drill-down', () => {
  it('shows each owner’s dividends as income', () => {
    const p = project(
      {
        caseRecord: model, people: [ann, bob], profiles, incomes: [],
        investments: [makeInvestment(model, ann.id, { growthRate: 0.05, yieldRate: 0.02, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] })],
      },
      { id: base.id, caseId: model.id, isBase: true, events: [] },
      { overrides: [] },
    );
    const rows = incomeSourceRows(p.years[0], []);
    expect(rows.map((r) => [r.personId, r.category, r.description, r.amount, r.escalation])).toEqual([
      [ann.id, 'Dividends (investments)', 'Share portfolio (joint, 50% share)', 1_000, 'Yield 2%, reinvested'],
      [bob.id, 'Dividends (investments)', 'Share portfolio (joint, 50% share)', 1_000, 'Yield 2%, reinvested'],
    ]);
    expect(rows[0].treatment.tone).toBe('dividend');
  });
});
