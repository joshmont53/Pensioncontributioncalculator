// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { outflowCategories, outflowNote } from '../src/app/cashflow/drilldown';
import { coverGaps, policyLanes, policySub, policyTerm, premiumsTotal } from '../src/app/cashflow/protection';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makeLiability, makeOutgoing, makePerson, makePolicy, makeProfile, makeProperty, makeScenario, makeScenarioEvent,
  type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-104: the Protection page (boards Protection and FactProtection), and premiums on Spending and in the drill-down.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1981-03-10', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1979-08-02', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const home = makeProperty(model, bob.id, { name: '12 Elm Road' });
const mortgage = makeLiability(model, bob.id, { category: 'mortgage', name: 'Halifax', securedOnAssetId: home.id });
const job = makeIncome(model, ann.id, { incomeType: 'employment', description: 'NHS', amount: 50_000, frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 0 } });
const bobLife = makePolicy(model, bob.id, {
  lifeKind: 'decreasing_term', coverAmount: 140_000, coverFallsWith: 'mortgage', fallsWithLiabilityId: mortgage.id, endDate: '2036-03-01', premiumAmount: 30,
  payoutTo: 'clear_mortgage',
});
const annIp = makePolicy(model, ann.id, {
  policyType: 'income_protection', lifeKind: null, coverAmount: null, endDate: null, benefitAmount: 2_500, waitingWeeks: 13, benefitPeriod: 'to_age', endAge: 60,
  benefitIncrease: 'level', ownOccupation: true, premiumAmount: 45, inTrust: null, payoutTo: null,
});
const ci = makePolicy(model, ann.id, {
  policyType: 'critical_illness', lifeKind: null, basis: 'joint_first', lives: [ann.id, bob.id], coverAmount: 60_000, coverShape: 'level', endDate: '2041-04-01',
  childrenCover: false, premiumAmount: 20, inTrust: null, payoutTo: null,
});
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })],
  incomes: [{ ...job }], properties: [{ ...home }], liabilities: [{ ...mortgage }], protectionPolicies: [{ ...bobLife }, { ...annIp }, { ...ci }], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const dialog = () => within(screen.getByRole('dialog'));
const set = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label, { selector: 'input, select' }), { target: { value } });
const pick = (group: string, option: string) => fireEvent.click(within(dialog().getByRole('group', { name: group })).getByRole('button', { name: option }));
const view = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name }));
const people = [ann, bob];

describe('words and figures', () => {
  it('the rows’ lines and the table’s terms, as the boards', () => {
    expect(policySub(bobLife, people)).toBe('Decreasing term · falls with the mortgage · ends 2036 · in trust');
    expect(policySub(annIp, people)).toBe('13 weeks waiting · to 60');
    expect(policySub(ci, people)).toBe('Ann and Bob · level · ends 2041');
    expect(policyTerm(bobLife)).toBe('Falls with the mortgage, ends 2036');
    expect(policyTerm(annIp)).toBe('After 13 weeks off work, to age 60');
    expect(policyTerm(ci)).toBe('Level, ends 2041');
    expect(premiumsTotal([bobLife, annIp, ci])).toBe('£95 a month');
    expect(premiumsTotal([{ ...bobLife, premiumAmount: 150, premiumFrequency: 'annual' }])).toBe('£12.50 a month');
  });

  it('the timeline: lanes over 20 years, decreasing cover falls, and the gaps', () => {
    const [life, ip, c] = policyLanes([bobLife, annIp, ci], people, 2026);
    expect(life).toMatchObject({ kind: 'Decreasing term life', sub: 'Bob · £140,000 falling', falling: true, x: 0, width: 0.5, end: 'Ends 2036' });
    expect(life.title).toBe('£140,000 in 2026, falling to nothing by 2036');
    expect(ip).toMatchObject({ kind: 'Income protection', sub: 'Ann · £2,500 a month', end: 'Ends at 60, 2041', falling: false });
    expect(c).toMatchObject({ kind: 'Critical illness', sub: 'Ann and Bob · £60,000 level', end: 'Ends 2041' });
    expect([life.height, ip.height, c.height]).toEqual([1, 0.6, 60_000 / 140_000]);
    expect(coverGaps([bobLife, annIp, ci], people)).toEqual(['Gap: no life cover on Ann at any point.']);
    expect(coverGaps([{ ...bobLife, basis: 'joint_first', lives: [ann.id, bob.id] }], people)).toEqual([]);
  });

  it('the timeline (FAT-198): cover through a job that ends first ends with it; the employer paying is in the tooltip', () => {
    const dis = { ...bobLife, id: 'dis', lifeKind: 'level_term' as const, coverFallsWith: null, fallsWithLiabilityId: null, coverAmount: 240_000, endDate: '2046-04-01',
      employmentIncomeId: job.id, premiumPaidBy: 'employer' as const, premiumAmount: null };
    const [lane] = policyLanes([dis], people, 2026, new Map([[job.id, 2032]]));
    expect(lane).toMatchObject({ end: 'Ends with the job, 2032', width: 0.3 });
    expect(lane.title).toBe('£240,000 to 2032; paid by the employer');
    // a job that outlasts the policy leaves the policy's own end
    expect(policyLanes([dis], people, 2026, new Map([[job.id, 2050]]))[0].end).toBe('Ends 2046');
  });

  it('the drill-down’s outflows list insurance premiums', () => {
    const h = { outgoings: 1_500, adviserFeesFromCash: 0, spending: 0, spendingItems: [], debtRepayments: 360, protectionPremiums: 1_140 };
    expect(outflowCategories(h)).toEqual([{ label: 'Mortgage and loan repayments', amount: 360 }, { label: 'Insurance premiums', amount: 1_140 }]);
    expect(outflowNote(h)).toBe('Mortgage and loan repayments and insurance premiums');
  });
});

describe('the Protection page', () => {
  it('has the board’s header, and Cards lists the policies with the premiums a month', async () => {
    renderCashFlow(`${at}/protection`, data());
    expect(await screen.findByRole('heading', { level: 1, name: 'Protection' })).toBeTruthy();
    expect(screen.getByText('Premiums go into spending automatically, unless an employer pays them. Payouts happen in the year of the death or claim.')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'View' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cards', 'Table', 'Timeline']);
    const list = within(screen.getByRole('region', { name: 'Policies' }));
    expect(list.getByText('£95 a month')).toBeTruthy();
    const row = within(list.getByRole('button', { name: 'Open Bob’s mortgage life cover' }));
    expect(row.getByText('Decreasing term · falls with the mortgage · ends 2036 · in trust')).toBeTruthy();
    expect(row.getByText('£140,000')).toBeTruthy();
    expect(row.getByText('£30 a month')).toBeTruthy();
    expect(list.getByRole('button', { name: 'Open Ann’s income protection' })).toBeTruthy();
    expect(list.getByRole('button', { name: 'Open Critical illness, first claim' })).toBeTruthy();
    expect(screen.getByText('If something happened this year')).toBeTruthy();
    expect(screen.getByText('Arrives in Phase 8, with the payouts.')).toBeTruthy();
    // the sidebar counts them
    expect(within(screen.getByRole('navigation', { name: 'Facts' })).getByRole('link', { name: /^Protection/ }).textContent).toBe('Protection3');
  });

  it('Table: the board’s columns, the trust badges and the premiums total', async () => {
    renderCashFlow(`${at}/protection`, data());
    await screen.findByRole('heading', { level: 1, name: 'Protection' });
    view('Table');
    const table = within(screen.getByRole('table', { name: 'Policies' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Policy', 'Lives', 'Cover', 'Term', 'Premium', 'Trust']);
    expect(table.getByText('Decreasing term life')).toBeTruthy();
    expect(table.getByText('Ann and Bob, first claim')).toBeTruthy();
    expect(table.getByText('In trust')).toBeTruthy();
    expect(table.getAllByText('Not in trust')).toHaveLength(2);
    expect(table.getByText('Premiums, total')).toBeTruthy();
    expect(table.getByText('£95 a month')).toBeTruthy();
  });

  it('Timeline: a lane for each policy, the legend and the gap', async () => {
    renderCashFlow(`${at}/protection`, data());
    await screen.findByRole('heading', { level: 1, name: 'Protection' });
    view('Timeline');
    const t = within(screen.getByRole('region', { name: 'Timeline' }));
    expect(t.getByText('When each policy is in force, and how its cover changes. Height shows the cover.')).toBeTruthy();
    for (const y of ['2026', '2031', '2036', '2041', '2046']) expect(t.getByText(y)).toBeTruthy();
    expect(t.getByRole('img', { name: '£140,000 in 2026, falling to nothing by 2036' })).toBeTruthy();
    expect(t.getByText('Ends at 60, 2041')).toBeTruthy();
    expect(t.getByText('Gap: no life cover on Ann at any point.')).toBeTruthy();
  });

  it('adds life cover: the type tiles, the board’s fields, and the premium’s job', async () => {
    const fake = fakeRepository(data({ protectionPolicies: [] }));
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add policy' }));
    const tiles = within(dialog().getByRole('group', { name: 'What are you adding?' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Life coverLevel, decreasing or whole of life', 'Family income benefitAn income to a set date', 'Critical illnessA lump sum on diagnosis', 'Income protectionReplaces pay while off work',
    ]);
    fireEvent.click(tiles.getByRole('button', { name: /^Life cover/ }));
    expect(dialog().getByText('Once it’s saved, add here: changes in each scenario.')).toBeTruthy();
    // nothing filled in: the messages
    fireEvent.click(dialog().getByRole('button', { name: 'Add life cover' }));
    expect(await dialog().findByText('Choose whose life')).toBeTruthy();
    expect(dialog().getByText('Enter the cover')).toBeTruthy();
    expect(dialog().getByText('Enter the premium')).toBeTruthy();
    expect(dialog().getByText('Enter when it ends')).toBeTruthy();

    expect(within(dialog().getByRole('group', { name: 'Lives covered' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ann', 'Bob', 'Joint, first death', 'Joint, second death']);
    pick('Type', 'Decreasing term');
    pick('Lives covered', 'Bob');
    set('Cover', '140000');
    expect(within(dialog().getByRole('group', { name: 'Falls in line with' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['The mortgage', 'A set rate']);
    expect((dialog().getByLabelText(/^Mortgage/, { selector: 'select' }) as HTMLSelectElement).value).toBe(mortgage.id);
    set('Ends', '2036-03');
    set('Premium', '30');
    expect(within(dialog().getByRole('group', { name: 'Premium basis' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Guaranteed', 'Reviewable', 'Indexed (rises with RPI)']);
    expect((dialog().getByRole('switch', { name: 'Written in trust: the payout is outside the estate' }) as HTMLButtonElement).getAttribute('aria-checked')).toBe('true');
    pick('Payout goes to', 'Clear the mortgage, the rest to cash');
    fireEvent.click(dialog().getByRole('button', { name: 'Add life cover' }));
    await waitFor(() => expect(fake.repo.protectionPolicies.save).toHaveBeenCalled());
    expect(fake.repo.protectionPolicies.save).toHaveBeenCalledWith(null, expect.objectContaining({
      policyType: 'life', lifeKind: 'decreasing_term', basis: 'single', lives: [bob.id], coverAmount: 140_000, coverFallsWith: 'mortgage', fallsWithLiabilityId: mortgage.id,
      endDate: '2036-03-01', premiumAmount: 30, premiumFrequency: 'monthly', premiumBasis: 'guaranteed', inTrust: true, payoutTo: 'clear_mortgage', employmentIncomeId: null,
    }));
    expect(await screen.findByRole('button', { name: 'Open Bob’s mortgage life cover' })).toBeTruthy();
  });

  it('a policy through a job: life cover can be a salary multiple', async () => {
    const fake = fakeRepository(data({ protectionPolicies: [] }));
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add policy' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Life cover/ }));
    pick('Lives covered', 'Ann');
    set(/^Through a job/, job.id);
    pick('Premium paid by', 'Me');
    set(/^Times salary/, '4');
    set('Ends', '2046-03');
    set('Premium', '12.50');
    fireEvent.click(dialog().getByRole('button', { name: 'Add life cover' }));
    await waitFor(() => expect(fake.repo.protectionPolicies.save).toHaveBeenCalledWith(null, expect.objectContaining({
      coverAmount: null, salaryMultiple: 4, employmentIncomeId: job.id, premiumAmount: 12.5,
    })));
    expect(await screen.findByText('4 times salary')).toBeTruthy();
  });

  it('through a job, a new policy starts on the employer paying (FAT-198): the premium is optional and nothing goes into spending', async () => {
    const fake = fakeRepository(data({ protectionPolicies: [] }));
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add policy' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Life cover/ }));
    pick('Lives covered', 'Ann');
    expect(dialog().queryByRole('group', { name: 'Premium paid by' })).toBeNull();
    set(/^Through a job/, job.id);
    const paidBy = within(dialog().getByRole('group', { name: 'Premium paid by' }));
    expect(paidBy.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Me', 'false'], ['My employer', 'true']]);
    expect(dialog().getByText(/^Most cover through work is paid by the employer: death in service, relevant life cover and group income protection\./)).toBeTruthy();
    expect(dialog().getByText('For the record only: no premium goes into spending.')).toBeTruthy();
    expect(dialog().queryByRole('group', { name: 'Paid' })).toBeNull();
    expect(dialog().queryByRole('group', { name: 'Premium basis' })).toBeNull();
    set('Cover', '240000');
    set('Ends', '2046-03');
    fireEvent.click(dialog().getByRole('button', { name: 'Add life cover' }));
    await waitFor(() => expect(fake.repo.protectionPolicies.save).toHaveBeenCalledWith(null, expect.objectContaining({
      employmentIncomeId: job.id, premiumPaidBy: 'employer', premiumAmount: null,
    })));
    expect(await screen.findByText('Paid by employer')).toBeTruthy();
    expect(screen.getByText('£0 a month')).toBeTruthy();
  });

  it('Me shows the premium, how it’s paid and the job’s rule; a saved policy through a job keeps Me', async () => {
    const mine = makePolicy(model, ann.id, { employmentIncomeId: job.id, premiumPaidBy: 'me', premiumAmount: 12 });
    renderCashFlow(`${at}/protection`, fakeRepository(data({ protectionPolicies: [mine] })));
    fireEvent.click(await screen.findByRole('button', { name: /^Open Ann’s life cover/ }));
    const paidBy = within(dialog().getByRole('group', { name: 'Premium paid by' }));
    expect(paidBy.getByRole('button', { name: 'Me' }).getAttribute('aria-pressed')).toBe('true');
    expect(dialog().getByText('Premiums are paid only in years the job pays.')).toBeTruthy();
    expect(dialog().getByRole('group', { name: 'Paid' })).toBeTruthy();
    expect(dialog().getByRole('group', { name: 'Premium basis' })).toBeTruthy();
  });

  it('the table says which policies the employer pays, and leaves them out of the total', async () => {
    const theirs = makePolicy(model, ann.id, { employmentIncomeId: job.id, premiumPaidBy: 'employer', premiumAmount: null });
    renderCashFlow(`${at}/protection`, data({ protectionPolicies: [{ ...bobLife }, theirs] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Table' }));
    const table = within(await screen.findByRole('table', { name: 'Policies' }));
    expect(table.getByText('Paid by employer')).toBeTruthy();
    expect(table.getByText('Premiums, total').nextSibling!.textContent).toBe('£30 a month (not counting Ann’s life cover, paid by employer)');
  });

  it('adds income protection with the board’s choices', async () => {
    const fake = fakeRepository(data({ protectionPolicies: [] }));
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Add policy' }));
    fireEvent.click(within(dialog().getByRole('group', { name: 'What are you adding?' })).getByRole('button', { name: /^Income protection/ }));
    expect(within(dialog().getByRole('group', { name: 'Who' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ann', 'Bob']);
    expect(within(dialog().getByRole('group', { name: 'Waiting period' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['4 weeks', '8 weeks', '13 weeks', '26 weeks', '52 weeks']);
    pick('Who', 'Ann');
    set('Benefit a month', '2500');
    set(/^Age/, '60');
    set('Premium', '45');
    pick('Benefit stops', 'After 2 years');
    expect(dialog().getByLabelText(/^Policy ends at age/, { selector: 'input' })).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: 'Add income protection' }));
    await waitFor(() => expect(fake.repo.protectionPolicies.save).toHaveBeenCalledWith(null, expect.objectContaining({
      policyType: 'income_protection', lives: [ann.id], benefitAmount: 2_500, waitingWeeks: 13, benefitPeriod: 'two_years', endAge: 60, benefitIncrease: 'level', ownOccupation: true,
    })));
  });

  it('edits life cover, with changes in each scenario', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Bob’s mortgage life cover' }));
    expect(dialog().getByRole('heading', { name: 'Edit: Bob’s mortgage life cover' })).toBeTruthy();
    expect(dialog().getByText('The type can’t change once saved.')).toBeTruthy();
    const changes = within(dialog().getByRole('region', { name: 'Changes in each scenario' }));
    expect(changes.getByText('None in Base.')).toBeTruthy();
    fireEvent.click(changes.getByRole('button', { name: 'Add change' }));
    expect(within(changes.getByRole('group', { name: 'Change' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Stop paying from', 'Take out from']);
    fireEvent.change(changes.getByLabelText('Tax year'), { target: { value: '2030' } });
    fireEvent.click(changes.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.repo.scenarioEvents.save).toHaveBeenCalledWith(null, expect.objectContaining({
      eventType: 'protection_change', policyId: bobLife.id, triggerValue: 2030, params: { change: 'stop_paying' },
    })));
    expect(await changes.findByText('Stop paying from 2030/31')).toBeTruthy();
  });

  it('critical illness: claims to test arrive in Phase 8', async () => {
    renderCashFlow(`${at}/protection`, data());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Critical illness, first claim' }));
    const claims = within(dialog().getByRole('region', { name: 'Claims to test, in each scenario' }));
    expect(claims.getByText('Usually tested as a stress test; a scenario can assume a claim too.')).toBeTruthy();
    expect(claims.getByText('Claims arrive in Phase 8, with the payouts.')).toBeTruthy();
    expect((claims.getByRole('button', { name: 'Add claim' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('deletes a policy, with its changes', async () => {
    const stop = makeScenarioEvent(base, { eventType: 'protection_change', policyId: bobLife.id, triggerKind: 'tax_year', triggerValue: 2030, params: { change: 'stop_paying' } });
    const fake = fakeRepository(data({ scenarioEvents: [stop] }));
    renderCashFlow(`${at}/protection`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Bob’s mortgage life cover' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/with its changes in each scenario/)).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Delete policy' }));
    await waitFor(() => expect(fake.repo.protectionPolicies.delete).toHaveBeenCalledWith(bobLife.id));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Bob’s mortgage life cover' })).toBeNull());
  });
});

describe('premiums as Auto outgoings', () => {
  it('Spending’s Visual shows this year’s “Insurance premiums *”, not in the spending totals', async () => {
    const food = makeOutgoing(model, { description: 'Food', category: 'living', amount: 9_600, frequency: 'annual' });
    renderCashFlow(`${at}/spending`, data({ outgoings: [food], liabilities: [], protectionPolicies: [{ ...bobLife, coverFallsWith: 'rate', coverFallRate: 0.05, fallsWithLiabilityId: null }] }));
    await screen.findByRole('heading', { level: 1, name: 'Spending' });
    view('Visual');
    const cats = within(await screen.findByRole('region', { name: 'By category' }));
    expect(cats.getByText('Insurance premiums *')).toBeTruthy();
    expect(cats.getByText('£360')).toBeTruthy();
    expect(cats.getByText('* From the Liabilities and Protection tabs.')).toBeTruthy();
    expect(screen.getAllByText('£9,600 a year').length).toBeGreaterThan(0);
  });
});
