// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { incomeSourceRows, nonSavingsText, taxBandPicture } from '../src/app/cashflow/drilldown';
import { dbFirstYear, dbPensionSummary, dbStartAge, indexationText } from '../src/app/cashflow/dbPensions';
import { fakeRepository, makeCase, makeClient, makeDbPension, makePerson, makeProfile, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-64: defined benefit schemes in the Pensions section, their rows under Income, and in the year drill-down.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
// Ann: 65 on 15 June 2035, 62 on 15 June 2032.
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1970-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);

const data = (over: Partial<FakeData> = {}): FakeData => ({ clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }], ...over });
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = () => screen.getByRole('form');
const section = () => screen.findByRole('region', { name: 'Pensions' });
async function addScheme() {
  fireEvent.click(within(await section()).getByRole('button', { name: 'Add pension' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Defined benefit/ }));
}
const pick = (group: string, option: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: option }));
const save = (name = 'Add pension') => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
/** Unfold a "More detail" section of the panel. */
const more = (section: string) => fireEvent.click(within(screen.getByRole('region', { name: section })).getByRole('button', { name: 'More detail ▾' }));
const pills = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').map((b) => b.textContent);
const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);


describe('helpers', () => {
  it('describe revaluation and increases', () => {
    expect(indexationText('cpi', null, 0.025)).toBe('CPI, capped at 2.5%');
    expect(indexationText('rpi', null, null)).toBe('RPI');
    expect(indexationText('fixed', 0.03, null)).toBe('3% a year');
    expect(indexationText('none', null, null)).toBe('none');
  });

  it('summarise a scheme', () => {
    const d = makeDbPension(model, ann.id, {
      schemeName: 'Acme', annualPension: 14_000, startAgeYears: 62, startAgeMonths: 6, revaluationCap: 0.025, increaseType: 'fixed', increaseRate: 0.03,
      commutationFactor: 12, taxFreeCash: 'maximum',
    });
    expect(dbStartAge(d)).toBe('62 and 6 months');
    expect(dbPensionSummary(d, ann)).toBe(
      '£14,000 a year at 65 (1 June 2026) · taken at 62 and 6 months on 15 December 2032 · revalued CPI, capped at 2.5% · increases 3% a year · the most tax-free cash',
    );
    expect(dbFirstYear(d, ann, 2026)).toBe('From 2032/33');
    const paid = makeDbPension(model, ann.id, { inPayment: true, annualPension: 8_000, increaseType: 'rpi', increaseCap: 0.05 });
    expect(dbPensionSummary(paid, ann)).toBe('Being paid: £8,000 a year (1 June 2026) · increases RPI, capped at 5%');
    expect(dbFirstYear(paid, ann, 2026)).toBe('Being paid');
    expect(dbFirstYear(d, { dateOfBirth: null }, 2026)).toBe('Needs a date of birth');
  });
});

describe('the Pensions section', () => {
  it('adds a scheme taken early with the most tax-free cash', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addScheme();
    pick('Whose pension', 'Ann');
    set('Scheme name', 'Acme');
    set('Pension a year', '14,000');
    expect((screen.getByLabelText('As at') as HTMLInputElement).value).toBe('2026-06-01');
    set('Taken at (age)', '62');
    set('Early retirement reduction a year', '4');
    pick('Revaluation before it’s paid', 'Fixed');
    set('Rate', '2.5');
    more('Tax-free cash, death and transfer value');
    pick('Tax-free cash', 'Maximum');
    set('Commutation factor', '12');
    save();
    await waitFor(() => expect(fake.db.dbPensions).toHaveLength(1));
    expect(fake.db.dbPensions[0]).toMatchObject({
      personId: ann.id, schemeName: 'Acme', annualPension: 14_000, inPayment: false, startAgeYears: 62, startAgeMonths: 0,
      revaluationType: 'fixed', revaluationRate: 0.025, revaluationCap: null, increaseType: 'cpi', increaseRate: null, increaseCap: 0.025,
      earlyRetirementFactor: 0.04, lateRetirementFactor: 0, commutationFactor: 12, taxFreeCash: 'maximum', taxFreeCashAmount: null,
    });
    expect((await screen.findByRole('button', { name: 'Open Acme, Ann Smith' })).textContent).toContain('taken at 62 on 15 June 2032');
  });

  it('a pension being paid hides the start, revaluation and tax-free cash', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addScheme();
    pick('Whose pension', 'Ann');
    set('Scheme name', 'Old job');
    fireEvent.click(screen.getByLabelText('Already being paid'));
    expect(screen.queryByLabelText('Taken at (age)')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Revaluation before it’s paid' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Tax-free cash' })).toBeNull();
    set('Pension a year', '8000');
    save();
    await waitFor(() => expect(fake.db.dbPensions).toHaveLength(1));
    expect(fake.db.dbPensions[0]).toMatchObject({ inPayment: true, startAgeYears: null, taxFreeCash: 'none', annualPension: 8_000 });
  });

  it('says what’s missing and saves nothing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    await addScheme();
    pick('Whose pension', 'Ann');
    save();
    await waitFor(() => expect(screen.getByLabelText('Scheme name').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Pension a year').getAttribute('aria-invalid')).toBe('true');
    // then the rules between fields
    set('Scheme name', 'Acme');
    set('Pension a year', '14000');
    more('Tax-free cash, death and transfer value');
    pick('Tax-free cash', 'An amount');
    save();
    expect(await within(form()).findByText('Enter the commutation factor to take tax-free cash')).toBeTruthy();
    expect(within(form()).getByText('Enter the tax-free cash')).toBeTruthy();
    expect(fake.db.dbPensions).toHaveLength(0);
  });

  it('edits and deletes', async () => {
    const d = makeDbPension(model, ann.id, { schemeName: 'Acme' });
    const fake = fakeRepository(data({ dbPensions: [d] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Acme, Ann Smith' }));
    expect(pills('Whose pension')).toEqual(['Ann']);
    set('Pension a year', '12000');
    save('Save changes');
    await waitFor(() => expect(fake.db.dbPensions[0].annualPension).toBe(12_000));
    expect(fake.db.dbPensions[0].id).toBe(d.id);

    fireEvent.click(await screen.findByRole('button', { name: 'Open Acme, Ann Smith' }));
    save('Delete');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete scheme' }));
    await waitFor(() => expect(fake.db.dbPensions).toHaveLength(0));
  });

  it('counts schemes in the sidebar', async () => {
    renderCashFlow(at, data({ dbPensions: [makeDbPension(model, ann.id), makeDbPension(model, ann.id, { schemeName: 'Old job' })] }));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('link', { name: /^Pensions/ }).textContent).toBe('Pensions2');
  });
});

describe('under Income', () => {
  it('shows each scheme as a row from Pensions, which opens the record', async () => {
    const d = makeDbPension(model, ann.id, { schemeName: 'Acme' });
    renderCashFlow(`${at}/income`, data({ dbPensions: [d] }));
    const row = await screen.findByRole('button', { name: 'Open Acme, Ann Smith, in Pensions' }); // FAT-186: the row is the button
    expect(row.textContent).toContain('From 2035/36 · £10,000 a year at 65');
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe(`${at}/pensions`));
    expect(screen.getByTestId('search').textContent).toBe(`?pension=${d.id}`);
    expect(await screen.findByRole('form', { name: 'Edit Acme, Ann Smith' })).toBeTruthy();
  });
});

describe('in the year drill-down', () => {
  it('the pension is taxed as pension income; the tax-free cash is tax-free', () => {
    const d = makeDbPension(model, ann.id, { schemeName: 'Acme', increaseType: 'fixed', increaseRate: 0.03, commutationFactor: 12, taxFreeCash: 'maximum' });
    const p = project(
      { caseRecord: model, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 85 })], incomes: [], dbPensions: [d] },
      { id: base.id, caseId: model.id }, { overrides: [] },
    );
    const y = p.years.find((x) => x.year === 2035)!;
    const rows = incomeSourceRows(y, [], [ann], [d]);
    expect(rows.map((r) => [r.incomeType, r.category, r.description, r.escalation, r.treatment.label])).toEqual([
      ['db_pension', 'DB pension', 'Acme', 'Fixed 3%', 'Income tax · pension, no NI'],
      ['db_tax_free_cash', 'Tax-free cash', 'Acme', 'One-off', 'Tax-free'],
    ]);
    expect(nonSavingsText(y, rows, ann.id)).toMatch(/^DB pension £[\d,]+ = £[\d,]+ non-savings income$/);
    const pic = taxBandPicture(y, rows, ann.id)!;
    expect(pic.taxFreeParts).toEqual([{ label: 'Tax-free cash, Acme', amount: rows[1].amount }]);
    expect(() => incomeSourceRows(y, [], [ann], [])).toThrow(/isn’t loaded/);
  });
});
