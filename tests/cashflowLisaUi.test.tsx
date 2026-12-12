// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { contributionSummary, lisaAgeNote } from '../src/app/cashflow/contributions';
import { lisaTerms } from '../src/app/cashflow/investments';
import { investmentSummary, saleSummary } from '../src/app/cashflow/investments';
import { fakeRepository, makeCase, makeClient, makeContribution, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, openAsset, pick, pills, renderAssetForm } from './cashflow/assetPanel';
import { InvestmentForm } from '../src/app/cashflow/components/InvestmentForm';
import { findSurplusCard, taxWorking } from './cashflow/drillDown';

// FAT-97: Lifetime ISAs on screen: the account in Assets, payments in under Contributions, a sale's reason, and the
// bonus and charge in the year drill-down.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1990-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1988-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
const lisa = makeInvestment(model, ann.id, { name: 'Moneybox', wrapper: 'lisa', value: 10_000, baseCost: 0, growthRate: 0 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const payIn = (amount: number) => makeContribution(model, { personId: ann.id, assetId: lisa.id, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: amount });
const sale = (params: Record<string, unknown>) =>
  makeScenarioEvent(base, { eventType: 'investment_sale', investmentId: lisa.id, triggerKind: 'tax_year', triggerValue: 2026, params: { sell: 'amount', amount: 10_000, endTaxYear: null, increase: 'none', increaseRate: null, ...params } });

describe('summaries', () => {
  it('say what a LISA, its payments and its sales are', () => {
    expect(investmentSummary(lisa, [ann, bob])).toBe('£10,000 (1 June 2026) · tax-free, with a bonus on payments in · growth 0% a year · no yield · Ann Smith');
    expect(contributionSummary(payIn(4_000), [], 2026)).toBe('Lifetime ISA payment £4,000 a year · every year · no increase');
    expect(saleSummary(sale({ reason: 'first_home' }))).toBe('Sell £10,000 in 2026/27 (first home)');
    expect(saleSummary(sale({ reason: 'terminal_illness' }))).toBe('Sell £10,000 in 2026/27 (terminal illness)');
    expect(saleSummary(sale({}))).toBe('Sell £10,000 in 2026/27');
  });
});

describe('the age check on Lifetime ISA payments', () => {
  const terms = lisaTerms(2026);
  const note = (dateOfBirth: string | null, startTaxYear: number | null = null, endTaxYear: number | null = null) =>
    lisaAgeNote({ startTaxYear, endTaxYear }, { firstName: 'Ann', dateOfBirth }, 2026, terms);

  it('none paid in: 50 or over all the way through, or no date of birth', () => {
    expect(note('1973-03-01', null, 2031)).toEqual({ level: 'none', text: 'None of these payments will be paid in: Ann is 53 on 6 April 2026, and Lifetime ISA payments can only be made from age 18 until 50.' });
    expect(note(null)).toEqual({ level: 'none', text: 'None of these payments will be paid in: Ann’s date of birth isn’t known, and Lifetime ISA payments can only be made from age 18 until 50.' });
    expect(note('2012-01-01', 2026, 2028)?.level).toBe('none'); // 14 to 16
  });

  it('some paid in: says which years', () => {
    expect(note('1978-06-01')).toEqual({ level: 'some', text: 'Only the payments from 2026/27 to 2028/29 will be paid in: Lifetime ISA payments can only be made from age 18 until 50, taking Ann’s age on 6 April.' });
    expect(note('2010-01-01', 2026, 2030)).toEqual({ level: 'some', text: 'Only the payments from 2028/29 to 2030/31 will be paid in: Lifetime ISA payments can only be made from age 18 until 50, taking Ann’s age on 6 April.' });
  });

  it('all paid in: no note', () => {
    expect(note('1996-04-06', null, 2031)).toBeNull();
  });
});

describe('the Assets section', () => {
  it('adds a Lifetime ISA: no base cost, one owner', async () => {
    const f = renderAssetForm((p) => <InvestmentForm caseId={model.id} clientId={household.id} valuationDate="2026-06-01" people={[ann, bob]} label="Add investment account" {...p} />);
    pick('Account type', 'Lifetime ISA');
    expect(screen.queryByLabelText('Base cost')).toBeNull();
    expect(pills('Owner')).toEqual(['Ann', 'Bob']);
    set('Name', 'Moneybox');
    pick('Owner', 'Ann');
    set('Value', '10000');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ wrapper: 'lisa', owners: [{ personId: ann.id, share: 1 }] });
  });

  it('lists a Lifetime ISA with its type', async () => {
    renderCashFlow(`${at}/assets`, data({ investments: [lisa] }));
    expect((await screen.findByRole('button', { name: 'Open Moneybox, Ann' })).textContent).toContain('Lifetime ISA');
  });

  it('a sale from a LISA has a reason; a GIA’s doesn’t', async () => {
    const gia = makeInvestment(model, ann.id, { name: 'Shares' });
    const fake = fakeRepository(data({ investments: [lisa, gia] }));
    renderCashFlow(`${at}/assets`, fake);
    await openAsset('Open Moneybox, Ann');
    const sales = card('Sales in each scenario');
    fireEvent.click(sales.getByRole('button', { name: 'Add sale' }));
    expect(screen.getByText(/No charge from 60, for a first home/)).toBeTruthy();
    expect(screen.getByText('Other reasons pay the 25% withdrawal charge')).toBeTruthy();
    set('Amount a year', '10000');
    pick('Reason (Lifetime ISA only)', 'First home');
    fireEvent.click(within(sales.getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0].params).toMatchObject({ amount: 10_000, reason: 'first_home' });
    expect(await screen.findByText('Sell £10,000 in 2026/27 (first home)')).toBeTruthy();
    await openAsset('Open Shares, Ann');
    fireEvent.click(card('Sales in each scenario').getByRole('button', { name: 'Add sale' }));
    expect(screen.queryByRole('group', { name: 'Reason (Lifetime ISA only)' })).toBeNull();
  });
});

describe('the Contributions section', () => {
  const dialog = () => within(screen.getByRole('dialog'));
  const addPayment = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Lifetime ISA payment/ }));
  };

  it('adds a payment into a LISA: £4,000 a year', async () => {
    const fake = fakeRepository(data({ investments: [lisa] }));
    renderCashFlow(`${at}/contributions`, fake);
    await addPayment();
    fireEvent.click(within(dialog().getByRole('group', { name: 'Whose' })).getByRole('button', { name: 'Ann' }));
    expect((dialog().getByLabelText('Lifetime ISA') as HTMLSelectElement).value).toBe(lisa.id);
    expect(dialog().getByText('Up to £4,000 a year, from 18 to 50. 25% bonus added.')).toBeTruthy();
    expect(dialog().queryByLabelText(/employer/i)).toBeNull();
    fireEvent.change(dialog().getByLabelText('Amount'), { target: { value: '4000' } });
    expect(within(dialog().getByRole('group', { name: 'How often' })).getByRole('button', { name: 'Each year' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(dialog().getByRole('button', { name: 'Add Lifetime ISA payment' }));
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      personId: ann.id, method: 'personal_no_relief', assetId: lisa.id, charityName: null, employmentIncomeId: null,
      employeeBasis: 'amount', employeeValue: 4_000, employeeAmountIsNet: false, frequency: 'annual', employerBasis: null,
    })));
    const row = within(await screen.findByRole('button', { name: 'Open Into Moneybox, Ann Smith' }));
    expect(row.getByText('Lifetime ISA payment £4,000 a year · every year · no increase')).toBeTruthy();
  });

  it('warns when the holder is too old for the payments to go in', async () => {
    const old = { ...ann, dateOfBirth: '1973-03-01' };
    const fake = fakeRepository(data({ people: [old, { ...bob }], investments: [lisa], contributions: [payIn(4_000)] }));
    renderCashFlow(`${at}/contributions`, fake);
    const row = within(await screen.findByRole('button', { name: 'Open Into Moneybox, Ann Smith' }));
    expect(row.getByText(/None of these payments will be paid in: Ann is 53 on 6 April 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Into Moneybox, Ann Smith' }));
    expect(dialog().getByText(/None of these payments will be paid in/)).toBeTruthy();
  });

  it('Assets lists the payments into it, with a link to Contributions', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data({ investments: [lisa], contributions: [payIn(4_000)] })));
    await openAsset('Open Moneybox, Ann');
    const paid = card('Paying in, in each scenario');
    expect(paid.getByText('Lifetime ISA payment £4,000 a year · every year · no increase')).toBeTruthy();
    fireEvent.click(paid.getByRole('button', { name: 'Edit Lifetime ISA payment £4,000 a year · every year · no increase on Contributions' }));
    expect(await screen.findByRole('heading', { name: 'Edit: Into Moneybox' })).toBeTruthy();
  });

  it('“Add on Contributions” opens a Lifetime ISA payment into it', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data({ investments: [lisa] })));
    await openAsset('Open Moneybox, Ann');
    fireEvent.click(card('Paying in, in each scenario').getByRole('button', { name: 'Add on Contributions' }));
    expect(await dialog().findByRole('form', { name: 'Add Lifetime ISA payment' })).toBeTruthy();
    expect((dialog().getByLabelText('Lifetime ISA') as HTMLSelectElement).value).toBe(lisa.id);
    expect(within(dialog().getByRole('group', { name: 'Whose' })).getByRole('button', { name: 'Ann' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the year drill-down', () => {
  const both = () => data({ investments: [lisa], contributions: [payIn(4_000)], scenarioEvents: [sale({})], incomes: [makeIncome(model, ann.id, { amount: 30_000 })] });

  it('the card shows what’s paid in, the bonus and the sale’s charge', async () => {
    renderCashFlow(`${at}/years/2026`, both());
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Moneybox (Lifetime ISA)' }));
    expect(card.getByText('Paid in')).toBeTruthy();
    expect(card.getByText('+£4,000')).toBeTruthy();
    expect(card.getByText('Government bonus')).toBeTruthy();
    expect(card.getByText('+£1,000')).toBeTruthy();
    expect(card.getByText('start of year; 25% charge £2,500')).toBeTruthy();
  });

  it('the withdrawal is a capital row with its charge, and the tax card has the charge', async () => {
    renderCashFlow(`${at}/years/2026`, both());
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('LISA withdrawal')).toBeTruthy();
    expect(table.getByText('25% charge')).toBeTruthy();
    expect(table.getByText('Tax-free, but a 25% withdrawal charge of £2,500')).toBeTruthy();
    const card = taxWorking();
    expect(card.getAllByText('Lifetime ISA withdrawal charge')).toHaveLength(2); // the card's row and the working's section
    expect(card.getByText('Combined Lifetime ISA withdrawal charge')).toBeTruthy();
  });

  it('the summary shows LISA payments and the charge, not as pension contributions', async () => {
    renderCashFlow(`${at}/years/2026`, both());
    const card = await findSurplusCard();
    expect(card.queryByText('Pension contributions paid')).toBeNull();
    expect(card.getByText('Lifetime ISA payments')).toBeTruthy();
    expect(card.getByText('-£4,000')).toBeTruthy();
    expect(card.getByText('Lifetime ISA withdrawal charge')).toBeTruthy();
    expect(card.getByText('-£2,500')).toBeTruthy();
    expect(screen.getByText(/less Lifetime ISA payments, less the Lifetime ISA withdrawal charge/)).toBeTruthy();
  });
});
