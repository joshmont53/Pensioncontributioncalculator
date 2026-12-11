// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { contributionSummary } from '../src/app/cashflow/contributions';
import {
  fakeRepository, makeCase, makeClient, makeContribution, makeDcPension, makeIncome, makePerson, makeProfile, makeScenario, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-82: pension contributions under each DC pot in Pensions.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1980-06-15', sex: 'female' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const pot = makeDcPension(model, ann.id, { fundValue: 50_000 });
const job = makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 60_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], dcPensions: [{ ...pot }], incomes: [{ ...job }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const box = async () => within(await screen.findByRole('group', { name: 'Contributions into Acme SIPP' }));
const submit = (label = 'Add contribution') => fireEvent.click(within(screen.getByRole('form', { name: 'Contribution into Acme SIPP' })).getByRole('button', { name: label }));
const options = (label: string) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);

describe('summaries', () => {
  it('say how it’s paid, through which job, and when', () => {
    const ss = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'salary_sacrifice', employmentIncomeId: job.id, employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.03 });
    expect(contributionSummary(ss, [job], 2026)).toBe('Salary sacrifice 5% of salary + employer 3% of salary · through NHS · every year · stops when the job does');
    const ras = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 400, employeeAmountIsNet: true, frequency: 'monthly', startTaxYear: 2027, escalationType: 'fixed', escalationRate: 0.02 });
    expect(contributionSummary(ras, [job], 2026)).toBe('Relief at source £400 a month net · 2027/28 onwards · rises 2% a year');
    const employer = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'employer_only', employmentIncomeId: job.id, employerBasis: 'amount', employerValue: 3_000 });
    expect(contributionSummary(employer, [job], 2026)).toBe('Employer £3,000 a year · through NHS · every year · no increase · stops when the job does');
  });
});

describe('under each pot in Pensions', () => {
  it('adds salary sacrifice of 5% with a 3% employer contribution, through the job', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    const b = await box();
    expect(b.getByText('None.')).toBeTruthy();
    fireEvent.click(b.getByRole('button', { name: 'Add contribution' }));
    expect((screen.getByLabelText('How it’s paid') as HTMLSelectElement).value).toBe('salary_sacrifice');
    expect(options('Through the employment')).toEqual(['NHS']); // no "none" for a workplace method
    set('% of basic salary', '5');
    set('Employer’s contribution', 'percent');
    set('Employer % of basic salary', '3');
    submit();
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      personId: ann.id, assetId: pot.id, employmentIncomeId: job.id, method: 'salary_sacrifice',
      employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.03, employeeAmountIsNet: false, escalationType: 'none',
    })));
    expect(await b.findByText('Salary sacrifice 5% of salary + employer 3% of salary · through NHS · every year · stops when the job does')).toBeTruthy();
  });

  it('adds a personal relief at source contribution: £400 a month net, no employment, so only an amount', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click((await box()).getByRole('button', { name: 'Add contribution' }));
    set('How it’s paid', 'relief_at_source');
    set('Through the employment', '');
    expect(screen.queryByLabelText('Client’s contribution')).toBeNull();
    expect(screen.queryByLabelText('Employer’s contribution')).toBeNull();
    set('Amount (£)', '400');
    expect((screen.getByLabelText('Amount is') as HTMLSelectElement).value).toBe('net');
    set('Amounts are', 'monthly');
    submit();
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 400, employeeAmountIsNet: true, frequency: 'monthly',
      employerBasis: null, employerValue: null,
    })));
  });

  it('says what’s missing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click((await box()).getByRole('button', { name: 'Add contribution' }));
    set('How it’s paid', 'net_pay');
    submit();
    expect(await screen.findByText('Enter the contribution')).toBeTruthy();
    set('% of basic salary', '150');
    submit();
    expect(await screen.findByText('The contribution must be 100% of salary or less')).toBeTruthy();
    expect(fake.repo.contributions.save).not.toHaveBeenCalled();
  });

  it('a workplace method needs an employment: says so when there’s none', async () => {
    const fake = fakeRepository(data({ incomes: [] }));
    renderCashFlow(`${at}/pensions`, fake);
    fireEvent.click((await box()).getByRole('button', { name: 'Add contribution' }));
    expect((screen.getByLabelText('How it’s paid') as HTMLSelectElement).value).toBe('relief_at_source');
    set('How it’s paid', 'net_pay');
    expect(screen.getByText('Add the employment in Income first.')).toBeTruthy();
    set('Amount (£)', '100');
    submit();
    expect(await screen.findByText('Choose the employment it’s paid through')).toBeTruthy();
  });

  it('edits and deletes', async () => {
    const c = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'net_pay', employmentIncomeId: job.id, employeeBasis: 'percent', employeeValue: 0.05 });
    const fake = fakeRepository(data({ contributions: [c] }));
    renderCashFlow(`${at}/pensions`, fake);
    const summary = 'Net pay 5% of salary · through NHS · every year · stops when the job does';
    const b = await box();
    fireEvent.click(b.getByRole('button', { name: `Edit ${summary}` }));
    expect((screen.getByLabelText('% of basic salary') as HTMLInputElement).value).toBe('5');
    set('% of basic salary', '6');
    submit('Save contribution');
    await waitFor(() => expect(fake.db.contributions[0].employeeValue).toBe(0.06));
    fireEvent.click(await b.findByRole('button', { name: 'Delete Net pay 6% of salary · through NHS · every year · stops when the job does' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete contribution' }));
    await waitFor(() => expect(fake.db.contributions).toHaveLength(0));
  });

  it('an employment with contributions can’t be deleted until they’re removed', async () => {
    const c = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'net_pay', employmentIncomeId: job.id, employeeBasis: 'percent', employeeValue: 0.05 });
    const fake = fakeRepository(data({ contributions: [c] }));
    renderCashFlow(`${at}/income`, fake);
    const income = () => screen.findByRole('region', { name: 'Income' });
    fireEvent.click(within(await income()).getByRole('button', { name: 'Open NHS, Ann Smith' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete income' }));
    expect(await within(screen.getByRole('dialog')).findByText(/This employment has pension contributions paid through it/)).toBeTruthy(); // in the panel (FAT-186)
    expect(fake.db.incomes).toHaveLength(1);
  });
});
