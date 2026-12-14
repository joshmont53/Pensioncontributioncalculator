// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeCase, makeCashAccount, makeClient, makeDcPension, makeInvestment, makeLiability, makePerson, makeProfile, makeProperty, makeScenario, makeStudentLoan, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { card, dialog, openAsset, pick, set } from './cashflow/assetPanel';

// FAT-188: the Assets page as the FactAssets and Assets boards: Cards, Table and Visual, the record panel, and the
// plans on a record by scenario.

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
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1973-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const retire = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];

const home = makeProperty(model, ann.id, { name: 'The Cottage', propertyUse: 'main_residence', value: 400_000, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
const shares = makeInvestment(model, ann.id, { name: 'Share portfolio', value: 100_000 });
const savings = makeCashAccount(model, ann.id, { name: 'Joint savings', balance: 50_000, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }, { ...retire }], profiles,
  properties: [home], investments: [shares], cashAccounts: [savings], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const view = (v: 'Cards' | 'Table' | 'Visual') => fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: v }));

describe('the Assets page', () => {
  it('has the board’s header, and Cards groups the records with their totals', async () => {
    renderCashFlow(`${at}/assets`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Assets' })).toBeTruthy();
    // the Assets board's header line (FAT-111): net worth, assets and owed, today
    expect(screen.getByText('Net worth £550,000 · assets £550,000 · owed £0')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Import from a fact-find' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'Add asset' }).getAttribute('href')).toBe(`${at}/assets/new`);
    const page = within(screen.getByRole('region', { name: 'Assets' }));
    const groups = page.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(groups).toEqual(['Property', 'Investments and bonds', 'Cash']);
    expect(page.getAllByText('£400,000').length).toBeGreaterThan(0);
    expect(screen.getByText(/Click a record to edit it\. Facts are the same in every scenario/)).toBeTruthy();
  });

  it('switches between Cards, Table and Visual, and remembers the choice', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await screen.findByRole('heading', { level: 1, name: 'Assets' });
    view('Table');
    const table = within(screen.getByRole('table', { name: 'Assets' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Type', 'Owner', 'Value', 'Risk level', 'Money in or out']);
    await waitFor(() => expect(fake.repo.viewPreferences.set).toHaveBeenCalledWith('facts.assets', 'table'));

    view('Visual');
    expect(screen.getByRole('heading', { name: 'What they own, and what they owe' })).toBeTruthy();
    const owners = within(screen.getByRole('region', { name: 'Who owns what' }));
    // Ann: her share of the home and the savings, and all of the shares; Joint: the joint plans' full value
    expect(owners.getByText('£325,000')).toBeTruthy();
    expect(owners.getByText('£225,000')).toBeTruthy();
    expect(owners.getByText('£450,000')).toBeTruthy();
    await waitFor(() => expect(fake.repo.viewPreferences.set).toHaveBeenCalledWith('facts.assets', 'visual'));
  });

  it('Visual: what they own, pensions included, against what they owe, to the same scale (FAT-111)', async () => {
    const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 150_000 });
    const mortgage = makeLiability(model, ann.id, { category: 'mortgage', name: 'Mortgage', balance: 140_000, repaymentType: 'repayment', termEnd: '2040-06-01', monthlyPayment: null });
    const loan = makeStudentLoan(model, { personId: bob.id, plan: 'plan_2', balance: 10_000 });
    renderCashFlow(`${at}/assets`, data({ dcPensions: [pot], liabilities: [mortgage], studentLoans: [loan] }));
    expect(await screen.findByText('Net worth £550,000 · assets £700,000 · owed £150,000')).toBeTruthy();
    view('Visual');
    const own = within(screen.getByRole('region', { name: 'What they own' }));
    expect(own.getByRole('img', { name: 'Pensions £150,000, on Pensions' })).toBeTruthy();
    // £150,000 owed of £700,000 owned: the bar is that share of the width
    expect((own.getByRole('img', { name: 'Owed £150,000, to the same scale' }) as HTMLElement).style.width).toBe(`${(150_000 / 700_000) * 100}%`);
    expect(own.getByText('Mortgage £140,000 and Bob’s student loan £10,000, drawn to the same scale')).toBeTruthy();
  });

  it('opens the saved view', async () => {
    renderCashFlow(`${at}/assets`, data({ viewPreferences: [{ ownerId: 'o', viewKey: 'facts.assets', view: 'table', updatedAt: '2026-12-01T00:00:00Z' }] }));
    expect(await screen.findByRole('table', { name: 'Assets' })).toBeTruthy();
  });

  it('a table row opens the record panel', async () => {
    renderCashFlow(`${at}/assets`, data());
    await screen.findByRole('heading', { level: 1, name: 'Assets' });
    view('Table');
    fireEvent.click(within(screen.getByRole('table', { name: 'Assets' })).getByRole('button', { name: 'Open Joint savings, Joint' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Joint savings' })).toBeTruthy();
  });

  it('?asset= opens the record straight away', async () => {
    renderCashFlow(`${at}/assets?asset=${shares.id}`, data());
    expect(await screen.findByRole('heading', { name: 'Edit: Share portfolio' })).toBeTruthy();
    expect(dialog().getByText('Assets · Investment account')).toBeTruthy();
  });

  it('a sale added under another scenario’s pill is saved in that scenario', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    await openAsset('Open Share portfolio, Ann');
    const sales = card('Sales in each scenario');
    expect(within(sales.getByRole('group', { name: 'Scenario' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Base', 'Retire early']);
    pick('Scenario', 'Retire early');
    fireEvent.click(card('Sales in each scenario').getByRole('button', { name: 'Add sale' }));
    set('Amount a year', '5000');
    fireEvent.click(within(card('Sales in each scenario').getByRole('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ eventType: 'investment_sale', scenarioId: retire.id, investmentId: shares.id });
  });

  it('a GIA has a "Paying in" card, with payments added on Contributions (FAT-103)', async () => {
    renderCashFlow(`${at}/assets`, data());
    await openAsset('Open Share portfolio, Ann');
    expect(screen.getByRole('region', { name: 'Paying in, in each scenario' })).toBeTruthy();
  });
});
