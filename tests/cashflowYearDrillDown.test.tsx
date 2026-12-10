// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { escalationText, incomeSourceRows, inflowRows, nonSavingsText } from '../src/app/cashflow/drilldown';
import { formatPounds } from '../src/app/format';
import { makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { currentPath, currentSearch, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-60: the year drill-down. Every figure it shows must be the engine's.
// Hand-worked 2026/27 figures: Ann's £60,000 salary pays income tax £11,432
// (£37,700 at 20% + £9,730 at 40%) and NI £3,210.60; Bob's £20,000 of
// self-employment receipts (no expenses claimed) less the £1,000 trading
// allowance is £19,000 profit: income tax £1,286 and Class 4 £385.80.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd salary', amount: 60_000 });
const trade = makeIncome(model, bob.id, { incomeType: 'self_employment', description: 'Joinery', amount: 20_000, escalationType: 'earnings', selfEmployment: { usesTradingAllowance: true } });
const gift = makeIncome(model, bob.id, { incomeType: 'gift_received', description: null, amount: 5_000, frequency: 'one_off', startTaxYear: 2026, escalationType: 'none' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [household], people: [ann, bob], cases: [model], scenarios: [base], incomes: [salary, trade, gift], profiles, ...over,
});
const engine = () => project({ caseRecord: model, people: [ann, bob], profiles, incomes: [salary, trade, gift] }, { id: base.id, caseId: model.id }, { overrides: [] });
const yearAt = (y: number, query = '') => `/cash-flow/cases/${model.id}/scenarios/${base.id}/years/${y}${query}`;

async function open(y = 2026, query = '') {
  renderCashFlow(yearAt(y, query), data());
  await screen.findByRole('tablist', { name: 'Year detail' });
}
const card = (title: string) => within(screen.getByRole('region', { name: title }));
/** Label → value pairs of a card's rows. */
const values = (title: string) => card(title).getAllByText(/^[−+-]?£[\d,.]+$/).map((e) => e.textContent);

describe('what the drill-down shows, from the engine', () => {
  const p = engine();
  const y = p.years[0];

  it('a row per income line, with its type, treatment and escalation; the gift apart, as it isn’t income (FAT-99)', () => {
    const rows = incomeSourceRows(y, [salary, trade, gift]);
    expect(rows.map((r) => [r.category, r.description, r.amount, r.treatment.label, r.escalation])).toEqual([
      ['Employment (PAYE)', 'Acme Ltd salary', 60_000, 'Income tax · earned', 'Salary growth 3.5%'],
      ['Self-employment', 'Joinery', 20_000, 'Income tax · trading', 'Average earnings 3.5%'],
    ]);
    const inflows = inflowRows(y, [salary, trade, gift]);
    expect(inflows.map((r) => [r.category, r.description, r.amount, r.treatment.label])).toEqual([['Gift received', '—', 5_000, 'Tax-free']]);
    // each row is an audit line
    for (const r of [...rows, ...inflows]) expect(y.lines.find((l) => l.id === r.lineId)!.amount).toBe(r.amount);
  });

  it('lists the inflows in a year with DB pension and annuity income, which they don’t need', () => {
    const withDb = { ...y, lines: [...y.lines, { id: '2026:income:db-pension:scheme', category: 'income' as const, personId: ann.id, dbPensionId: 'scheme', amount: 1, label: 'DB pension', explanation: '' }] };
    expect(inflowRows(withDb, [salary, trade, gift]).map((r) => r.category)).toEqual(['Gift received']);
  });

  it('describes escalation with the year’s rate, or the fixed rate', () => {
    expect(escalationText({ escalationType: 'cpi', escalationRate: null }, { ...y.economic, cpi: 0.031 })).toBe('CPI 3.1%');
    expect(escalationText({ escalationType: 'fixed', escalationRate: 0.025 }, y.economic)).toBe('Fixed 2.5%');
  });

  it('spells out non-savings income, after the trading allowance', () => {
    const rows = incomeSourceRows(y, [salary, trade, gift]);
    expect(nonSavingsText(y, rows, bob.id)).toBe('Trading profit £19,000 = £19,000 non-savings income');
    expect(nonSavingsText(y, rows, ann.id)).toBe('Employment £60,000 = £60,000 non-savings income');
  });
});

describe('the drill-down screen', () => {
  it('is reached from the selected year under the chart, and goes back with that year still selected', async () => {
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${base.id}`, data());
    await screen.findByRole('heading', { name: 'Cash flow' });
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    fireEvent.click(screen.getByRole('button', { name: '2030/31' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Selected year 2030/31' })).getByRole('button', { name: 'Full drill-down' }));
    await screen.findByRole('tablist', { name: 'Year detail' });
    expect(currentPath()).toBe(yearAt(2030));
    expect(screen.getByRole('heading', { name: '2030/31' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to cash flow' }));
    await screen.findByRole('region', { name: 'Selected year 2030/31' });
    expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}`);
    expect(currentSearch()).toBe('?year=2030');
  });

  it('steps to the previous and next year beside the title, as far as the projection goes', async () => {
    await open(2026, '?money=real');
    expect((screen.getByRole('button', { name: 'Previous year' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
    await screen.findByRole('heading', { name: '2027/28' });
    expect(currentPath()).toBe(yearAt(2027));
    expect(currentSearch()).toBe('?money=real');
    fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
    await screen.findByRole('heading', { name: '2026/27' });

    cleanup();
    const last = engine().years.at(-1)!.year;
    await open(last);
    expect((screen.getByRole('button', { name: 'Next year' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Previous year' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('heads the page with the year, household, scenario and ages', async () => {
    await open();
    expect(screen.getByRole('heading', { name: '2026/27' })).toBeTruthy();
    expect(screen.getByText('Smith household · Base · Ann aged 45, Bob aged 48')).toBeTruthy();
  });

  it('Summary: gross, tax and NI, net and the surplus saved, as the engine has them', async () => {
    await open();
    const h = engine().years[0].household;
    expect(values('Net income vs outflows')).toEqual([
      formatPounds(h.externalIncome), `-${formatPounds(h.tax)}`, formatPounds(h.externalIncome - h.tax), `+${formatPounds(h.capitalInflows)}`, '-£0',
      `+${formatPounds(h.assetContributions)}`, formatPounds(h.assetContributions),
    ]);
    // £80,000 gross (Bob's £5,000 gift isn't income, FAT-99); tax £11,432 + £3,210.60 + £1,286 + £385.80 = £16,314.40
    expect(values('Net income vs outflows').slice(0, 3)).toEqual(['£80,000', '-£16,314', '£63,686']);
    // Bob's gift is paid into the reserve, so the surplus is £63,686 + £5,000 (FAT-99)
    expect(values('Net income vs outflows')[3]).toBe('+£5,000');
    expect(card('Net income vs outflows').getByText('Gifts, inheritances and payouts')).toBeTruthy();
    expect(card('Surplus / shortfall').getByText('+£68,686')).toBeTruthy();
    expect(card('Surplus / shortfall').getByText(/plus gifts, inheritances and payouts/)).toBeTruthy();
    expect(card('At a glance').getAllByRole('listitem').map((l) => l.textContent)).toContain('Bob: Trading allowance £1,000. Taken off self-employment receipts marked “no expenses claimed”, leaving taxable profit of £19,000.00.');
    expect(card('At a glance').getAllByRole('listitem').map((l) => l.textContent)).toContain('Ann: Employee National Insurance is worked out on the year’s earnings as a whole. Payroll works it out each pay period, so a year with uneven pay (a large bonus month, or a job starting part-way through the year) can come out differently.');
  });

  it('Income detail: the sources table, every amount an audit line', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const table = within(screen.getByRole('table', { name: 'Income sources' }));
    const bodyRows = table.getAllByRole('row').slice(1);
    expect(bodyRows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['AAnn', 'Employment (PAYE)', 'Acme Ltd salary', '£60,000', 'Income tax · earned', 'Salary growth 3.5%'],
      ['BBob', 'Self-employment', 'Joinery', '£20,000', 'Income tax · trading', 'Average earnings 3.5%'],
      ['Total gross income', '£80,000', '', ''],
      ['Inflows · not income'],
      ['BBob', 'Gift received', '—', '£5,000', 'Tax-free', 'Into the cash reserve'],
      ['Total inflows', '£5,000', '', ''],
    ]);
  });

  it('Income detail: a tax card for each person, and combined', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const tax = card('Total tax liability');
    expect(tax.getByText('Ann — gross £60,000')).toBeTruthy();
    expect(tax.getByText('Employment £60,000 = £60,000 non-savings income')).toBeTruthy();
    const basic = tax.getAllByText('Basic rate (20%)').map((e) => e.parentElement!.textContent);
    expect(basic).toEqual(['Basic rate (20%)on £37,700£7,540', 'Basic rate (20%)on £6,430£1,286']);
    expect(tax.getByText('Higher rate (40%)').parentElement!.textContent).toBe('Higher rate (40%)on £9,730£3,892');
    expect(tax.getByText('Class 1 (8% / 2%)').parentElement!.textContent).toBe('Class 1 (8% / 2%)employee, on earnings £60,000£3,211');
    expect(tax.getByText('Bob — gross £20,000')).toBeTruthy();
    expect(tax.getByText('Trading profit £19,000 = £19,000 non-savings income')).toBeTruthy();
    expect(tax.getByText('Class 4 (6% / 2%)').parentElement!.textContent).toBe('Class 4 (6% / 2%)self-employed, on profits £19,000£386');
    expect(tax.getByText('Combined tax liability').parentElement!.textContent).toBe('Combined tax liability£16,314');
    expect(card('Net income summary').getByText('In your bank')).toBeTruthy();
  });

  it('the later tabs say which phase brings them', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Outflow detail/ }));
    expect(screen.getByRole('tabpanel', { name: 'Outflow detail' }).textContent).toBe('Spending, debts and commitments arrive in Phase 4.');
    fireEvent.click(screen.getByRole('tab', { name: /Inheritance/ }));
    expect(screen.getByRole('tabpanel', { name: 'Inheritance' }).textContent).toBe('Estates and inheritance tax arrive in Phase 8.');
  });

  it('in today’s money, every amount is divided by the year’s CPI index', async () => {
    await open(2030, '?money=real');
    const y = engine().years.find((x) => x.year === 2030)!;
    expect(screen.getByText(/Today’s money \(inflation-adjusted to 2026\/27 prices\)/)).toBeTruthy();
    expect(values('Net income vs outflows')[0]).toBe(formatPounds(y.household.externalIncome / y.cpiIndex));
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const first = within(within(screen.getByRole('table', { name: 'Income sources' })).getAllByRole('row')[1]).getAllByRole('cell')[3].textContent;
    expect(first).toBe(formatPounds(y.lines.find((l) => l.incomeId === salary.id)!.amount / y.cpiIndex));
  });

  it('switches between the money of each year and today’s money on the page, keeping the tab', async () => {
    await open(2030);
    const y = engine().years.find((x) => x.year === 2030)!;
    const money = within(screen.getByRole('group', { name: 'Money' }));
    expect(money.getByRole('button', { name: 'Money of each year' }).getAttribute('aria-pressed')).toBe('true');
    expect(values('Net income vs outflows')[0]).toBe(formatPounds(y.household.externalIncome));
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    fireEvent.click(money.getByRole('button', { name: 'Today’s money' }));
    expect([currentPath(), currentSearch()]).toEqual([yearAt(2030), '?money=real']);
    expect(screen.getByRole('tab', { name: /Income detail/ }).getAttribute('aria-selected')).toBe('true');
    expect(card('Total tax liability').getByText('Combined tax liability').parentElement!.textContent).toBe(`Combined tax liability${formatPounds(y.household.tax / y.cpiIndex)}`);
    fireEvent.click(money.getByRole('button', { name: 'Money of each year' }));
    expect([currentPath(), currentSearch()]).toEqual([yearAt(2030), '']);
    expect(card('Total tax liability').getByText('Combined tax liability').parentElement!.textContent).toBe(`Combined tax liability${formatPounds(y.household.tax)}`);
  });

  it('a year outside the projection says so', async () => {
    renderCashFlow(yearAt(2200), data());
    expect(await screen.findByText('This year isn’t in the projection')).toBeTruthy();
  });
});
