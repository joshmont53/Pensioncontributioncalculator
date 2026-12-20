// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-200: Annuitise, a fifth type under "Withdrawals in each scenario", and the bought annuity in the year drill-down.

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
// 60 on 6 April 2026, the projection's first day
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1964-09-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const pot = makeDcPension(model, ann.id, { fundValue: 200_000 });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })], dcPensions: [{ ...pot }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const card = () => within(screen.getByRole('region', { name: 'Withdrawals in each scenario' }));
const set = (label: string | RegExp, value: string) => fireEvent.change(card().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(card().getByRole('group', { name: group })).getByRole('button', { name: option }));
const saveForm = () => fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Save' }));
const openAdd = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
  fireEvent.click(card().getByRole('button', { name: 'Add withdrawal' }));
  pick('Type', 'Annuitise');
};
const annuity = (params: Record<string, unknown> = {}, trigger: { triggerKind: 'age' | 'tax_year'; triggerValue: number } = { triggerKind: 'tax_year', triggerValue: 2026 }) => makeScenarioEvent(base, {
  eventType: 'dc_annuity', personId: ann.id, dcPensionId: pot.id, ...trigger,
  params: {
    portion: 'all', portionAmount: null, portionPercent: null, taxFreeCash: 'max', taxFreeCashAmount: null, increase: 'none', increaseRate: null,
    rate: null, provider: null, frequency: 'monthly', timing: 'advance', guaranteeYears: 0, jointLifePersonId: null, jointLifeRate: null,
    charge: 'none', chargeAmount: null, chargePercent: null, ...params,
  },
});

describe('Annuitise under the pot in Pensions', () => {
  it('shows the board’s fields and what it buys, and saves it', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await openAdd();
    for (const g of ['When', 'How much of the pot', 'Tax-free cash', 'Increases', 'Paid', 'Timing', 'Guarantee period', 'Joint life: paid on to', 'Charge']) {
      expect(card().getByRole('group', { name: g })).toBeTruthy();
    }
    expect(within(card().getByRole('group', { name: 'Joint life: paid on to' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['No one', 'Bob']);
    set('At age', '60');
    expect(card().getByText('Ann is 60 on 6 April 2026, so it’s bought at the start of 2026/27.')).toBeTruthy();
    // 200,000: 50,000 tax-free cash, 150,000 at the level rate at 60 (6.4%) = 9,600 a year
    expect(await card().findByText(/^At 60 \(2026\/27\) the pot is projected at £200,000\. Tax-free cash: £50,000, to Ann’s cash\. Purchase price: £150,000 at 6\.4% = £9,600 a year, level, paid monthly in advance \(£800 a month\)\./)).toBeTruthy();
    expect((card().getByLabelText(/^Annuity rate/) as HTMLInputElement).placeholder).toBe('From Settings: 6.4%');
    expect(card().getByText(/within Ann’s lump sum allowance \(£268,275, none used\)\. It goes to her cash; the rest buys the annuity\./)).toBeTruthy();
    set(/^Provider/, 'Acme Life');
    saveForm();
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'dc_annuity', dcPensionId: pot.id, personId: ann.id, triggerKind: 'age', triggerValue: 60,
      params: { portion: 'all', taxFreeCash: 'max', increase: 'none', rate: null, provider: 'Acme Life', frequency: 'monthly', timing: 'advance', guaranteeYears: 0, jointLifePersonId: null },
    });
    expect(await card().findByText('Annuitise at 60: all of it, 25% tax-free cash, 6.4% from Settings, Level, monthly in advance · about £9,600 a year')).toBeTruthy();
  });

  it('says a drawdown on the pot ends when the whole pot is bought', async () => {
    const drawdown = makeScenarioEvent(base, {
      eventType: 'dc_drawdown', personId: ann.id, dcPensionId: pot.id, triggerKind: 'age', triggerValue: 60,
      params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 10_000, endAge: null, increase: 'none', increaseRate: null },
    });
    renderCashFlow(`${at}/pensions`, fakeRepository(data({ scenarioEvents: [drawdown] })));
    await openAdd();
    set('At age', '62');
    expect(card().getByText('The pot’s other withdrawals in this scenario stop when it’s bought: the drawdown from 60 ends after 2027/28. Shortfall funding can’t draw the money used.')).toBeTruthy();
    pick('How much of the pot', 'A percentage');
    expect(card().queryByText(/stop when it’s bought/)).toBeNull();
  });

  it('a fixed increase needs the quoted rate: says so and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await openAdd();
    set('At age', '65');
    pick('Increases', 'Fixed rate');
    set('Increase a year', '3');
    saveForm();
    expect(await card().findByText(/^Enter the quoted rate/)).toBeTruthy();
    expect(fake.repo.scenarioEvents.save).not.toHaveBeenCalled();
  });

  it('edits and deletes the annuity', async () => {
    const fake = fakeRepository(data({ scenarioEvents: [annuity()] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Personal pension, Ann Smith' }));
    fireEvent.click(await card().findByRole('button', { name: /^Edit Annuitise in 2026\/27/ }));
    expect(within(card().getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Annuitise' }).getAttribute('aria-pressed')).toBe('true');
    expect((card().getByLabelText('In tax year') as HTMLSelectElement).value).toBe('2026');
    fireEvent.click(within(card().getByRole('form')).getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete annuity' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });
});

describe('in the year drill-down', () => {
  it('shows the purchase, the annuity’s income and its card', async () => {
    renderCashFlow(`${at}/years/2026`, data({ scenarioEvents: [annuity({ provider: 'Acme Life' })] }));
    expect(await screen.findByText(/^Ann Smith buys an annuity from Acme Life with the .+ pension on 6 April 2026, at 60: £200,000.00 of the pot used; tax-free cash £50,000.00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Income/ }));
    expect((await screen.findAllByText('Acme Life')).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('tab', { name: /Assets & liabilities/ }));
    const box = within(await screen.findByRole('group', { name: 'Acme Life annuity' }));
    expect(box.getByText('£9,600 this year')).toBeTruthy();
  });
});
