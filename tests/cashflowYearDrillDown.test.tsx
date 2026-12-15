// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
/** The value beside a row's label in a card. */
const row = (c: ReturnType<typeof card>, label: string) => c.getByText(label).closest('div')!.lastElementChild!.textContent;
/** The Summary's surplus card (FAT-190): "Surplus and where it went" in a year with no shortfall. */
const surplus = () => card('Surplus and where it went');
/** Opens a card's working (FAT-190: it's folded away until asked for). */
const showWorking = (title: string) => fireEvent.click(card(title).getByRole('button', { name: 'Show working ▾' }));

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

  it('heads the page with the year, its status, the scenario and ages, and six tabs (FAT-190)', async () => {
    await open();
    expect(screen.getByRole('heading', { name: '2026/27' })).toBeTruthy();
    expect(screen.getByText('Surplus, saved')).toBeTruthy();
    expect(screen.getByText('Base · Ann aged 45, Bob aged 48')).toBeTruthy();
    expect(within(screen.getByRole('tablist', { name: 'Year detail' })).getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Summary', 'Income detail', 'Outflow detail', 'Assets & liabilities', 'Inheritance', 'Rates & bands',
    ]);
  });

  it('Summary: gross, tax and NI, net and the surplus saved, as the engine has them', async () => {
    await open();
    const h = engine().years[0].household;
    const s = surplus();
    expect([row(s, 'Gross income'), row(s, 'Tax & NI'), row(s, 'Net income'), row(s, 'Gifts, inheritances and payouts'), row(s, 'Total outflows'), row(s, 'Surplus'), row(s, 'Surplus saved to cash reserve')]).toEqual([
      formatPounds(h.externalIncome), `-${formatPounds(h.tax)}`, formatPounds(h.externalIncome - h.tax), `+${formatPounds(h.capitalInflows)}`, '-£0',
      `+${formatPounds(h.assetContributions)}`, formatPounds(h.assetContributions),
    ]);
    // £80,000 gross (Bob's £5,000 gift isn't income, FAT-99); tax £11,432 + £3,210.60 + £1,286 + £385.80 = £16,314.40
    expect([row(s, 'Gross income'), row(s, 'Tax & NI'), row(s, 'Net income')]).toEqual(['£80,000', '-£16,314', '£63,686']);
    // Bob's gift is paid into the reserve, so the surplus is £63,686 + £5,000 (FAT-99)
    expect(row(s, 'Gifts, inheritances and payouts')).toBe('+£5,000');
    // the headline figure, then the same surplus as the last row (no cash accounts keep interest here)
    expect(s.getAllByText('+£68,686').map((e) => e.tagName)).toEqual(['P', 'SPAN']);
    expect(s.getByText(/plus gifts, inheritances and payouts/)).toBeTruthy();
    // money in against money out: the income and the gift in; the tax and what was saved out
    expect(screen.getByRole('img', { name: 'Money in £85,000: Regular income £80,000, Gifts and payouts £5,000' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Money out £85,000: Tax £16,314, Into savings £68,686' })).toBeTruthy();
    // the balance sheet: the reserves start at nothing and end with what was saved
    const sheet = card('Balance sheet');
    expect([row(sheet, 'Net worth, start of year'), row(sheet, 'Net worth, end of year'), row(sheet, 'Owed: no liabilities')]).toEqual(['£0', formatPounds(h.assetContributions), '£0']);
    // the allowances: Ann's salary fills her basic rate band; Bob's £19,000 profit uses £6,430 of it
    const wheels = within(screen.getByRole('group', { name: 'Ann’s allowances' }));
    expect(wheels.getByRole('img', { name: 'Basic-rate band: £37,700 of £37,700 used' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Bob’s allowances' })).getByRole('img', { name: 'Basic-rate band: £6,430 of £37,700 used' })).toBeTruthy();
    // seven rings, in the board's order, with the pension and lump sum allowances (FAT-103)
    expect(wheels.getAllByRole('img').map((i) => i.getAttribute('aria-label')!.split(':')[0])).toEqual([
      'Personal allowance', 'Basic-rate band', 'Savings allowance', 'CGT exempt amount', 'ISA allowance', 'Pension annual allowance', 'Lump sum allowance',
    ]);
    expect(card('Allowances used this year').getByText(/ISA, pension and lump sum rings turn amber from 80% used/)).toBeTruthy();
    fireEvent.click(within(card('Allowances used this year').getByRole('group', { name: 'View' })).getByRole('button', { name: 'Table' }));
    expect(within(screen.getByRole('table', { name: 'Allowances used this year' })).getByText('Personal allowance').closest('tr')!.textContent).toContain('£12,570 of £12,570');
    expect(card('At a glance').getAllByRole('listitem').map((l) => l.textContent)).toContain('Bob: Trading allowance £1,000. Taken off self-employment receipts marked “no expenses claimed”, leaving taxable profit of £19,000.00.');
    expect(card('At a glance').getAllByRole('listitem').map((l) => l.textContent)).toContain('Ann: Employee National Insurance is worked out on the year’s earnings as a whole. Payroll works it out each pay period, so a year with uneven pay (a large bonus month, or a job starting part-way through the year) can come out differently.');
  });

  it('At a glance keeps to the height of money in against money out, with Show all to open it', async () => {
    // jsdom has no layout: say the list is taller than its box
    const sh = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400);
    const ch = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150);
    try {
      await open();
      const glance = card('At a glance');
      const count = glance.getAllByRole('listitem').length;
      const show = glance.getByRole('button', { name: `Show all ${count} ▾` });
      expect(show.getAttribute('aria-expanded')).toBe('false');
      expect(document.getElementById('at-a-glance-list')!.className).toContain('md:absolute');
      fireEvent.click(show);
      const less = glance.getByRole('button', { name: 'Show less ▴' });
      expect(less.getAttribute('aria-expanded')).toBe('true');
      expect(document.getElementById('at-a-glance-list')!.className).not.toContain('md:absolute');
      fireEvent.click(less);
      expect(glance.getByRole('button', { name: `Show all ${count} ▾` })).toBeTruthy();
    } finally {
      sh.mockRestore();
      ch.mockRestore();
    }
  });

  it('At a glance has no Show all when everything fits', async () => {
    await open();
    expect(card('At a glance').queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('Income detail: the sources table, every amount an audit line', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const table = within(screen.getByRole('table', { name: 'Income sources' }));
    const bodyRows = table.getAllByRole('row').slice(1);
    expect(bodyRows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['AAnn', 'Acme Ltd salary', 'Employment (PAYE)', '£60,000', 'Income tax · earned', 'Salary growth 3.5%'],
      ['BBob', 'Joinery', 'Self-employment', '£20,000', 'Income tax · trading', 'Average earnings 3.5%'],
      ['Total gross income', '£80,000', '', ''],
      ['Inflows · not income'],
      ['BBob', '—', 'Gift received', '£5,000', 'Tax-free', 'Into the cash reserve'],
      ['Total inflows', '£5,000', '', ''],
    ]);
  });

  it('Income detail: a tax card for each person, and combined', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    // the card: the total and each person's tax and NI (£11,432 + £3,210.60; £1,286 + £385.80)
    expect(card('Total tax liability').getByText('£16,314')).toBeTruthy();
    expect([row(card('Total tax liability'), 'Ann, tax & NI'), row(card('Total tax liability'), 'Bob, tax & NI')]).toEqual(['£14,643', '£1,672']);
    showWorking('Total tax liability');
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
    const household = within(card('Net income summary').getByRole('group', { name: 'Household: net income' }));
    expect(household.getByText('Net income').closest('div')!.textContent).toBe('Net income79.6% of gross£63,686');
  });

  it('the later tabs say which phase brings them', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Inheritance/ }));
    expect(screen.getByRole('tabpanel', { name: 'Inheritance' }).textContent).toBe('Estates and inheritance tax arrive in Phase 8.');
  });

  it('in today’s money, every amount is divided by the year’s CPI index', async () => {
    await open(2030, '?money=real');
    const y = engine().years.find((x) => x.year === 2030)!;
    expect(screen.getByText(/Today’s money \(inflation-adjusted to 2026\/27 prices\)/)).toBeTruthy();
    expect(row(surplus(), 'Gross income')).toBe(formatPounds(y.people.reduce((t, x) => t + x.grossIncome, 0) / y.cpiIndex)); // the reserves’ interest included (FAT-109)
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const first = within(within(screen.getByRole('table', { name: 'Income sources' })).getAllByRole('row')[1]).getAllByRole('cell')[3].textContent;
    expect(first).toBe(formatPounds(y.lines.find((l) => l.incomeId === salary.id)!.amount / y.cpiIndex));
  });

  it('switches between the money of each year and today’s money on the page, keeping the tab', async () => {
    await open(2030);
    const y = engine().years.find((x) => x.year === 2030)!;
    const money = within(screen.getByRole('group', { name: 'Money' }));
    expect(money.getByRole('button', { name: 'Nominal' }).getAttribute('aria-pressed')).toBe('true');
    expect(row(surplus(), 'Gross income')).toBe(formatPounds(y.people.reduce((t, x) => t + x.grossIncome, 0)));
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    fireEvent.click(money.getByRole('button', { name: 'Today’s money' }));
    showWorking('Total tax liability');
    expect([currentPath(), currentSearch()]).toEqual([yearAt(2030), '?money=real']);
    expect(screen.getByRole('tab', { name: /Income detail/ }).getAttribute('aria-selected')).toBe('true');
    expect(card('Total tax liability').getByText('Combined tax liability').parentElement!.textContent).toBe(`Combined tax liability${formatPounds(y.household.tax / y.cpiIndex)}`);
    fireEvent.click(money.getByRole('button', { name: 'Nominal' }));
    expect([currentPath(), currentSearch()]).toEqual([yearAt(2030), '']);
    expect(card('Total tax liability').getByText('Combined tax liability').parentElement!.textContent).toBe(`Combined tax liability${formatPounds(y.household.tax)}`);
  });

  it('a year outside the projection says so', async () => {
    renderCashFlow(yearAt(2200), data());
    expect(await screen.findByText('This year isn’t in the projection')).toBeTruthy();
  });
});

describe('the restyled tabs (FAT-190)', () => {
  it('a working card folds its working away; it opens in the card, or in full in a dialog that copies as text', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const tax = card('Total tax liability');
    const toggle = tax.getByRole('button', { name: 'Show working ▾' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(tax.queryByText('Combined tax liability')).toBeNull();
    fireEvent.click(toggle);
    expect(tax.getByRole('button', { name: 'Hide working ▴' }).getAttribute('aria-expanded')).toBe('true');
    expect(tax.getByText('Combined tax liability')).toBeTruthy();
    fireEvent.click(tax.getByRole('button', { name: 'Hide working ▴' }));
    expect(tax.queryByText('Combined tax liability')).toBeNull();

    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(tax.getByRole('button', { name: 'Open full working' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Total tax liability: the full working' }));
    expect(dialog.getByText('Combined tax liability')).toBeTruthy();
    expect((dialog.getByRole('button', { name: 'Add to the report' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog.getByRole('button', { name: 'Copy as text' }));
    await dialog.findByRole('button', { name: 'Copied' });
    expect(writeText.mock.calls[0][0]).toMatch(/^Total tax liability: the full working\n2026\/27 · Base · £16,314\n\n.*Combined tax liability/s);
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // the relief card has its working too; the spending target card has none: a shortfall's working is at the top of the tab
    fireEvent.click(card('Tax relief on contributions').getByRole('button', { name: 'Show working ▾' }));
    expect(card('Tax relief on contributions').getByText('No pension contributions this year.')).toBeTruthy();
    expect(card('Against the spending target').queryByRole('button', { name: 'Show working ▾' })).toBeNull();
  });

  it('Income detail: tiles, and the sources as cards or bars, with what isn’t income in a note', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const tile = (n: string) => screen.getByRole('group', { name: n }).textContent;
    expect(tile('Gross income')).toBe('Gross income£80,000Ann £60,000 · Bob £20,000');
    // income tax £11,432 + £1,286; NI £3,210.60 + £385.80
    expect(tile('Income tax')).toBe('Income tax£12,718Plus £3,596 National Insurance');
    expect(tile('Net income')).toBe('Net income£63,686After income tax and NI');
    const sources = card('Income sources this tax year');
    fireEvent.click(within(sources.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    expect(within(sources.getByRole('list', { name: 'Income sources' })).getByRole('listitem', { name: 'Ann: Acme Ltd salary' }).textContent).toContain('£60,000');
    expect(sources.getByText('Not income, so not listed here: £5,000 gift received (Bob). The Table view lists them.')).toBeTruthy();
    fireEvent.click(within(sources.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Visual' }));
    expect(sources.getByRole('img', { name: 'Ann: Employment (PAYE) £60,000; total £60,000' })).toBeTruthy();
    // the ISA and pension cards (FAT-103): no pension contributions here, so nothing is used
    const ann = within(screen.getByRole('group', { name: 'Ann’s annual allowances' }));
    expect(ann.getByRole('img', { name: /^Pension annual allowance: £0 of / })).toBeTruthy();
    expect(ann.getByText('Contributions this year').parentElement!.textContent).toContain('£0');
  });

  it('Assets: tiles and the cash reserves, as cards and in a table that adds up', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const y = engine().years[0];
    const saved = y.household.assetContributions;
    expect(screen.getByRole('group', { name: 'Net worth, end of year' }).textContent).toBe(`Net worth, end of year${formatPounds(saved)}Up ${formatPounds(saved)} on the year`);
    expect(screen.getByRole('group', { name: 'Owed' }).textContent).toBe('Owed£0No debts recorded');
    // the board's cash panel (FAT-110): saved into the reserve this year
    const reserve = within(screen.getByRole('group', { name: 'Ann’s cash reserve' }));
    expect(reserve.getByText(/^£[0-9,]+ saved this year$/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Table' }));
    const table = within(screen.getByRole('table', { name: 'Asset breakdown' }));
    expect(within(table.getByText('Total').closest('tr')!).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Total', '£0', '–', `+${formatPounds(saved)}`, '–', formatPounds(saved), '']);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    expect(within(screen.getByRole('region', { name: 'Cash and savings' })).getAllByRole('article').length).toBe(2);
  });

  it('the Rates & bands tab says it comes later', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Rates & bands' }));
    expect(screen.getByRole('tabpanel', { name: 'Rates & bands' }).textContent).toMatch(/^The rates and bands used this year/);
  });
});
