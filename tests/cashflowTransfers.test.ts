import { describe, expect, it } from 'vitest';
import { DcPensionSaveSchema, eventParams, ScenarioEventSaveSchema } from '@calc/core/cashflow';
import { fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-173: a scenario can transfer a DC pension, all of it or an amount, into another of the same person's pensions
// (an existing plan or one the scenario creates). Design: docs/superpowers/specs/2026-12-10-transfers-design.md, section 2.

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';

describe('the transfer event', () => {
  it('reads a full transfer with the defaults', () => {
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all' } })).toEqual({
      ok: true, eventType: 'transfer',
      params: { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false },
    });
  });

  it('reads an amount with charges, a fee from cash and months out of the market', () => {
    const r = eventParams({ eventType: 'transfer', params: { amount: 20_000, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1_500 }, feeFrom: 'cash', monthsOutOfMarket: 3 } });
    expect(r.ok && r.params).toMatchObject({ amount: 20_000, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1_500 }, feeFrom: 'cash', monthsOutOfMarket: 3 });
  });

  it('refuses a block transfer of an amount, 13 months out, a negative fee and a plan into itself', () => {
    expect(eventParams({ eventType: 'transfer', params: { amount: 10_000, blockTransfer: true } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all', monthsOutOfMarket: 13 } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all', adviserFee: { basis: 'amount', value: -1 } } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 0 } }).ok).toBe(false);
    const save = { caseId: A, scenarioId: A, eventType: 'transfer', triggerValue: 2027, params: { amount: 'all' } } as const;
    expect(ScenarioEventSaveSchema.safeParse({ ...save, assetId: A, targetAssetId: B }).success).toBe(true);
    const self = ScenarioEventSaveSchema.safeParse({ ...save, assetId: A, targetAssetId: A });
    expect(self.success ? [] : self.error.issues.map((i) => i.message)).toContain('A plan can’t be transferred into itself');
  });

  it('saves a DC pension’s guaranteed annuity rate, false by default', () => {
    const pot = { caseId: A, clientId: A, personId: B, provider: 'Old plan', fundValue: 50_000, valueAsAt: '2026-06-01' };
    expect(DcPensionSaveSchema.parse(pot).hasGuaranteedAnnuityRate).toBe(false);
    expect(DcPensionSaveSchema.parse({ ...pot, hasGuaranteedAnnuityRate: true }).hasGuaranteedAnnuityRate).toBe(true);
  });
});

describe('transfers in the fake repository', () => {
  const household = makeClient();
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true });
  const model = makeCase(household.id);
  const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false });
  const old = makeDcPension(model, ann.id, { provider: 'Old plan' });
  const sipp = makeDcPension(model, ann.id, { provider: 'New SIPP', fundValue: 0, scenarioId: consolidate.id });
  const move = makeScenarioEvent(consolidate, { eventType: 'transfer', assetId: old.id, targetAssetId: sipp.id, triggerKind: 'tax_year', triggerValue: 2027, params: { amount: 'all' } });
  const fake = () => fakeRepository({ clients: [household], people: [ann], cases: [model], scenarios: [consolidate], dcPensions: [old, sipp], scenarioEvents: [move] });

  it('a duplicated scenario’s transfer points at its copied plan', async () => {
    const f = fake();
    const copy = await f.repo.scenarios.duplicate(consolidate.id, { name: 'Consolidate 2' });
    const copied = (await f.repo.dcPensions.listByCase(model.id)).find((d) => d.scenarioId === copy.id)!;
    const events = (await f.repo.scenarioEvents.listByCase(model.id)).filter((e) => e.scenarioId === copy.id && e.eventType === 'transfer');
    expect(events.map((e) => [e.assetId, e.targetAssetId])).toEqual([[old.id, copied.id]]);
  });

  it('deleting the receiving plan deletes the transfers into it', async () => {
    const f = fake();
    await f.repo.dcPensions.delete(sipp.id);
    expect(await f.repo.scenarioEvents.listByCase(model.id)).toEqual([]);
  });
});
