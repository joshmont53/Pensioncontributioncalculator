// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText } from '../src/app/cashflow/drilldown';
import { statePensionSummary, statePensionTiming } from '../src/app/cashflow/statePensions';
import { fakeRepository, makeCase, makeClient, makePerson, makeProfile, makeScenario, makeStatePension, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-63: the Pensions section (State Pension), its rows under Income, and State Pension in the year drill-down.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
// Ann: State Pension age 67 on 1 January 2029. Ben: reached it before April 2016.
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1962-01-01', sex: 'female' });
const ben = makePerson(household.id, { firstName: 'Ben', lastName: 'Smith', isClient: true, dateOfBirth: '1950-07-10', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...ben }], cases: [{ ...model }], scenarios: [{ ...base }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = () => screen.getByRole('form');
const section = () => screen.findByRole('region', { name: 'Pensions' });
async function addStatePension() {
  fireEvent.click(within(await section()).getByRole('button', { name: 'Add pension' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'State Pension' }));
}

describe('helpers', () => {
  it('say which State Pension someone gets and when', () => {
    expect(statePensionTiming(ann)).toEqual({ scheme: 'new', spaText: '1 January 2029 (67)', problem: null });
    expect(statePensionTiming(ben)).toEqual({ scheme: 'pre2016', spaText: 'before 6 April 2016', problem: null });
    expect(statePensionTiming({ ...ann, dateOfBirth: '1952-05-01', sex: null }).problem).toBe('Add Ann’s sex under People: it decides whether they get the new State Pension.');
    expect(statePensionTiming({ ...ann, dateOfBirth: null }).problem).toBe('Add Ann’s date of birth under People: State Pension depends on it.');
  });

  it('summarise a record', () => {
    expect(statePensionSummary(makeStatePension(model, ann.id, { forecastWeekly: 221.2, weeklyAsAt: '2026-11-01', deferralYears: 2 }), ann))
      .toBe('Forecast £221.20 a week (1 November 2026) · from 1 January 2029 (67) · deferred 2 years');
    expect(statePensionSummary(makeStatePension(model, ann.id, { qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01' }), ann))
      .toBe('30 qualifying years to 1 June 2026, more from earnings · from 1 January 2029 (67)');
    expect(statePensionSummary(makeStatePension(model, ben.id, { basicWeekly: 169.5, additionalWeekly: 40, weeklyAsAt: '2026-04-06' }), ben))
      .toBe('Being paid: basic £169.50 + additional £40 a week (6 April 2026)');
  });
});

describe('the Pensions section', () => {
  it('is in the sidebar with a count, and opens its page', async () => {
    renderCashFlow(at, data({ statePensions: [makeStatePension(model, ann.id, { forecastWeekly: 221.2, weeklyAsAt: '2026-11-01' })] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    const row = within(facts).getByRole('link', { name: /^Pensions/ });
    expect(row.textContent).toBe('Pensions1');
    expect(row.getAttribute('href')).toBe(`${at}/pensions`);
    fireEvent.click(row);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pensions' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('listitem', { name: 'State Pension, Ann Smith' }).textContent).toContain('Forecast £221.20 a week');
  });

  it('adds a State Pension from a DWP forecast, dated the valuation date by default', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    expect((await section()).textContent).toContain('No pensions added yet.');
    await addStatePension();
    set('Whose State Pension', ann.id);
    expect(within(form()).getByText('1 January 2029 (67)')).toBeTruthy();
    expect((screen.getByLabelText('Forecast date') as HTMLInputElement).value).toBe('2026-06-01');
    set('Forecast (£ a week)', '221.20');
    set('Years to defer', '1');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(1));
    expect(fake.db.statePensions[0]).toMatchObject({
      caseId: model.id, clientId: household.id, personId: ann.id, forecastWeekly: 221.2, weeklyAsAt: '2026-06-01',
      qualifyingYears: null, qualifyingYearsAsAt: null, basicWeekly: null, additionalWeekly: null, continueAccruing: false, deferralYears: 1,
    });
    expect((await screen.findByRole('listitem', { name: 'State Pension, Ann Smith' })).textContent).toContain('deferred 1 year');
  });

  it('adds one from qualifying years, with the credits tick box', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addStatePension();
    set('Whose State Pension', ann.id);
    fireEvent.click(within(form()).getByRole('button', { name: 'Qualifying years' }));
    set('Qualifying years', '28');
    fireEvent.click(screen.getByRole('switch', { name: /National Insurance credits/ }));
    fireEvent.click(within(form()).getByRole('button', { name: 'Add State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(1));
    expect(fake.db.statePensions[0]).toMatchObject({ forecastWeekly: null, weeklyAsAt: null, qualifyingYears: 28, qualifyingYearsAsAt: '2026-06-01', continueAccruing: true });
  });

  it('says what’s missing and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addStatePension();
    fireEvent.click(within(form()).getByRole('button', { name: 'Add State Pension' }));
    expect(await within(form()).findByText('Choose whose State Pension this is')).toBeTruthy();
    set('Whose State Pension', ann.id);
    fireEvent.click(within(form()).getByRole('button', { name: 'Add State Pension' }));
    expect(await within(form()).findByText('Enter a weekly amount or the qualifying years')).toBeTruthy();
    expect(fake.db.statePensions).toHaveLength(0);
  });

  it('asks for the basic and additional amounts being paid for someone who reached State Pension age before April 2016', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addStatePension();
    set('Whose State Pension', ben.id);
    expect(screen.queryByLabelText('Forecast (£ a week)')).toBeNull();
    expect(screen.queryByLabelText('Years to defer')).toBeNull();
    set('Basic (£ a week)', '169.50');
    set('Additional (£ a week)', '40');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(1));
    expect(fake.db.statePensions[0]).toMatchObject({ personId: ben.id, basicWeekly: 169.5, additionalWeekly: 40, weeklyAsAt: '2026-06-01', forecastWeekly: null, deferralYears: 0 });
  });

  it('offers only clients without one; a person whose scheme can’t be told gets a message', async () => {
    const lee = makePerson(household.id, { firstName: 'Lee', lastName: 'Smith', isClient: true, dateOfBirth: '1952-05-01', sex: null });
    renderCashFlow(`${at}/pensions`, data({ people: [{ ...ann }, { ...ben }, lee], statePensions: [makeStatePension(model, ann.id, { forecastWeekly: 200, weeklyAsAt: '2026-06-01' })] }));
    await addStatePension();
    const options = [...(screen.getByLabelText('Whose State Pension') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toEqual(['Choose…', 'Ben Smith', 'Lee Smith']);
    set('Whose State Pension', lee.id);
    expect(within(form()).getByText('Add Lee’s sex under People: it decides whether they get the new State Pension.')).toBeTruthy();
  });

  it('edits and deletes', async () => {
    const sp = makeStatePension(model, ann.id, { forecastWeekly: 221.2, weeklyAsAt: '2026-11-01' });
    const fake = fakeRepository(data({ statePensions: [sp] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit State Pension, Ann Smith' }));
    expect((screen.getByLabelText('Whose State Pension') as HTMLSelectElement).disabled).toBe(true);
    set('Forecast (£ a week)', '230');
    fireEvent.click(within(form()).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.statePensions[0].forecastWeekly).toBe(230));

    fireEvent.click(await screen.findByRole('button', { name: 'Edit State Pension, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete State Pension, Ann Smith' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete State Pension' }));
    await waitFor(() => expect(fake.db.statePensions).toHaveLength(0));
  });
});

describe('under Income', () => {
  it('shows each State Pension as a row from Pensions, which opens the record', async () => {
    const sp = makeStatePension(model, ann.id, { qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' });
    renderCashFlow(`${at}/income`, data({ statePensions: [sp] }));
    const row = await screen.findByRole('listitem', { name: 'State Pension, Ann Smith' });
    expect(row.textContent).toContain('From 2028/29 · 35 qualifying years to 1 June 2026');
    fireEvent.click(within(row).getByRole('button', { name: 'Open State Pension, Ann Smith, in Pensions' }));
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe(`${at}/pensions`));
    expect(screen.getByTestId('search').textContent).toBe(`?pension=${sp.id}`);
    expect(await screen.findByRole('form', { name: 'Edit State Pension, Ann Smith' })).toBeTruthy();
  });
});

describe('in the year drill-down', () => {
  it('is an income row taxed as pension income, and part of non-savings income', () => {
    const sp = makeStatePension(model, ann.id, { qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' });
    const p = project(
      { caseRecord: model, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 85 })], incomes: [], statePensions: [sp] },
      { id: base.id, caseId: model.id }, { overrides: [] },
    );
    const y = p.years.find((x) => x.year === 2030)!;
    const rows = incomeSourceRows(y, [], [ann]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ incomeType: 'state_pension', category: 'State Pension', escalation: 'Full rate (triple lock)', statePensionId: sp.id });
    expect(rows[0].treatment.label).toBe('Income tax · pension, no NI');
    expect(nonSavingsText(y, rows, ann.id)).toMatch(/^State Pension £[\d,]+ = £[\d,]+ non-savings income$/);
  });
});
