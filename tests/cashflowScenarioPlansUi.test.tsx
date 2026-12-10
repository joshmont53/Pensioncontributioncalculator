// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeRepository, makeBond, makeCase, makeClient, makeDcPension, makeInvestment, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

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
const NEW_IN = /A new plan in Consolidate/;

describe('adding a plan in a scenario', () => {
  it('saves a SIPP ticked as new in Consolidate at nil, with the scenario, and badges its row', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Pensions' })).getByRole('button', { name: 'Add pension' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Defined contribution pension' }));
    set('Whose pension', ann.id);
    set('Provider or scheme', 'New SIPP');
    set('Pension type', 'sipp');
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText('Fund value (£)')).toBeNull();
    expect(screen.queryByLabelText('Of which crystallised (£)')).toBeNull();
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add pension' }));
    await waitFor(() => expect(fake.repo.dcPensions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      provider: 'New SIPP', fundValue: 0, crystallisedValue: 0, scenarioId: consolidate.id,
    })));
    const row = await screen.findByRole('listitem', { name: 'New SIPP pension, Ann Smith' });
    expect(within(row).getByText('New in Consolidate')).toBeTruthy();
  });

  it('shows the tick box read-only when editing', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit New SIPP pension, Ann Smith' }));
    const sw = screen.getByRole('switch', { name: NEW_IN });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect((sw as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Fund value (£)')).toBeNull();
  });

  it('leaves VCT, EIS and SEIS out of the account types for a new scenario investment', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/assets`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add investment account' }));
    const types = () => [...(screen.getByLabelText('Account type') as HTMLSelectElement).options].map((o) => o.value);
    expect(types()).toContain('vct');
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(types()).not.toContain('vct');
    expect(types()).not.toContain('eis');
    expect(types()).not.toContain('seis');
    expect(screen.queryByLabelText(/Base cost/)).toBeNull();
  });

  it('saves a new cash account in the scenario at nil', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/assets`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add cash account' }));
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText(/^Balance/)).toBeNull();
    set('Provider or account name', 'Easy saver');
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add account' }));
    await waitFor(() => expect(fake.repo.cashAccounts.save).toHaveBeenCalledWith(null, expect.objectContaining({ balance: 0, scenarioId: consolidate.id })));
  });
});

describe('a new bond and investment account in a scenario', () => {
  it('saves a new bond at nil, with no premiums', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at(consolidate)}/assets`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add investment bond' }));
    fireEvent.click(screen.getByRole('switch', { name: NEW_IN }));
    expect(screen.queryByLabelText('Premium 1: amount (£)')).toBeNull();
    set('Provider or policy name', 'New bond');
    set('Type', 'offshore_bond');
    set('Owner', ann.id);
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add bond' }));
    await waitFor(() => expect(fake.repo.bonds.save).toHaveBeenCalledWith(null, expect.objectContaining({ value: 0, premiums: [], scenarioId: consolidate.id })));
  });

  it('lists them, badged, in their scenario', async () => {
    const bond = makeBond(model, ann.id, { name: 'New bond', value: 0, premiums: [], scenarioId: consolidate.id });
    const isa = makeInvestment(model, ann.id, { name: 'New ISA', wrapper: 'isa', value: 0, scenarioId: consolidate.id });
    const fake = fakeRepository(data({ bonds: [bond], investments: [isa] }));
    renderCashFlow(`${at(consolidate)}/assets`, fake);
    expect(within(await screen.findByRole('listitem', { name: /New bond/ })).getByText('New in Consolidate')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: /New ISA/ })).getByText('New in Consolidate')).toBeTruthy();
  });
});

describe('which scenario lists it', () => {
  it('isn’t listed in the base scenario', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(base)}/pensions`, fake);
    await screen.findByRole('region', { name: 'Pensions' });
    expect(screen.queryByRole('listitem', { name: 'New SIPP pension, Ann Smith' })).toBeNull();
  });

  it('takes contributions in its own scenario', async () => {
    const fake = fakeRepository(data({ dcPensions: [{ ...newSipp }] }));
    renderCashFlow(`${at(consolidate)}/pensions`, fake);
    const b = within(await screen.findByRole('group', { name: 'Contributions into New SIPP' }));
    fireEvent.click(b.getByRole('button', { name: 'Add contribution' }));
    set('How it’s paid', 'relief_at_source');
    set('Amount (£)', '400');
    fireEvent.click(within(screen.getByRole('form', { name: 'Contribution into New SIPP' })).getByRole('button', { name: 'Add contribution' }));
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({ assetId: newSipp.id })));
  });
});
