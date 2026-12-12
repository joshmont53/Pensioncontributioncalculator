// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { investmentSummary, saleSummary } from '../src/app/cashflow/investments';
import { saleYearLabel } from '../src/app/cashflow/components/InvestmentSales';
import { capitalSourceRows, incomeSourceRows } from '../src/app/cashflow/drilldown';
import { chartRows, yearSummary } from '../src/app/cashflow/projection';
import { fakeRepository, makeCase, makeClient, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, dialog, openAsset, pick, pills, pressed, renderAssetForm, set } from './cashflow/assetPanel';
import { InvestmentForm } from '../src/app/cashflow/components/InvestmentForm';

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
const asset = { caseId: model.id, clientId: household.id, valuationDate: '2026-06-01', people: [ann, bob], label: 'Add investment account' };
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
    const f = renderAssetForm((p) => <InvestmentForm {...asset} {...p} />);
    expect(pressed('Account type')).toBe('General account');
    set('Name', 'Share portfolio');
    pick('Owner', 'Joint');
    set('Ann’s share', '60');
    set('Value', '150,000');
    set('Base cost', '90000');
    expect((screen.getByLabelText(/^Growth a year/) as HTMLInputElement).placeholder).toBe('The investment return setting');
    set(/^Income yield/, '2.5');
    pick('Income', 'Paid out to cash');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({
      name: 'Share portfolio', wrapper: 'gia', value: 150_000, valueAsAt: '2026-06-01', baseCost: 90_000, growthRate: null, annualCharge: null,
      yieldRate: 0.025, incomeTreatment: 'distribute', owners: [{ personId: ann.id, share: 0.6 }, { personId: bob.id, share: expect.closeTo(0.4, 9) }],
    });
  });

  it('a base cost is needed', async () => {
    const f = renderAssetForm((p) => <InvestmentForm {...asset} {...p} />);
    set('Name', 'Share portfolio');
    pick('Owner', 'Ann');
    set('Value', '150000');
    f.save();
    expect(await screen.findByText('Enter the base cost')).toBeTruthy();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it('a preset fills the fields (the Add asset page’s product)', () => {
    renderAssetForm((p) => <InvestmentForm {...asset} {...p} preset={{ wrapper: 'isa', name: 'Bob’s ISA' }} />);
    expect(pressed('Account type')).toBe('Stocks and shares ISA');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Bob’s ISA');
    expect(pills('Owner')).toEqual(['Ann', 'Bob']);
  });

  it('a saved account’s type can’t change', async () => {
    renderCashFlow(`${at}/assets`, data({ investments: [makeInvestment(model, ann.id)] }));
    await openAsset('Open Share portfolio, Ann');
    const types = within(dialog().getByRole('group', { name: 'Account type' })).getAllByRole('button') as HTMLButtonElement[];
    expect(types.filter((b) => !b.disabled).map((b) => b.textContent)).toEqual(['General account']);
  });

  it('adds a yearly sale in the open scenario, and deletes it', async () => {
    const inv = makeInvestment(model, ann.id);
    const fake = fakeRepository(data({ investments: [inv] }));
    renderCashFlow(`${at}/assets`, fake);
    await openAsset('Open Share portfolio, Ann');
    const sales = card('Sales in each scenario');
    expect(sales.getByText(`None in ${base.name}: the investment just grows.`)).toBeTruthy();
    fireEvent.click(sales.getByRole('button', { name: 'Add sale' }));
    set('First tax year', '2027');
    set(/^Last tax year/, '2030');
    set('Amount a year', '12,000');
    pick('Increases', 'CPI');
    fireEvent.click(within(sales.getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'investment_sale', scenarioId: base.id, investmentId: inv.id, triggerKind: 'tax_year', triggerValue: 2027,
      params: { sell: 'amount', amount: 12_000, endTaxYear: 2030, increase: 'cpi', increaseRate: null },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Sell £12,000 a year, 2027/28 to 2030/31, rising with CPI' }));
    fireEvent.click(within(card('Sales in each scenario').getByRole('form')).getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete sale' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('picks the years from dropdowns showing the owners’ ages on 6 April', async () => {
    const fake = fakeRepository(data({ investments: [makeInvestment(model, ann.id)] }));
    renderCashFlow(`${at}/assets`, fake);
    await openAsset('Open Share portfolio, Ann');
    const sales = card('Sales in each scenario');
    fireEvent.click(sales.getByRole('button', { name: 'Add sale' }));
    const first = screen.getByLabelText('First tax year') as HTMLSelectElement;
    const last = screen.getByLabelText(/^Last tax year/) as HTMLSelectElement;
    expect(first.tagName).toBe('SELECT');
    // Ann (born 15 June 1975) is 51 on 6 April 2027; Bob isn't an owner, so his age isn't shown
    expect([...first.options].map((o) => o.text)).toContain('2027/28 · Ann 51');
    expect(last.value).toBe('');
    expect(last.options[0].text).toBe('Once only');
    set('Amount a year', '5000');
    fireEvent.click(within(sales.getByRole('form')).getByRole('button', { name: 'Save' }));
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
    await openAsset('Open Share portfolio, Ann');
    const sales = card('Sales in each scenario');
    fireEvent.click(sales.getByRole('button', { name: 'Add sale' }));
    set('First tax year', '2030');
    set(/^Last tax year/, '2028');
    set('Amount a year', '1000');
    fireEvent.click(within(sales.getByRole('form')).getByRole('button', { name: 'Save' }));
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

describe('stocks and shares ISAs (FAT-167)', () => {
  it('adds an ISA: no base cost, one owner', async () => {
    const f = renderAssetForm((p) => <InvestmentForm {...asset} {...p} />);
    pick('Account type', 'Stocks and shares ISA');
    expect(screen.queryByLabelText('Base cost')).toBeNull();
    expect(pills('Owner')).toEqual(['Ann', 'Bob']);
    set('Name', 'Vanguard');
    pick('Owner', 'Ann');
    set('Value', '50000');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ name: 'Vanguard', wrapper: 'isa', value: 50_000, owners: [{ personId: ann.id, share: 1 }] });
    expect(f.saved<{ baseCost?: number }>().baseCost).toBeUndefined(); // the repository saves 0
  });

  it('lists an ISA under Investments and bonds', async () => {
    renderCashFlow(`${at}/assets`, data({ investments: [makeInvestment(model, ann.id, { name: 'Vanguard', wrapper: 'isa', baseCost: 0 })] }));
    const row = await screen.findByRole('button', { name: 'Open Vanguard, Ann' });
    expect(row.textContent).toContain('Stocks and shares ISA');
  });

  it('summarises an ISA without a base cost', () => {
    expect(investmentSummary(makeInvestment(model, ann.id, { wrapper: 'isa', baseCost: 0, yieldRate: 0.02 }), [ann, bob]))
      .toBe('£100,000 (1 June 2026) · tax-free · growth at the investment return setting · 2% yield, reinvested · Ann Smith');
  });

  it('shows the yield as tax-free ISA income and a sale with no gain', async () => {
    const inv = makeInvestment(model, ann.id, { name: 'Vanguard', wrapper: 'isa', baseCost: 0, growthRate: 0.05, yieldRate: 0.02 });
    const events = [sale({ amount: 20_000 }, 2026, inv.id)];
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], investments: [inv] }, { id: base.id, caseId: model.id, isBase: true, events }, { overrides: [] });
    const y = p.years[0];
    const income = incomeSourceRows(y, []);
    expect(income.map((r) => [r.personId, r.category, r.amount])).toEqual([[ann.id, 'ISA income', 1_600]]);
    expect(income[0].treatment).toMatchObject({ label: 'Tax-free (ISA)', tone: 'free' });
    expect(capitalSourceRows(y).map((r) => [r.kind, r.proceeds, r.cost, r.gain])).toEqual([['isa', 20_000, null, 0]]);
    expect(y.assets.find((a) => a.investment)?.investment?.sales[0]).toMatchObject({ sold: 20_000, cost: 0, gain: 0 });

    renderCashFlow(`${at}/years/2026`, data({ investments: [inv], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('ISA sale')).toBeTruthy();
    expect(table.getAllByText('Tax-free (ISA)').length).toBeGreaterThanOrEqual(2);
    expect(table.queryByText('Capital gains tax')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Vanguard (stocks and shares ISA)' }));
    expect(card.getByText('start of year; tax-free, no capital gain')).toBeTruthy();
    expect(card.queryByText('Base cost')).toBeNull();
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

  // a joint £100,000 portfolio costing £80,000, £20,000 sold at the start of 2026/27: £16,000 of cost, a £4,000 gain
  const jointSale = () => {
    const inv = makeInvestment(model, ann.id, { growthRate: 0.05, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
    return { inv, events: [sale({ amount: 20_000 }, 2026, inv.id)] };
  };

  it('shows each owner’s share of a sale apart from income, and the chart stacks it outside gross and net', () => {
    const { inv, events } = jointSale();
    const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], investments: [inv] }, { id: base.id, caseId: model.id, isBase: true, events }, { overrides: [] });
    const y = p.years[0];
    expect(capitalSourceRows(y).map((r) => [r.personId, r.description, r.proceeds, r.cost, r.gain])).toEqual([
      [ann.id, 'Share portfolio (joint, 50% share)', 10_000, 8_000, 2_000],
      [bob.id, 'Share portfolio (joint, 50% share)', 10_000, 8_000, 2_000],
    ]);
    expect(incomeSourceRows(y, [])).toEqual([]); // no yield: nothing counted as income
    const [row] = chartRows(p, [ann, bob], 'nominal');
    expect(row).toMatchObject({ gross: 0, tax: 0, net: 0, sales: 20_000 });
    expect(yearSummary(y, [ann, bob], 'nominal')).toMatchObject({ gross: 0, sales: 20_000, saved: 0 });
    expect(chartRows(p, [ann, bob], 'nominal')[1].sales).toBe(0);
  });

  it('lists the sales under the income sources, with the gain and a capital gains tax pill', async () => {
    const { inv, events } = jointSale();
    renderCashFlow(`${at}/years/2026`, data({ investments: [inv], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Asset sales · capital, not income')).toBeTruthy();
    expect(table.getAllByText('Investment sale')).toHaveLength(2);
    expect(table.getAllByText('Capital gains tax')).toHaveLength(2);
    // each £2,000 gain is inside the £3,000 annual exempt amount: no CGT (FAT-91)
    expect(table.getAllByText('Gain £2,000 (cost £8,000); £2,000 of the annual exempt amount; CGT £0')).toHaveLength(2);
    expect(table.getByText('Ann’s capital gains tax')).toBeTruthy();
    expect(table.getAllByText('£2,000 of the £3,000 annual exempt amount used, £1,000 left')).toHaveLength(2);
    expect(table.getByText('Total from asset sales')).toBeTruthy();
    expect(table.getByText('£20,000')).toBeTruthy();
  });

  it('adds investment sales to the chart’s key and table only when there are some', async () => {
    const { inv, events } = jointSale();
    renderCashFlow(at, data({ investments: [inv], scenarioEvents: events }));
    const key = await screen.findByRole('list', { name: 'Key' });
    expect(within(key).getByText('Asset sales (capital)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Cash flow figures' }));
    expect(table.getByRole('columnheader', { name: 'Asset sales' })).toBeTruthy();
    cleanup();
    renderCashFlow(at, data({ investments: [inv] }));
    expect(within(await screen.findByRole('list', { name: 'Key' })).queryByText('Asset sales (capital)')).toBeNull();
  });

  it('shows an account in the year it’s sold in full, then not once it’s nil', async () => {
    const inv = makeInvestment(model, ann.id);
    const events = [sale({ sell: 'all' }, 2027, inv.id)];
    renderCashFlow(`${at}/years/2027`, data({ investments: [inv], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    expect(await screen.findByRole('region', { name: 'Share portfolio (general investment account)' })).toBeTruthy();
    cleanup();
    renderCashFlow(`${at}/years/2028`, data({ investments: [inv], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    expect(await screen.findByText('Not shown, as they were nil all year (sold or used up in an earlier year): Share portfolio.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Share portfolio (general investment account)' })).toBeNull();
  });
});
