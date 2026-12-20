// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  fakeRepository, makeAnnuity, makeCase, makeClient, makeContribution, makeDbPension, makeDcPension, makePerson, makeScenario, makeScenarioEvent, makeStatePension,
  type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-187: the Pensions page on the facts layout, as the FactPensions board.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1962-01-01', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1960-03-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id, { name: 'Base' });
const workplace = makeDcPension(model, ann.id, { provider: 'Example Workplace Pension', pensionType: 'workplace', fundValue: 150_000, valueAsAt: '2026-04-01' });
const sp = makeStatePension(model, ann.id, { forecastWeekly: 230.25, weeklyAsAt: '2026-06-01' });
const scheme = makeDbPension(model, bob.id, { schemeName: 'Council scheme', annualPension: 12_000 });
const annuity = makeAnnuity(model, bob.id, { provider: 'Example Life', annualAmount: 3_000 });

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }],
  dcPensions: [{ ...workplace }], statePensions: [{ ...sp }], dbPensions: [{ ...scheme }], annuities: [{ ...annuity }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}/pensions`;
const dialog = () => within(screen.getByRole('dialog'));
const set = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(dialog().getByRole('group', { name: group })).getByRole('button', { name: option }));
const save = (name: string | RegExp = /^(Save changes|Add pension)$/) => fireEvent.click(dialog().getByRole('button', { name }));

describe('the Pensions page (FAT-187)', () => {
  it('has the board’s header, notes and footer line', async () => {
    renderCashFlow(at, fakeRepository(data()));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pensions' })).toBeTruthy();
    expect(screen.getByText('Pension pots, final salary schemes, State Pensions and annuities. Allowances and protections are on each person.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Import from a fact-find' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Lump sum allowances, protections, the MPAA date and small pots taken are set on each person (People).')).toBeTruthy();
    expect(screen.getByText(/^Click a record to edit it\. Facts are the same in every scenario/)).toBeTruthy();
  });

  it('groups by person with totals and the board’s rows', async () => {
    renderCashFlow(at, fakeRepository(data({
      contributions: [makeContribution(model, { personId: ann.id, assetId: workplace.id, method: 'salary_sacrifice', employeeBasis: 'percent', employeeValue: 0.06, employerBasis: 'percent', employerValue: 0.085 })],
    })));
    const annGroup = within(await screen.findByRole('region', { name: 'Ann Smith' }));
    expect(annGroup.getByText('£150,000 + State Pension')).toBeTruthy();
    const pot = within(annGroup.getByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    expect(pot.getByText('Defined contribution · Example Workplace Pension')).toBeTruthy();
    expect(pot.getByText('£150,000')).toBeTruthy();
    expect(pot.getByText('Contributions: 14.5% of salary')).toBeTruthy();
    const state = within(annGroup.getByRole('button', { name: 'Open State Pension, Ann Smith' }));
    expect(state.getByText('£11,973 a year')).toBeTruthy();
    const bobGroup = within(screen.getByRole('region', { name: 'Bob Smith' }));
    expect(bobGroup.getByText('Defined benefit + annuity')).toBeTruthy();
    expect(within(bobGroup.getByRole('button', { name: 'Open Council scheme, Bob Smith' })).getByText('£12,000 a year')).toBeTruthy();
    expect(within(bobGroup.getByRole('button', { name: 'Open Example Life, Bob Smith' })).getByText('£3,000 a year')).toBeTruthy();
  });

  it('a withdrawal in the open scenario shows as a tag', async () => {
    const plan = makeScenarioEvent(base, { eventType: 'dc_drawdown', dcPensionId: workplace.id, triggerKind: 'age', triggerValue: 60, params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 16_000, endAge: null, increase: 'cpi', increaseRate: null } });
    renderCashFlow(at, fakeRepository(data({ scenarioEvents: [plan] })));
    const pot = within(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    expect(pot.getByText(/^Base: drawdown/)).toBeTruthy();
  });

  it('adds each type from its tile', async () => {
    const fake = fakeRepository(data({ dcPensions: [], statePensions: [], dbPensions: [], annuities: [] }));
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add pension' }));
    const tiles = within(dialog().getByRole('group', { name: 'What are you adding?' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Defined contributionSIPP, personal, workplace, GPP, SSAS', 'Defined benefitFinal salary or career average',
      'State PensionFrom a forecast or qualifying years', 'AnnuityAlready bought, in payment',
    ]);
    fireEvent.click(tiles.getByRole('button', { name: /^Defined contribution/ }));
    expect(dialog().getByText('Once it’s saved, add here: contributions; withdrawals in each scenario; transfers in each scenario.')).toBeTruthy();
    pick('Whose pension', 'Ann');
    set('Provider', 'Example SIPP');
    set('Pension type', 'sipp');
    set('Fund value', '80,000');
    save('Add pension');
    await waitFor(() => expect(fake.db.dcPensions).toHaveLength(1));
    expect(fake.db.dcPensions[0]).toMatchObject({ personId: ann.id, provider: 'Example SIPP', pensionType: 'sipp', fundValue: 80_000, valueAsAt: '2026-06-01' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits a DC pot in the panel, its sections as on the board', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Workplace pension' })).toBeTruthy();
    expect(dialog().getByText('Pensions · Defined contribution')).toBeTruthy();
    for (const s of ['The plan', 'Growth, charges and risk', 'Tax-free cash, protected age and guarantees']) expect(dialog().getByRole('region', { name: s })).toBeTruthy();
    set('Annual charge', '0.6');
    save('Save changes');
    await waitFor(() => expect(fake.db.dcPensions[0].annualCharge).toBeCloseTo(0.006, 10));
  });

  it('shows the same validation messages under the fields, and keeps the panel open', async () => {
    const fake = fakeRepository(data({ dcPensions: [] }));
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add pension' }));
    fireEvent.click(dialog().getByRole('button', { name: /^Defined contribution/ }));
    save('Add pension');
    expect(await dialog().findByText('Choose whose pension it is')).toBeTruthy();
    expect(fake.repo.dcPensions.save).not.toHaveBeenCalled();
  });

  it('Delete asks first and says what else goes', async () => {
    const plan = makeScenarioEvent(base, { eventType: 'dc_drawdown', dcPensionId: workplace.id, triggerKind: 'age', triggerValue: 60, params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 16_000, endAge: null, increase: 'cpi', increaseRate: null } });
    const fake = fakeRepository(data({ scenarioEvents: [plan] }));
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    const confirm = within(screen.getByRole('alertdialog'));
    expect(confirm.getByText(/with its withdrawals in every scenario/)).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Delete pension' }));
    await waitFor(() => expect(fake.db.dcPensions).toHaveLength(0));
  });

  it('deleting a pot says its contributions go too', async () => {
    renderCashFlow(at, fakeRepository(data({
      contributions: [makeContribution(model, { personId: ann.id, assetId: workplace.id, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 1_000, employeeAmountIsNet: true })],
    })));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    expect(within(screen.getByRole('alertdialog')).getByText(/with its contributions/)).toBeTruthy();
  });

  it('State Pension is greyed out once every client has one', async () => {
    renderCashFlow(at, fakeRepository(data({ statePensions: [{ ...sp }, makeStatePension(model, bob.id, { qualifyingYears: 33, qualifyingYearsAsAt: '2026-06-01' })] })));
    fireEvent.click(await screen.findByRole('button', { name: 'Add pension' }));
    expect((dialog().getByRole('button', { name: /^State Pension/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('opening from Income opens the panel', async () => {
    renderCashFlow(`${at}?pension=${scheme.id}`, fakeRepository(data()));
    expect(await screen.findByRole('heading', { name: 'Edit: Council scheme' })).toBeTruthy();
  });
});

describe('what hangs off a pension, in each scenario (FAT-187)', () => {
  const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
  const two = (over: Partial<FakeData> = {}) => data({ scenarios: [{ ...base }, { ...early }], ...over });
  const card = (title: string) => within(dialog().getByRole('region', { name: title }));
  const pill = (c: ReturnType<typeof card>, name: string) => fireEvent.click(within(c.getByRole('group', { name: 'Scenario' })).getByRole('button', { name }));
  const pressed = (c: ReturnType<typeof card>, name: string) => within(c.getByRole('group', { name: 'Scenario' })).getByRole('button', { name }).getAttribute('aria-pressed');

  it('withdrawals are listed per scenario and added from the sub-card', async () => {
    const plan = makeScenarioEvent(early, { eventType: 'dc_drawdown', personId: ann.id, dcPensionId: workplace.id, triggerKind: 'age', triggerValue: 58, params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 18_000, endAge: null, increase: 'cpi', increaseRate: null } });
    const fake = fakeRepository(two({ scenarioEvents: [plan] }));
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    const w = card('Withdrawals in each scenario');
    expect(pressed(w, 'Base')).toBe('true');
    expect(w.getByText('None in Base.')).toBeTruthy();
    pill(w, 'Retire early');
    expect(w.getByText(/^Drawdown from 58/)).toBeTruthy();
    fireEvent.click(w.getByRole('button', { name: 'Add withdrawal' }));
    expect(w.getByRole('button', { name: 'Close' })).toBeTruthy();
    const form = within(w.getByRole('form', { name: 'Retire early: withdrawal from Example Workplace Pension' }));
    expect(within(form.getByRole('group', { name: 'Type' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Drawdown', 'Lump sums (UFPLS)', 'Tax-free cash only', 'Small pot', 'Annuitise']);
    fireEvent.click(within(form.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Lump sums (UFPLS)' }));
    expect(form.queryByRole('group', { name: 'Crystallise when it starts' })).toBeNull();
    fireEvent.change(form.getByLabelText('Starts at age'), { target: { value: '57' } });
    fireEvent.change(form.getByLabelText('Amount a year'), { target: { value: '10,000' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(2));
    expect(fake.db.scenarioEvents[1]).toMatchObject({ scenarioId: early.id, eventType: 'dc_ufpls', dcPensionId: workplace.id, triggerValue: 57, params: { annualAmount: 10_000 } });
  });

  it('a withdrawal is edited and deleted from its form', async () => {
    const plan = makeScenarioEvent(base, { eventType: 'dc_drawdown', personId: ann.id, dcPensionId: workplace.id, triggerKind: 'age', triggerValue: 60, params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 16_000, endAge: null, increase: 'none', increaseRate: null } });
    const fake = fakeRepository(data({ scenarioEvents: [plan] }));
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    const w = card('Withdrawals in each scenario');
    fireEvent.click(w.getByRole('button', { name: /^Edit Drawdown from 60/ }));
    fireEvent.click(w.getByRole('button', { name: 'Delete' }));
    expect(within(await screen.findByRole('alertdialog')).getByText(/It’s removed from Base only\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('a DB scheme’s start in another scenario is set from its sub-card', async () => {
    const fake = fakeRepository(two());
    renderCashFlow(at, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Council scheme, Bob Smith' }));
    const c = card('When it’s taken, in each scenario');
    pill(c, 'Retire early');
    expect(c.getByText('None in Retire early.')).toBeTruthy();
    fireEvent.click(c.getByRole('button', { name: 'Set for this scenario' }));
    fireEvent.change(c.getByLabelText('Taken at (age)'), { target: { value: '60' } });
    fireEvent.click(c.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ scenarioId: early.id, eventType: 'take_db_pension', dbPensionId: scheme.id, params: { startAgeYears: 60 } });
    expect(await card('When it’s taken, in each scenario').findByText('At 60, no tax-free cash')).toBeTruthy();
  });

  it('Base says it uses the pension’s own figures', async () => {
    renderCashFlow(at, fakeRepository(two()));
    fireEvent.click(await screen.findByRole('button', { name: 'Open State Pension, Ann Smith' }));
    const c = card('Deferral in each scenario');
    expect(pressed(c, 'Base')).toBe('true');
    expect(c.getByText('Base uses the pension’s own figures above.')).toBeTruthy();
    expect((c.getByRole('button', { name: 'Set for this scenario' }) as HTMLButtonElement).disabled).toBe(true);
    pill(c, 'Retire early');
    expect((c.getByRole('button', { name: 'Set for this scenario' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a transfer is added to a new plan in the scenario, as before', async () => {
    const fresh = makeDcPension(model, ann.id, { provider: 'New SIPP', pensionType: 'sipp', fundValue: 0, scenarioId: early.id });
    const fake = fakeRepository(two({ dcPensions: [{ ...workplace }, fresh] }));
    renderCashFlow(`/cash-flow/cases/${model.id}/scenarios/${early.id}/pensions`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    const t = card('Transfers in each scenario');
    expect(pressed(t, 'Retire early')).toBe('true');
    fireEvent.click(t.getByRole('button', { name: 'Add transfer' }));
    const form = within(t.getByRole('form', { name: 'Retire early: transfer from Example Workplace Pension' }));
    expect((form.getByLabelText('To') as HTMLSelectElement).value).toBe(fresh.id);
    fireEvent.click(within(form.getByRole('group', { name: 'Adviser fee' })).getByRole('button', { name: '%' }));
    fireEvent.change(form.getByLabelText('Adviser fee rate'), { target: { value: '1' } });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({ scenarioId: early.id, eventType: 'transfer', assetId: workplace.id, targetAssetId: fresh.id, params: { amount: 'all', adviserFee: { basis: 'rate', value: 0.01 } } });
  });

  it('Add contribution goes to Contributions with the pot chosen', async () => {
    renderCashFlow(at, fakeRepository(data({
      contributions: [makeContribution(model, { personId: ann.id, assetId: workplace.id, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 4_000, employeeAmountIsNet: true })],
    })));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Workplace pension, Ann Smith' }));
    const c = card('Contributions');
    expect(c.getByText('All the options are on the Contributions page.')).toBeTruthy();
    expect(c.queryByRole('group', { name: 'Scenario' })).toBeNull();
    expect(c.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(c.getByRole('button', { name: 'Add contribution' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Contributions' })).toBeTruthy();
  });
});
