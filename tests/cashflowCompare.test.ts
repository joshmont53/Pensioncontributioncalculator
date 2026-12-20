import { describe, expect, it } from 'vitest';
import { taxYearLabel } from '@calc/core/cashflow';
import {
  COMPARE_DEFAULT_AGES, compareSearch, differences, keyRows, moveColumn, readCompare, scenarioFigures, type CompareRecords, type ScenarioFigures,
} from '../src/app/cashflow/compare';
import { chartRows, scenarioProjection } from '../src/app/cashflow/projection';
import {
  makeCase, makeClient, makeDcPension, makeOutgoing, makePerson, makeProfile, makeScenario, makeScenarioEvent,
} from './cashflow/fakeRepository';

// FAT-121: Compare scenarios, as the CompareP7 board.

const q = (s: string) => new URLSearchParams(s);
const ids = ['a', 'b', 'c', 'd', 'e'];

describe('the page address', () => {
  it('starts with the open scenario and the next two, at 65, 75 and 85, on net assets', () => {
    expect(readCompare(q(''), ids, 'c')).toEqual({ ids: ['c', 'a', 'b'], ages: COMPARE_DEFAULT_AGES, chart: 'assets' });
    expect(readCompare(q(''), ['a', 'b'], 'b').ids).toEqual(['b', 'a']);
  });

  it('keeps the choice, in its order, to scenarios that exist and at most four', () => {
    expect(readCompare(q('s=d,a'), ids, 'a').ids).toEqual(['d', 'a']);
    expect(readCompare(q('s=e,d,c,b,a'), ids, 'a').ids).toEqual(['e', 'd', 'c', 'b']);
    // one gone: topped up from the open scenario
    expect(readCompare(q('s=d,gone'), ids, 'a').ids).toEqual(['d', 'a', 'b']);
  });

  it('reads the ages and the chart, and writes back only what differs', () => {
    const s = readCompare(q('s=a,b&ages=80,60,61&chart=cashflow'), ids, 'a');
    expect(s).toEqual({ ids: ['a', 'b'], ages: [60, 80], chart: 'cashflow' });
    expect(compareSearch(s)).toBe('?s=a,b&ages=60,80&chart=cashflow');
    expect(compareSearch({ ids: ['a', 'b'], ages: COMPARE_DEFAULT_AGES, chart: 'assets' })).toBe('?s=a,b');
    expect(readCompare(q('ages='), ids, 'a').ages).toEqual([]);
  });

  it('moves a column', () => {
    expect(moveColumn(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveColumn(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moveColumn(['a', 'b'], 1, 5)).toEqual(['a', 'b']);
  });
});

const household = makeClient();
// 60 on 6 April 2026, the projection's first day
const ann = makePerson(household.id, { firstName: 'Ann', lastName: 'Smith', isClient: true, dateOfBirth: '1966-04-06', sex: 'female' });
const model = makeCase(household.id, { startTaxYear: 2026, valuationDate: '2026-06-01' });
const base = makeScenario(model.id);
const lean = makeScenario(model.id, { name: 'Spend less', isBase: false, sortOrder: 1 });
const pot = makeDcPension(model, ann.id, { provider: 'Acme SIPP', fundValue: 200_000 });
const bills = makeOutgoing(model, { description: 'Household bills', amount: 30_000 });
const leaveOut = makeScenarioEvent(lean, { eventType: 'spending_change', outgoingId: bills.id, params: { change: 'left_out', amount: null } });
const run = (scenario: typeof base) => scenarioProjection({
  caseRecord: model, scenario, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 90 })], statePensions: [], dbPensions: [],
  incomes: [], dcPensions: [pot], contributions: [], outgoings: [bills], events: [leaveOut], overrides: [],
});

describe('each scenario’s figures', () => {
  const p = run(base);
  const f = scenarioFigures(p, [ann], [65, 75, 120]);
  const rows = chartRows(p, [ann], 'real');

  it('come from its own projection, in today’s money', () => {
    expect(f.series).toEqual(rows.map((r) => ({ year: r.year, net: r.netWorth, cashflow: r.net - r.outgoings })));
    expect(f.end).toBe(rows[rows.length - 1].netWorth);
    expect(f.tax).toBeCloseTo(rows.reduce((t, r) => t + r.taxWithCgt, 0), 6);
    const at65 = rows.find((r) => r.year === 2031)!;
    expect(f.atAge[65]).toEqual({ net: at65.netWorth, savings: at65.cash + at65.investments + at65.pensions });
    expect(f.atAge[120]).toBeNull();
  });

  it('£30,000 a year from a £200,000 pot runs short: savings last to the age before', () => {
    const short = p.years.find((y) => y.household.unfundedShortfall > 0.5)!;
    expect(f.firstShortfall).toBe(short.year);
    expect(f.savingsLastTo).toBe(60 + (short.year - 1 - 2026));
    expect(scenarioFigures(run(lean), [ann], []).savingsLastTo).toBe('end');
  });
});

describe('key numbers', () => {
  const fig = (over: Partial<ScenarioFigures>): ScenarioFigures => ({
    savingsLastTo: 'end', firstShortfall: null, atAge: { 65: { net: 1_000_000, savings: 400_000 } }, tax: 500_000, end: 2_000_000, endYear: 2060, series: [], ...over,
  });

  it('are the board’s rows, each measured against the first column', () => {
    const rows = keyRows([
      fig({}),
      fig({ savingsLastTo: 84, firstShortfall: 2051, atAge: { 65: { net: 1_200_000, savings: 312_400 } }, tax: 400_000, end: 1_000_000 }),
    ], [65], 'Ann');
    expect(rows.map((r) => r.label)).toEqual(['Savings last to', 'First shortfall', 'Net assets at 65', 'Savings at 65', 'Tax and NI over the plan', 'Left at the end of the plan']);
    expect(rows[0].sub).toBe('Ann’s age, while there’s money to draw');
    expect(rows[5].sub).toBe(`Net assets in ${taxYearLabel(2060)}`);
    const second = rows.map((r) => r.cells[1]);
    expect(second.map((c) => c.text)).toEqual(['Age 84', taxYearLabel(2051), '£1.20m', '£312,000', '£0.40m', '£1.00m']);
    // less tax is better; a shortfall, less left and an earlier end are worse
    expect(second.map((c) => c.better)).toEqual(['worse', 'worse', 'better', 'worse', 'better', 'worse']);
    expect(rows.every((r) => r.cells[0].better === 'same')).toBe(true);
    expect(rows[0].cells[0].text).toBe('The end of the plan');
    expect(rows[1].cells[0].text).toBe('Never');
  });

  it('an age not in the plan is a dash, never better or worse', () => {
    const rows = keyRows([fig({}), fig({ atAge: { 65: null } })], [65], 'Ann');
    expect(rows[2].cells[1]).toEqual({ text: '—', better: 'same' });
  });
});

describe('what’s different', () => {
  const empty: CompareRecords = {
    people: [ann], statePensions: [], dbPensions: [], dcPensions: [pot], investments: [], cashAccounts: [], bonds: [], properties: [], otherAssets: [],
    outgoings: [bills], liabilities: [], protectionPolicies: [], events: [], retirementAges: [],
  };
  const age = (scenarioId: string, retirementAge: number) => ({
    ownerId: ann.ownerId, caseId: model.id, clientId: household.id, scenarioId, personId: ann.id, retirementAge, createdAt: '', updatedAt: '',
  });

  it('lists retirement ages, new plans and the decisions the first doesn’t share', () => {
    const shared = (s: typeof base) => makeScenarioEvent(s, {
      eventType: 'dc_drawdown', personId: ann.id, dcPensionId: pot.id, triggerKind: 'age', triggerValue: 60,
      params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 10_000, endAge: null, increase: 'none', increaseRate: null },
    });
    const sipp = makeDcPension(model, ann.id, { provider: 'New SIPP', fundValue: 0, scenarioId: lean.id });
    const r: CompareRecords = {
      ...empty, dcPensions: [pot, sipp], events: [shared(base), shared(lean), leaveOut], retirementAges: [age(base.id, 60), age(lean.id, 58)],
    };
    expect(differences(lean.id, base.id, base.id, 'Base', r)).toEqual([
      'Ann retires at 58 (Base: 60)',
      'A new plan: New SIPP',
      expect.stringMatching(/^Household bills/),
    ]);
    // the other way round: only the retirement age; the drawdown is shared
    expect(differences(base.id, lean.id, base.id, 'Spend less', r)).toEqual(['Ann retires at 60 (Spend less: 58)']);
  });

  it('a scenario without its own retirement age uses the base’s, so nothing differs', () => {
    expect(differences(lean.id, base.id, base.id, 'Base', { ...empty, retirementAges: [age(base.id, 60)] })).toEqual([]);
  });
});
