// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { dbChoiceSummary, stateChoiceSummary } from '../src/app/cashflow/scenarioChoices';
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
const strip = (what: string) => screen.findByLabelText(`Retire early choice for ${what}`);
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('helpers', () => {
  it('say what the scenario does against the default', () => {
    expect(stateChoiceSummary('Retire early', sp, null)).toBe('In Retire early: the default (not deferred)');
    const e = makeScenarioEvent(early, { eventType: 'defer_state_pension', statePensionId: sp.id, params: { deferralYears: 2 } });
    expect(stateChoiceSummary('Retire early', sp, e)).toBe('In Retire early: deferred 2 years (default: not deferred)');
    const d = makeScenarioEvent(early, {
      eventType: 'take_db_pension', dbPensionId: db.id, params: { startAgeYears: 60, startAgeMonths: 6, taxFreeCash: 'maximum', taxFreeCashAmount: null },
    });
    expect(dbChoiceSummary('Retire early', db, d)).toBe('In Retire early: taken at 60 and 6 months, the most tax-free cash (default: taken at 65, no tax-free cash)');
  });
});

describe('in a scenario other than the base', () => {
  it('defers the State Pension for this scenario only, then goes back to the default', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    const row = await strip('State Pension');
    expect(row.textContent).toContain('In Retire early: the default (not deferred)');
    fireEvent.click(within(row).getByRole('button', { name: 'Change for Retire early' }));
    set('Years to defer in Retire early', '2');
    fireEvent.click(within(row).getByRole('button', { name: 'Save choice' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      scenarioId: early.id, caseId: model.id, eventType: 'defer_state_pension', statePensionId: sp.id, personId: ann.id, params: { deferralYears: 2 },
    });
    expect(fake.db.statePensions[0].deferralYears).toBe(0); // the record's default is untouched
    expect((await strip('State Pension')).textContent).toContain('In Retire early: deferred 2 years (default: not deferred)');

    fireEvent.click(within(await strip('State Pension')).getByRole('button', { name: 'Use default' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('takes the DB pension at 60 with the most tax-free cash', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    const row = await strip('Acme');
    fireEvent.click(within(row).getByRole('button', { name: 'Change for Retire early' }));
    set('Taken at (age) in Retire early', '60');
    set('and months', '6');
    set('Tax-free cash', 'maximum');
    fireEvent.click(within(row).getByRole('button', { name: 'Save choice' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'take_db_pension', dbPensionId: db.id, params: { startAgeYears: 60, startAgeMonths: 6, taxFreeCash: 'maximum', taxFreeCashAmount: null },
    });
    expect((await strip('Acme')).textContent).toContain('taken at 60 and 6 months, the most tax-free cash (default: taken at 65, no tax-free cash)');
  });

  it('says what’s wrong and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(pensionsIn(early), fake);
    const row = await strip('Acme');
    fireEvent.click(within(row).getByRole('button', { name: 'Change for Retire early' }));
    set('Taken at (age) in Retire early', '45');
    set('Tax-free cash', 'amount');
    fireEvent.click(within(row).getByRole('button', { name: 'Save choice' }));
    expect(await within(row).findByText('The age it’s taken must be 50 or more')).toBeTruthy();
    expect(within(row).getByText('Enter the tax-free cash')).toBeTruthy();
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });

  it('no tax-free cash choice without the scheme’s commutation factor; no choice at all for a scheme being paid', async () => {
    renderCashFlow(pensionsIn(early), data({
      dbPensions: [{ ...db, commutationFactor: null }, makeDbPension(model, ann.id, { schemeName: 'Old job', inPayment: true })],
    }));
    fireEvent.click(within(await strip('Acme')).getByRole('button', { name: 'Change for Retire early' }));
    expect((screen.getByLabelText('Tax-free cash') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Retire early choice for Old job')).toBeNull();
  });

  it('deleting a pension says its scenario choices go too', async () => {
    const e = makeScenarioEvent(early, { eventType: 'defer_state_pension', statePensionId: sp.id, params: { deferralYears: 2 } });
    const fake = fakeRepository(data({ scenarioEvents: [e] }));
    renderCashFlow(pensionsIn(early), fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit State Pension, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete State Pension, Ann Smith' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('with the scenario choices about it');
    fireEvent.click(screen.getByRole('button', { name: 'Delete State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(0));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('in the base scenario', () => {
  it('shows no choices, and says where to make them', async () => {
    renderCashFlow(pensionsIn(base), data());
    expect((await screen.findByRole('region', { name: 'Pensions' })).textContent).toContain('The base scenario uses each pension’s own choices.');
    expect(screen.queryByLabelText(/choice for/)).toBeNull();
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
