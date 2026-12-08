// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ContributionSaveSchema } from '@calc/core/cashflow';
import { contributionSummary } from '../src/app/cashflow/contributions';
import {
  fakeRepository, makeCase, makeClient, makeContribution, makeDcPension, makeIncome, makePerson, makeProfile, makeScenario, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-83: the Contributions section: each client's pension contributions (read-only, edited in Pensions) and Gift Aid donations.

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
const gifts = async () => within(await screen.findByRole('group', { name: 'Ann Smith’s Gift Aid donations' }));
const submit = (label = 'Add donation') => fireEvent.click(within(screen.getByRole('form', { name: 'Gift Aid donation by Ann Smith' })).getByRole('button', { name: label }));

const donation = (over = {}) => makeContribution(model, { personId: ann.id, method: 'gift_aid', charityName: 'Oxfam', employeeBasis: 'amount', employeeValue: 20, employeeAmountIsNet: true, frequency: 'monthly', ...over });

describe('the rules', () => {
  const values = { caseId: model.id, clientId: household.id, personId: ann.id, method: 'gift_aid' as const, charityName: 'Oxfam', employeeBasis: 'amount' as const, employeeValue: 20, employeeAmountIsNet: true };
  const messages = (v: object) => { const r = ContributionSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => i.message); };
  it('a Gift Aid donation: a charity and the amount paid, no pot, no employer, no employment', () => {
    expect(messages(values)).toEqual([]);
    expect(messages({ ...values, charityName: '  ' })).toContain('Enter the charity');
    expect(messages({ ...values, assetId: pot.id })).toContain('A Gift Aid donation isn’t paid into a pension');
    expect(messages({ ...values, employeeAmountIsNet: false })).toContain('A Gift Aid donation is what the client pays (net)');
    expect(messages({ ...values, employerBasis: 'amount', employerValue: 10 })).toContain('A Gift Aid donation has no employer part');
    expect(messages({ ...values, employmentIncomeId: job.id })).toContain('A Gift Aid donation isn’t paid through an employment');
  });
  it('a pension contribution needs its pot and has no charity', () => {
    const ras = { ...values, method: 'relief_at_source' as const, charityName: null };
    expect(messages(ras)).toContain('Choose the pension it’s paid into');
    expect(messages({ ...ras, assetId: pot.id, charityName: 'Oxfam' })).toContain('Only a Gift Aid donation has a charity');
  });
});

describe('summaries', () => {
  it('say how much, to whom, when and how it rises', () => {
    expect(contributionSummary(donation(), [job], 2026)).toBe('Gift Aid £20 a month to Oxfam · every year · no increase');
    expect(contributionSummary(donation({ frequency: 'one_off', startTaxYear: 2027, employeeValue: 1_000, charityName: 'RNLI' }), [job], 2026)).toBe('Gift Aid £1,000 to RNLI · in 2027/28');
  });
});

describe('the Contributions section', () => {
  it('lists pension contributions as read-only rows that open the pot in Pensions', async () => {
    const c = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'net_pay', employmentIncomeId: job.id, employeeBasis: 'percent', employeeValue: 0.05 });
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ contributions: [c] })));
    const pension = within(await screen.findByRole('group', { name: 'Ann Smith’s pension contributions' }));
    expect(pension.getByText('Net pay 5% of salary · through NHS · every year · stops when the job does')).toBeTruthy();
    fireEvent.click(pension.getByRole('button', { name: /^Open Net pay 5% of salary.*in Pensions$/ }));
    expect(await screen.findByRole('heading', { name: 'Pensions' })).toBeTruthy();
  });

  it('adds a Gift Aid donation: £20 a month to Oxfam', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    const g = await gifts();
    expect(g.getByText('None.')).toBeTruthy();
    fireEvent.click(g.getByRole('button', { name: 'Add Gift Aid donation for Ann Smith' }));
    set('Charity', 'Oxfam');
    set('Amount paid (£)', '20');
    submit();
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      personId: ann.id, method: 'gift_aid', charityName: 'Oxfam', assetId: null, employmentIncomeId: null,
      employeeBasis: 'amount', employeeValue: 20, employeeAmountIsNet: true, frequency: 'monthly', employerBasis: null, escalationType: 'none',
    })));
    expect(await g.findByText('Gift Aid £20 a month to Oxfam · every year · no increase')).toBeTruthy();
  });

  it('says what’s missing', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click((await gifts()).getByRole('button', { name: 'Add Gift Aid donation for Ann Smith' }));
    submit();
    expect(await screen.findByText('Enter the charity')).toBeTruthy();
    expect(screen.getByText('Enter the contribution')).toBeTruthy();
    set('Paid', 'one_off');
    set('Charity', 'RNLI');
    set('Amount paid (£)', '500');
    submit();
    expect(await screen.findByText('Enter the year it’s paid')).toBeTruthy();
    expect(fake.repo.contributions.save).not.toHaveBeenCalled();
  });

  it('edits and deletes', async () => {
    const fake = fakeRepository(data({ contributions: [donation()] }));
    renderCashFlow(`${at}/contributions`, fake);
    const g = await gifts();
    fireEvent.click(g.getByRole('button', { name: 'Edit Gift Aid £20 a month to Oxfam · every year · no increase' }));
    set('Amount paid (£)', '25');
    submit('Save donation');
    await waitFor(() => expect(fake.db.contributions[0].employeeValue).toBe(25));
    fireEvent.click(await g.findByRole('button', { name: 'Delete Gift Aid £25 a month to Oxfam · every year · no increase' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete donation' }));
    await waitFor(() => expect(fake.db.contributions).toHaveLength(0));
  });

  it('the sidebar counts contributions', async () => {
    renderCashFlow(at, fakeRepository(data({ contributions: [donation()] })));
    const facts = await screen.findByRole('navigation', { name: 'Facts' });
    expect(within(facts).getByRole('button', { name: /Contributions\s*1/ })).toBeTruthy();
  });
});
