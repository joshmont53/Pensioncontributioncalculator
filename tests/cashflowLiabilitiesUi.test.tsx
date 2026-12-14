// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { StudentLoanSaveSchema } from '@calc/core/cashflow';
import { firstRepaymentYearChoices, studentLoanSummary } from '../src/app/cashflow/studentLoans';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, makeStudentLoan, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { findTaxWorking } from './cashflow/drillDown';

// FAT-86: the Liabilities section: each client's student loans (add, edit, delete).

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1980-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const job = makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 60_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], incomes: [{ ...job }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const dialog = () => within(screen.getByRole('dialog'));
const set = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(dialog().getByRole('group', { name: group })).getByRole('button', { name: option }));
const pills = (group: string) => within(dialog().getByRole('group', { name: group })).getAllByRole('button') as HTMLButtonElement[];
const addLoan = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Add liability' }));
  fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Student loan/ }));
};
const save = (name: string) => fireEvent.click(dialog().getByRole('button', { name }));
const loan = (over = {}) => makeStudentLoan(model, { personId: ann.id, plan: 'plan_2', balance: 42_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2019, ...over });

describe('the rules', () => {
  const values = { caseId: model.id, clientId: household.id, personId: ann.id, plan: 'plan_2' as const, balance: 42_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2019 };
  const messages = (v: object) => { const r = StudentLoanSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => i.message); };
  it('a plan, a balance of nil or more, and a first year no earlier than the plan began', () => {
    expect(messages(values)).toEqual([]);
    expect(messages({ ...values, balance: 0 })).toEqual([]);
    expect(messages({ ...values, balance: -1 })).toContain('The balance can’t be negative');
    expect(messages({ ...values, firstRepaymentTaxYear: 2015 })).toContain('Plan 2 repayments start in 2016/17 at the earliest');
    expect(messages({ ...values, plan: 'postgraduate', firstRepaymentTaxYear: 2018 })).toContain('Postgraduate Loan repayments start in 2019/20 at the earliest');
    expect(messages({ ...values, plan: 'plan_5', firstRepaymentTaxYear: 2025 })).toContain('Plan 5 repayments start in 2026/27 at the earliest');
  });
  it('only Plan 1 and Plan 4 loans can be from before the cut-off', () => {
    expect(messages({ ...values, plan: 'plan_1', firstRepaymentTaxYear: 2005, firstLoanBeforeCutoff: true })).toEqual([]);
    expect(messages({ ...values, plan: 'plan_4', firstRepaymentTaxYear: 2005, firstLoanBeforeCutoff: true })).toEqual([]);
    expect(messages({ ...values, firstLoanBeforeCutoff: true })).toContain('Only Plan 1 and Plan 4 loans can be from before the cut-off');
  });
});

describe('summaries and year choices', () => {
  it('say the plan, balance, date and first year', () => {
    expect(studentLoanSummary(loan())).toBe('Plan 2: £42,000 (5 April 2026), repaying from 2019/20');
    expect(studentLoanSummary(loan({ plan: 'plan_1', firstRepaymentTaxYear: 2005, firstLoanBeforeCutoff: true })))
      .toBe('Plan 1: £42,000 (5 April 2026), repaying from 2005/06, first loan before 1 September 2006');
  });
  it('offer years from when the plan began', () => {
    expect(firstRepaymentYearChoices('plan_2', 2026, null)[0]).toBe(2016);
    expect(firstRepaymentYearChoices('plan_5', 2026, null)[0]).toBe(2026);
    expect(firstRepaymentYearChoices('plan_1', 2026, null)).toContain(2026);
  });
});

describe('the Liabilities section', () => {
  it('has the board’s header; a mortgage needs a property first (FAT-101)', async () => {
    renderCashFlow(`${at}/liabilities`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Liabilities' })).toBeTruthy();
    expect(screen.getByText('Mortgages, loans, credit and student loans.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Import from a fact-find' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add liability' }));
    const tiles = within(dialog().getByRole('group', { name: 'What are you adding?' }));
    const mort = tiles.getByRole('button', { name: /^Mortgage/ }) as HTMLButtonElement;
    expect(mort.disabled).toBe(true);
    expect(mort.getAttribute('title')).toBe('Add the property under Assets first');
    expect((tiles.getByRole('button', { name: /^Loan or credit/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((tiles.getByRole('button', { name: /^Student loan/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('adds a Plan 2 loan', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await addLoan();
    expect(within(dialog().getByRole('group', { name: 'Whose' })).getByRole('button', { name: 'Ann' }).getAttribute('aria-pressed')).toBe('true');
    expect(pills('Plan').map((b) => b.textContent)).toEqual(['Plan 1', 'Plan 2', 'Plan 4', 'Plan 5', 'Postgraduate']);
    pick('Plan', 'Plan 2');
    expect(dialog().queryByRole('switch')).toBeNull();
    set('Balance', '42,000');
    set('As at', '2026-04-05');
    set('First repayment tax year', '2019');
    save('Add liability');
    await waitFor(() => expect(fake.repo.studentLoans.save).toHaveBeenCalledWith(null, {
      caseId: model.id, clientId: household.id, personId: ann.id, plan: 'plan_2', balance: 42_000, balanceAsAt: '2026-04-05',
      firstRepaymentTaxYear: 2019, firstLoanBeforeCutoff: false,
    }));
    const row = await screen.findByRole('button', { name: 'Open Plan 2, Ann Smith' });
    expect(row.textContent).toContain('Ann · repayments from 2019/20');
    expect(row.textContent).toContain('£42,000');
  });

  it('asks about the cut-off for Plan 1 and Plan 4 only, and saves it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await addLoan();
    pick('Plan', 'Plan 4');
    expect(dialog().getByRole('switch', { name: 'First loan before the cut-off date (Plan 1 or 4 rules)' })).toBeTruthy();
    pick('Plan', 'Plan 5');
    expect(dialog().queryByRole('switch')).toBeNull();
    pick('Plan', 'Plan 1');
    set('Balance', '8000');
    set('First repayment tax year', '2005');
    fireEvent.click(dialog().getByRole('switch', { name: 'First loan before the cut-off date (Plan 1 or 4 rules)' }));
    expect(dialog().getByText(/Loans from before .* are written off at 65\./)).toBeTruthy();
    save('Add liability');
    await waitFor(() => expect(fake.db.studentLoans[0]).toMatchObject({ plan: 'plan_1', balance: 8_000, firstRepaymentTaxYear: 2005, firstLoanBeforeCutoff: true, balanceAsAt: '2026-06-01' }));
  });

  it('says what’s missing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await addLoan();
    save('Add liability');
    expect(await screen.findByText('Choose the plan')).toBeTruthy();
    pick('Plan', 'Plan 2');
    save('Add liability');
    expect(await screen.findByText('Enter the balance')).toBeTruthy();
    expect(fake.repo.studentLoans.save).not.toHaveBeenCalled();
  });

  it('a plan already held is disabled', async () => {
    renderCashFlow(`${at}/liabilities`, fakeRepository(data({ studentLoans: [loan()] })));
    await addLoan();
    expect(pills('Plan').filter((b) => b.disabled).map((b) => b.textContent)).toEqual(['Plan 2']);
  });

  it('edits and deletes in the record panel', async () => {
    const fake = fakeRepository(data({ studentLoans: [loan()] }));
    renderCashFlow(`${at}/liabilities`, fake);
    expect(await screen.findByRole('heading', { level: 2, name: 'Student loans' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Plan 2, Ann Smith' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Plan 2, Ann Smith' })).toBeTruthy();
    expect(dialog().getByText('Liabilities · Student loan')).toBeTruthy();
    set('Balance', '40000');
    save('Save changes');
    await waitFor(() => expect(fake.db.studentLoans[0].balance).toBe(40_000));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Plan 2, Ann Smith' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete loan' }));
    await waitFor(() => expect(fake.db.studentLoans).toHaveLength(0));
  });

  it('the sidebar counts liabilities', async () => {
    renderCashFlow(at, fakeRepository(data({ studentLoans: [loan()] })));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('link', { name: /Liabilities\s*1/ })).toBeTruthy();
  });
});

// FAT-88: the student loan card in the year view. Ann's £60,000 is over Plan 2's upper interest threshold, so the rate is
// the highest: 6.2% set September 2025 and 6% (capped) set September 2026, (5 × 6.2% + 7 × 6%) / 12 = 6.083%.
// £30,000 × 6.0833…% = £1,825 interest; 9% × (£60,000 − £29,385) = £2,755.35 repaid; £29,069.65 at the end.
describe('the year view', () => {
  const p2 = () => loan({ balance: 30_000, firstRepaymentTaxYear: 2019 });
  const openAssets = async () => {
    renderCashFlow(`${at}/years/2026`, fakeRepository(data({ studentLoans: [p2()] })));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    return within(await screen.findByRole('region', { name: 'Ann’s Plan 2' }));
  };

  it('a card per loan: interest, repaid, end of year, capital repaid, what’s left and the write-off year', async () => {
    const c = await openAssets();
    // whole pounds, as the year view shows by default
    for (const t of ['£30,000', '6.083%', '+£1,825', '-£2,755', '£29,070', '£930', '96.9%']) expect(c.getByText(t)).toBeTruthy();
    expect(c.getByText('Written off in 2049/50, 30 years after repayments were first due in April 2019.')).toBeTruthy();
  });

  it('the rate’s tooltip explains the blend and where each rate came from', async () => {
    const c = await openAssets();
    fireEvent.focus(c.getByRole('button', { name: 'How Ann’s Plan 2 interest rate is worked out' }));
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toContain('April to August (5/12): 6.2%, set September 2025 (published)');
    expect(tip.textContent).toContain('September to March (7/12): 6%, set September 2026 (published)');
    expect(tip.textContent).toContain('= 6.083% for the year');
    expect(tip.textContent).toContain('This year’s income: £60,000. (In 2026/27 money, not adjusted for inflation.)');
    expect(tip.textContent).toContain('lowest rate at £29,385 or less, rising to 3% more at £52,885');
  });

  it('the tax card shows the income repaid on', async () => {
    renderCashFlow(`${at}/years/2026`, fakeRepository(data({ studentLoans: [p2()] })));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const tax = await findTaxWorking();
    expect(tax.getByText('Income repaid on')).toBeTruthy();
    expect(tax.getByText('Student loan repayments')).toBeTruthy();
  });
});
