// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeRepository, makeBond, makeCase, makeClient, makeDcPension, makeInvestment, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';
import { moreDetail, pick, renderAssetForm } from './cashflow/assetPanel';
import { BondForm } from '../src/app/cashflow/components/BondForm';
import { CashAccountForm } from '../src/app/cashflow/components/CashAccountForm';
import { InvestmentForm } from '../src/app/cashflow/components/InvestmentForm';
import { bondAllowanceTerms } from '../src/app/cashflow/bonds';

// FAT-172: plans a scenario creates, on screen. Ticked when added, they start at nil and only that scenario lists them.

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
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false, sortOrder: 1 });
const newSipp = makeDcPension(model, ann.id, { provider: 'New SIPP', pensionType: 'sipp', fundValue: 0, scenarioId: consolidate.id });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }, { ...consolidate }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], ...over,
});
const at = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const NEW_IN = /A new plan in the open scenario \(Consolidate\)/;
const asset = { caseId: model.id, clientId: household.id, valuationDate: '2026-06-01', people: [ann], label: 'Add', scenario: { id: consolidate.id, name: consolidate.name } };

describe('adding a plan in a scenario', () => {
  it('saves a SIPP ticked as new in Consolidate at nil, with the scenario, and badges its row', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add pension' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Defined contribution/ }));
    fireEvent.click(within(panel.getByRole('group', { name: 'Whose pension' })).getByRole('button', { name: 'Ann' }));
    set('Provider', 'New SIPP');
    set('Pension type', 'sipp');
    fireEvent.click(panel.getByRole('button', { name: 'More detail ▾' }));
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText('Fund value')).toBeNull();
    expect(screen.queryByLabelText(/Of which crystallised/)).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Add pension' }));
    await waitFor(() => expect(fake.repo.dcPensions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      provider: 'New SIPP', fundValue: 0, crystallisedValue: 0, scenarioId: consolidate.id,
    })));
    const row = await screen.findByRole('button', { name: 'Open SIPP, Ann Smith' });
    expect(within(row).getByText('New in Consolidate')).toBeTruthy();
  });

  it('shows the tick box read-only when editing', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open SIPP, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'More detail ▾' }));
    const sw = screen.getByRole('switch', { name: NEW_IN });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect((sw as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Fund value')).toBeNull();
  });

  it('leaves VCT, EIS and SEIS out of the account types for a new scenario investment', async () => {
    renderAssetForm((p) => <InvestmentForm {...asset} {...p} />);
    const types = () => within(screen.getByRole('group', { name: 'Account type' })).getAllByRole('button').map((b) => b.textContent);
    expect(types()).toContain('VCT');
    moreDetail();
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(types()).not.toContain('VCT');
    expect(types()).not.toContain('EIS');
    expect(types()).not.toContain('SEIS');
    expect(screen.queryByLabelText(/Base cost/)).toBeNull();
  });

  it('saves a new cash account in the scenario at nil', async () => {
    const f = renderAssetForm((p) => <CashAccountForm {...asset} {...p} />);
    moreDetail();
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText(/^Balance/)).toBeNull();
    set('Name', 'Easy saver');
    pick('Owner', 'Ann');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalledWith(expect.objectContaining({ balance: 0, scenarioId: consolidate.id })));
  });
});

describe('a new bond and investment account in a scenario', () => {
  it('saves a new bond at nil, with no premiums', async () => {
    const f = renderAssetForm((p) => <BondForm {...asset} {...p} allowance={bondAllowanceTerms(2026)} />);
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText('Premium 1: amount')).toBeNull();
    set('Name', 'New bond');
    pick('Type', 'Offshore');
    pick('Owner', 'Ann');
    f.save();
    await waitFor(() => expect(f.onSave).toHaveBeenCalledWith(expect.objectContaining({ value: 0, premiums: [], scenarioId: consolidate.id })));
  });

  it('lists them, badged, in their scenario, and only there', async () => {
    const bond = makeBond(model, ann.id, { name: 'New bond', value: 0, premiums: [], scenarioId: consolidate.id });
    const isa = makeInvestment(model, ann.id, { name: 'New ISA', wrapper: 'isa', value: 0, scenarioId: consolidate.id });
    const fake = fakeRepository(data({ bonds: [bond], investments: [isa] }));
    renderCashFlow(`${at(consolidate)}/assets`, fake);
    expect(within(await screen.findByRole('button', { name: 'Open New bond, Ann' })).getByText('New in Consolidate')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Open New ISA, Ann' })).getByText('New in Consolidate')).toBeTruthy();
    // its sub-cards offer only its own scenario's pill
    fireEvent.click(screen.getByRole('button', { name: 'Open New ISA, Ann' }));
    const sales = within(screen.getByRole('region', { name: 'Sales in each scenario' }));
    expect(within(sales.getByRole('group', { name: 'Scenario' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Consolidate']);
  });
});

describe('which scenario lists it', () => {
  it('isn’t listed in the base scenario', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(base)}/pensions`, fake);
    await screen.findByRole('heading', { level: 1, name: 'Pensions' });
    expect(screen.queryByRole('button', { name: 'Open SIPP, Ann Smith' })).toBeNull();
  });

  it('takes contributions in its own scenario', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(consolidate)}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(within(panel.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Pension contribution/ }));
    fireEvent.click(within(panel.getByRole('group', { name: 'Whose' })).getByRole('button', { name: 'Ann' }));
    expect((panel.getByLabelText('Pension') as HTMLSelectElement).value).toBe(newSipp.id);
    fireEvent.click(within(panel.getByRole('group', { name: 'Method' })).getByRole('button', { name: 'Relief at source' }));
    fireEvent.change(panel.getByLabelText('Paid through'), { target: { value: '' } });
    fireEvent.change(panel.getByLabelText('Employee'), { target: { value: '400' } });
    fireEvent.click(panel.getByRole('button', { name: 'Add pension contribution' }));
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({ assetId: newSipp.id })));
  });

});
