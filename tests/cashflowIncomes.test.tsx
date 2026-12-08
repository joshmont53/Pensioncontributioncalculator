// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { incomeSummary, incomeYearChoices, parseMoney, parsePercent } from '../src/app/cashflow/incomes';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeScenario, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-56 (Phase 2, FAT-20): the Income section, now in the workspace (FAT-153), opened here on its own page.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-03-01', sex: 'female' });
const ben = makePerson(household.id, { firstName: 'Ben', lastName: 'Smith', isClient: true, dateOfBirth: '1973-07-10', sex: 'male' });
const kid = makePerson(household.id, { firstName: 'Cara', lastName: 'Smith', dateOfBirth: '2010-01-01' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026 });
const base = makeScenario(model.id);

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }],
  people: [{ ...ann }, { ...ben }, { ...kid }],
  cases: [{ ...model }],
  scenarios: [{ ...base }],
  ...over,
});
const caseAt = `/cash-flow/cases/${model.id}/scenarios/${base.id}/income`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;
const selectedText = (label: string | RegExp) => {
  const el = screen.getByLabelText(label) as HTMLSelectElement;
  return el.options[el.selectedIndex].textContent;
};
/** The one inline form that's open (adding, or editing an income). */
const dialog = () => screen.getByRole('form');
const section = () => screen.findByRole('region', { name: 'Income' });
async function openAdd() {
  fireEvent.click(within(await section()).getByRole('button', { name: 'Add income' }));
}
const submit = (name = 'Add income') => fireEvent.click(within(dialog()).getByRole('button', { name }));

describe('helpers', () => {
  it('reads typed amounts and percentages', () => {
    expect(parseMoney('£55,000')).toBe(55000);
    expect(parseMoney(' 1,234.50 ')).toBe(1234.5);
    expect(parseMoney('')).toBeUndefined();
    expect(parseMoney('lots')).toBeNaN();
    expect(parsePercent('3')).toBe(0.03);
    expect(parsePercent('2.75%')).toBe(0.0275);
    expect(parsePercent('')).toBeUndefined();
    expect(parsePercent('x')).toBeNaN();
  });

  it('offers years from the case’s first year, keeping a saved year outside the range', () => {
    const years = incomeYearChoices(2026);
    expect(years[0]).toBe(2026);
    expect(years.at(-1)).toBe(2096);
    expect(incomeYearChoices(2026, [2024, null])[0]).toBe(2024);
  });

  it.each([
    [{ amount: 55000 }, '£55,000 a year · every year · rises with salary growth'],
    [{ amount: 4000.5, frequency: 'monthly', startTaxYear: 2027 }, '£4,000.50 a month · 2027/28 onwards · rises with salary growth'],
    [{ endTaxYear: 2035, escalationType: 'cpi' }, '£50,000 a year · until 2035/36 · rises with CPI'],
    [{ startTaxYear: 2026, endTaxYear: 2030, escalationType: 'fixed', escalationRate: 0.025 }, '£50,000 a year · 2026/27 to 2030/31 · rises 2.5% a year'],
    [{ escalationType: 'none' }, '£50,000 a year · every year · no increase'],
    [{ frequency: 'one_off', startTaxYear: 2028, escalationType: 'none' }, '£50,000 · in 2028/29'],
    [{ frequency: 'one_off', escalationType: 'cpi' }, '£50,000 · in 2026/27 · rises with CPI'],
  ] as const)('summarises %o', (over, expected) => {
    expect(incomeSummary(makeIncome(model, ann.id, over), 2026)).toBe(expected);
  });
});

describe('the income list', () => {
  it('says to add clients first when the household has none', async () => {
    renderCashFlow(caseAt, data({ people: [{ ...kid }] }));
    const s = await section();
    expect(within(s).getByText(/Add the clients under People first/)).toBeTruthy();
    expect((within(s).getByRole('button', { name: 'Add income' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('groups incomes by person in household order, with their details', async () => {
    const incomes = [
      makeIncome(model, ben.id, { description: 'Acme Ltd', amount: 72000, employment: { bonusAmount: 8000, isDirector: true } }),
      makeIncome(model, ann.id, { incomeType: 'self_employment', amount: 30000, escalationType: 'earnings', selfEmployment: { usesTradingAllowance: true } }),
      makeIncome(model, ann.id, { incomeType: 'gift_received', amount: 10000, frequency: 'one_off', startTaxYear: 2027, escalationType: 'none', certainty: 'possible' }),
    ];
    renderCashFlow(caseAt, data({ incomes }));
    const s = await section();
    expect(within(s).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ann Smith', 'Ben Smith']);
    expect(within(s).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual([
      'Self-employment, Ann Smith', 'Gift received, Ann Smith', 'Acme Ltd, Ben Smith',
    ]);

    const acme = within(s).getByRole('listitem', { name: 'Acme Ltd, Ben Smith' });
    expect(within(acme).getByText('Employment (PAYE)')).toBeTruthy();
    expect(within(acme).getByText('£72,000 a year · every year · rises with salary growth')).toBeTruthy();
    expect(within(acme).getByText('Plus a bonus of £8,000 a year')).toBeTruthy();
    expect(within(acme).getByText('Company director')).toBeTruthy();

    const self = within(s).getByRole('listitem', { name: 'Self-employment, Ann Smith' });
    expect(within(self).getByText('No expenses claimed: trading allowance used')).toBeTruthy();

    const gift = within(s).getByRole('listitem', { name: 'Gift received, Ann Smith' });
    expect(within(gift).getByText('Possible')).toBeTruthy();
    expect(within(gift).getByText('£10,000 · in 2027/28')).toBeTruthy();
  });
});

describe('adding an income', () => {
  it('offers only the clients as recipients, and employment rising with salary by default', async () => {
    renderCashFlow(caseAt, data());
    await openAdd();
    const options = [...(screen.getByLabelText('Received by') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toEqual(['Choose…', 'Ann Smith', 'Ben Smith']);
    expect(selectedText('Type of income')).toBe('Employment (PAYE)');
    expect(selectedText('How it increases')).toBe('Salary growth');
    expect(selectedText('How often')).toBe('Yearly');
    expect(selectedText('First tax year')).toBe('From the start (2026/27)');
    expect(selectedText('Last tax year')).toBe('No end date');
    expect(selectedText('Certainty')).toBe('Confirmed');
    // rental is offered (FAT-78); it goes to a property's owners, not a person
    const types = [...(screen.getByLabelText('Type of income') as HTMLSelectElement).options].map((o) => o.value);
    expect(types).toContain('rental');
  });

  it('picks the only client automatically', async () => {
    renderCashFlow(caseAt, data({ people: [{ ...ann }, { ...kid }] }));
    await openAdd();
    expect(selectedText('Received by')).toBe('Ann Smith');
  });

  it('saves an employment with its bonus and director flag', async () => {
    const fake = renderCashFlow(caseAt, data());
    await openAdd();
    set('Received by', ben.id);
    set('Description (optional)', 'Acme Ltd');
    set('Amount (£)', '£72,000');
    set('Bonus a year (£, optional)', '8,000');
    fireEvent.click(screen.getByLabelText('Company director'));
    set('Last tax year', '2035');
    submit();

    const s = await section();
    expect(await within(s).findByRole('listitem', { name: 'Acme Ltd, Ben Smith' })).toBeTruthy();
    expect(fake.repo.incomes.save).toHaveBeenCalledWith(null, {
      caseId: model.id, clientId: household.id, personId: ben.id, incomeType: 'employment', description: 'Acme Ltd',
      amount: 72000, frequency: 'annual', startTaxYear: null, endTaxYear: 2035, escalationType: 'salary', escalationRate: null,
      certainty: 'confirmed', employment: { bonusAmount: 8000, isDirector: true }, selfEmployment: null, rental: null,
    });
    expect(fake.db.incomes[0].employment).toMatchObject({ bonusAmount: 8000, isDirector: true });
  });

  it('changes the default increase with the type, until one is chosen by hand', async () => {
    renderCashFlow(caseAt, data());
    await openAdd();
    set('Type of income', 'self_employment');
    expect(selectedText('How it increases')).toBe('Average earnings growth');
    set('Type of income', 'gift_received');
    expect(selectedText('How it increases')).toBe('No increase');
    set('Type of income', 'other_taxable');
    expect(selectedText('How it increases')).toBe('CPI');
    set('How it increases', 'rpi');
    set('Type of income', 'employment');
    expect(selectedText('How it increases')).toBe('RPI');
  });

  it('shows the type’s own fields and help', async () => {
    renderCashFlow(caseAt, data());
    await openAdd();
    expect(screen.getByLabelText('Bonus a year (£, optional)')).toBeTruthy();
    expect(screen.queryByLabelText(/No expenses claimed/)).toBeNull();

    set('Type of income', 'self_employment');
    expect(screen.queryByLabelText('Bonus a year (£, optional)')).toBeNull();
    expect(screen.getByText('Taxable profit, after allowable expenses.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/No expenses claimed/));
    expect(screen.getByText(/Gross trading income/)).toBeTruthy();

    set('Type of income', 'partnership');
    expect(screen.queryByLabelText(/No expenses claimed/)).toBeNull();
    set('Type of income', 'company_dividend');
    expect(screen.getByText(/Taxed as dividends, after all other income; no National Insurance/)).toBeTruthy();
  });

  it('saves self-employment with the trading allowance, and partnership with no details', async () => {
    const fake = renderCashFlow(caseAt, data());
    await openAdd();
    set('Received by', ann.id);
    set('Type of income', 'self_employment');
    set('Amount (£)', '9000');
    fireEvent.click(screen.getByLabelText(/No expenses claimed/));
    submit();
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.repo.incomes.save.mock.calls[0][1]).toMatchObject({ incomeType: 'self_employment', employment: null, selfEmployment: { usesTradingAllowance: true } });

    await openAdd();
    set('Received by', ann.id);
    set('Bonus a year (£, optional)', '500'); // typed, then the type changed: not sent
    set('Type of income', 'partnership');
    set('Amount (£)', '40000');
    submit();
    await waitFor(() => expect(fake.db.incomes).toHaveLength(2));
    expect(fake.repo.incomes.save.mock.calls[1][1]).toMatchObject({ incomeType: 'partnership', escalationType: 'earnings', employment: null, selfEmployment: null });
  });

  it('takes a fixed increase in %', async () => {
    const fake = renderCashFlow(caseAt, data());
    await openAdd();
    set('Received by', ann.id);
    set('Amount (£)', '30000');
    set('How it increases', 'fixed');
    submit();
    expect(await screen.findByText('Enter the yearly increase')).toBeTruthy();
    set('Increase a year (%)', '3.5');
    submit();
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0]).toMatchObject({ escalationType: 'fixed', escalationRate: 0.035 });
  });

  it('checks the form before saving', async () => {
    const fake = renderCashFlow(caseAt, data());
    await openAdd();
    submit();
    expect(await screen.findByText('Choose who receives this income')).toBeTruthy();
    expect(screen.getByText('Enter an amount')).toBeTruthy();

    set('Received by', ann.id);
    set('Amount (£)', 'lots');
    set('Bonus a year (£, optional)', '-5');
    submit();
    expect(await screen.findByText('Enter an amount')).toBeTruthy();
    expect(screen.getByText('A bonus can’t be negative')).toBeTruthy();

    // checks across fields follow once the fields themselves are valid
    set('Amount (£)', '30000');
    set('Bonus a year (£, optional)', '');
    set('First tax year', '2030');
    set('Last tax year', '2028');
    submit();
    expect(await screen.findByText('The last year can’t be before the first year')).toBeTruthy();
    expect(fake.repo.incomes.save).not.toHaveBeenCalled();
  });

  it('records a one-off in a single tax year', async () => {
    const fake = renderCashFlow(caseAt, data());
    await openAdd();
    set('Received by', ann.id);
    set('Type of income', 'inheritance_received');
    set('Last tax year', '2040'); // hidden once it's a one-off, so ignored
    set('How often', 'one_off');
    expect(screen.queryByLabelText('Last tax year')).toBeNull();
    set('Tax year received', '2029');
    set('Amount (£)', '100000');
    submit();
    await waitFor(() => expect(fake.db.incomes).toHaveLength(1));
    expect(fake.db.incomes[0]).toMatchObject({ frequency: 'one_off', startTaxYear: 2029, endTaxYear: null, escalationType: 'none' });
  });

  it('shows a save error and keeps the form open', async () => {
    const fake = renderCashFlow(caseAt, data());
    fake.repo.incomes.save.mockRejectedValueOnce(new RepositoryError('network', 'Couldn’t reach the server. Check your connection and try again.'));
    await openAdd();
    set('Received by', ann.id);
    set('Amount (£)', '30000');
    submit();
    expect(await within(dialog()).findByRole('alert')).toBeTruthy();
    expect(within(dialog()).getByRole('alert').textContent).toContain('Couldn’t reach the server');
    expect(fake.db.incomes).toHaveLength(0);
  });
});

describe('editing and deleting', () => {
  const salary = () => makeIncome(model, ann.id, {
    description: 'NHS', amount: 48000, startTaxYear: 2026, endTaxYear: 2040, certainty: 'expected', employment: { bonusAmount: 1500 },
  });

  it('opens with the saved values and replaces the record', async () => {
    const income = salary();
    const fake = renderCashFlow(caseAt, data({ incomes: [income] }));
    fireEvent.click(within(await section()).getByRole('button', { name: 'Edit NHS, Ann Smith' }));
    expect(value('Description (optional)')).toBe('NHS');
    expect(value('Amount (£)')).toBe('48000');
    expect(value('Bonus a year (£, optional)')).toBe('1500');
    expect(selectedText('First tax year')).toBe('2026/27');
    expect(selectedText('Last tax year')).toBe('2040/41');
    expect(selectedText('Certainty')).toBe('Expected');

    // a saved escalation isn't reset by changing the type
    set('Type of income', 'other_taxable');
    expect(selectedText('How it increases')).toBe('Salary growth');
    set('Type of income', 'employment');

    set('Amount (£)', '50000');
    submit('Save changes');
    const s = await section();
    expect(await within(s).findByText('£50,000 a year · 2026/27 to 2040/41 · rises with salary growth')).toBeTruthy();
    expect(fake.repo.incomes.save).toHaveBeenCalledWith(income.id, expect.objectContaining({ amount: 50000, employment: { bonusAmount: 1500, isDirector: false } }));
    expect(fake.db.incomes).toHaveLength(1);
  });

  it('keeps a recipient who is no longer a client in the list when editing', async () => {
    const income = makeIncome(model, kid.id, { incomeType: 'gift_received', escalationType: 'none' });
    renderCashFlow(caseAt, data({ incomes: [income] }));
    fireEvent.click(within(await section()).getByRole('button', { name: 'Edit Gift received, Cara Smith' }));
    expect(selectedText('Received by')).toBe('Cara Smith');
  });

  it('deletes after confirming', async () => {
    const income = salary();
    const fake = renderCashFlow(caseAt, data({ incomes: [income] }));
    fireEvent.click(within(await section()).getByRole('button', { name: 'Edit NHS, Ann Smith' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete NHS, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete income' }));
    await waitFor(() => expect(fake.db.incomes).toHaveLength(0));
    expect(await within(await section()).findByText(/No income added yet/)).toBeTruthy();
    expect(fake.repo.incomes.delete).toHaveBeenCalledWith(income.id);
  });

  it('shows why a delete failed', async () => {
    const fake = fakeRepository(data({ incomes: [salary()] }));
    fake.repo.incomes.delete.mockRejectedValueOnce(new RepositoryError('not_found', 'Record not found.'));
    renderCashFlow(caseAt, fake);
    fireEvent.click(within(await section()).getByRole('button', { name: 'Edit NHS, Ann Smith' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete NHS, Ann Smith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete income' }));
    expect(await within(await section()).findByRole('alert')).toBeTruthy();
    expect(fake.db.incomes).toHaveLength(1);
  });
});
