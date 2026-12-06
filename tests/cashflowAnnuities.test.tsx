// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { annuityPeriod, annuitySummary } from '../src/app/cashflow/annuities';
import { incomeSourceRows, nonSavingsText } from '../src/app/cashflow/drilldown';
import { fakeRepository, makeAnnuity, makeCase, makeClient, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-65: annuities being paid in the Pensions section, their rows under Income, and in the year drill-down.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1955-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1953-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = () => screen.getByRole('form');
const section = () => screen.findByRole('region', { name: 'Pensions' });
async function addAnnuity() {
  fireEvent.click(within(await section()).getByRole('button', { name: 'Add pension' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Annuity being paid' }));
}

describe('helpers', () => {
  it('summarise an annuity', () => {
    const a = makeAnnuity(model, ann.id, { increaseType: 'rpi', increaseCap: 0.05, guaranteeYears: 5, jointLifePersonId: bob.id, jointLifeRate: 0.5 });
    expect(annuitySummary(a, [ann, bob])).toBe('£6,000 a year (1 June 2026) · increases RPI, capped at 5% · for life · 5-year guarantee · 50% to Bob Smith');
    expect(annuitySummary(makeAnnuity(model, ann.id, { endDate: '2031-10-31' }))).toBe('£6,000 a year (1 June 2026) · level · until 31 October 2031');
    expect(annuityPeriod({ endDate: null }, 2026)).toBe('Being paid');
    expect(annuityPeriod({ endDate: '2031-10-31' }, 2026)).toBe('Being paid, to 2031/32');
    expect(annuityPeriod({ endDate: '2026-03-31' }, 2026)).toBe('Ended before the projection');
  });
});

describe('the Pensions section', () => {
  it('adds an RPI annuity capped at 5%, joint life with Bob', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addAnnuity();
    set('Who receives it', ann.id);
    set('Provider', 'Acme Life');
    set('Amount being paid (£ a year)', '6,000');
    expect((screen.getByLabelText('As at') as HTMLInputElement).value).toBe('2026-06-01');
    expect((screen.getByLabelText('Increases') as HTMLSelectElement).value).toBe('none');
    set('Increases', 'rpi');
    set(/^Capped at/, '5');
    set('Guarantee period (years, optional)', '5');
    // the joint-life list leaves out the annuitant
    expect(within(screen.getByLabelText('Joint life: paid on to')).queryByRole('option', { name: 'Ann Smith' })).toBeNull();
    set('Joint life: paid on to', bob.id);
    set('Share paid on (%)', '50');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add annuity' }));
    await waitFor(() => expect(fake.db.annuities).toHaveLength(1));
    expect(fake.db.annuities[0]).toMatchObject({
      personId: ann.id, provider: 'Acme Life', annualAmount: 6_000, amountAsAt: '2026-06-01', increaseType: 'rpi', increaseRate: null, increaseCap: 0.05,
      endDate: null, guaranteeYears: 5, jointLifePersonId: bob.id, jointLifeRate: 0.5,
    });
    expect((await screen.findByRole('listitem', { name: 'Acme Life annuity, Ann Smith' })).textContent).toContain('50% to Bob Smith');
  });

  it('a fixed-rate, fixed-term annuity', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addAnnuity();
    set('Who receives it', ann.id);
    set('Provider', 'Term Co');
    set('Amount being paid (£ a year)', '2400');
    set('Increases', 'fixed');
    set('Rate a year (%)', '3');
    set('End date (fixed-term only)', '2031-10-31');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add annuity' }));
    await waitFor(() => expect(fake.db.annuities).toHaveLength(1));
    expect(fake.db.annuities[0]).toMatchObject({ increaseType: 'fixed', increaseRate: 0.03, increaseCap: null, endDate: '2031-10-31', jointLifePersonId: null, jointLifeRate: null });
  });

  it('says what’s missing and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addAnnuity();
    set('Who receives it', ann.id);
    fireEvent.click(within(form()).getByRole('button', { name: 'Add annuity' }));
    await waitFor(() => expect(screen.getByLabelText('Provider').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Amount being paid (£ a year)').getAttribute('aria-invalid')).toBe('true');
    // then the rules between fields
    set('Provider', 'Acme Life');
    set('Amount being paid (£ a year)', '6000');
    set('End date (fixed-term only)', '2026-01-01');
    set('Joint life: paid on to', bob.id);
    fireEvent.click(within(form()).getByRole('button', { name: 'Add annuity' }));
    expect(await within(form()).findByText('The end date must be after the amount’s date')).toBeTruthy();
    expect(within(form()).getByText('Enter the share paid on to them')).toBeTruthy();
    expect(fake.db.annuities).toHaveLength(0);
  });

  it('edits and deletes', async () => {
    const a = makeAnnuity(model, ann.id);
    const fake = fakeRepository(data({ annuities: [a] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Acme Life annuity, Ann Smith' }));
    expect((screen.getByLabelText('Who receives it') as HTMLSelectElement).disabled).toBe(true);
    set('Amount being paid (£ a year)', '6500');
    fireEvent.click(within(form()).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fake.db.annuities[0].annualAmount).toBe(6_500));
    expect(fake.db.annuities[0].id).toBe(a.id);

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Acme Life annuity, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Acme Life annuity, Ann Smith' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete annuity' }));
    await waitFor(() => expect(fake.db.annuities).toHaveLength(0));
  });

  it('counts annuities in the sidebar', async () => {
    renderCashFlow(at, data({ annuities: [makeAnnuity(model, ann.id)] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('button', { name: /^Pensions/ }).textContent).toBe('Pensions1');
  });
});

describe('under Income', () => {
  it('shows each annuity as a row from Pensions, which opens the record', async () => {
    const a = makeAnnuity(model, ann.id);
    renderCashFlow(`${at}/income`, data({ annuities: [a] }));
    const row = await screen.findByRole('listitem', { name: 'Acme Life annuity, Ann Smith' });
    expect(row.textContent).toContain('Being paid · £6,000 a year (1 June 2026) · level · for life');
    fireEvent.click(within(row).getByRole('button', { name: 'Open Acme Life annuity, Ann Smith, in Pensions' }));
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe(`${at}/pensions`));
    expect(screen.getByTestId('search').textContent).toBe(`?pension=${a.id}`);
    expect(await screen.findByRole('form', { name: 'Edit Acme Life annuity, Ann Smith' })).toBeTruthy();
  });
});

describe('in the year drill-down', () => {
  it('is an income row taxed as pension income, and part of non-savings income', () => {
    const a = makeAnnuity(model, ann.id, { increaseType: 'rpi', increaseCap: 0.05 });
    const p = project(
      { caseRecord: model, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], incomes: [], annuities: [a] },
      { id: base.id, caseId: model.id }, { overrides: [] },
    );
    const y = p.years.find((x) => x.year === 2030)!;
    const rows = incomeSourceRows(y, [], [ann], [], [a]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ incomeType: 'annuity', category: 'Annuity', description: 'Acme Life', annuityId: a.id });
    expect(rows[0].escalation).toMatch(/^RPI [\d.]+% \(cap 5%\)$/);
    expect(rows[0].treatment.label).toBe('Income tax · pension, no NI');
    expect(nonSavingsText(y, rows, ann.id)).toMatch(/^Annuity £[\d,]+ = £[\d,]+ non-savings income$/);
  });
});
