import { describe, expect, it } from 'vitest';
import {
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
