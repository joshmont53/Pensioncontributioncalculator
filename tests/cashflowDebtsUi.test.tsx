// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeCase, makeCashAccount, makeClient, makeIncome, makeLiability, makePerson, makeProfile, makeProperty, makeScenario, makeScenarioEvent,
  type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-101: mortgages, loans and credit on the Liabilities page (board FactLiabilities).

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1980-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1977-01-10', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const downsize = makeScenario(model.id, { name: 'Downsize at 70', isBase: false, sortOrder: 1 });
const joint = [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }];
const home = makeProperty(model, ann.id, { name: 'Family home', propertyUse: 'main_residence', value: 450_000, owners: joint });
const saver = makeCashAccount(model, ann.id, { name: 'Joint saver', owners: joint });
const jobs = [
  makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 60_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } }),
  makeIncome(model, bob.id, { incomeType: 'employment', description: 'Council', amount: 40_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } }),
];
const mortgage = (over = {}) => makeLiability(model, ann.id, {
  category: 'mortgage', name: 'Example Building Society', balance: 115_000, balanceAsAt: '2026-04-01', interestRate: 0.039, securedOnAssetId: home.id,
  repaymentType: 'repayment', termEnd: '2036-03-01', fixedUntil: '2028-06-01', reversion: 'base', reversionMargin: 0.015, monthlyPayment: null, owners: joint, ...over,
});
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...downsize }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })], incomes: jobs.map((j) => ({ ...j })),
  properties: [{ ...home }], cashAccounts: [{ ...saver }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const dialog = () => within(screen.getByRole('dialog'));
const set = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(dialog().getByRole('group', { name: group })).getByRole('button', { name: option }));
const save = (name: string) => fireEvent.click(dialog().getByRole('button', { name }));
const add = async (tile: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Add liability' }));
  fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: tile }));
};

describe('mortgages', () => {
  it('adds a joint repayment mortgage, fixed then the base rate plus a margin', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Mortgage/);
    set('Lender or name', 'Example Building Society');
    expect((dialog().getByLabelText('Secured on') as HTMLSelectElement).value).toBe(home.id);
    pick('Borrowers', 'Joint');
    set('Balance', '115,000');
    set('As at', '2026-04-01');
    set('Term ends', '2036-03');
    set('Rate now', '3.9');
    set(/^Fixed until/, '2028-06');
    set('Margin over base rate', '1.5');
    save('Add liability');
    await waitFor(() => expect(fake.repo.liabilities.save).toHaveBeenCalledWith(null, {
      caseId: model.id, clientId: household.id, category: 'mortgage', name: 'Example Building Society', owners: joint,
      balance: 115_000, balanceAsAt: '2026-04-01', interestRate: 0.039, securedOnAssetId: home.id, repaymentType: 'repayment', interestOnlyPart: null,
      termEnd: '2036-03-01', fixedUntil: '2028-06-01', reversion: 'base', reversionMargin: 0.015, reversionRate: null,
      monthlyPayment: null, overpayYearly: null, ercRate: null, offsetAssetId: null,
    }));
    // the list, as the board: title, sub and the payment
    const row = await screen.findByRole('button', { name: 'Open Mortgage on Family home' });
    expect(row.textContent).toContain('Joint · repayment · 3.9% fixed to 2028 · ends 2036');
    expect(row.textContent).toContain('£1,159 a month');
    expect(row.textContent).toContain('£115,000');
    expect(screen.getByRole('heading', { name: 'Mortgages' })).toBeTruthy();
  });

  it('asks for the interest-only part on part and part, and a set rate’s rate; says what’s missing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Mortgage/);
    expect(dialog().queryByLabelText('Interest-only part')).toBeNull();
    pick('Repayment type', 'Part and part');
    expect(dialog().getByLabelText('Interest-only part')).toBeTruthy();
    pick('After that', 'A set rate');
    expect(dialog().queryByLabelText('Margin over base rate')).toBeNull();
    set(/^Fixed until/, '2028-06');
    save('Add liability');
    expect(await screen.findByText('The name is required')).toBeTruthy();
    expect(screen.getByText('Choose the borrowers')).toBeTruthy();
    expect(screen.getByText('Enter the interest-only part')).toBeTruthy();
    expect(screen.getByText('Enter when the term ends')).toBeTruthy();
    expect(screen.getAllByText('Enter the rate')).toHaveLength(2); // the rate now and the set rate
    expect(fake.repo.liabilities.save).not.toHaveBeenCalled();
  });

  it('keeps overpayments, the charge and the offset account folded under more detail', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Mortgage/);
    const more = dialog().getByRole('button', { name: 'More detail ▾' });
    fireEvent.click(more);
    set('Overpay a year (optional)', '3,600');
    set('Early repayment charge (optional)', '3');
    fireEvent.change(dialog().getByLabelText('Offset savings (optional)'), { target: { value: saver.id } });
    set('Lender or name', 'Example');
    pick('Borrowers', 'Ann');
    set('Balance', '100000');
    set('Term ends', '2040-03');
    set('Rate now', '4');
    save('Add liability');
    await waitFor(() => expect(fake.db.liabilities[0]).toMatchObject({ overpayYearly: 3_600, ercRate: 0.03, offsetAssetId: saver.id, owners: [{ personId: ann.id, share: 1 }], fixedUntil: null, reversion: null }));
  });

  it('edits one, and adds a change in a scenario', async () => {
    const m = mortgage();
    const fake = fakeRepository(data({ liabilities: [m] }));
    renderCashFlow(`${at}/liabilities`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Mortgage on Family home' }));
    expect(dialog().getByText('Liabilities · Mortgage')).toBeTruthy();
    set('Balance', '110000');
    save('Save changes');
    await waitFor(() => expect(fake.db.liabilities[0].balance).toBe(110_000));

    fireEvent.click(await screen.findByRole('button', { name: 'Open Mortgage on Family home' }));
    const card = within(dialog().getByRole('region', { name: 'Changes in each scenario' }));
    fireEvent.click(card.getByRole('button', { name: 'Downsize at 70' }));
    expect(card.getByText('None in Downsize at 70 yet.')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: 'Add change' }));
    fireEvent.click(within(card.getByRole('group', { name: 'Change' })).getByRole('button', { name: 'Overpay' }));
    fireEvent.change(card.getByLabelText('Tax year'), { target: { value: '2030' } });
    fireEvent.change(card.getByLabelText('Amount'), { target: { value: '20,000' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, {
      caseId: model.id, scenarioId: downsize.id, eventType: 'liability_change', liabilityId: m.id, triggerKind: 'tax_year', triggerValue: 2030,
      params: { change: 'overpay', amount: 20_000, paidFrom: 'cash', rate: null },
    }));
  });

  it('lists a scenario’s changes, and a remortgage asks for the new rate', async () => {
    const m = mortgage();
    const payoff = makeScenarioEvent(downsize, { eventType: 'liability_change', liabilityId: m.id, triggerKind: 'tax_year', triggerValue: 2036, params: { change: 'pay_off', amount: null, paidFrom: 'cash', rate: null } });
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${downsize.id}/liabilities`, fakeRepository(data({ liabilities: [m], scenarioEvents: [payoff] })));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Mortgage on Family home' }));
    const card = within(dialog().getByRole('region', { name: 'Changes in each scenario' }));
    expect(card.getByText('Pay off in 2036/37, from cash')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: 'Add change' }));
    fireEvent.click(within(card.getByRole('group', { name: 'Change' })).getByRole('button', { name: 'Remortgage' }));
    expect(card.queryByRole('group', { name: 'Paid from' })).toBeNull();
    fireEvent.change(card.getByLabelText('Tax year'), { target: { value: '2028' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    expect(await card.findByText('Enter the new rate')).toBeTruthy();
  });

  it('can’t be added without a property', async () => {
    renderCashFlow(`${at}/liabilities`, fakeRepository(data({ properties: [] })));
    fireEvent.click(await screen.findByRole('button', { name: 'Add liability' }));
    const tile = within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Mortgage/ }) as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
  });

  it('deletes one, with its changes', async () => {
    const m = mortgage();
    const change = makeScenarioEvent(base, { eventType: 'liability_change', liabilityId: m.id, triggerKind: 'tax_year', triggerValue: 2030, params: { change: 'move_with_home', amount: null, paidFrom: null, rate: null } });
    const fake = fakeRepository(data({ liabilities: [m], scenarioEvents: [change] }));
    renderCashFlow(`${at}/liabilities`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Mortgage on Family home' }));
    fireEvent.click(dialog().getByRole('button', { name: /Delete/ }));
    expect(await screen.findByText(/with its changes in each scenario/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete liability' }));
    await waitFor(() => expect(fake.db.liabilities).toHaveLength(0));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('loans and credit', () => {
  it('adds Bob’s car finance with a final payment date', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Loan or credit/);
    pick('Type', 'Car finance');
    pick('Whose', 'Bob');
    set('Balance', '12,000');
    set('Interest a year', '7.9');
    set('Monthly payment', '350');
    set('Ends (optional)', '2029-03');
    save('Add liability');
    await waitFor(() => expect(fake.repo.liabilities.save).toHaveBeenCalledWith(null, {
      caseId: model.id, clientId: household.id, category: 'car_finance', name: 'Car finance', owners: [{ personId: bob.id, share: 1 }],
      balance: 12_000, balanceAsAt: '2026-06-01', interestRate: 0.079, monthlyPayment: 350, termEnd: '2029-03-01', clearedMonthly: false,
    }));
    const row = await screen.findByRole('button', { name: 'Open Car finance' });
    expect(row.textContent).toContain('Bob · car finance · 7.9% · ends 2029');
    expect(row.textContent).toContain('£350 a month');
    expect(screen.getByRole('heading', { name: 'Loans and credit' })).toBeTruthy();
  });

  it('a credit card cleared every month needs no payment, and says so', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Loan or credit/);
    expect(dialog().queryByRole('switch')).toBeNull();
    pick('Type', 'Credit card');
    fireEvent.click(dialog().getByRole('switch', { name: 'Cleared every month' }));
    expect(dialog().getByText('Not projected as a debt')).toBeTruthy();
    pick('Whose', 'Ann');
    set('Balance', '2,400');
    save('Add liability');
    await waitFor(() => expect(fake.db.liabilities[0]).toMatchObject({ category: 'credit_card', name: 'Credit card', clearedMonthly: true, monthlyPayment: null, interestRate: 0 }));
    const row = await screen.findByRole('button', { name: 'Open Credit card' });
    expect(row.textContent).toContain('Ann · cleared monthly');
  });

  it('a loan needs its monthly payment', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/liabilities`, fake);
    await add(/^Loan or credit/);
    pick('Whose', 'Ann');
    set('Balance', '5000');
    set('Interest a year', '6');
    save('Add liability');
    expect(await screen.findByText('Enter the monthly payment')).toBeTruthy();
    expect(fake.repo.liabilities.save).not.toHaveBeenCalled();
  });
});

describe('in the projection', () => {
  it('the year’s drill-down counts the mortgage as owed, and its repayments as outflows', async () => {
    renderCashFlow(`${at}/years/2026`, fakeRepository(data({ liabilities: [mortgage()] })));
    expect(await screen.findByText('Owed: mortgages')).toBeTruthy();
    expect(screen.getAllByText(/Mortgage and loan repayments/).length).toBeGreaterThan(0);
  });
});
