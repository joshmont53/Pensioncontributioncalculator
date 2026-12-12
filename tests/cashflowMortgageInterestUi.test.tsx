// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { repaymentOutgoings } from '../src/app/cashflow/liabilities';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makeLiability, makeOutgoing, makePerson, makeProfile, makeProperty, makeScenario, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { findTaxWorking } from './cashflow/drillDown';

// FAT-102: a mortgage's interest feeds Section 24 on the property it's secured on, its repayments are made as "Auto"
// outgoings, and the property lists the mortgage among its linked records (boards AddAsset, DrillAssets, Spending).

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
const shares = [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: 0.3 }];
const flat = makeProperty(model, ann.id, { name: '14 Mill Lane', value: 300_000, owners: shares });
// £1,000 a month, 1 void month, £2,000 expenses: £9,000 profit; Ann 70% £6,300, Bob 30% £2,700
const rent = makeIncome(model, null, {
  incomeType: 'rental', description: 'Mill Lane rent', amount: 1_000, frequency: 'monthly', escalationType: 'rental',
  rental: { propertyAssetId: flat.id, voidMonths: 1, annualExpenses: 2_000 },
});
const salary = makeIncome(model, ann.id, { amount: 30_000, escalationType: 'none' });
// interest only, £120,000 at 4%: £4,800 of interest a year, all of it the payments
const loan = (over = {}) => makeLiability(model, ann.id, {
  category: 'mortgage', name: 'Buy-to-let mortgage', balance: 120_000, balanceAsAt: '2026-06-01', interestRate: 0.04, securedOnAssetId: flat.id,
  repaymentType: 'interest_only', termEnd: '2042-03-01', monthlyPayment: null, owners: shares, ...over,
});
const food = makeOutgoing(model, { description: 'Food and groceries', amount: 9_600 });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  incomes: [salary, rent], properties: [{ ...flat }], liabilities: [loan()], outgoings: [{ ...food, steps: [] }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const dialog = () => within(screen.getByRole('dialog'));
const pick = (group: string, option: string) => fireEvent.click(within(screen.getAllByRole('group', { name: group })[0]).getByRole('button', { name: option }));

describe('Section 24 from the mortgage interest', () => {
  it('Ann’s 70% of the £4,800 interest, £3,360 × 20% = £672 off her tax', async () => {
    renderCashFlow(`${at}/years/2026`, data());
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const card = await findTaxWorking();
    expect(card.getAllByText('Finance cost relief (Section 24, 20%)')).toHaveLength(2);
    expect(card.getByText('−£672')).toBeTruthy();
    // £3,486 + £1,260 − £672
    expect(card.getByText('£4,074')).toBeTruthy();
  });

  it('the drill-down’s property card shows the mortgage, the equity and the interest credit (board DrillAssets)', async () => {
    renderCashFlow(`${at}/years/2026`, data());
    fireEvent.click(await screen.findByRole('tab', { name: /Assets/ }));
    const prop = within((await screen.findByText('14 Mill Lane (buy-to-let)')).closest('section, article, div[class*="rounded"]')!.parentElement!);
    expect(prop.getByText('Mortgage')).toBeTruthy();
    expect(prop.getByText('Buy-to-let mortgage')).toBeTruthy();
    expect(prop.getByText('Equity')).toBeTruthy();
    expect(prop.getByText('Mortgage interest')).toBeTruthy();
    expect(prop.getByText('20% credit (Section 24), not off the rent')).toBeTruthy();
    expect(prop.getByText('£4,800')).toBeTruthy();
  });

  it('a property that isn’t let gives no credit; its interest isn’t shown as relieved', () => {
    const p = project(
      { caseRecord: model, people: [ann, bob], profiles: [], incomes: [salary], properties: [flat], liabilities: [loan()] },
      { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    );
    const y = p.years[0];
    expect(y.assets.find((a) => a.property?.propertyId === flat.id)!.property).toMatchObject({ financeCosts: null });
    expect(y.people.every((x) => x.taxDetail?.section24 == null)).toBe(true);
  });
});

describe('repayments as Auto outgoings', () => {
  it('one a debt, from its schedule: who pays, the title and the amount', () => {
    const p = project(
      { caseRecord: model, people: [ann, bob], profiles: [], incomes: [salary], properties: [flat], liabilities: [loan(), loan({ id: 'car', category: 'car_finance', name: 'Car finance', securedOnAssetId: null, repaymentType: null, termEnd: null, balance: 6_000, interestRate: 0, monthlyPayment: 250, owners: [{ personId: bob.id, share: 1 }] })] },
      { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
    );
    const rows = repaymentOutgoings(p.years[0], [ann, bob], [flat]);
    expect(rows.map((r) => [r.description, r.who, r.category, r.type])).toEqual([
      ['Mortgage on 14 Mill Lane', 'Joint', 'Debt repayment', 'Auto'],
      ['Car finance', 'Bob', 'Debt repayment', 'Auto'],
    ]);
    expect(rows[0].amount).toBeCloseTo(4_800, 6);
    expect(rows[1].amount).toBeCloseTo(3_000, 6);
  });

  it('the Spending page shows them as “Debt repayment *”, and editing the mortgage changes them', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/spending`, fake);
    await screen.findByRole('heading', { level: 1, name: 'Spending' });
    pick('View', 'Visual');
    let cats = within(await screen.findByRole('region', { name: 'By category' }));
    expect(cats.getByText('Debt repayment *')).toBeTruthy();
    expect(cats.getByText('£4,800')).toBeTruthy();
    expect(cats.getByText('* From the Liabilities tab. Insurance premiums join here with protection.')).toBeTruthy();
    // not in the spending totals
    expect(screen.getAllByText('£9,600 a year').length).toBeGreaterThan(0);

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Liabilities/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Mortgage on 14 Mill Lane' }));
    fireEvent.change(dialog().getByLabelText('Rate now'), { target: { value: '5' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.liabilities[0].interestRate).toBe(0.05));

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Spending/ }));
    await screen.findByRole('heading', { level: 1, name: 'Spending' });
    pick('View', 'Visual');
    cats = within(await screen.findByRole('region', { name: 'By category' }));
    expect(cats.getByText('£6,000')).toBeTruthy();
  });
});

describe('the property’s linked records (board AddAsset)', () => {
  it('lists the mortgage on it, which opens on Liabilities', async () => {
    renderCashFlow(`${at}/assets`, data());
    fireEvent.click(await screen.findByRole('button', { name: /^Open 14 Mill Lane/ }));
    const card = within(dialog().getByRole('region', { name: 'Linked records' }));
    expect(card.getByText('Rent from it: Mill Lane rent, on Income')).toBeTruthy();
    expect(card.getByText('A mortgage on it: Buy-to-let mortgage, on Liabilities')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: 'Edit Buy-to-let mortgage on Liabilities' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Liabilities' })).toBeTruthy();
    expect(await screen.findByText('Liabilities · Mortgage')).toBeTruthy();
    expect((screen.getByLabelText('Balance') as HTMLInputElement).value).toBe('120000');
  });

  it('with nothing linked, says what could be', async () => {
    renderCashFlow(`${at}/assets`, data({ incomes: [salary], liabilities: [] }));
    fireEvent.click(await screen.findByRole('button', { name: /^Open 14 Mill Lane/ }));
    const card = within(dialog().getByRole('region', { name: 'Linked records' }));
    expect(card.getByText('Rent from it: add on Income (Rental), linked to this property')).toBeTruthy();
    expect(card.getByText('A mortgage on it: add on Liabilities, linked to this property')).toBeTruthy();
    expect(card.getByText('So rent, mortgage interest and the sale all know which property they belong to.')).toBeTruthy();
  });

  it('the property form has no mortgage interest field any more', async () => {
    renderCashFlow(`${at}/assets`, data());
    fireEvent.click(await screen.findByRole('button', { name: /^Open 14 Mill Lane/ }));
    expect(dialog().queryByLabelText(/Mortgage interest/)).toBeNull();
  });
});
