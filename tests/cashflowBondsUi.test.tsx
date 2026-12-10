// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { bondAssetId, project } from '@calc/core/cashflow';
import { bondAllowanceTracker, bondEncashmentRows, bondSummary, withdrawalSummary } from '../src/app/cashflow/bonds';
import { bondWithdrawalRows } from '../src/app/cashflow/drilldown';
import { chartRows } from '../src/app/cashflow/projection';
import { formatPounds } from '../src/app/format';
import { fakeRepository, makeBond, makeCase, makeOverride, makeClient, makePerson, makeProfile, makeScenario, makeScenarioEvent, type FakeData } from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-93: investment bonds in the Assets section, their withdrawals in the open scenario, and the bond's year in the
// drill-down (withdrawals, growth, charges and the 5% allowance).

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1975-06-15', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1973-02-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];

const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles, ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const withdrawal = (params: Record<string, unknown>, firstYear: number, bondId: string) =>
  makeScenarioEvent(base, { eventType: 'bond_withdrawal', bondId, triggerKind: 'tax_year', triggerValue: firstYear, params: { basis: 'amount', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params } });

describe('helpers', () => {
  it('summarise a bond and a withdrawal plan', () => {
    expect(bondSummary(makeBond(model, ann.id, { withdrawalsToDate: 10_000 }), [ann, bob]))
      .toBe('£100,000 (1 June 2026) · started 1 July 2020 · premium £100,000 in 20 segments · £10,000 withdrawn to date · growth at the investment return setting · Ann Smith');
    expect(bondSummary(makeBond(model, ann.id, {
      growthRate: 0.05, annualCharge: 0.01, premiums: [{ date: '2018-03-01', amount: 50_000, segments: 10 }, { date: '2020-07-01', amount: 25_000, segments: 5 }],
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    }), [ann, bob]))
      .toBe('£100,000 (1 June 2026) · started 1 March 2018 · 2 premiums £75,000 in 15 segments · growth 5% a year · 1% charges · Joint: Ann Smith 50%, Bob Smith 50%');
    expect(withdrawalSummary(withdrawal({ basis: 'premiums', rate: 0.05, endTaxYear: 2046 }, 2027, 'b'))).toBe('Withdraw 5% of the premiums a year, 2027/28 to 2046/47');
    expect(withdrawalSummary(withdrawal({ amount: 10_000 }, 2030, 'b'))).toBe('Withdraw £10,000 in 2030/31');
    expect(withdrawalSummary(withdrawal({ amount: 6_000, endTaxYear: 2035, increase: 'cpi' }, 2027, 'b'))).toBe('Withdraw £6,000 a year, 2027/28 to 2035/36, rising with CPI');
  });
});

describe('the Assets section', () => {
  it('adds a joint bond with a top-up and its history', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add investment bond' }));
    set('Provider or policy name', 'Growth bond');
    set('Type', 'offshore_bond');
    set('Owner', 'joint');
    set('Ann Smith’s share (%)', '50');
    set('Value (£)', '180,000');
    set('Premium 1: paid on', '2016-09-01');
    set('Premium 1: amount (£)', '100,000');
    set('Premium 1: segments', '100');
    fireEvent.click(screen.getByRole('button', { name: 'Add a top-up' }));
    set('Premium 2: paid on', '2021-01-15');
    set('Premium 2: amount (£)', '50000');
    set('Premium 2: segments', '50');
    set('Withdrawals to date (£, optional)', '20,000');
    set('Withdrawal allowance available (£, optional)', '42,500');
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add bond' }));
    await waitFor(() => expect(fake.db.bonds).toHaveLength(1));
    expect(fake.db.bonds[0]).toMatchObject({
      name: 'Growth bond', wrapper: 'offshore_bond', value: 180_000, valueAsAt: '2026-06-01', growthRate: null, annualCharge: null,
      premiums: [{ date: '2016-09-01', amount: 100_000, segments: 100 }, { date: '2021-01-15', amount: 50_000, segments: 50 }],
      withdrawalsToDate: 20_000, gainsTaxed: 0, allowanceAvailable: 42_500,
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    });
    const row = await screen.findByRole('listitem', { name: 'Growth bond investment bond' });
    expect(row.textContent).toContain('Offshore bond');
    expect(row.textContent).toContain('Joint');
    expect(row.textContent).toContain('2 premiums £150,000 in 150 segments');
  });

  it('a premium needs a date and an amount', async () => {
    const fake = fakeRepository(data());
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Assets' })).getByRole('button', { name: 'Add investment bond' }));
    set('Provider or policy name', 'Growth bond');
    set('Type', 'onshore_bond');
    set('Owner', ann.id);
    set('Value (£)', '120000');
    fireEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Add bond' }));
    expect(await screen.findByText('Enter the date it was paid')).toBeTruthy();
    expect(fake.db.bonds).toHaveLength(0);
  });

  it('adds 5% of the premiums a year in the open scenario, and deletes it', async () => {
    const bond = makeBond(model, ann.id);
    const fake = fakeRepository(data({ bonds: [bond] }));
    renderCashFlow(`${at}/assets`, fake);
    const group = await screen.findByRole('group', { name: `Withdrawals from Investment bond in ${base.name}` });
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    expect((screen.getByLabelText('Withdraw') as HTMLSelectElement).value).toBe('premiums');
    expect((screen.getByLabelText('Share of the premiums (% a year)') as HTMLInputElement).value).toBe('5');
    set('First tax year', '2027');
    set('Last tax year', '2036');
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0]).toMatchObject({
      eventType: 'bond_withdrawal', scenarioId: base.id, bondId: bond.id, triggerKind: 'tax_year', triggerValue: 2027,
      params: { basis: 'premiums', rate: 0.05, amount: null, endTaxYear: 2036, increase: 'none', increaseRate: null },
    });
    const item = await screen.findByRole('listitem', { name: 'Withdraw 5% of the premiums a year, 2027/28 to 2036/37' });
    fireEvent.click(within(item).getByRole('button', { name: /^Delete/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(0));
  });

  it('the wording and the default rate follow the allowance settings', async () => {
    const bond = makeBond(model, ann.id);
    const overrides = [
      makeOverride({ scope: 'case', caseId: model.id, key: 'bonds.allowanceRate', value: 0.04 }),
      makeOverride({ scope: 'case', caseId: model.id, key: 'bonds.allowanceYears', value: 25 }),
    ];
    renderCashFlow(`${at}/assets`, fakeRepository(data({ bonds: [bond], overrides })));
    const group = await screen.findByRole('group', { name: `Withdrawals from Investment bond in ${base.name}` });
    expect(screen.getByText(/builds up a 4% allowance a policy year for 25 years/)).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    expect((screen.getByLabelText('Share of the premiums (% a year)') as HTMLInputElement).value).toBe('4');
    expect(screen.getByText('4% a year is the allowance: no tax now, until it’s used up.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Investment bond investment bond' }));
    expect(screen.getByText(/its own 4% withdrawal allowance for 25 policy years/)).toBeTruthy();
  });

  it('plans cashing in whole segments, and surrendering everything (FAT-94)', async () => {
    const bond = makeBond(model, ann.id);
    const fake = fakeRepository(data({ bonds: [bond] }));
    renderCashFlow(`${at}/assets`, fake);
    const group = await screen.findByRole('group', { name: `Withdrawals from Investment bond in ${base.name}` });
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    set('Withdraw', 'amount');
    set('First tax year', '2028');
    set('Amount (£)', '12,000');
    set('How', 'segments');
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(1));
    expect(fake.db.scenarioEvents[0].params).toMatchObject({ basis: 'amount', amount: 12_000, method: 'segments' });
    expect(await screen.findByRole('listitem', { name: 'Withdraw £12,000 in 2028/29, cashing in whole segments' })).toBeTruthy();

    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    set('Withdraw', 'all');
    expect(screen.queryByLabelText('Last tax year')).toBeNull();
    expect(screen.queryByLabelText('How')).toBeNull();
    set('Tax year', '2035');
    fireEvent.click(within(group).getByRole('button', { name: 'Add withdrawal' }));
    await waitFor(() => expect(fake.db.scenarioEvents).toHaveLength(2));
    expect(fake.db.scenarioEvents[1]).toMatchObject({ triggerValue: 2035, params: { basis: 'all', amount: null, rate: null, endTaxYear: null, method: 'across' } });
    expect(await screen.findByRole('listitem', { name: 'Surrender everything in 2035/36' })).toBeTruthy();
  });

  it('deleting the bond deletes its withdrawals', async () => {
    const bond = makeBond(model, ann.id);
    const fake = fakeRepository(data({ bonds: [bond], scenarioEvents: [withdrawal({ amount: 5_000 }, 2027, bond.id)] }));
    renderCashFlow(`${at}/assets`, fake);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Investment bond investment bond' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Investment bond investment bond' }));
    expect(await screen.findByText(/with its withdrawals in every scenario/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete investment bond' }));
    await waitFor(() => expect(fake.db.bonds).toHaveLength(0));
    expect(fake.db.scenarioEvents).toHaveLength(0);
  });
});

describe('the year drill-down', () => {
  const bond = makeBond(model, ann.id, { owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
  // £8,000 in 2027/28: within the allowance, £5,000 a policy year built up since 2020 with nothing taken
  const events = [withdrawal({ amount: 8_000 }, 2027, bond.id)];

  it('splits a joint withdrawal by share, as capital in the chart', () => {
    const p = run(events);
    const y = p.years.find((x) => x.year === 2027)!;
    const rows = bondWithdrawalRows(y, formatPounds);
    expect(rows.map((r) => [r.personId, r.amount, r.description])).toEqual([
      [ann.id, 4_000, 'Investment bond (joint, 50% share)'],
      [bob.id, 4_000, 'Investment bond (joint, 50% share)'],
    ]);
    expect(rows[0].note).toBe('Within the 5% allowance: no tax now');
    const row = chartRows(p, [ann, bob], 'nominal').find((r) => r.year === 2027)!;
    expect(row.withdrawals).toBe(8_000);
    expect(row.sales).toBe(8_000);
    expect(row.gross).toBe(chartRows(run([]), [ann, bob], 'nominal').find((r) => r.year === 2027)!.gross); // not income
  });

  it('shows the bond’s card with its allowance', async () => {
    renderCashFlow(`${at}/years/2027`, data({ bonds: [bond], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Investment bond (onshore bond)' }));
    expect(card.getByText('Withdrawn')).toBeTruthy();
    expect(card.getAllByText('-£8,000')).toHaveLength(2); // withdrawn, and used from the allowance
    expect(card.getByText('5% allowance brought forward')).toBeTruthy();
    expect(card.getByText('Used')).toBeTruthy();
    expect(card.getByText('Joint: Ann 50%, Bob 50%')).toBeTruthy();
  });

  it('lists the withdrawals under the income sources and labels the chart', async () => {
    renderCashFlow(`${at}/years/2027`, data({ bonds: [bond], scenarioEvents: events }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText('Asset sales and withdrawals · capital, not income')).toBeTruthy();
    expect(table.getAllByText('Bond withdrawal')).toHaveLength(2);
    expect(table.getByText('Total from asset sales and withdrawals')).toBeTruthy();
    cleanup();
    renderCashFlow(at, data({ bonds: [bond], scenarioEvents: events }));
    expect(within(await screen.findByRole('list', { name: 'Key' })).getByText('Asset sales and withdrawals (capital)')).toBeTruthy();
  });
  it('a surrender: the card shows the gain and its working; the income row says it’s a gain (FAT-94)', async () => {
    const solo = makeBond(model, ann.id, { name: 'Growth bond', value: 150_000, withdrawalsToDate: 20_000 });
    const surrender = [withdrawal({ basis: 'all' }, 2027, solo.id)];
    renderCashFlow(`${at}/years/2027`, data({ bonds: [solo], scenarioEvents: surrender }));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    const card = within(await screen.findByRole('region', { name: 'Growth bond (onshore bond)' }));
    expect(card.getByText('Surrendered')).toBeTruthy();
    expect(card.getByText('Chargeable event gain')).toBeTruthy();
    // grown at the setting for 2026/27 first, so the figures aren't round: just the shape of the working
    expect(card.getByText(/^surrender: £[\d,]+ \+ £20,000 withdrawn before − £100,000 premiums − £0 earlier gains$/)).toBeTruthy();
    expect(card.queryByText(/allowance brought forward/)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Income detail/ }));
    const table = within(await screen.findByRole('table', { name: 'Income sources' }));
    expect(table.getByText(/^The bond surrendered: a chargeable event gain of £[\d,]+ for them, taxed as income \(see Total tax liability\)$/)).toBeTruthy();
  });

  it('a surrender: the tax card shows the gain taxed as the top slice, top-slicing relief and the tax treated as paid (FAT-95)', async () => {
    const solo = makeBond(model, ann.id, { name: 'Growth bond', value: 150_000, withdrawalsToDate: 20_000 });
    renderCashFlow(`${at}/years/2027`, data({ bonds: [solo], scenarioEvents: [withdrawal({ basis: 'all' }, 2027, solo.id)] }));
    fireEvent.click(await screen.findByRole('tab', { name: /Income detail/ }));
    expect(await screen.findByText('Investment bond gains')).toBeTruthy();
    expect(screen.getByText('Tax on the gains')).toBeTruthy();
    expect(screen.getByText('Top-slicing relief')).toBeTruthy();
    expect(screen.getByText('Tax treated as paid (24%)')).toBeTruthy();
    expect(screen.getByText('Income tax from the gains')).toBeTruthy();
    expect(screen.getAllByText('Total income tax').length).toBeGreaterThan(0);
  });

  describe('the allowance tracker and the gain if cashed in (FAT-96)', () => {
    // £100,000 in 20 segments on 1 July 2020, £150,000 now with no growth, £20,000 withdrawn before
    const held = makeBond(model, ann.id, { name: 'Held bond', value: 150_000, growthRate: 0, withdrawalsToDate: 20_000 });
    const year = () => project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], bonds: [held] }, { id: base.id, caseId: model.id, isBase: true, events: [] }, { overrides: [] })
      .years.find((y) => y.year === 2026)!.assets.find((x) => x.assetId === bondAssetId(held.id))!;

    it('the tracker: withdrawn so far, available now and still to come add up to the premiums (5% for 20 years)', () => {
      // 6 policy years begun by 6 April 2026: £30,000 built up, £20,000 withdrawn, £10,000 available; 14 years to come
      expect(bondAllowanceTracker(year())).toEqual({ withdrawn: 20_000, available: 10_000, toCome: 70_000, total: 100_000 });
    });

    it('the gain on one segment, half and all of them: value + withdrawals before − premiums − earlier gains', () => {
      expect(bondEncashmentRows(year()).map((r) => [r.segments, r.of, r.value, r.premiums, r.gain])).toEqual([
        [1, 20, 7_500, 5_000, 3_500],
        [10, 20, 75_000, 50_000, 35_000],
        [20, 20, 150_000, 100_000, 70_000],
      ]);
    });

    it('nothing once the bond is surrendered', () => {
      const p = project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], bonds: [held] }, { id: base.id, caseId: model.id, isBase: true, events: [withdrawal({ basis: 'all' }, 2026, held.id)] }, { overrides: [] });
      const a = p.years.find((y) => y.year === 2026)!.assets.find((x) => x.assetId === bondAssetId(held.id))!;
      expect(bondAllowanceTracker(a)).toBeNull();
      expect(bondEncashmentRows(a)).toEqual([]);
    });

    it('shows them on the bond’s card', async () => {
      renderCashFlow(`${at}/years/2026`, data({ bonds: [held] }));
      fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
      const card = within(await screen.findByRole('region', { name: 'Held bond (onshore bond)' }));
      const tracker = within(card.getByRole('group', { name: '5% allowance tracker' }));
      expect(tracker.getByText('Withdrawn so far')).toBeTruthy();
      expect(tracker.getByText('£70,000')).toBeTruthy();
      const table = within(card.getByRole('table', { name: 'Gain if cashed in' }));
      expect(table.getByText('1 of 20')).toBeTruthy();
      expect(table.getByText('All 20')).toBeTruthy();
      expect(table.getByText('£3,500')).toBeTruthy();
      expect(table.getAllByText('£70,000')).toHaveLength(1);
    });
  });

  function run(evs: typeof events) {
    return project({ caseRecord: model, people: [ann, bob], profiles, incomes: [], bonds: [bond] }, { id: base.id, caseId: model.id, isBase: true, events: evs }, { overrides: [] });
  }
});
