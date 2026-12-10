import { describe, expect, it } from 'vitest';
import {
  newSubscriptionLots, rebaseLotsOnDeath, reliefForYear, sellFromLots, ventureSettings, type InvestmentSubscriptionFacts, type RateLookup, type VentureLot,
  InvestmentSaveSchema, InvestmentSubscriptionParamsSchema, isOneOwnerWrapper, isTaxFreeWrapper, isVentureWrapper, resolveYearConfig, ScenarioEventSaveSchema,
  settingNumber, SubscriptionLotSaveSchema,
} from '@calc/core/cashflow';

// FAT-98: VCT, EIS and SEIS. Holdings are investments (wrapper vct, eis or seis) with one owner; their existing
// subscriptions are lots, each with its own holding clock; new subscriptions are a scenario choice. Design:
// docs/superpowers/specs/2026-12-10-venture-capital-design.md.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const CLIENT = '00000000-0000-4000-8000-0000000000c2';
const SCENARIO = '00000000-0000-4000-8000-0000000000c3';
const P1 = '00000000-0000-4000-8000-000000000001';
const P2 = '00000000-0000-4000-8000-000000000002';
const HOLDING = '00000000-0000-4000-8000-0000000000a1';

describe('VCT, EIS and SEIS data', () => {
  it('a holding has one owner and no base cost; it isn’t tax-free as an ISA is', () => {
    const holding = (owners: { personId: string; share: number }[]) => InvestmentSaveSchema.safeParse({
      caseId: CASE, clientId: CLIENT, name: 'Octopus VCT', wrapper: 'vct', value: 48_000, valueAsAt: '2026-06-01', owners,
    });
    const ok = holding([{ personId: P1, share: 1 }]);
    expect(ok.success && ok.data.baseCost).toBe(0);
    const joint = holding([{ personId: P1, share: 0.5 }, { personId: P2, share: 0.5 }]);
    expect(joint.error?.issues.map((i) => i.message)).toContain('This account has one owner');
    expect(['vct', 'eis', 'seis'].every((w) => isVentureWrapper(w as never) && isOneOwnerWrapper(w as never) && !isTaxFreeWrapper(w as never))).toBe(true);
    expect(isVentureWrapper('gia')).toBe(false);
  });

  it('a lot: a rate needs a claim year, and the relief given can’t be more than rate × amount', () => {
    const lot = (over: Record<string, unknown>) => SubscriptionLotSaveSchema.safeParse({
      caseId: CASE, assetId: HOLDING, subscriptionDate: '2025-01-10', amount: 10_000, reliefRate: 0.3, reliefAmount: null, claimTaxYear: 2024, ...over,
    });
    const messages = (r: ReturnType<typeof lot>) => r.error?.issues.map((i) => i.message) ?? [];
    expect(lot({}).success).toBe(true);
    expect(lot({ reliefRate: null, claimTaxYear: null }).success).toBe(true);
    expect(messages(lot({ claimTaxYear: null }))).toContain('Choose the tax year the relief was claimed in');
    expect(messages(lot({ reliefAmount: 3_001 }))).toContain('The relief given can’t be more than the rate × the amount');
    expect(messages(lot({ reliefRate: null, reliefAmount: 100 }))).toContain('The relief given needs a rate');
  });

  it('a new subscription: carry-back off unless chosen', () => {
    const p = InvestmentSubscriptionParamsSchema.parse({ amount: 20_000, endTaxYear: 2030, increase: 'none', increaseRate: null });
    expect(p.carryBack).toBe(false);
    const save = ScenarioEventSaveSchema.safeParse({
      caseId: CASE, scenarioId: SCENARIO, eventType: 'investment_subscription', investmentId: HOLDING, triggerValue: 2028,
      params: { amount: 10_000, endTaxYear: 2027, increase: 'none', increaseRate: null, carryBack: true },
    });
    expect(save.error?.issues.map((i) => i.message)).toContain('The last year can’t be before the first');
  });

  it('the holding periods are settings', () => {
    const y = resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: null });
    expect(settingNumber(y, 'ventureCapital.vctHoldingYears')).toBe(5);
    expect(settingNumber(y, 'ventureCapital.eisHoldingYears')).toBe(3);
    expect(settingNumber(y, 'ventureCapital.seisHoldingYears')).toBe(3);
  });
});

describe('venture capital relief, matching and clawback', () => {
  const S = ventureSettings(resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: null }));
  const noRates: RateLookup = () => 0;
  const lot = (id: string, scheme: VentureLot['scheme'], date: string, cost: number, over: Partial<VentureLot> = {}): VentureLot => ({
    id, assetId: HOLDING, personId: P1, scheme, date, cost, held: 1, rate: S.rate[scheme], claimYear: Number(date.slice(0, 4)), reliefDue: S.rate[scheme] * cost,
    reliefGiven: null, newInProjection: true, ...over,
  });

  it('reads its settings', () => {
    expect(S).toEqual({
      rate: { vct: 0.2, eis: 0.3, seis: 0.5 }, limit: { vct: 200_000, eis: 1_000_000, seis: 200_000 }, holdingYears: { vct: 5, eis: 3, seis: 3 },
    });
  });

  it('relief at each rate', () => {
    const r = reliefForYear([lot('v', 'vct', '2026-04-06', 10_000), lot('e', 'eis', '2026-04-06', 10_000), lot('s', 'seis', '2026-04-06', 10_000)], 100_000, S);
    expect(r.reduction).toBeCloseTo(10_000, 9);
    expect(r.byScheme).toEqual({ vct: { due: 2_000, given: 2_000 }, eis: { due: 3_000, given: 3_000 }, seis: { due: 5_000, given: 5_000 } });
  });

  it('capped at the tax due, and the rest lost', () => {
    const r = reliefForYear([lot('v', 'vct', '2026-04-06', 50_000)], 6_000, S);
    expect(r.reduction).toBe(6_000);
    expect(r.byLot).toEqual([{ lotId: 'v', due: 10_000, given: 6_000, overLimit: 0 }]);
  });

  it('caps across schemes in order: VCT, then EIS, then SEIS', () => {
    const r = reliefForYear([lot('s', 'seis', '2026-04-06', 10_000), lot('v', 'vct', '2026-04-06', 10_000)], 4_000, S);
    expect(r.byScheme.vct).toEqual({ due: 2_000, given: 2_000 });
    expect(r.byScheme.seis).toEqual({ due: 5_000, given: 2_000 });
    expect(r.byLot.reduce((t, x) => t + x.given, 0)).toBe(r.reduction);
  });

  it('the yearly limit, across holdings, oldest first', () => {
    const r = reliefForYear([lot('b', 'vct', '2026-05-01', 150_000, { assetId: 'other' }), lot('a', 'vct', '2026-04-06', 150_000)], 1_000_000, S);
    expect(r.byScheme.vct.due).toBeCloseTo(40_000, 9);
    expect(r.byLot.find((x) => x.lotId === 'b')).toMatchObject({ overLimit: 100_000, due: 10_000 });
    expect(r.warnings.join(' ')).toMatch(/£100,000(\.00)? of VCT.*over the £200,000(\.00)? a year/);
  });

  it('an existing lot claimed in a projected year keeps its own relief, outside the limit check', () => {
    const r = reliefForYear([lot('x', 'eis', '2026-05-01', 10_000, { newInProjection: false, reliefDue: 2_500 })], 100_000, S);
    expect(r.byLot).toEqual([{ lotId: 'x', due: 2_500, given: 2_500, overLimit: 0 }]);
  });

  describe('new subscriptions', () => {
    const sub = (firstYear: number, params: Partial<InvestmentSubscriptionFacts['params']> = {}): InvestmentSubscriptionFacts => ({
      id: 'sub', investmentId: HOLDING, firstYear, sortOrder: 0,
      params: { amount: 10_000, endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false, ...params },
    });
    const make = (s: InvestmentSubscriptionFacts, scheme: VentureLot['scheme']) => newSubscriptionLots(s, scheme, P1, 2026, noRates, () => S);

    it('one lot a year, dated 6 April, at that year’s rate', () => {
      const r = make(sub(2026, { endTaxYear: 2028, increase: 'fixed', increaseRate: 0.1 }), 'vct');
      expect(r.lots.map((l) => [l.date, l.cost, l.claimYear, l.rate])).toEqual([
        ['2026-04-06', 10_000, 2026, 0.2], ['2027-04-06', 11_000, 2027, 0.2], ['2028-04-06', 12_100.000000000002, 2028, 0.2],
      ].map(([d, c, y, r]) => [d, expect.closeTo(c as number, 6), y, r]) as never);
      expect(r.lots[0]).toMatchObject({ id: 'sub:2026', assetId: HOLDING, personId: P1, scheme: 'vct', held: 1, reliefGiven: null, newInProjection: true, reliefDue: 2_000 });
      expect(r.warnings).toEqual([]);
    });

    it('carry-back: the year before when it’s projected; otherwise the same year, with a warning; never for a VCT', () => {
      expect(make(sub(2028, { carryBack: true }), 'eis').lots[0].claimYear).toBe(2027);
      const first = make(sub(2026, { carryBack: true }), 'seis');
      expect(first.lots[0].claimYear).toBe(2026);
      expect(first.warnings.join(' ')).toMatch(/can’t be carried back to 2025\/26/);
      expect(make(sub(2028, { carryBack: true }), 'vct').lots[0].claimYear).toBe(2028);
    });
  });

  describe('sales', () => {
    const eis = (over: Partial<VentureLot> = {}) => lot('e', 'eis', '2024-04-06', 10_000, { reliefGiven: 3_000, reliefDue: 3_000, newInProjection: false, ...over });

    it('takes the oldest lot first', () => {
      const r = sellFromLots([lot('new', 'vct', '2024-04-06', 10_000, { reliefGiven: 2_000 }), lot('old', 'vct', '2020-04-06', 10_000, { reliefGiven: 3_000 })], 30_000, 20_000, '2027-04-06', S);
      expect(r.parts.map((p) => [p.lotId, p.proceeds])).toEqual([['old', 15_000], ['new', 5_000]]);
      expect(r.lots.find((l) => l.id === 'old')!.held).toBe(0);
      expect(r.lots.find((l) => l.id === 'new')!.held).toBeCloseTo(2 / 3, 9);
    });

    it('claws back relief inside the period, capped at the rate × the proceeds and at the lot’s relief', () => {
      const r = sellFromLots([eis()], 6_000, 6_000, '2026-04-06', S);
      expect(r.parts[0]).toMatchObject({ lotId: 'e', proceeds: 6_000, cost: 10_000, gain: -4_000, inPeriod: true, withdrawn: 1_800, chargeable: true });
      // the loss is on the cost less the relief kept (3,000 − 1,800)
      expect(r.parts[0].allowableLoss).toBeCloseTo(-2_800, 9);
      expect(sellFromLots([eis()], 20_000, 20_000, '2026-04-06', S).parts[0].withdrawn).toBe(3_000);
    });

    it('after the period: no clawback, and the gain is exempt', () => {
      const r = sellFromLots([eis()], 12_000, 12_000, '2027-04-06', S);
      expect(r.parts[0]).toMatchObject({ inPeriod: false, withdrawn: 0, gain: 2_000, chargeable: false, allowableLoss: 0 });
    });

    it('an EIS gain inside the period is chargeable', () => {
      const r = sellFromLots([eis()], 12_000, 12_000, '2025-04-06', S);
      expect(r.parts[0]).toMatchObject({ inPeriod: true, withdrawn: 3_000, gain: 2_000, chargeable: true });
    });

    it('a VCT gain or loss is never chargeable', () => {
      const v = lot('v', 'vct', '2024-04-06', 10_000, { reliefGiven: 2_000 });
      expect(sellFromLots([v], 15_000, 15_000, '2025-04-06', S).parts[0]).toMatchObject({ gain: 5_000, chargeable: false, allowableLoss: 0, withdrawn: 2_000 });
      expect(sellFromLots([v], 5_000, 5_000, '2025-04-06', S).parts[0]).toMatchObject({ gain: -5_000, chargeable: false, allowableLoss: 0 });
    });

    it('sells everything across lots', () => {
      const r = sellFromLots([eis(), lot('f', 'eis', '2025-04-06', 5_000, { reliefGiven: 1_500 })], 18_000, 18_000, '2030-04-06', S);
      expect(r.parts.reduce((t, p) => t + p.proceeds, 0)).toBeCloseTo(18_000, 9);
      expect(r.parts.reduce((t, p) => t + p.cost, 0)).toBeCloseTo(15_000, 9);
      expect(r.lots.every((l) => l.held === 0)).toBe(true);
    });

    it('no relief given: no clawback, no exemption, a loss on the full cost', () => {
      const r = sellFromLots([eis({ reliefGiven: 0, rate: null, reliefDue: 0 })], 8_000, 8_000, '2030-04-06', S);
      expect(r.parts[0]).toMatchObject({ withdrawn: 0, gain: -2_000, chargeable: true, allowableLoss: -2_000 });
    });
  });

  it('rebases on death: cost the value then, no relief and no clock', () => {
    const r = rebaseLotsOnDeath([lot('a', 'eis', '2024-04-06', 10_000, { reliefGiven: 3_000 }), lot('b', 'eis', '2025-04-06', 30_000, { reliefGiven: 9_000, held: 0.5 })], 50_000);
    expect(r.map((l) => [l.id, l.cost, l.held, l.reliefGiven, l.rate])).toEqual([['a', 20_000, 1, 0, null], ['b', 30_000, 1, 0, null]]);
  });
});
