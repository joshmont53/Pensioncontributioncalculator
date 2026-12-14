// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { accountPaymentSummary, bondTopUpSummary } from '../src/app/cashflow/accountPayments';
import {
  fakeRepository, makeBond, makeCase, makeCashAccount, makeClient, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, openAsset } from './cashflow/assetPanel';

// FAT-103: payments into ISAs, general and cash accounts, and bond top-ups, on the Contributions page (the
// FactContributions board's "ISA or general account" and "Bond top-up" forms), and listed on each account's record.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1970-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1968-01-10', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id, { name: 'Base' });
const later = makeScenario(model.id, { name: 'Downsize at 70', isBase: false, sortOrder: 1 });
const isa = makeInvestment(model, ann.id, { name: 'Ann’s stocks and shares ISA', wrapper: 'isa', baseCost: 0 });
const savings = makeCashAccount(model, ann.id, { name: 'Joint savings', owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
const bond = makeBond(model, ann.id, { name: 'Joint investment bond', owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...later }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  incomes: [makeIncome(model, ann.id, { amount: 60_000 })], investments: [isa], cashAccounts: [savings], bonds: [bond], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const payment = (s: typeof base, over: Record<string, unknown> = {}, personId: string | null = ann.id, target = isa.id) => makeScenarioEvent(s, {
  eventType: 'account_payment', personId, targetAssetId: target, triggerKind: 'tax_year', triggerValue: 2026,
  params: { amount: 10_000, frequency: 'annual', endTaxYear: 2040, increase: 'cpi', increaseRate: null, paidFrom: 'cash', ...over },
});

describe('row summaries, as the board', () => {
  it('say how often, the years, the increase and where it’s paid from', () => {
    expect(accountPaymentSummary(payment(base))).toBe('Each year · 2026/27 to 2040/41 · rises with CPI · from cash');
    expect(accountPaymentSummary(payment(base, { amount: 200, frequency: 'monthly', endTaxYear: null, increase: 'none', paidFrom: 'surplus' })))
      .toBe('Monthly · £200 · only from surplus income · no end');
    expect(accountPaymentSummary(payment(base, { frequency: 'one_off', endTaxYear: null, increase: 'none' }))).toBe('One-off · 2026/27 · from cash');
    const top = makeScenarioEvent(base, { eventType: 'bond_top_up', targetAssetId: bond.id, triggerKind: 'tax_year', triggerValue: 2027, params: { premium: 50_000, segments: 20, frequency: 'one_off', endTaxYear: null } });
    expect(bondTopUpSummary(top)).toBe('One-off · 2027/28 · 20 segments');
  });
});

describe('the Contributions page', () => {
  it('has the board’s six types, in its order', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data()));
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const tiles = within(within(screen.getByRole('dialog')).getByRole('group', { name: 'What are you adding?' })).getAllByRole('button');
    expect(tiles.map((t) => t.textContent?.split(/(?=[A-Z][a-z]+ )/)[0])).toHaveLength(6);
    expect(tiles[1].textContent).toContain('ISA or general account');
    expect(tiles[4].textContent).toContain('Bond top-up');
  });

  it('the side menu counts each payment once, however many scenarios it is in', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ scenarioEvents: [payment(base), payment(later)] })));
    expect((await screen.findByRole('link', { name: /^Contributions/ })).textContent).toBe('Contributions1');
  });

  it('adds a payment into Ann’s ISA, in two scenarios', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^ISA or general account/ }));
    for (const s of ['Into', 'How much', 'When and growth', 'In which scenarios']) expect(panel.getByRole('region', { name: s })).toBeTruthy();
    expect(panel.getByText('ISA allowance: £20,000 a year each, less Lifetime ISA payments and Bed and ISA. Anything over goes to cash, with a warning.')).toBeTruthy();
    expect(panel.getByText('Surplus only: pays in what is left after spending, up to this amount')).toBeTruthy();
    fireEvent.click(within(panel.getByRole('group', { name: 'Whose' })).getByRole('button', { name: 'Ann' }));
    const account = panel.getByLabelText('Account') as HTMLSelectElement;
    expect([...account.options].map((o) => o.textContent)).toEqual(['Ann’s stocks and shares ISA', 'A new account in this scenario…', 'Add a new account on Assets…']);
    fireEvent.change(panel.getByLabelText('Amount'), { target: { value: '10000' } });
    fireEvent.change(panel.getByLabelText(/Last tax year/), { target: { value: '2040' } });
    fireEvent.click(within(panel.getByRole('group', { name: 'Increases' })).getByRole('button', { name: 'CPI' }));
    fireEvent.click(panel.getByRole('switch', { name: 'Downsize at 70' }));
    fireEvent.click(panel.getByRole('button', { name: 'Add payment' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(2));
    expect(fake.db.scenarioEvents.map((e) => e.scenarioId).sort()).toEqual([base.id, later.id].sort());
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'account_payment', personId: ann.id, targetAssetId: isa.id, triggerValue: 2026, params: { amount: 10_000, frequency: 'annual', endTaxYear: 2040, increase: 'cpi', paidFrom: 'cash' } });
    const row = within(await screen.findByRole('button', { name: 'Open Into Ann’s stocks and shares ISA, Ann Smith' }));
    expect(row.getByText('Each year · 2026/27 to 2040/41 · rises with CPI · from cash')).toBeTruthy();
    expect(row.getByText('£10,000 a year')).toBeTruthy();
    expect(row.getByText('Every scenario')).toBeTruthy();
  });

  it('lists a joint payment under Joint, with the scenarios it’s in', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ scenarioEvents: [payment(later, { amount: 200, frequency: 'monthly', endTaxYear: null, increase: 'none', paidFrom: 'surplus' }, null, savings.id)] })));
    const row = within(await screen.findByRole('button', { name: 'Open Into Joint savings, Joint' }));
    expect(row.getByText('Monthly · £200 · only from surplus income · no end')).toBeTruthy();
    expect(row.getByText('£2,400 a year')).toBeTruthy();
    expect(row.getByText('Downsize at 70')).toBeTruthy();
  });

  it('adds a bond top-up', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Bond top-up/ }));
    expect([...(panel.getByLabelText('Bond') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Joint investment bond', 'A new bond in this scenario…']);
    expect((panel.getByLabelText('Segments') as HTMLInputElement).value).toBe('20');
    expect(panel.getByText('Each premium starts its own 5% allowance from the year it is paid.')).toBeTruthy();
    fireEvent.change(panel.getByLabelText('Premium'), { target: { value: '50000' } });
    fireEvent.change(panel.getByLabelText('First tax year'), { target: { value: '2027' } });
    fireEvent.click(panel.getByRole('button', { name: 'Add bond top-up' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'bond_top_up', personId: null, targetAssetId: bond.id, triggerValue: 2027, params: { premium: 50_000, segments: 20, frequency: 'one_off', endTaxYear: null } });
    expect(await screen.findByRole('button', { name: 'Open Into Joint investment bond, Joint' })).toBeTruthy();
  });
});

describe('each account’s record', () => {
  it('lists what’s paid in, with a link to Contributions', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data({ scenarioEvents: [payment(base)] })));
    await openAsset('Open Ann’s stocks and shares ISA, Ann');
    const paid = card('Paying in, in each scenario');
    const text = '£10,000 a year · Each year · 2026/27 to 2040/41 · rises with CPI · from cash';
    expect(paid.getByText(text)).toBeTruthy();
    fireEvent.click(paid.getByRole('button', { name: `Edit ${text} on Contributions` }));
    expect(await screen.findByRole('heading', { name: 'Edit: Into Ann’s stocks and shares ISA' })).toBeTruthy();
  });

  it('“Add on Contributions” on a cash account opens a payment into it', async () => {
    renderCashFlow(`${at}/assets`, fakeRepository(data()));
    await openAsset('Open Joint savings, Joint');
    fireEvent.click(card('Paying in, in each scenario').getByRole('button', { name: 'Add on Contributions' }));
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByRole('form', { name: 'Add payment' })).toBeTruthy();
    expect((panel.getByLabelText('Account') as HTMLSelectElement).value).toBe(savings.id);
  });
});

describe('the year drill-down (FAT-103)', () => {
  it('the ISA allowance this year: each person’s bar and what made it up', async () => {
    renderCashFlow(`${at}/years/2026`, fakeRepository(data({ scenarioEvents: [payment(base, { amount: 12_000, increase: 'none' })] })));
    await screen.findByRole('tablist', { name: 'Year detail' });
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const panel = screen.getByRole('group', { name: 'ISA allowance this year' }).textContent;
    expect(panel).toContain('Ann£12,000 of £20,000');
    expect(panel).toContain('£12,000 paid in');
    expect(panel).toContain('Bob£0 of £20,000');
    expect(panel).toContain('Payments in, Bed and ISA and Lifetime ISA payments all count. Unused allowance is lost at 5 April.');
    // and the Summary's ISA ring
    fireEvent.click(screen.getByRole('tab', { name: /Summary/ }));
    expect(within(screen.getByRole('group', { name: 'Ann’s allowances' })).getByRole('img', { name: 'ISA allowance: £12,000 of £20,000 used' })).toBeTruthy();
    // the payment is its own row, not a pension contribution
    const surplus = within(screen.getByRole('region', { name: /Surplus and where it went|Shortfall and how it was funded/ }));
    expect(surplus.getByText('Payments into accounts').closest('div')!.lastElementChild!.textContent).toBe('-£12,000');
    expect(surplus.queryByText('Pension contributions paid')).toBeNull();
  });
});
