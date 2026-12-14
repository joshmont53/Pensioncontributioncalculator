// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { dcPensionAssetId, project, resolveYearConfig } from '@calc/core/cashflow';
import {
  makeAnnuity, makeBond, makeCase, makeCashAccount, makeClient, makeDbPension, makeDcPension, makeInvestment, makeLiability, makeOtherAsset, makePerson, makeProfile, makeProperty,
  makeScenario, makeScenarioEvent, makeStatePension, makeStudentLoan, makeSubscriptionLot, type FakeData,
} from './cashflow/fakeRepository';
import { renderCashFlow } from './cashflow/renderCashFlow';

// FAT-110: the year drill-down's "Pensions and allowances" panel, as the DrillAssets board: each client's pension
// wealth, the lump sum allowances, each pot, the State Pension and the annual allowance; DB pensions, annuities and
// protected tax-free cash; and the closing note. Then the board's other sections, for the types they have. Every figure comes from the engine.

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const household = makeClient({ name: 'Smith household' });
// Ann is 60 on 6 April 2026; Bob 66
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const bob = makePerson(household.id, { firstName: 'Bob', lastName: 'Smith', isClient: true, dateOfBirth: '1960-03-01', sex: 'male' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 90 })];
const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', pensionType: 'sipp', fundValue: 200_000, growthRate: 0.05, annualCharge: 0 });
const drawdown = makeScenarioEvent(base, {
  eventType: 'dc_drawdown', personId: ann.id, dcPensionId: pot.id, triggerKind: 'age', triggerValue: 60,
  params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 20_000, endAge: null, increase: 'none', increaseRate: null },
});
const statePension = makeStatePension(model, ann.id, { qualifyingYears: 30, qualifyingYearsAsAt: '2026-04-05' });
const data = (over: Partial<FakeData> = {}): FakeData => ({
  clients: [{ ...household }], people: [{ ...ann }, { ...bob }], cases: [{ ...model }], scenarios: [{ ...base }], profiles,
  dcPensions: [pot], scenarioEvents: [drawdown], statePensions: [statePension], ...over,
});
const at = `/cash-flow/cases/${model.id}/scenarios/${base.id}`;
const settings = resolveYearConfig(2026, { overrides: [] }).values;
const lsa = Number(settings['pensions.lumpSumAllowance']);
const lsdba = Number(settings['pensions.lumpSumDeathBenefitAllowance']);
const pounds = (n: number) => `£${Math.round(n).toLocaleString('en-GB')}`;

describe('the engine', () => {
  const p = project(
    { caseRecord: model, people: [ann, bob], profiles, incomes: [], dcPensions: [pot], statePensions: [statePension] },
    { id: base.id, caseId: model.id, isBase: true, events: [drawdown] }, { overrides: [] },
  );
  const y = p.years[0];
  const annYear = y.people.find((x) => x.personId === ann.id)!;

  it('reports each pot’s drawings, its type and its tax-free cash to date', () => {
    const d = y.assets.find((a) => a.assetId === dcPensionAssetId(pot.id))!.dcPension!;
    expect(d.pensionType).toBe('sipp');
    expect(d.drawn).toEqual({ drawdown: 20_000, ufpls: 0, smallPot: 0, taxFree: 50_000, crystallised: 200_000 });
    expect(d.taxFreeToDate).toEqual({ amount: 50_000, firstYear: 2026, lastYear: 2026 });
    const later = p.years[3].assets.find((a) => a.assetId === dcPensionAssetId(pot.id))!.dcPension!;
    expect(later.taxFreeToDate).toEqual({ amount: 50_000, firstYear: 2026, lastYear: 2026 });
  });

  it('reports the lump sum and death benefit allowance used, beside the lump sum allowance', () => {
    expect(annYear.lumpSumAllowance).toMatchObject({ used: 50_000, of: lsa, paidThisYear: 50_000, lsdbaUsed: 50_000, lsdbaOf: lsdba });
  });

  it('reports the State Pension: qualifying years, a year’s amount and when it starts', () => {
    const sp = annYear.statePension!;
    expect(sp).toMatchObject({ qualifyingYears: 30, fullRateYears: 35, fromForecast: false, paidThisYear: 0, startAge: 67 });
    expect(sp.start).toBe('2033-04-06');
    expect(sp.annual).toBeCloseTo((Number(settings['statePension.newFullWeekly']) * 30) / 35 * 52, 6);
    expect(y.people.find((x) => x.personId === bob.id)!.statePension).toBeUndefined();
  });
});

describe('the panel', () => {
  const open = async (over: Partial<FakeData> = {}) => {
    renderCashFlow(`${at}/years/2026`, data(over));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    return within(await screen.findByRole('region', { name: 'Pensions and allowances' }));
  };

  it('shows each client’s pensions, the allowances and the pot, as the board', async () => {
    const panel = await open();
    const annBox = within(panel.getByRole('group', { name: 'Ann’s pensions' }));
    expect(annBox.getByText('aged 60')).toBeTruthy();
    // 200,000 − 70,000 = 130,000 × 1.05 = 136,500, all in drawdown
    expect(annBox.getByText('Total pension wealth').nextSibling!.textContent).toBe('£136,500');
    expect(annBox.getByText('Lump sum allowance used').nextSibling!.textContent).toBe(`£50,000 of ${pounds(lsa)} · ${Math.round((50_000 / lsa) * 100)}%`);
    expect(annBox.getByText('Lump sum allowance left').nextSibling!.textContent).toBe(pounds(lsa - 50_000));
    expect(annBox.getByText('Tax-free cash still to come from this pot').nextSibling!.textContent).toBe('£0');
    expect(annBox.getByText('Lump sum and death benefit allowance').nextSibling!.textContent).toBe(`£50,000 of ${pounds(lsdba)} · ${Math.round((50_000 / lsdba) * 100)}%`);

    const card = within(annBox.getByRole('group', { name: 'Ann’s Acme SIPP' }));
    expect(card.getByText('SIPP')).toBeTruthy();
    expect(card.getByText('Acme SIPP · flexible drawdown')).toBeTruthy();
    expect(card.getByText('DC')).toBeTruthy();
    expect(card.getByText('Fully crystallised')).toBeTruthy();
    expect(card.getByText('Tax-free cash taken').nextSibling!.textContent).toBe('£50,000 in 2026/27');
    expect(card.getByText('Income drawn this year').nextSibling!.textContent).toBe('£20,000');
    expect(card.getByText('Paid in this year').nextSibling!.textContent).toBe('£0');
    expect(card.getByText('Growth this year').nextSibling!.textContent).toBe('+£6,500');
    expect(card.getByText('Minimum pension age').nextSibling!.textContent).toBe('55, reached in 2021');
    expect(card.getByText('If Ann died this year').nextSibling!.textContent).toBe('Under 75: tax-free to whoever inherits');

    const sp = within(annBox.getByRole('group', { name: 'State Pension' }));
    expect(sp.getByText('Qualifying years').nextSibling!.textContent).toBe('30 of 35');
    expect(sp.getByText(/a year in today’s money$/)).toBeTruthy();
    expect(sp.getByText('From 2033/34, at 67')).toBeTruthy();

    // drawdown income triggered the MPAA
    const aa = within(annBox.getByRole('group', { name: 'Annual allowance' }));
    expect(aa.getByText('MPAA used').nextSibling!.textContent).toBe(`£0 of ${pounds(Number(settings['pensions.moneyPurchaseAnnualAllowance']))}`);
    expect(aa.getByText('The money purchase annual allowance has applied since the first drawdown income from Acme SIPP in 2026/27. No carry forward.')).toBeTruthy();

    const bobBox = within(panel.getByRole('group', { name: 'Bob’s pensions' }));
    expect(bobBox.getByText('No State Pension recorded: add it on Pensions.')).toBeTruthy();
    expect(bobBox.getByText('Annual allowance')).toBeTruthy();
  });

  it('shows no examples for the types they don’t have, and the closing note', async () => {
    const panel = await open();
    expect(panel.queryByText(/Example/)).toBeNull();
    expect(panel.queryByText('Defined benefit pension')).toBeNull();
    expect(panel.getByText(/^There’s no lifetime allowance to show/).textContent).toBe(
      `There’s no lifetime allowance to show: it was abolished on 6 April 2024. Its replacements are tracked instead. The lump sum allowance (${pounds(lsa)}) caps tax-free cash, and the lump sum and death benefit allowance (${pounds(lsdba)}) caps tax-free lump sums in life and on death. Anyone with a protection certificate gets a higher figure, set on the person’s record. Both are under 75, so if either died this year whoever inherits draws the pension free of income tax.`,
    );
  });

  it('shows their own DB pension, annuity and protected tax-free cash', async () => {
    const db = makeDbPension(model, bob.id, { schemeName: 'Railway pension', annualPension: 9_000, inPayment: true, increaseType: 'cpi', increaseCap: 0.05, survivorRate: 0.5 });
    const annuity = makeAnnuity(model, bob.id, { provider: 'Acme Life', annualAmount: 6_000, increaseType: 'rpi', jointLifePersonId: ann.id, jointLifeRate: 0.5, guaranteeYears: 10 });
    const old = makeDcPension(model, bob.id, { provider: 'Old plan', fundValue: 50_000, tfcRate: 0.32, hasGuaranteedAnnuityRate: true });
    const panel = await open({ dbPensions: [db], annuities: [annuity], dcPensions: [pot, old] });
    const dbBox = within(panel.getByRole('group', { name: 'Railway pension, defined benefit' }));
    expect(dbBox.getByText('Bob · DB')).toBeTruthy();
    expect(dbBox.getByText('In payment')).toBeTruthy();
    expect(dbBox.getByText('CPI, capped at 5%')).toBeTruthy();
    expect(dbBox.getByText('50%')).toBeTruthy();
    const anBox = within(panel.getByRole('group', { name: 'Acme Life annuity' }));
    expect(anBox.getByText('RPI')).toBeTruthy();
    expect(anBox.getByText('Joint life 50% · 10-year guarantee')).toBeTruthy();
    const tfcBox = within(panel.getByRole('group', { name: 'Old plan, protected tax-free cash' }));
    expect(tfcBox.getByText('32% tax-free')).toBeTruthy();
    expect(tfcBox.getByText('Yes: lost on a transfer')).toBeTruthy();
    // Bob's uncrystallised pot: 32% of it still to come
    const bobBox = within(panel.getByRole('group', { name: 'Bob’s pensions' }));
    // £50,000 grown 5% to £52,500 at the end of the year; 32% of it
    expect(bobBox.getByText('The tax-free share of the uncrystallised £52,500')).toBeTruthy();
    expect(bobBox.getByText('Tax-free cash still to come from this pot').nextSibling!.textContent).toBe('£16,800');
  });
});

describe('the other sections', () => {
  const bond = makeBond(model, ann.id, { name: 'Joint investment bond', premiums: [{ date: '2020-07-01', amount: 100_000, segments: 20 }], owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
  const isa = makeInvestment(model, ann.id, { name: 'Ann’s stocks and shares ISA', wrapper: 'isa', value: 30_000, riskLevel: 5, baseCost: null });
  const gia = makeInvestment(model, bob.id, { name: 'Bob’s general account', value: 40_000, baseCost: 30_000 });
  const vct = makeInvestment(model, bob.id, { name: 'Bob’s VCT', wrapper: 'vct', value: 20_000, baseCost: 20_000, riskLevel: 7 });
  const lot = makeSubscriptionLot(model, { assetId: vct.id, subscriptionDate: '2023-05-01', amount: 20_000 });
  const joint = makeCashAccount(model, ann.id, { name: 'Joint savings', balance: 30_000, interestRate: 0.02, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
  const bonds = makeCashAccount(model, ann.id, { name: 'Premium Bonds', balance: 0, isPremiumBonds: true });
  const cashIsa = makeCashAccount(model, ann.id, { name: 'Cash ISA', balance: 15_000, isCashIsa: true, interestRate: 0.032 });
  const home = makeProperty(model, ann.id, { name: 'Family home', propertyUse: 'main_residence', value: 500_000, growthRate: 0.03, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
  const flat = makeProperty(model, bob.id, { name: 'Flat in Leeds', value: 200_000, growthRate: 0.02, purchasePrice: 150_000, purchaseCosts: 5_000 });
  const business = makeOtherAsset(model, bob.id, { kind: 'business', name: 'Smith Ltd shares', value: 100_000, projectValue: true, growthRate: 0.03, businessRelief: true });
  const car = makeOtherAsset(model, bob.id, { kind: 'car', name: 'Classic car', value: 18_000 });
  const mortgage = makeLiability(model, ann.id, { category: 'mortgage', name: 'Mortgage', balance: 100_000, interestRate: 0.04, repaymentType: 'repayment', termEnd: '2036-06-01', fixedUntil: '2028-06-01', monthlyPayment: null, securedOnAssetId: home.id });
  const card = makeLiability(model, ann.id, { category: 'credit_card', name: 'Credit card', balance: 0, clearedMonthly: true, monthlyPayment: null });
  const loan = makeStudentLoan(model, { personId: ann.id, plan: 'plan_2', balance: 30_000 });
  const everything = {
    bonds: [bond], investments: [isa, gia, vct], subscriptionLots: [lot], cashAccounts: [joint, bonds, cashIsa], properties: [home, flat],
    otherAssets: [business, car], liabilities: [mortgage, card], studentLoans: [loan],
  };
  const tab = async (over: Partial<FakeData> = {}) => {
    renderCashFlow(`${at}/years/2026`, data(over));
    fireEvent.click(await screen.findByRole('tab', { name: /Assets & liabilities/ }));
    return within(await screen.findByRole('tabpanel', { name: 'Assets & liabilities' }));
  };

  it('show only the types they have, with no examples', async () => {
    const t = await tab();
    for (const name of ['Investment bonds and the 5% allowance', 'ISAs and Lifetime ISAs', 'General accounts and tax-advantaged shares', 'Property', 'Other assets', 'Liabilities']) {
      expect(t.queryByRole('region', { name })).toBeNull();
    }
    expect(t.getByRole('region', { name: 'Cash and savings' })).toBeTruthy();
    expect(t.queryByText(/Example/)).toBeNull();
  });

  it('show each holding as the board’s panels', async () => {
    const t = await tab(everything);
    expect(t.queryByText(/Example/)).toBeNull();
    // the panel's row (the working folded under it may have one of the same name)
    const line = (g: ReturnType<typeof within>, k: string) => g.getAllByText(k)[0].nextSibling!.textContent;
    // the bond: joint, its segments and the 5% allowance
    const b = within(t.getByRole('group', { name: 'Joint investment bond' }));
    expect(b.getByText('A+B')).toBeTruthy();
    expect(b.getByText('Joint, half each · taken out July 2020 · 20 segments')).toBeTruthy();
    expect(b.getByText('Onshore')).toBeTruthy();
    expect(b.getByText('Top-slicing relief applies')).toBeTruthy();
    expect(b.getByText('Segments left').nextSibling!.textContent).toBe('20 of 20');
    expect(b.getByText('Value of a segment').nextSibling!.textContent).toBe('£5,250');
    expect(b.getByText('Gain per segment if cashed in').nextSibling!.textContent).toBe('£250');
    expect(b.getByText('£0 used of £30,000 built up · 0%')).toBeTruthy();
    expect(b.getByText('Next 5% added: July 2026')).toBeTruthy();
    expect(b.getByText('Nothing taken this year.')).toBeTruthy();
    expect(b.getByRole('img', { name: '20 segments: Still invested 20' })).toBeTruthy();
    expect(b.getByText('Show the working')).toBeTruthy();
    // the ISA, and each client's allowance
    const i = within(t.getByRole('group', { name: 'Ann’s stocks and shares ISA' }));
    expect(i.getByText('Risk 5 · tax-free growth and withdrawals')).toBeTruthy();
    expect(line(i, 'Growth')).toBe('+£1,800');
    const allowance = within(t.getByRole('group', { name: 'ISA allowance this year' }));
    expect(allowance.getAllByText('£0 of £20,000').length).toBe(2);
    // the general account and the VCT lot's holding period
    const g = within(t.getByRole('group', { name: 'Bob’s general account' }));
    expect(g.getByText('Risk 4 · dividends and gains taxed')).toBeTruthy();
    expect(line(g, 'Base cost')).toBe('£30,000');
    const v = within(t.getByRole('group', { name: 'VCT, EIS, SEIS and business relief shares' }));
    expect(v.getByText('1 lot')).toBeTruthy();
    expect(v.getByText('VCT, 2023 · £20,000').nextSibling!.textContent).toBe('3 of 5 years');
    // cash: the joint account, the cash ISA
    const c = within(t.getByRole('group', { name: 'Joint savings' }));
    expect(c.getByText('Joint, half each · easy access')).toBeTruthy();
    expect(line(c, 'Interest')).toBe('£600 at 2%, kept in the account: £300 each');
    const ci = within(t.getByRole('group', { name: 'Cash ISA' }));
    expect(ci.getByText('£15,480 · 3.2% tax-free')).toBeTruthy();
    // property: the home with its mortgage, the let flat's gain if sold now
    const h = within(t.getByRole('group', { name: 'Family home' }));
    expect(h.getByText('Family home, joint')).toBeTruthy();
    expect(h.getByText('Equity 82%')).toBeTruthy();
    expect(line(h, 'Main residence')).toBe('Yes: no CGT on a sale');
    const f = within(t.getByRole('group', { name: 'Flat in Leeds' }));
    expect(f.getByText('Flat in Leeds · £204,000')).toBeTruthy();
    const higher = Number(settings['cgt.higherRate']);
    expect(line(f, 'Gain if sold now')).toBe(`£49,000 · CGT about ${pounds(49_000 * higher)}`);
    // other assets
    const biz = within(t.getByRole('group', { name: 'Smith Ltd shares' }));
    expect(line(biz, 'Business relief')).toBe(`100% to ${pounds(Number(settings['iht.aprBprAllowance']))}, then ${Math.round(Number(settings['iht.aprBprReliefAboveAllowance']) * 100)}%`);
    expect(line(biz, 'Drawn in a shortfall')).toBe('No: only a planned sale');
    expect(within(t.getByRole('group', { name: 'Classic car' })).getByText('Bob’s. Held at £18,000; no CGT on a car.')).toBeTruthy();
    // debts: the mortgage's fix and end, the card cleared monthly, the student loan
    const m = within(t.getByRole('group', { name: 'Mortgage' }));
    expect(m.getByText('fix ends 2028')).toBeTruthy();
    expect(m.getByText('8% of £100,000 repaid · ends 2036')).toBeTruthy();
    expect(within(t.getByRole('group', { name: 'Credit card' })).getByText('Not projected as a debt: spending covers it.')).toBeTruthy();
    const sl = within(t.getByRole('group', { name: 'Ann’s student loan' }));
    expect(sl.getByText('Plan 2')).toBeTruthy();
    expect(line(sl, 'Threshold and rate')).toBe(`${pounds(Number(settings['studentLoans.plan2Threshold']))} · ${Math.round(Number(settings['studentLoans.repaymentRate']) * 100)}%`);
  });
});
