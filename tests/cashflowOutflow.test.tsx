// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { taxYearLabel } from '@calc/core/cashflow';
import { barRow, chartRows, scenarioProjection } from '../src/app/cashflow/projection';
import { debtAndCommitments, madeByModel, outflowByCategory, outflowRows, outflowTotals, yearLeft } from '../src/app/cashflow/outflow';
import { formatPounds } from '../src/app/format';
import { makeBond, makeCase, makeClient, makeContribution, makeIncome, makeLiability, makeOutgoing, makePerson, makePolicy, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-105: the drill-down's Outflow tab (board DrillOutflow) and spending and the shortfall on the main chart (board
// CashFlow). Every figure is the engine's: the rows add up to the year's outgoings, the model's moves are the cash
// reserves', and the chart's line and segments are the household's figures.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1981-03-10', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1979-08-02', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id, { name: 'Base', isBase: true });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
const job = makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 50_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } });
const food = makeOutgoing(model, { description: 'Food and groceries', category: 'living_costs', isEssential: true, amount: 16_000 });
const holidays = makeOutgoing(model, { description: 'Holidays', category: 'living_costs', isEssential: false, amount: 12_000 });
const car = makeOutgoing(model, {
  kind: 'one_off', description: 'Replace the car', category: 'asset_purchases', isEssential: true, personId: bob.id, amount: 42_000, frequency: 'once',
  startKind: 'tax_year', startTaxYear: 2030, escalationType: 'none',
});
const loan = makeLiability(model, bob.id, { name: 'Car loan', balance: 10_000, monthlyPayment: 300 });
const life = makePolicy(model, bob.id, { premiumAmount: 30, endDate: '2046-04-01' });
// £50 a month to Oxfam with Gift Aid: £600 a year, an Auto row
const oxfam = makeContribution(model, { personId: ann.id, method: 'gift_aid', charityName: 'Oxfam', employeeBasis: 'amount', employeeValue: 50, employeeAmountIsNet: true, frequency: 'monthly' });
const facts = { incomes: [job], outgoings: [food, holidays, car], liabilities: [loan], protectionPolicies: [life], contributions: [oxfam] };
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...facts, ...over,
});
const projection = scenarioProjection({ caseRecord: model, scenario: base, people: [ann, bob], profiles, statePensions: [], dbPensions: [], ...facts, overrides: [] });
const people = [ann, bob];
const at = (y: ProjectionYearNumber) => projection.years.find((x) => x.year === y)!;
type ProjectionYearNumber = number;
const reserves = (y: ReturnType<typeof at>) => y.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));

describe('the outflows, from the engine', () => {
  it('a row per spending item, debt, premium and Gift Aid donor, adding up to the year’s outgoings, every year', () => {
    for (const y of projection.years) {
      const rows = outflowRows(y, people, []);
      expect(outflowTotals(rows).all).toBeCloseTo(y.household.outgoings, 6);
    }
  });

  it('2026/27: spending first (essential, then discretionary), then the Auto rows, largest first', () => {
    const y = at(2026);
    const rows = outflowRows(y, people, []);
    expect(rows.map((r) => [r.who, r.category, r.description, r.type])).toEqual([
      ['Joint', 'Living costs', 'Food and groceries', 'Essential'],
      ['Joint', 'Living costs', 'Holidays', 'Discretionary'],
      ['Bob', 'Debt repayment', 'Car loan', 'Auto'],
      ['Ann', 'Gifts and support', 'Gift Aid donations', 'Auto'],
      ['Bob', 'Insurance premium', y.protection![0].title, 'Auto'],
    ]);
    expect(rows[2].amount).toBeCloseTo(y.household.debtRepayments!, 6);
    expect(rows[3].amount).toBeCloseTo(600, 6);
    expect(rows[4].amount).toBeCloseTo(360, 6);
  });

  it('the one-off car is Bob’s, and essential, in 2030/31', () => {
    const row = outflowRows(at(2030), people, []).find((r) => r.description === 'Replace the car')!;
    expect([row.who, row.category, row.type, row.amount]).toEqual(['Bob', 'Asset purchases', 'Essential', 42_000]);
  });

  it('by category: spending by its category, and debt, premiums and contributions together (always shown)', () => {
    const y = at(2026);
    const cats = outflowByCategory(y, outflowRows(y, people, []));
    expect(cats.map((c) => c.label)).toEqual(['Living costs', 'Gifts and support', 'Debt, premiums, contributions']);
    expect(cats[1].amount).toBeCloseTo(600, 6);
    expect(cats[2].amount).toBeCloseTo(y.household.debtRepayments! + y.household.protectionPremiums!, 6);
  });

  it('made by the model: the cash reserves’ moves, any shortfall not funded, and each person’s tax', () => {
    for (const y of projection.years) {
      const m = madeByModel(y, people);
      const total = (what: string) => m.filter((r) => r.what === what).reduce((t, r) => t + r.amount, 0);
      expect(total('Cash used')).toBeCloseTo(reserves(y).reduce((t, a) => t + a.withdrawals, 0), 6);
      expect(total('Surplus saved')).toBeCloseTo(reserves(y).reduce((t, a) => t + a.contributions, 0), 6);
      expect(total('Discretionary not paid') + total('Essential not paid')).toBeCloseTo(y.household.unfundedShortfall, 6);
      expect(total('Income tax') + total('National Insurance') + total('Student loan repayments')).toBeCloseTo(y.household.tax, 6);
    }
    const car = madeByModel(at(2030), people);
    expect(car.map((r) => r.what)).toContain('Cash used');
    expect(car.find((r) => r.what === 'Income tax')).toMatchObject({ from: 'Cash', to: 'HMRC', why: 'On Ann’s income' });
  });

  it('a couple’s cash is pooled: Bob has no income, so his share comes from Ann’s cash reserve, and nothing is unfunded', () => {
    for (const y of projection.years) expect(y.household.unfundedShortfall).toBe(0);
    const y = at(2026);
    const line = y.lines.find((l) => l.id === `2026:asset:cash-reserve:${ann.id}:shortfall-for:${bob.id}`)!;
    expect(line).toMatchObject({ label: 'Shortfall from cash reserve', personId: ann.id, explanation: 'Towards Bob Smith’s shortfall, which Bob’s own cash reserve couldn’t cover: a couple’s cash is pooled.' });
    expect(reserves(y).find((a) => a.assetId === `cash-reserve:${ann.id}`)!.withdrawals).toBeCloseTo(line.amount, 6);
    expect(madeByModel(y, people).find((r) => r.what === 'Cash used')).toMatchObject({ from: 'Ann’s cash reserve', to: 'Spending', amount: line.amount });
  });

  it('what’s left equals the surplus saved, less what was drawn and what wasn’t funded', () => {
    for (const y of projection.years) {
      const saved = reserves(y).reduce((t, a) => t + a.contributions, 0);
      const drawn = reserves(y).reduce((t, a) => t + a.withdrawals, 0);
      expect(yearLeft(y)).toBeCloseTo(saved - drawn - y.household.unfundedShortfall, 6);
    }
  });

  it('debt and commitments: what’s owed, the next one-off spending, and the premiums', () => {
    const y = at(2026);
    const dc = debtAndCommitments(y, projection.years, people, []);
    const owed = y.liabilities[0].closing;
    expect(dc.debt).toEqual({ lead: `${formatPounds(owed)} owed at the end of the year.`, rest: `Car loan ${formatPounds(owed)}.` });
    expect(dc.commitments).toBe(`Replace the car in ${taxYearLabel(2030)} (£42,000).`);
    expect(dc.premiums).toBe(`£360 this year: ${y.protection![0].title}.`);
    const cleared = projection.years.find((x) => x.liabilities.some((l) => l.opening > 0 && l.closing <= 0.005))!;
    expect(debtAndCommitments(cleared, projection.years, people, []).debt).toEqual({ lead: 'No debt.', rest: 'Car loan is paid off this year.' });
    const after = projection.years.find((x) => x.year > 2046)!;
    expect(debtAndCommitments(after, projection.years, people, []).premiums).toBe(`none this year. ${y.protection![0].title}: last paid ${taxYearLabel(2045)}.`);
  });
});

describe('the main chart’s figures', () => {
  it('spending and tax, drawn from savings and the shortfall are the engine’s, in either basis', () => {
    for (const basis of ['nominal', 'real'] as const) {
      const rows = chartRows(projection, people, basis);
      projection.years.forEach((y, i) => {
        const k = basis === 'real' ? y.cpiIndex : 1;
        const tax = y.people.reduce((t, p) => t + p.tax + (p.capitalGainsTax ?? 0) + (p.lisaWithdrawalCharge ?? 0), 0);
        expect(rows[i].outgoings).toBeCloseTo(y.household.outgoings / k, 6);
        expect(rows[i].spendingAndTax).toBeCloseTo((y.household.outgoings + tax) / k, 6);
        // how far the reserves fell: what passed through them (a surplus, sale proceeds) isn't drawn
        expect(rows[i].drawn).toBeCloseTo(Math.max(0, reserves(y).reduce((t, a) => t + a.opening - a.closing, 0)) / k, 6);
        expect(rows[i].unfunded).toBeCloseTo(y.household.unfundedShortfall / k, 6);
      });
    }
    expect(chartRows(projection, people, 'nominal').find((r) => r.year === 2030)!.drawn).toBeGreaterThan(0);
  });

  it('no bar goes below £0: a bond ending on a death is paid out on that year’s bar, and the tax on its gain comes from it', () => {
    // Bob owns a £1m offshore bond alone (premium £100,000) and dies in 2027/28 earning £60,000: the bond ends, its gain is
    // taxed as his, more than his income, and its value goes to Ann's cash reserve (as on the Roberts case)
    const bobJob = makeIncome(model, bob.id, { incomeType: 'employment', description: 'Job', amount: 60_000, frequency: 'annual', escalationType: 'none', employment: { bonusAmount: 0 } });
    const bond = makeBond(model, bob.id, { wrapper: 'offshore_bond', value: 1_000_000, growthRate: 0.05, premiums: [{ date: '2010-07-01', amount: 100_000, segments: 100 }] });
    const short = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 48 })];
    const p = scenarioProjection({ caseRecord: model, scenario: base, people: [ann, bob], profiles: short, statePensions: [], dbPensions: [], incomes: [bobJob], bonds: [bond], overrides: [] });
    const rows = chartRows(p, people, 'nominal');
    const y = p.years.find((x) => x.year === 2027)!;
    const death = rows.find((r) => r.year === 2027)!;
    // the tax is more than the income, so net income is negative; the bar's net part isn't
    expect(death.net).toBeLessThan(0);
    expect(death.netBar).toBe(0);
    expect(death.withdrawals).toBeCloseTo(y.assets.find((a) => a.bond)!.bond!.paidOutOnDeath!, 6);
    // the bar is still income plus proceeds: the tax is paid from them
    expect(death.netBar + death.salesAfterCgt + death.inflows + death.taxWithCgt).toBeCloseTo(death.gross + death.sales + death.inflows, 6);
    for (const r of rows) for (const v of [r.netBar, r.salesAfterCgt, r.inflows, r.taxWithCgt, r.drawn, r.unfunded, r.spendingAndTax]) expect(v).toBeGreaterThanOrEqual(0);
  });

  it('Simple shows money in as one block and the shortfall in red; Detailed splits it', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data());
    const key = () => within(screen.getByRole('list', { name: 'Key' }));
    await screen.findByRole('list', { name: 'Key' });
    expect(within(screen.getByRole('group', { name: 'Detail' })).getByRole('button', { name: 'Detailed' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(screen.getByRole('group', { name: 'Detail' })).getByRole('button', { name: 'Simple' }));
    expect(key().getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Money in', 'Discretionary not paid', 'Essential not paid', 'Spending and tax']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Detail' })).getByRole('button', { name: 'Detailed' }));
    expect(key().getByText('Net income')).toBeTruthy();
    expect(key().getByText('Drawn from savings')).toBeTruthy();
    expect(key().getByText('Discretionary not paid')).toBeTruthy();
    expect(key().getByText('Essential not paid')).toBeTruthy();
  });

  it('both views draw the same bars: money in is the Detailed parts added up, the shortfall on top', () => {
    for (const basis of ['nominal', 'real'] as const) for (const r of chartRows(projection, people, basis)) {
      const b = barRow(r);
      expect(b.moneyIn).toBeCloseTo(r.netBar + r.salesAfterCgt + r.inflowsBar + r.drawnBar + r.taxWithCgt, 6);
      // money in is income before tax, less what goes straight into plans, plus every inflow and what was drawn from
      // cash, CGT counted once (paid from the sales)
      if (r.net >= r.intoPlans) expect(b.moneyIn).toBeCloseTo(r.gross - r.intoPlans + Math.max(0, r.sales) + r.inflows + r.drawn, 4);
      // only what nothing could fund is red: discretionary, then essential (FAT-195)
      expect(b.shortfall).toBeCloseTo(r.unfunded, 6);
      expect(b.notPaidDiscretionary + b.notPaidEssential).toBeCloseTo(r.unfunded, 6);
    }
  });

  it('a gap funded from cash savings is money in, not red, and the bar reaches the line', () => {
    const rows = chartRows(projection, people, 'nominal');
    const funded = rows.filter((r) => r.drawn > 0 && r.unfunded === 0);
    expect(funded.length).toBeGreaterThan(0);
    for (const r of funded) {
      expect(barRow(r).shortfall).toBe(0);
      expect(barRow(r).moneyIn).toBeGreaterThanOrEqual(r.spendingAndTax - 0.01);
    }
    for (const r of rows.filter((x) => x.unfunded > 0)) expect(barRow(r).moneyIn + barRow(r).shortfall).toBeCloseTo(r.spendingAndTax, 0);
  });

  it('the key and the table show them', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data());
    const key = within(await screen.findByRole('list', { name: 'Key' }));
    for (const k of ['Drawn from savings', 'Discretionary not paid', 'Essential not paid', 'Spending and tax']) expect(key.getByText(k)).toBeTruthy();
    expect(screen.queryByText(/arrives with the Outflow tab/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Cash flow figures' }));
    const heads = table.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads.slice(-4)).toEqual(['Spending and tax', 'Drawn from savings', 'Discretionary not paid', 'Essential not paid']);
    const row2030 = table.getByRole('button', { name: taxYearLabel(2030) }).closest('tr')!;
    const cells = within(row2030).getAllByRole('cell').map((c) => c.textContent);
    const r = chartRows(projection, people, 'nominal').find((x) => x.year === 2030)!;
    const or = (v: number) => (v > 0 ? formatPounds(v) : '—');
    expect(cells.slice(-4)).toEqual([formatPounds(r.spendingAndTax), formatPounds(r.drawn), or(r.unpaidDiscretionary), or(r.unpaidEssential)]);
  });
});

describe('the Outflow tab', () => {
  async function open(y: number) {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}/years/${y}`, data());
    fireEvent.click(await screen.findByRole('tab', { name: /Outflow detail/ }));
    return within(screen.getByRole('tabpanel', { name: 'Outflow detail' }));
  }
  const region = (tab: ReturnType<typeof within>, name: string) => within(tab.getByRole('region', { name }));

  it('the table: who, category, description, type and amount, then the total outflows', async () => {
    const tab = await open(2026);
    const y = at(2026);
    const table = within(tab.getByRole('table', { name: 'Outflows this tax year' }));
    const rows = table.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(rows[0]).toEqual(['Joint', 'Living costs', 'Food and groceries', 'Essential', '£16,000']);
    expect(rows[1]).toEqual(['Joint', 'Living costs', 'Holidays', 'Discretionary', '£12,000']);
    expect(rows[2].slice(0, 4)).toEqual(['Bob', 'Debt repayment', 'Car loan', 'Auto']);
    expect(rows[3]).toEqual(['Ann', 'Gifts and support', 'Gift Aid donations', 'Auto', '£600']);
    expect(rows[4].slice(0, 4)).toEqual(['Bob', 'Insurance premium', y.protection![0].title, 'Auto']);
    expect(rows[5]).toEqual(['Total outflows', formatPounds(y.household.outgoings)]);
  });

  it('cards grouped Essential, Discretionary and Auto, and the blocks with their key', async () => {
    const tab = await open(2026);
    fireEvent.click(within(tab.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    expect(tab.getByRole('region', { name: 'Essential' }).textContent).toContain('Food and groceries');
    expect(tab.getByRole('region', { name: 'Discretionary' }).textContent).toContain('£12,000');
    expect(tab.getByRole('region', { name: 'Auto' }).textContent).toContain('Car loan');
    fireEvent.click(within(tab.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Visual' }));
    expect(tab.getByRole('img', { name: /^Outflow blocks sized by amount: Food and groceries £16,000 and Holidays £12,000 are the largest/ })).toBeTruthy();
    expect(tab.getByText('Block size is the amount. Hover for the figure.')).toBeTruthy();
  });

  it('essential against discretionary, debt and commitments, and by category', async () => {
    const tab = await open(2026);
    const split = region(tab, 'Essential against discretionary');
    expect(split.getByRole('img', { name: 'Essential 57%, discretionary 43%' })).toBeTruthy();
    expect(split.getByText('If money ran short, the discretionary £12,000 is what could be cut first.')).toBeTruthy();
    const dc = region(tab, 'Debt and commitments');
    expect(dc.getByText(/owed at the end of the year\./)).toBeTruthy();
    expect(dc.getByText(/Replace the car in 2030\/31 \(£42,000\)\./)).toBeTruthy();
    expect(dc.getByText(/Protection premiums: £360 this year/)).toBeTruthy();
    const cats = region(tab, 'By category');
    expect(cats.getByText('Debt, premiums, contributions')).toBeTruthy();
  });

  it('made by the model: the shortfall the car makes is drawn from the cash reserves', async () => {
    const tab = await open(2030);
    const table = within(tab.getByRole('table', { name: 'Made by the model this year' }));
    const used = table.getAllByRole('row').find((r) => r.textContent?.startsWith('Cash used'))!;
    const drawn = reserves(at(2030)).reduce((t, a) => t + a.withdrawals, 0);
    expect(within(used).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'Cash used', expect.stringMatching(/’s cash reserve$/), 'Spending', formatPounds(drawn), 'Shortfall funding: income after tax didn’t cover the outflows',
    ]);
    expect(tab.getByText('Things nobody entered as spending: the engine made them to fund the shortfall and pay tax.')).toBeTruthy();
  });

  it('in today’s money, amounts are divided by the year’s CPI index', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}/years/2030?money=real`, data());
    fireEvent.click(await screen.findByRole('tab', { name: /Outflow detail/ }));
    const table = within(screen.getByRole('table', { name: 'Outflows this tax year' }));
    const y = at(2030);
    const food2030 = y.household.spendingItems!.find((i) => i.description === 'Food and groceries')!.amount;
    expect(table.getByText('Food and groceries').closest('tr')!.lastElementChild!.textContent).toBe(formatPounds(food2030 / y.cpiIndex));
  });
});
