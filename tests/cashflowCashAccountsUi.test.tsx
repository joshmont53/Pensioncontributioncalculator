// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { cashAccountSummary } from '../src/app/cashflow/cashAccounts';
import { incomeSourceRows, taxBandPicture, yearCash } from '../src/app/cashflow/drilldown';
import { fakeRepository, makeCase, makeCashAccount, makeClient, makeIncome, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { dialog, openAsset, pick, pills, pressed, renderAssetForm, saveChanges, set } from './cashflow/assetPanel';
import { CashAccountForm } from '../src/app/cashflow/components/CashAccountForm';
import { findSurplusCard, taxWorking } from './cashflow/drillDown';

// FAT-73: cash accounts in the Assets section, and their interest in the year drill-down.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1973-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const asset = { caseId: model.id, clientId: household.id, valuationDate: '2026-06-01', people: [ann, bob], label: 'Add cash account' };

describe('helpers', () => {
  it('summarise an account', () => {
    expect(cashAccountSummary(makeCashAccount(model, ann.id), [ann, bob]))
      .toBe('Easy access savings · £20,000 (1 June 2026) · interest at the cash interest setting · interest taxed as savings income · Ann Smith');
    expect(cashAccountSummary(makeCashAccount(model, ann.id, { interestRate: 0.0425, owners: [{ personId: ann.id, share: 0.6 }, { personId: bob.id, share: 0.4 }] }), [ann, bob]))
      .toBe('Easy access savings · £20,000 (1 June 2026) · interest 4.25% a year · interest taxed as savings income · Joint: Ann Smith 60%, Bob Smith 40%');
    expect(cashAccountSummary(makeCashAccount(model, ann.id, { isCashIsa: true, accountType: 'fixed_term' }), [ann]))
      .toBe('Cash ISA (fixed term) · £20,000 (1 June 2026) · interest at the cash interest setting · tax-free · Ann Smith');
  });
});

describe('the Assets section', () => {
  it('adds a joint account, split by the shares given', async () => {
    const f = renderAssetForm((p) => <CashAccountForm {...asset} {...p} />);
    set('Name', 'Nationwide');
    expect(pressed('Account type')).toBe('Easy access');
    expect(pressed('Tax')).toBe('Taxable');
    set('Balance', '50,000');
    expect((screen.getByLabelText('As at') as HTMLInputElement).value).toBe('2026-06-01');
    set(/^Interest a year/, '4');
    expect(pills('Owner')).toEqual(['Ann', 'Bob', 'Joint']);
    pick('Owner', 'Joint');
    expect((screen.getByLabelText('Ann’s share') as HTMLInputElement).value).toBe('50');
    set('Ann’s share', '60');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({
      name: 'Nationwide', accountType: 'easy_access', balance: 50_000, interestRate: 0.04, isCashIsa: false,
      owners: [{ personId: ann.id, share: 0.6 }, { personId: bob.id, share: expect.closeTo(0.4, 9) }],
    });
  });

  it('keeps at least an amount; a fixed term has an end date (FAT-113)', async () => {
    const f = renderAssetForm((p) => <CashAccountForm {...asset} {...p} />);
    set('Name', 'Bond account');
    set('Balance', '30,000');
    pick('Owner', 'Ann');
    expect(screen.queryByLabelText(/^Term ends/)).toBeNull();
    pick('Account type', 'Fixed term');
    set(/^Term ends/, '2029-01-01');
    set(/^Keep at least this much here/, '£5,000');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ accountType: 'fixed_term', endDate: '2029-01-01', keepAtLeast: 5_000 });
  });

  it('a blank Keep at least is none; changing from a fixed term drops its end date', async () => {
    const record = makeCashAccount(model, ann.id, { accountType: 'fixed_term', endDate: '2029-01-01', keepAtLeast: 2_000 });
    const f = renderAssetForm((p) => <CashAccountForm {...asset} record={record} {...p} />);
    expect((screen.getByLabelText(/^Term ends/) as HTMLInputElement).value).toBe('2029-01-01');
    expect((screen.getByLabelText(/^Keep at least this much here/) as HTMLInputElement).value).toBe('2000');
    set(/^Keep at least this much here/, '');
    pick('Account type', 'Easy access');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ accountType: 'easy_access', endDate: null, keepAtLeast: null });
  });

  it('adds a cash ISA with the setting’s rate; a blank rate is the setting; an ISA has one owner', async () => {
    const f = renderAssetForm((p) => <CashAccountForm {...asset} {...p} />);
    set('Name', 'Marcus ISA');
    pick('Owner', 'Joint');
    pick('Tax', 'Cash ISA');
    expect(pills('Owner')).toEqual(['Ann', 'Bob']);
    expect(pressed('Owner')).toBeNull();
    set('Balance', '10000');
    pick('Owner', 'Bob');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalled());
    expect(f.saved()).toMatchObject({ isCashIsa: true, interestRate: null, owners: [{ personId: bob.id, share: 1 }] });
  });

  it('a preset fills the fields (the Add asset page’s product)', () => {
    renderAssetForm((p) => <CashAccountForm {...asset} {...p} preset={{ name: 'Fixed saver', accountType: 'fixed_term', tax: 'isa' }} />);
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Fixed saver');
    expect(pressed('Account type')).toBe('Fixed term');
    expect(pressed('Tax')).toBe('Cash ISA');
  });

  it('says what’s wrong and saves nothing', async () => {
    const f = renderAssetForm((p) => <CashAccountForm {...asset} {...p} />);
    f.save();
    await waitFor(() => expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('Choose who owns it')).toBeTruthy();
    set('Name', 'Joint saver');
    set('Balance', '1000');
    pick('Owner', 'Joint');
    set('Ann’s share', '100');
    set(/^Interest a year/, '25');
    f.save();
    expect(await screen.findByText('Enter a share between 0% and 100%')).toBeTruthy();
    expect(screen.getByText('The interest rate must be 20% or less')).toBeTruthy();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it('edits and deletes in the record panel', async () => {
    const acct = makeCashAccount(model, ann.id, { name: 'Halifax' });
    const fake = fakeRepository(data({ cashAccounts: [acct] }));
    renderCashFlow(`${at}/assets`, fake);
    expect((await screen.findByRole('heading', { level: 2, name: 'Cash' }))).toBeTruthy();
    await openAsset('Open Halifax, Ann');
    expect(dialog().getByRole('heading', { name: 'Edit: Halifax' })).toBeTruthy();
    expect(dialog().getByText('Assets · Cash account')).toBeTruthy();
    expect(pressed('Owner')).toBe('Ann');
    set('Balance', '25000');
    saveChanges();
    await waitFor(() => expect(fake.db.cashAccounts[0].balance).toBe(25_000));
    expect(fake.db.cashAccounts[0].id).toBe(acct.id);

    await openAsset('Open Halifax, Ann');
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('Delete the Halifax account?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    await waitFor(() => expect(fake.db.cashAccounts).toHaveLength(0));
  });

  it('counts accounts in the sidebar', async () => {
    renderCashFlow(at, data({ cashAccounts: [makeCashAccount(model, ann.id), makeCashAccount(model, bob.id)] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('link', { name: /^Assets/ }).textContent).toBe('Assets2');
  });
});

describe('in the year drill-down', () => {
  // Ann: salary £60,000, a higher rate taxpayer. Nationwide £50,000 at 4% = £2,000 of taxable interest; Marcus ISA £10,000 at 3% = £300 tax-free.
  // 2026/27: £500 in the personal savings allowance (higher rate), £1,500 at 40% = £600. Non-savings tax: 37,700 × 20% + 9,730 × 40% = £11,432.
  const salary = makeIncome(model, ann.id, { amount: 60_000 });
  const nationwide = makeCashAccount(model, ann.id, { name: 'Nationwide', balance: 50_000, interestRate: 0.04 });
  const isa = makeCashAccount(model, ann.id, { name: 'Marcus ISA', balance: 10_000, interestRate: 0.03, isCashIsa: true });
  const cash = [nationwide, isa];
  const run = () => project(
    { caseRecord: model, people: [ann], profiles: [profiles[0]], incomes: [salary], cashAccounts: cash },
    { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
  ).years[0];

  it('lists the interest as income, with its treatment', () => {
    const rows = incomeSourceRows(run(), [salary], [ann]);
    expect(rows.map((r) => [r.category, r.description, r.amount, r.treatment.label, r.escalation])).toEqual([
      ['Employment (PAYE)', '—', 60_000, 'Income tax · earned', expect.any(String)],
      ['Savings interest', 'Nationwide', 2_000, 'Income tax · savings, no NI', 'Interest 4%, stays in the account'],
      ['Cash ISA interest', 'Marcus ISA', 300, 'Tax-free (cash ISA)', 'Interest 3%, stays in the account'],
    ]);
  });

  it('names a joint owner’s share', () => {
    const joint = makeCashAccount(model, ann.id, { name: 'Joint saver', balance: 50_000, interestRate: 0.04, owners: [{ personId: ann.id, share: 0.6 }, { personId: bob.id, share: 0.4 }] });
    const y = project(
      { caseRecord: model, people: [ann, bob], profiles, incomes: [], cashAccounts: [joint] }, { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    ).years[0];
    expect(incomeSourceRows(y, [], [ann, bob]).map((r) => [r.personId, r.description, r.amount])).toEqual([
      [ann.id, 'Joint saver (joint, 60% share)', 1_200],
      [bob.id, 'Joint saver (joint, 40% share)', 800],
    ]);
  });

  it('puts the savings zone after the other income: the savings allowance, then the savings rates', () => {
    const y = run();
    const pic = taxBandPicture(y, incomeSourceRows(y, [salary], [ann]), ann.id)!;
    expect(pic.nonSavingsTo).toBe(60_000);
    expect(pic.taxedTo).toBe(62_000);
    expect(pic.zones.map((z) => [z.kind, z.part ?? null, z.from, z.to, z.rate])).toEqual([
      ['nil', null, 0, 12_570, 0],
      ['basic', null, 12_570, 50_270, 0.2],
      ['higher', null, 50_270, 60_000, 0.4],
      ['savingsNil', 'psa', 60_000, 60_500, 0],
      ['savings', 'higher', 60_500, 62_000, 0.4],
      ['taxFree', null, 62_000, 62_300, null],
    ]);
    expect(pic.taxFreeParts).toEqual([{ label: 'Cash ISA interest, Marcus ISA', amount: 300 }]);
    // the zones are the tax: non-savings and savings together
    const zoneTax = pic.zones.reduce((t, z) => t + (z.to - z.from) * (z.rate ?? 0), 0);
    const d = y.people[0].taxDetail!;
    expect(zoneTax).toBeCloseTo(d.incomeTax.tax + d.savingsTax!.tax, 6);
  });

  it('a starting rate zone where other income is low', () => {
    // Bob: £14,000 salary leaves £3,570 of the £5,000 starting rate band; £10,000 interest: £3,570 at 0%, £1,000 PSA, £5,430 at 20%
    const pay = makeIncome(model, bob.id, { amount: 14_000 });
    const acct = makeCashAccount(model, bob.id, { balance: 200_000, interestRate: 0.05 });
    const y = project(
      { caseRecord: model, people: [bob], profiles: [profiles[1]], incomes: [pay], cashAccounts: [acct] }, { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    ).years[0];
    const pic = taxBandPicture(y, incomeSourceRows(y, [pay], [bob]), bob.id)!;
    expect(pic.zones.filter((z) => z.part).map((z) => [z.part, z.to - z.from, z.rate])).toEqual([
      ['starting', 3_570, 0], ['psa', 1_000, 0], ['basic', 5_430, 0.2],
    ]);
    expect(y.people[0].taxDetail!.savingsTax!.tax).toBeCloseTo(1_086, 6);
  });

  it('counts interest in gross income but not as cash saved: it stays in the account', () => {
    // tax 11,432 + 600 = 12,032; National Insurance (60,000 − 12,570) × 8% capped at 50,270: 37,700 × 8% + 9,730 × 2% = 3,016 + 194.60
    const c = yearCash(run());
    expect(c.gross).toBe(62_300);
    expect(c.kept).toBe(2_300);
    expect(c.tax).toBeCloseTo(12_032 + 3_210.6, 6);
    expect(c.saved).toBeCloseTo(60_000 - 12_032 - 3_210.6, 6);
    expect(c.net - c.kept).toBeCloseTo(c.saved, 6);
  });

  it('shows the savings tax on the tax card, the zone on the bar and the account on the Assets tab', async () => {
    renderCashFlow(`${at}/years/2026`, data({ people: [{ ...ann }], profiles: [profiles[0]], incomes: [salary], cashAccounts: cash }));
    // the Summary: £62,300 gross, less £15,242.60 tax and NI, less £2,300 kept in the accounts = £44,757.40 saved to the reserve
    const summary = await findSurplusCard();
    expect(summary.getByText('-£2,300')).toBeTruthy();
    expect(summary.getAllByText('+£44,757').map((e) => e.tagName)).toEqual(['P', 'SPAN']); // the headline figure and the last row agree
    // the account's £52,000 at the end of the year is on the Assets tab (below)

    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Income tax · savings, no NI')).toBeTruthy();
    expect(table.getByText('Tax-free (cash ISA)')).toBeTruthy();

    const card = taxWorking();
    expect(card.getByText('Savings income tax')).toBeTruthy();
    expect(card.getByText('Personal savings allowance (0%)')).toBeTruthy();
    expect(card.getByText('on £500 of £500')).toBeTruthy();
    expect(card.getByText('Savings higher rate (40%)')).toBeTruthy();
    expect(card.getAllByText('£600')).toHaveLength(2); // the band and the total
    expect(card.getByText('£11,432')).toBeTruthy();
    expect(card.getByText('£12,032')).toBeTruthy();

    const surplus = within(screen.getByRole('region', { name: 'Against the spending target' }));
    expect(surplus.getByText('Of which interest kept in cash accounts')).toBeTruthy();
    expect(surplus.getByText(/£2,300 of it is interest that stays in the cash accounts; the rest is saved to the cash reserve/)).toBeTruthy();

    const bar = screen.getByRole('group', { name: 'Ann’s income and tax bands' });
    expect(bar.querySelector('[data-part="psa"]')).toBeTruthy();
    expect(bar.querySelector('[data-zone="savings"][data-part="higher"]')).toBeTruthy();
    expect(bar.querySelector('[data-edge="savings"]')).toBeTruthy();
    fireEvent.mouseMove(bar.querySelector('[data-part="psa"]')!);
    expect(screen.getByRole('tooltip').textContent).toContain('Allowance £500: some income in the higher rate band');
    expect(screen.getByText('Savings interest (taxed after other income)')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const acct = within(await screen.findByRole('region', { name: 'Nationwide (cash)' }));
    expect(acct.getByText('£50,000')).toBeTruthy();
    expect(acct.getByText('+£2,000')).toBeTruthy();
    expect(acct.getByText('£52,000')).toBeTruthy();
    expect(acct.getByText('4% (its own rate)')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Marcus ISA (cash ISA)' })).getByText('The interest is tax-free.')).toBeTruthy();
  });
});
