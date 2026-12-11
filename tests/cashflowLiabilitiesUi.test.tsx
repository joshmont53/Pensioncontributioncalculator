// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { StudentLoanSaveSchema } from '@calc/core/cashflow';
import { firstRepaymentYearChoices, studentLoanSummary } from '../src/app/cashflow/studentLoans';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeProfile, makeScenario, makeStudentLoan, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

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
// in the page, not the sidebar (whose "Plan" group shares a name with the loan's Plan field)
const set = (label: string | RegExp, value: string) => fireEvent.change(within(screen.getByRole('main')).getByLabelText(label), { target: { value } });
const loansOf = async () => within(await screen.findByRole('group', { name: 'Ann Smith’s student loans' }));
const form = () => within(screen.getByRole('form', { name: 'Student loan for Ann Smith' }));
const submit = (label = 'Add loan') => fireEvent.click(form().getByRole('button', { name: label }));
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
  it('adds a Plan 2 loan', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    const l = await loansOf();
    expect(l.getByText('None.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add student loan for Ann Smith' }));
    set('Plan', 'plan_2');
    expect(form().queryByLabelText('First loan taken out')).toBeNull();
    set('Balance (£)', '42,000');
    set('As at', '2026-04-05');
    set('Repayments due from', '2019');
    submit();
    await waitFor(() => expect(fake.repo.studentLoans.save).toHaveBeenCalledWith(null, {
      caseId: model.id, clientId: household.id, personId: ann.id, plan: 'plan_2', balance: 42_000, balanceAsAt: '2026-04-05',
      firstRepaymentTaxYear: 2019, firstLoanBeforeCutoff: false,
    }));
    expect(await l.findByText('Plan 2: £42,000 (5 April 2026), repaying from 2019/20')).toBeTruthy();
  });

  it('asks about the cut-off for Plan 1 only, and saves it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await loansOf();
    fireEvent.click(screen.getByRole('button', { name: 'Add student loan for Ann Smith' }));
    set('Plan', 'plan_1');
    set('Balance (£)', '8000');
    set('Repayments due from', '2005');
    set('First loan taken out', 'yes');
    submit();
    await waitFor(() => expect(fake.db.studentLoans[0]).toMatchObject({ plan: 'plan_1', balance: 8_000, firstRepaymentTaxYear: 2005, firstLoanBeforeCutoff: true, balanceAsAt: '2026-06-01' }));
  });

  it('says what’s missing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await loansOf();
    fireEvent.click(screen.getByRole('button', { name: 'Add student loan for Ann Smith' }));
    submit();
    expect(await screen.findByText('Choose the plan')).toBeTruthy();
    set('Plan', 'plan_2');
    submit();
    expect(await screen.findByText('Enter the balance')).toBeTruthy();
    expect(fake.repo.studentLoans.save).not.toHaveBeenCalled();
  });

  it('offers only plans not already held', async () => {
    renderCashFlow(`${at}/liabilities`, fakeRepository(data({ studentLoans: [loan()] })));
    await loansOf();
    fireEvent.click(screen.getByRole('button', { name: 'Add student loan for Ann Smith' }));
    const options = within(within(screen.getByRole('main')).getByLabelText('Plan')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Choose…', 'Plan 1', 'Plan 4', 'Plan 5', 'Postgraduate Loan']);
  });

  it('edits and deletes', async () => {
    const fake = fakeRepository(data({ studentLoans: [loan()] }));
    renderCashFlow(`${at}/liabilities`, fake);
    const l = await loansOf();
    fireEvent.click(l.getByRole('button', { name: 'Edit Plan 2: £42,000 (5 April 2026), repaying from 2019/20' }));
    set('Balance (£)', '40000');
    submit('Save loan');
    await waitFor(() => expect(fake.db.studentLoans[0].balance).toBe(40_000));
    fireEvent.click(await l.findByRole('button', { name: 'Delete Plan 2: £40,000 (5 April 2026), repaying from 2019/20' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete loan' }));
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
    const tax = within(await screen.findByRole('region', { name: 'Total tax liability' }));
    expect(tax.getByText('Income repaid on')).toBeTruthy();
    expect(tax.getByText('Student loan repayments')).toBeTruthy();
  });
});
