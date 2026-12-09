// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { project } from '@calc/core/cashflow';
import { bookSummary, clientProjections, greeting, needsAttention, recentlyOpened, type HomeData } from '../src/app/cashflow/home';
import { formatPounds } from '../src/app/format';
import { makeCase, makeClient, makeIncome, makeOverride, makePerson, makeProfile, makeScenario, makeStatePension, OWNER, type FakeData } from './cashflow/fakeRepository';
import { currentPath, renderCashFlow } from './cashflow/renderCashFlow';

// FAT-156: Home. Its figures must be the engine's, run with exactly the inputs the workspace loads.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const smith = makeClient({ name: 'Smith household' });
const ann = makePerson(smith.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, sex: 'female', dateOfBirth: '1980-06-15' });
const bob = makePerson(smith.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(smith.id, { name: 'Model 2026', valuationDate: '2026-06-01', startTaxYear: 2026, status: 'active' });
const base = makeScenario(model.id, { name: 'Base' });
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd', amount: 60_000, endTaxYear: 2045 });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];
const cpi = makeOverride({ scope: 'case', caseId: model.id, key: 'economic.cpi', value: 0.03 });
const annSp = makeStatePension(model, ann.id, { qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01' });

const patel = makeClient({ name: 'Patel household' });
const ravi = makePerson(patel.id, { firstName: 'Ravi', lastName: 'Patel', isClient: true, sex: 'male', dateOfBirth: '1963-06-21' });
const review = makeCase(patel.id, { name: 'Review 2026', valuationDate: '2026-06-01', startTaxYear: 2026, status: 'draft' });
const patelBase = makeScenario(review.id, { name: 'Base' });
const rent = makeIncome(review, null, { incomeType: 'rental', description: 'Flat', amount: 9_000, escalationType: 'cpi' });
const patelCpi = makeOverride({ scope: 'case', caseId: review.id, key: 'economic.cpi', value: 0.05 });

const okafor = makeClient({ name: 'Okafor household' }); // no case yet
const gone = makeClient({ name: 'Gone household', archivedAt: '2026-11-01T00:00:00Z' });

const homeData = (over: Partial<HomeData> = {}): HomeData => ({
  clients: [smith, patel, okafor], people: [ann, bob, ravi], cases: [model, review], scenarios: [base, patelBase],
  opens: [], profiles, incomes: [salary, rent], statePensions: [annSp], dbPensions: [], annuities: [], dcPensions: [], cashAccounts: [], properties: [], investments: [], contributions: [], studentLoans: [], overrides: [cpi, patelCpi], ...over,
});
const fakeData = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [smith, patel, okafor, gone], people: [ann, bob, ravi], cases: [model, review], scenarios: [base, patelBase],
  profiles, incomes: [salary, rent], statePensions: [annSp], overrides: [cpi, patelCpi],
  clientOpens: [{ clientId: smith.id, ownerId: OWNER, lastOpenedAt: '2026-12-05T17:00:00Z' }], ...over,
});

const engineFor = (c: typeof model, s: typeof base, people: (typeof ann)[], incomes: (typeof salary)[], overrides: (typeof cpi)[], prof = profiles, statePensions = [annSp]) =>
  project({ caseRecord: c, people, profiles: prof.filter((p) => p.caseId === c.id), incomes, statePensions: statePensions.filter((sp) => sp.caseId === c.id) }, { id: s.id, caseId: c.id }, { overrides });

describe('the projections behind Home', () => {
  it('run each client’s current case and base scenario with only that case’s facts, as the workspace does', () => {
    const [s, p] = clientProjections(homeData(), '2026-12-06');
    expect(s.client.name).toBe('Smith household');
    expect(s.projection).toEqual(engineFor(model, base, [ann, bob], [salary], [cpi]));
    // Ann’s State Pension is in Smith’s projection
    expect(s.projection!.years.some((y) => y.lines.some((l) => l.statePensionId === annSp.id))).toBe(true);
    expect(p.projection).toEqual(engineFor(review, patelBase, [ravi], [rent], [patelCpi]));
    expect(s.people).toBe('Ann 46, Bob 48');
    // Okafor has no case
    expect(clientProjections(homeData(), '2026-12-06').map((x) => x.client.name)).toEqual(['Smith household', 'Patel household']);
  });

  it('flag clients whose projection has warnings, most first', () => {
    const list = needsAttention(clientProjections(homeData(), '2026-12-06'));
    expect(list.map((x) => x.projected.client.name)).toEqual(['Patel household']);
    expect(list[0].issues[0]).toMatch(/A rental income \(“Flat”\) has no property in the case/);
  });

  it('the recently opened client is the latest still listed', () => {
    const d = homeData({ opens: [
      { clientId: gone.id, ownerId: OWNER, lastOpenedAt: '2026-12-06T09:00:00Z' },
      { clientId: okafor.id, ownerId: OWNER, lastOpenedAt: '2026-12-05T09:00:00Z' },
    ] });
    const r = recentlyOpened(d, clientProjections(d, '2026-12-06'), '2026-12-06');
    expect(r?.client.name).toBe('Okafor household');
    expect(r?.projected).toBeNull();
    expect(recentlyOpened(homeData(), [], '2026-12-06')).toBeNull();
  });

  it('count the book by current case', () => {
    expect(bookSummary(homeData())).toEqual({ clients: 3, active: 1, draft: 1, noCase: 1 });
  });

  it('greets by the time of day', () => {
    expect(greeting(new Date(2026, 11, 6, 9))).toBe('Good morning');
    expect(greeting(new Date(2026, 11, 6, 12))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 11, 6, 18))).toBe('Good evening');
  });
});

describe('Home', () => {
  const card = (name: string) => within(screen.getByRole('region', { name }));

  it('shows the recently opened client with the engine’s first-year figures, and opens its cash flow', async () => {
    renderCashFlow('/', fakeData());
    const recent = await screen.findByRole('region', { name: 'Recently opened' });
    const y = engineFor(model, base, [ann, bob], [salary], [cpi]).years[0];
    expect(within(recent).getByRole('heading', { name: 'Smith household' })).toBeTruthy();
    expect(within(recent).getByText(/Model 2026 · Base scenario/)).toBeTruthy();
    expect(within(recent).getByText(formatPounds(y.household.externalIncome))).toBeTruthy();
    expect(within(recent).getByText(formatPounds(y.household.tax))).toBeTruthy();
    expect(within(recent).getByText(formatPounds(y.household.externalIncome - y.household.tax))).toBeTruthy();
    expect(within(recent).getByRole('img', { name: /^Income and tax by year, 2026\/27 to / })).toBeTruthy();
    fireEvent.click(within(recent).getByRole('link', { name: 'Open cash flow' }));
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/cases/${model.id}/scenarios/${base.id}`));
  });

  it('lists clients needing attention, the book, and empty CRM cards with no made-up figures', async () => {
    renderCashFlow('/', fakeData());
    await screen.findByRole('region', { name: 'Needs attention' });
    expect(card('Needs attention').getByRole('heading', { name: '1 client' })).toBeTruthy();
    expect(card('Needs attention').getByRole('link', { name: /^Patel household/ }).getAttribute('href')).toBe(`/cash-flow/cases/${review.id}/scenarios/${patelBase.id}`);
    expect(card('Your book').getByRole('heading', { name: '3 clients' })).toBeTruthy(); // the archived one isn't counted
    expect(card('Your book').getByText('1 active, 1 draft case, 1 with no case')).toBeTruthy();
    expect(card('Your book').getByText('With assets, Phase 3')).toBeTruthy();
    expect(card('Reviews today').getByRole('heading', { name: 'Not set up yet' })).toBeTruthy();
  });

  it('says so when nothing needs checking, or nothing has been opened', async () => {
    renderCashFlow('/', fakeData({ clients: [smith], clientOpens: [] }));
    expect(await screen.findByRole('heading', { name: 'Nothing to check' })).toBeTruthy();
    expect(card('Recently opened').getByRole('heading', { name: 'No client opened yet' })).toBeTruthy();
  });

  it('quick actions: a new client opens in the workspace; find a client and settings', async () => {
    const fake = renderCashFlow('/', fakeData());
    await screen.findByRole('region', { name: 'Quick actions' });
    expect(card('Quick actions').getByRole('link', { name: /Adviser settings/ }).getAttribute('href')).toBe('/cash-flow/settings');
    expect(card('Quick actions').getByRole('link', { name: /Find a client/ }).getAttribute('href')).toBe('/cash-flow');
    fireEvent.click(card('Quick actions').getByRole('button', { name: /New client/ }));
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Name'), { target: { value: 'New household' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Create client'));
    await waitFor(() => expect(fake.db.clients.some((c) => c.name === 'New household')).toBe(true));
    const created = fake.db.clients.find((c) => c.name === 'New household')!;
    await waitFor(() => expect(currentPath()).toBe(`/cash-flow/clients/${created.id}`));
  });
});
