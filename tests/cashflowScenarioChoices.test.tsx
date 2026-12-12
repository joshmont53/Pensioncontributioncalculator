// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeCase, makeClient, makeDbPension, makePerson, makeScenario, makeScenarioEvent, makeStatePension, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-159: a scenario's pension choices, set under each pension in the Pensions section.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1970-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const sp = makeStatePension(model, ann.id, { forecastWeekly: 230, weeklyAsAt: '2026-06-01' });
const db = makeDbPension(model, ann.id, { schemeName: 'Acme', commutationFactor: 12 });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }, { ...early }],
  statePensions: [{ ...sp }], dbPensions: [{ ...db }], ...over,
});
const pensionsIn = (s: { id: string }) => `/cash-flow/cases/${model.id}/scenarios/${s.id}/pensions`;
const card = (title: string) => within(screen.getByRole('region', { name: title }));
const DEFER = 'Deferral in each scenario';
const TAKEN = 'When it’s taken, in each scenario';
/** Opens a record and its choice card, on the open scenario. */
const open = async (record: string, title: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Open ${record}, Ann Smith` }));
  return card(title);
};
const set = (title: string, label: string | RegExp, value: string) => fireEvent.change(card(title).getByLabelText(label), { target: { value } });
const pick = (title: string, group: string, option: string) => fireEvent.click(within(card(title).getByRole('group', { name: group })).getByRole('button', { name: option }));
const save = (title: string) => fireEvent.click(within(card(title).getByRole('form')).getByRole('button', { name: 'Save' }));

describe('in a scenario other than the base', () => {
  it('defers the State Pension for this scenario only, then goes back to the pension’s own figures', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    const c = await open('State Pension', DEFER);
    expect(within(c.getByRole('group', { name: 'Scenario' })).getByRole('button', { name: 'Retire early' }).getAttribute('aria-pressed')).toBe('true');
    expect(c.getByText('None in Retire early.')).toBeTruthy();
    fireEvent.click(c.getByRole('button', { name: 'Set for this scenario' }));
    set(DEFER, 'Years to defer', '2');
    save(DEFER);
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      scenarioId: early.id, caseId: model.id, eventType: 'defer_state_pension', statePensionId: sp.id, personId: ann.id, params: { deferralYears: 2 },
    });
    expect(fake.db.statePensions[0].deferralYears).toBe(0); // the record's own figure is untouched
    expect(await card(DEFER).findByText('Deferred 2 years')).toBeTruthy();

    fireEvent.click(card(DEFER).getByRole('button', { name: 'Edit Retire early' }));
    fireEvent.click(within(card(DEFER).getByRole('form')).getByRole('button', { name: 'Use the pension’s own figures' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('takes the DB pension at 60 with the most tax-free cash', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    fireEvent.click((await open('Acme', TAKEN)).getByRole('button', { name: 'Set for this scenario' }));
    set(TAKEN, 'Taken at (age)', '60');
    set(TAKEN, 'and months', '6');
    pick(TAKEN, 'Tax-free cash', 'Maximum');
    save(TAKEN);
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'take_db_pension', dbPensionId: db.id, params: { startAgeYears: 60, startAgeMonths: 6, taxFreeCash: 'maximum', taxFreeCashAmount: null },
    });
    expect(await card(TAKEN).findByText('At 60 and 6 months, maximum tax-free cash')).toBeTruthy();
  });

  it('says what’s wrong and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    fireEvent.click((await open('Acme', TAKEN)).getByRole('button', { name: 'Set for this scenario' }));
    set(TAKEN, 'Taken at (age)', '45');
    pick(TAKEN, 'Tax-free cash', 'An amount');
    save(TAKEN);
    expect(await card(TAKEN).findByText('The age it’s taken must be 50 or more')).toBeTruthy();
    expect(card(TAKEN).getByText('Enter the tax-free cash')).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });

  it('no tax-free cash choice without the scheme’s commutation factor; no choice at all for a scheme being paid', async () => {
    renderCashFlow(pensionsIn(early), data({
      dbPensions: [{ ...db, commutationFactor: null }, makeDbPension(model, ann.id, { schemeName: 'Old job', inPayment: true })],
    }));
    fireEvent.click((await open('Acme', TAKEN)).getByRole('button', { name: 'Set for this scenario' }));
    expect(within(card(TAKEN).getByRole('group', { name: 'Tax-free cash' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['None']);
    expect(card(TAKEN).getByText('Add the commutation factor to the scheme to take cash.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Old job, Ann Smith' }));
    expect(screen.queryByRole('region', { name: TAKEN })).toBeNull();
  });

  it('deleting a pension says its scenario choices go too', async () => {
    const e = makeScenarioEvent(early, { eventType: 'defer_state_pension', statePensionId: sp.id, params: { deferralYears: 2 } });
    const fake = fakeRepository(data({ scenarioEvents: [e] }));
    renderCashFlow(pensionsIn(early), fake);
    await open('State Pension', DEFER);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('with the scenario choices about it');
    fireEvent.click(screen.getByRole('button', { name: 'Delete State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(0));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('in the base scenario', () => {
  it('has no choice: Base uses the pension’s own figures', async () => {
    renderCashFlow(pensionsIn(base), data());
    const c = await open('Acme', TAKEN);
    expect(c.getByText('Base uses the pension’s own figures above.')).toBeTruthy();
    expect((c.getByRole('button', { name: 'Set for this scenario' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('copying', () => {
  it('a duplicated scenario keeps its choices', async () => {
    const e = makeScenarioEvent(early, { eventType: 'defer_state_pension', statePensionId: sp.id, params: { deferralYears: 2 } });
    const fake = fakeRepository(data({ scenarioEvents: [e] }));
    const copy = await fake.repo.scenarios.duplicate(early.id, { name: 'Retire early 2' });
    expect(fake.db.scenarioEvents.filter((x) => x.scenarioId === copy.id)).toMatchObject([{ statePensionId: sp.id, params: { deferralYears: 2 } }]);
  });
});
