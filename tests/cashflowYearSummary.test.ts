import { describe, expect, it } from 'vitest';
import { project, resolveYearConfig, type PersonYear } from '@calc/core/cashflow';
import { allowanceRings, assetGroup, assetGroups, balanceSheet, moneyFlows, ringState, savingsOutsideHome, scenarioHeadlines, yearStatus } from '../src/app/cashflow/yearSummary';
import { formatPounds } from '../src/app/format';
import { makeCase, makeCashAccount, makeClient, makeDcPension, makeIncome, makeInvestment, makePerson, makeProfile, makeScenario } from './cashflow/fakeRepository';

// FAT-190: the drill-down's grouped figures. They only add up and group the engine's own figures.

const household = makeClient({ name: 'Smith household' });
const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, sex: 'female', dateOfBirth: '1960-06-15' });
const bob = makePerson(household.id, { firstName: 'Bob', isClient: true, sex: 'male', dateOfBirth: '1978-01-10' });
const model = makeCase(household.id, { name: 'Model', valuationDate: '2026-06-01', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const profiles = [makeProfile(model, ann.id, { ageAtDeath: 90 }), makeProfile(model, bob.id, { ageAtDeath: 85 })];
const salary = makeIncome(model, ann.id, { description: 'Acme Ltd salary', amount: 60_000 });
const trade = makeIncome(model, bob.id, { incomeType: 'self_employment', description: 'Joinery', amount: 20_000, escalationType: 'earnings', selfEmployment: { usesTradingAllowance: true } });
const pot = makeDcPension(model, ann.id);
const saver = makeCashAccount(model, ann.id, { owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] });
const gia = makeInvestment(model, bob.id);
const isa = makeInvestment(model, ann.id, { name: 'Ann ISA', wrapper: 'isa', baseCost: undefined });
const settings = resolveYearConfig(2026, { overrides: [], caseId: model.id, scenarioId: base.id }).values;

const p = project(
  { caseRecord: model, people: [ann, bob], profiles, incomes: [salary, trade], dcPensions: [pot], cashAccounts: [saver], investments: [gia, isa] },
  { id: base.id, caseId: model.id, isBase: true }, { overrides: [] },
);
const y = p.years[0];
const money = (v: number) => formatPounds(v);
const person = (id: string) => y.people.find((x) => x.personId === id)!;

describe('the year’s figures, grouped (FAT-190)', () => {
  it('puts each asset in the board’s group, and lists the reserves under cash', () => {
    expect(y.assets.map((a) => [a.label ?? a.assetId.split(':')[0], assetGroup(a)])).toEqual(expect.arrayContaining([
      ['Acme SIPP', 'pensions'], ['Easy saver', 'cash'], ['Share portfolio', 'general'], ['Ann ISA', 'isas'], ['cash-reserve', 'cash'],
    ]));
    expect(assetGroups(y).map((g) => g.label)).toEqual(['Pensions', 'ISAs', 'General accounts', 'Cash and savings']);
  });

  it('balances the sheet: the start, what moved it and the end', () => {
    const b = balanceSheet(y);
    expect(b.netStart + b.growth + b.paidIn - b.takenOut + b.other - (b.owedEnd - b.owedStart)).toBeCloseTo(b.netEnd, 6);
    expect(Math.abs(b.other)).toBeLessThan(0.01);
    expect(b.netStart).toBeCloseTo(200_000 + 20_000 + 100_000 + 100_000, 6);
    expect(b.categories.reduce((t, c) => t + c.amount, 0)).toBeCloseTo(b.assetsEnd, 6);
  });

  it('money in matches money out when nothing is left unfunded', () => {
    const f = moneyFlows(y);
    expect(f.in.map((x) => x.key)).toEqual(['income']);
    expect(f.out.map((x) => x.key)).toEqual(['tax', 'saved']);
    expect(f.inTotal).toBeCloseTo(f.outTotal, 2);
    expect(yearStatus(y)).toEqual({ label: 'Surplus, saved', tone: 'good' });
  });

  it('the allowance rings come from each person’s tax working, else the year’s settings', () => {
    const rings = (pp: PersonYear) => allowanceRings(pp, settings, money).map((r) => [r.label, r.used, r.of]);
    const annRings = rings(person(ann.id));
    expect(annRings[0]).toEqual(['Personal allowance', 12_570, 12_570]);
    expect(annRings[1]).toEqual(['Basic-rate band', 37_700, 37_700]);
    expect(annRings[3]).toEqual(['CGT exempt amount', 0, settings['cgt.annualExemptAmount']]);
    expect(annRings[4]).toEqual(['ISA allowance', 0, settings['isa.annualLimit']]);
    // Bob's £19,000 profit less his £12,570 allowance; savings interest from the joint account sets his savings allowance
    const bobRings = allowanceRings(person(bob.id), settings, money);
    expect(bobRings[1].used).toBeCloseTo(6_430 + (person(bob.id).taxDetail?.savingsTax ? person(bob.id).taxDetail!.savingsTax!.savingsIncome - person(bob.id).taxDetail!.savingsTax!.personalAllowanceUsed : 0), 6);
    expect(bobRings[2].of).toBe(person(bob.id).taxDetail?.savingsTax?.personalSavingsAllowance.allowance ?? null);
  });

  it('only a limit ring turns amber or red', () => {
    expect(ringState({ used: 16_000, of: 20_000, limit: true })).toBe('near');
    expect(ringState({ used: 15_999, of: 20_000, limit: true })).toBe('ok');
    expect(ringState({ used: 20_001, of: 20_000, limit: true })).toBe('over');
    expect(ringState({ used: 40_000, of: 37_700, limit: false })).toBe('ok');
  });
});

describe('the cash flow page’s headline figures (FAT-191)', () => {
  it('net worth today is the first year’s opening balance sheet; the peak is the largest year-end savings', () => {
    const h = scenarioHeadlines(p.years, false);
    expect(h.netWorthToday).toBeCloseTo(balanceSheet(p.years[0]).netStart, 6);
    const ends = p.years.map((x) => savingsOutsideHome(x));
    expect(h.peakSavings!.amount).toBeCloseTo(Math.max(...ends), 6);
    expect(p.years.find((x) => x.year === h.peakSavings!.year)).toBeTruthy();
    const real = scenarioHeadlines(p.years, true);
    expect(real.peakSavings!.amount).toBeCloseTo(Math.max(...p.years.map((x) => savingsOutsideHome(x) / x.cpiIndex)), 6);
  });

  it('the shortfall starts in the first year with anything unfunded', () => {
    expect(scenarioHeadlines(p.years, false).shortfallYear).toBeNull();
    const short = p.years.map((x, i) => (i < 5 ? x : { ...x, household: { ...x.household, unfundedShortfall: 1_000 } }));
    expect(scenarioHeadlines(short, false).shortfallYear!.year).toBe(p.years[5].year);
  });

  it('savings outside the home leave out property', () => {
    expect(savingsOutsideHome(y)).toBeCloseTo(y.assets.filter((a) => assetGroup(a) && assetGroup(a) !== 'property').reduce((t, a) => t + a.closing, 0), 6);
  });
});
