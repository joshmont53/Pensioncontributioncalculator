// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { chartRows } from '../src/app/cashflow/projection';
import { balanceSheet } from '../src/app/cashflow/yearSummary';
import { NetAssetsTooltip } from '../src/app/cashflow/components/NetAssetsChart';
import { formatPounds } from '../src/app/format';
import {
  makeCase, makeCashAccount, makeClient, makeDcPension, makeIncome, makeInvestment, makeLiability, makeOtherAsset, makePerson, makeProfile, makeProperty, makeScenario, makeStudentLoan, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-111: the main chart's Net assets view (the CashFlow board): each year's assets at the end of the year by type,
// what's owed below £0 and net assets as a line, in nominal or today's money. Done when its figures equal the balance
// sheet totals for each year. Gifts and inheritances are marked in the year they arrive (FAT-99's note).

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1970-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1968-02-01' });
const model = makeCase(household.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 88 })];
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd', amount: 40_000, escalationType: 'none' });
const inheritance = makeIncome(model, ann.id, { incomeType: 'inheritance_received', description: 'From Aunt May', amount: 100_000, frequency: 'one_off', startTaxYear: 2028, escalationType: 'none' });
const home = makeProperty(model, ann.id, { name: 'Family home', propertyUse: 'main_residence', value: 400_000, growthRate: 0.03, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 150_000 });
const isa = makeInvestment(model, ann.id, { name: 'ISA', wrapper: 'isa', value: 40_000, baseCost: null });
const savings = makeCashAccount(model, ann.id, { name: 'Savings', balance: 20_000, isCashIsa: true });
const car = makeOtherAsset(model, bob.id, { name: 'Car', value: 15_000 });
const mortgage = makeLiability(model, ann.id, { category: 'mortgage', name: 'Mortgage', balance: 120_000, interestRate: 0.04, repaymentType: 'repayment', termEnd: '2036-06-01', monthlyPayment: null, securedOnAssetId: home.id });
const loan = makeStudentLoan(model, { personId: bob.id, plan: 'plan_2', balance: 12_000 });
const facts = {
  caseRecord: model, people: [ann, bob], profiles, incomes: [salary, inheritance], properties: [home], dcPensions: [pot], investments: [isa], cashAccounts: [savings],
  otherAssets: [car], liabilities: [mortgage], studentLoans: [loan],
};
const data = (): FakeData => ({
  clients: [household], people: [ann, bob], cases: [model], scenarios: [base], profiles, incomes: [salary, inheritance], properties: [home], dcPensions: [pot],
  investments: [isa], cashAccounts: [savings], otherAssets: [car], liabilities: [mortgage], studentLoans: [loan],
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const p = project(facts, { id: base.id, caseId: model.id, isBase: true }, { overrides: [] });

describe('the figures', () => {
  it('equal the balance sheet totals for each year, nominal and in today’s money', () => {
    for (const basis of ['nominal', 'real'] as const) {
      const rows = chartRows(p, [ann, bob], basis);
      expect(rows.length).toBe(p.years.length);
      p.years.forEach((y, i) => {
        const b = balanceSheet(y);
        const k = basis === 'real' ? y.cpiIndex : 1;
        const r = rows[i];
        expect(r.assetsEnd).toBeCloseTo(b.assetsEnd / k, 6);
        expect(r.owedEnd).toBeCloseTo(b.owedEnd / k, 6);
        expect(r.netWorth).toBeCloseTo(b.netEnd / k, 6);
        // the types add up to the assets
        expect(r.property + r.pensions + r.investments + r.cash + r.otherAssets).toBeCloseTo(r.assetsEnd, 6);
      });
    }
  });

  it('puts each asset under the board’s type: a cash ISA is cash, a car other assets', () => {
    const y = p.years[0];
    const r = chartRows(p, [ann, bob], 'nominal')[0];
    const closing = (pred: (a: (typeof y.assets)[number]) => boolean) => y.assets.filter(pred).reduce((t, a) => t + a.closing, 0);
    expect(r.property).toBeCloseTo(closing((a) => Boolean(a.property)), 6);
    expect(r.pensions).toBeCloseTo(closing((a) => Boolean(a.dcPension)), 6);
    expect(r.investments).toBeCloseTo(closing((a) => Boolean(a.investment || a.bond)), 6);
    expect(r.cash).toBeCloseTo(closing((a) => Boolean(a.cashAccount) || a.assetId.startsWith('cash-reserve:')), 6);
    expect(r.otherAssets).toBe(15_000);
    expect(r.owedEnd).toBeGreaterThan(0);
  });
});

describe('the hover card', () => {
  const rows = chartRows(p, [ann, bob], 'nominal');
  it('lists each type, the assets, what’s owed and net assets', () => {
    const r = rows[0];
    render(<NetAssetsTooltip active payload={[{ payload: r }]} />);
    expect(screen.getByText('Property').nextSibling!.textContent).toBe(formatPounds(r.property));
    expect(screen.getByText('Assets').nextSibling!.textContent).toBe(formatPounds(r.assetsEnd));
    expect(screen.getByText('Owed').nextSibling!.textContent).toBe(`−${formatPounds(r.owedEnd)}`);
    expect(screen.getByText('Net assets').nextSibling!.textContent).toBe(formatPounds(r.netWorth));
    expect(screen.queryByText(/gifts, inheritances and payouts/)).toBeNull();
  });

  it('says an inheritance is in the cash, not growth, in the year it arrives', () => {
    const r = rows.find((x) => x.year === 2028)!;
    render(<NetAssetsTooltip active payload={[{ payload: r }]} />);
    expect(screen.getByText('Includes £100,000 of gifts, inheritances and payouts received this year, paid into the cash reserve: not growth')).toBeTruthy();
  });
});

describe('on the scenario page', () => {
  it('switches between Cash flow and Net assets, and keeps the choice in the address', async () => {
    renderCashFlow(at, data());
    expect(await screen.findByRole('heading', { name: 'Cash flow' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Chart' })).getByRole('button', { name: 'Net assets' }));
    expect(await screen.findByRole('heading', { name: 'Net assets' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Cash flow' })).toBeNull();
    const key = within(screen.getByRole('list', { name: 'Key' }));
    for (const k of ['Property', 'Pensions', 'Investments', 'Cash', 'Other assets', 'Owed: mortgages, loans and student loans', 'Net assets', 'Gift, inheritance or payout received']) {
      expect(key.getByText(k)).toBeTruthy();
    }
  });

  it('opens on Net assets from ?chart=assets, and its table has each year’s balance sheet', async () => {
    renderCashFlow(`${at}?chart=assets`, data());
    expect(await screen.findByRole('heading', { name: 'Net assets' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Net assets figures' }));
    const heads = table.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Tax year', 'Ages', 'Property', 'Pensions', 'Investments', 'Cash', 'Other assets', 'Assets', 'Owed', 'Net assets', 'Gifts, inheritances and payouts']);
    const first = table.getAllByRole('row')[1];
    const cells = within(first).getAllByRole('cell').map((c) => c.textContent);
    const b = balanceSheet(p.years[0]);
    expect(cells.slice(-4)).toEqual([formatPounds(b.assetsEnd), formatPounds(b.owedEnd), formatPounds(b.netEnd), '—']);
  });

  it('in today’s money, divides by each year’s CPI index', async () => {
    renderCashFlow(`${at}?chart=assets&money=real`, data());
    expect(await screen.findByText(/^In today’s money: each year’s figures divided by CPI inflation/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show figures as a table' }));
    const table = within(screen.getByRole('table', { name: 'Net assets figures' }));
    const last = table.getAllByRole('row').at(-1)!;
    const y = p.years.at(-1)!;
    expect(within(last).getAllByRole('cell').at(-2)!.textContent).toBe(formatPounds(balanceSheet(y).netEnd / y.cpiIndex));
  });
});
