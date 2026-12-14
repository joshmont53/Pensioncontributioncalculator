// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { contributionSummary } from '../src/app/cashflow/contributions';
import {
  fakeRepository, makeCase, makeClient, makeContribution, makeDcPension, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-82: pension contributions; on the Contributions page from FAT-187, with VCT, EIS and SEIS subscriptions in each scenario.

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
const dialog = () => within(screen.getByRole('dialog'));
const set = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(dialog().getByRole('group', { name: group })).getByRole('button', { name: option }));
const pressed = (group: string) => within(dialog().getByRole('group', { name: group })).getAllByRole('button').find((x) => x.getAttribute('aria-pressed') === 'true')?.textContent;
const options = (label: string) => [...(dialog().getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);
const save = (name: string | RegExp = /^(Save changes|Add pension contribution)$/) => fireEvent.click(dialog().getByRole('button', { name }));
/** Opens the add panel on the pension tile. */
const addPension = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
  fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Pension contribution/ }));
};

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

describe('on the Contributions page (FAT-187)', () => {
  it('has the board’s header and tiles, and groups payments by person with totals', async () => {
    const c = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 400, employeeAmountIsNet: true, frequency: 'monthly' });
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ contributions: [c] })));
    expect(await screen.findByRole('heading', { level: 1, name: 'Contributions' })).toBeTruthy();
    expect(screen.getByText('All money going in: pensions, ISAs, general accounts, bonds, VCT, EIS and SEIS, and Gift Aid.')).toBeTruthy();
    const group = within(screen.getByRole('region', { name: 'Ann Smith' }));
    expect(group.getAllByText('£4,800 a year')).toHaveLength(2); // the total, and the row
    const row = within(group.getByRole('button', { name: 'Open Into Acme SIPP, Ann Smith' }));
    expect(row.getByText('Relief at source £400 a month net · every year · no increase')).toBeTruthy();
    expect(row.getByText('£4,800 a year')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add contribution' }));
    expect(within(dialog().getByRole('group', { name: 'What are you adding?' })).getAllByRole('button').map((x) => x.textContent)).toEqual([
      'Pension contributionSalary sacrifice, net pay, relief at source, employer only',
      'ISA or general accountStocks and shares ISA, cash ISA, general account, savings', 'Lifetime ISA payment25% government bonus',
      'VCT, EIS or SEISIncome tax relief; carry back', 'Bond top-upA new premium with its own segments', 'Gift Aid donationExtends the basic-rate band',
    ]);
  });

  it('adds salary sacrifice of 5% with a 3% employer contribution, through the job', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    await addPension();
    for (const s of ['Into', 'How much', 'When and growth']) expect(dialog().getByRole('region', { name: s })).toBeTruthy();
    expect(pressed('Whose')).toBe('Ann');
    expect(pressed('Method')).toBe('Salary sacrifice');
    expect(options('Paid through')).toEqual(['NHS']); // no "none" for a workplace method
    set('Employee', '5');
    pick('Employer contribution as', '% of salary');
    set('Employer', '3');
    save('Add pension contribution');
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      personId: ann.id, assetId: pot.id, employmentIncomeId: job.id, method: 'salary_sacrifice',
      employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.03, employeeAmountIsNet: false, escalationType: 'none',
    })));
    expect(await screen.findByText('Salary sacrifice 5% of salary + employer 3% of salary · through NHS · every year · stops when the job does')).toBeTruthy();
  });

  it('adds a personal relief at source contribution: £400 a month net, no employment, so only an amount', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    await addPension();
    pick('Method', 'Relief at source');
    set('Paid through', '');
    expect(dialog().queryByRole('group', { name: 'Employee contribution as' })).toBeNull();
    expect(dialog().queryByRole('group', { name: 'Employer contribution as' })).toBeNull();
    set('Employee', '400');
    expect(dialog().getByRole('switch', { name: 'The amount entered is net: basic-rate relief is added on top' }).getAttribute('aria-checked')).toBe('true');
    pick('How often', 'Monthly');
    save('Add pension contribution');
    await waitFor(() => expect(fake.repo.contributions.save).toHaveBeenCalledWith(null, expect.objectContaining({
      method: 'relief_at_source', employmentIncomeId: null, employeeBasis: 'amount', employeeValue: 400, employeeAmountIsNet: true, frequency: 'monthly',
      employerBasis: null, employerValue: null,
    })));
  });

  it('says what’s missing, and keeps the panel open', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/contributions`, fake);
    await addPension();
    pick('Method', 'Net pay');
    save('Add pension contribution');
    expect(await dialog().findByText('Enter the contribution')).toBeTruthy();
    set('Employee', '150');
    save('Add pension contribution');
    expect(await dialog().findByText('The contribution must be 100% of salary or less')).toBeTruthy();
    expect(fake.repo.contributions.save).not.toHaveBeenCalled();
  });

  it('a workplace method needs an employment: says so when there’s none', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data({ incomes: [] })));
    await addPension();
    expect(pressed('Method')).toBe('Relief at source');
    pick('Method', 'Net pay');
    expect(dialog().getByText('Add the employment in Income first.')).toBeTruthy();
    set('Employee', '100');
    save('Add pension contribution');
    expect(await dialog().findByText('Choose the employment it’s paid through')).toBeTruthy();
  });

  it('edits and deletes', async () => {
    const c = makeContribution(model, { personId: ann.id, assetId: pot.id, method: 'net_pay', employmentIncomeId: job.id, employeeBasis: 'percent', employeeValue: 0.05 });
    const fake = fakeRepository(data({ contributions: [c] }));
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Into Acme SIPP, Ann Smith' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Into Acme SIPP' })).toBeTruthy();
    expect(dialog().getByText('Contributions · Pension contribution')).toBeTruthy();
    expect((dialog().getByLabelText('Employee') as HTMLInputElement).value).toBe('5');
    set('Employee', '6');
    save('Save changes');
    await waitFor(() => expect(fake.db.contributions[0].employeeValue).toBe(0.06));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Into Acme SIPP, Ann Smith' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete contribution' }));
    await waitFor(() => expect(fake.db.contributions).toHaveLength(0));
  });

  it('opens from a pension’s sub-card: Add with the pot chosen, Edit on the payment', async () => {
    const other = makeDcPension(model, ann.id, { provider: 'Other SIPP', pensionType: 'sipp' });
    renderCashFlow(`${at}/contributions?contribution=new&pot=${other.id}`, fakeRepository(data({ dcPensions: [{ ...pot }, other] })));
    expect(await screen.findByRole('heading', { name: 'Add contribution' })).toBeTruthy();
    expect(pressed('What are you adding?')).toMatch(/^Pension contribution/);
    expect((dialog().getByLabelText('Pension') as HTMLSelectElement).value).toBe(other.id);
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

describe('VCT, EIS and SEIS in each scenario (FAT-187)', () => {
  const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
  const vct = makeInvestment(model, ann.id, { name: 'Octopus', wrapper: 'vct', value: 0, baseCost: 0 });
  const PARAMS = { amount: 5_000, endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false };
  const copy = (s: typeof base) => makeScenarioEvent(s, { eventType: 'investment_subscription', investmentId: vct.id, triggerKind: 'tax_year', triggerValue: 2026, params: PARAMS });
  const two = (over: Partial<FakeData> = {}) => data({ scenarios: [{ ...base }, { ...early }], investments: [vct], ...over });

  it('adds a VCT subscription to two scenarios, saved once in each', async () => {
    const fake = fakeRepository(two());
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^VCT, EIS or SEIS/ }));
    set('Amount a year', '5000');
    expect(dialog().getByRole('switch', { name: 'Retire early' }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(dialog().getByRole('switch', { name: 'Retire early' }));
    save('Add VCT, EIS or SEIS');
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(2));
    expect(fake.db.scenarioEvents.map((e) => e.scenarioId).sort()).toEqual([base.id, early.id].sort());
    const row = within(await screen.findByRole('button', { name: 'Open Into Octopus, Ann Smith' }));
    expect(row.getByText('Every scenario')).toBeTruthy();
  });

  it('unticking a scenario removes that copy; unticking them all is refused', async () => {
    const a = copy(base);
    const b = copy(early);
    const fake = fakeRepository(two({ scenarioEvents: [a, b] }));
    renderCashFlow(`${at}/contributions`, fake);
    expect(await screen.findAllByRole('button', { name: 'Open Into Octopus, Ann Smith' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open Into Octopus, Ann Smith' }));
    fireEvent.click(dialog().getByRole('switch', { name: 'Base' }));
    fireEvent.click(dialog().getByRole('switch', { name: 'Retire early' }));
    save('Save changes');
    expect(await dialog().findByText('Tick at least one scenario')).toBeTruthy();
    fireEvent.click(dialog().getByRole('switch', { name: 'Retire early' }));
    save('Save changes');
    await waitFor(() => expect(fake.db.scenarioEvents.map((e) => e.id)).toEqual([b.id]));
    expect(within(await screen.findByRole('button', { name: 'Open Into Octopus, Ann Smith' })).getByText('Retire early')).toBeTruthy();
  });

  it('a Lifetime ISA payment needs a Lifetime ISA on Assets first', async () => {
    renderCashFlow(`${at}/contributions`, fakeRepository(data()));
    fireEvent.click(await screen.findByRole('button', { name: 'Add contribution' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Lifetime ISA payment/ }));
    expect(options('Lifetime ISA')).toEqual(['Add a Lifetime ISA on Assets first']);
  });
});

describe('review fixes (FAT-187)', () => {
  const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
  const late = makeScenario(model.id, { name: 'Retire late', isBase: false, sortOrder: 2 });
  const vct = makeInvestment(model, ann.id, { name: 'Octopus', wrapper: 'vct', value: 0, baseCost: 0 });
  const PARAMS = { amount: 5_000, endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false };
  const copy = (s: typeof base) => makeScenarioEvent(s, { eventType: 'investment_subscription', investmentId: vct.id, triggerKind: 'tax_year', triggerValue: 2026, params: PARAMS });

  it('a save that fails part way, then is tried again, never adds a second copy', async () => {
    const a = copy(base);
    const c = copy(late);
    const fake = fakeRepository(data({ scenarios: [{ ...base }, { ...early }, { ...late }], investments: [vct], scenarioEvents: [a, c] }));
    fake.repo.scenarioEvents.delete.mockRejectedValueOnce(new Error('offline'));
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Into Octopus, Ann Smith' }));
    fireEvent.click(dialog().getByRole('switch', { name: 'Retire early' }));
    fireEvent.click(dialog().getByRole('switch', { name: 'Retire late' }));
    save('Save changes');
    expect(await dialog().findByText(/offline/)).toBeTruthy();
    await waitFor(() => expect(fake.db.scenarioEvents.filter((e) => e.scenarioId === early.id)).toHaveLength(1));
    save('Save changes');
    await waitFor(() => expect(fake.db.scenarioEvents.filter((e) => e.scenarioId === late.id)).toHaveLength(0));
    expect(fake.db.scenarioEvents.filter((e) => e.scenarioId === early.id)).toHaveLength(1);
  });

  it('an archived scenario’s copy is left alone', async () => {
    const shelved = makeScenario(model.id, { name: 'Shelved', isBase: false, sortOrder: 3, archivedAt: '2026-11-01T00:00:00Z' });
    const a = copy(base);
    const old = copy(shelved);
    const fake = fakeRepository(data({ scenarios: [{ ...base }, { ...shelved }], investments: [vct], scenarioEvents: [a, old] }));
    renderCashFlow(`${at}/contributions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Into Octopus, Ann Smith' }));
    set('Amount a year', '6000');
    save('Save changes');
    await waitFor(() => expect(fake.db.scenarioEvents.find((e) => e.id === a.id)?.params).toMatchObject({ amount: 6_000 }));
    expect(fake.db.scenarioEvents.find((e) => e.id === old.id)?.params).toMatchObject({ amount: 5_000 });
  });
});
