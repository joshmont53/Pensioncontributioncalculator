import { describe, expect, it } from 'vitest';
import { copyChanges, groupCopies } from '../src/app/cashflow/subscriptionCopies';
import { makeCase, makeClient, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-187: a VCT, EIS or SEIS subscription saved in several scenarios is one copy in each; the list shows matching copies once.

const household = makeClient({ name: 'Smith household' });
const model = makeCase(household.id, { name: 'Model 2026', startTaxYear: 2026 });
const base = makeScenario(model.id, { name: 'Base' });
const early = makeScenario(model.id, { name: 'Retire early', isBase: false, sortOrder: 1 });
const late = makeScenario(model.id, { name: 'Retire late', isBase: false, sortOrder: 2 });
const scenarios = [base, early, late];
const PARAMS = { amount: 10_000, endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false };
const sub = (s: typeof base, over: Record<string, unknown> = {}, year = 2027) =>
  makeScenarioEvent(s, { eventType: 'investment_subscription', investmentId: 'vct-1', triggerKind: 'tax_year', triggerValue: year, params: { ...PARAMS, ...over } });
const values = (over: Record<string, unknown> = {}) => ({
  caseId: model.id, personId: null, eventType: 'investment_subscription', investmentId: 'vct-1', triggerKind: 'tax_year', triggerValue: 2027, params: { ...PARAMS, ...over },
}) as never;

describe('groupCopies', () => {
  it('puts identical copies in different scenarios together, in scenario order', () => {
    const a = sub(late);
    const b = sub(base);
    const groups = groupCopies([a, b], scenarios);
    expect(groups).toHaveLength(1);
    expect(groups[0].scenarioIds).toEqual([base.id, late.id]);
    expect(groups[0].events.map((e) => e.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('splits copies whose amount, years or holding differ', () => {
    expect(groupCopies([sub(base), sub(early, { amount: 5_000 })], scenarios)).toHaveLength(2);
    expect(groupCopies([sub(base), sub(early, {}, 2028)], scenarios)).toHaveLength(2);
    expect(groupCopies([sub(base), { ...sub(early), investmentId: 'vct-2' }], scenarios)).toHaveLength(2);
  });

  it('keeps two identical copies in one scenario apart', () => {
    expect(groupCopies([sub(base), sub(base)], scenarios)).toHaveLength(2);
  });

  it('leaves out events that aren’t subscriptions', () => {
    expect(groupCopies([makeScenarioEvent(base, { eventType: 'defer_state_pension', params: { deferralYears: 1 } })], scenarios)).toEqual([]);
  });
});

describe('copyChanges', () => {
  it('adds one copy for each scenario ticked', () => {
    const r = copyChanges(null, [base.id, early.id], values(), []);
    expect(r).toEqual({ ok: true, save: [[null, { ...values(), scenarioId: base.id }], [null, { ...values(), scenarioId: early.id }]], remove: [] });
  });

  it('updates the copies still ticked and deletes the unticked one', () => {
    const a = sub(base);
    const b = sub(early);
    const [group] = groupCopies([a, b], scenarios);
    const r = copyChanges(group, [early.id], values({ amount: 12_000 }), [a, b]);
    expect(r).toEqual({ ok: true, save: [[b.id, { ...values({ amount: 12_000 }), scenarioId: early.id }]], remove: [a.id] });
  });

  it('never adds a second copy to a scenario that already has an identical one', () => {
    const there = sub(early);
    const r = copyChanges(null, [base.id, early.id], values(), [there]);
    expect(r).toEqual({ ok: true, save: [[null, { ...values(), scenarioId: base.id }]], remove: [] });
  });

  it('refuses no ticks, deleting nothing', () => {
    const a = sub(base);
    expect(copyChanges(groupCopies([a], scenarios)[0], [], values(), [a])).toEqual({ ok: false, error: 'Tick at least one scenario' });
  });
});
