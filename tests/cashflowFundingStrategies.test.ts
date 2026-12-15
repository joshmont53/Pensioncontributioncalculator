import { describe, expect, it } from 'vitest';
import {
  CONFIG_REGISTRY, FUNDING_KEYS, FUNDING_STRATEGIES, LIMITS_FOR_KIND, equalisesPensions, resolveConfig, strategyFromSetting,
  strategySettingValue, strategySteps, type FundingStep,
} from '@calc/core/cashflow';

// FAT-113: the strategies as signed off on 14 December 2026 (docs/cashflow/shortfall-rules.md §2).
const s = (steps: readonly FundingStep[]) => steps.map((x) => (x.limit === 'all' ? x.kind : `${x.kind}:${x.limit}`));

describe('shortfall funding strategies (FAT-113)', () => {
  it('Standard order', () => {
    expect(s(strategySteps('tax_efficient'))).toEqual([
      'cash', 'pension:personalAllowance', 'gia:cgtExempt', 'isa', 'gia', 'pension:basicRate', 'bond:bondAllowance', 'bond', 'pension',
    ]);
  });

  it('ISA First, Pension First and Preserve Pension', () => {
    expect(s(strategySteps('isa_first'))).toEqual(['cash', 'isa', 'gia', 'bond:bondAllowance', 'bond', 'pension']);
    expect(s(strategySteps('pension_first'))).toEqual(['cash', 'pension', 'gia', 'bond:bondAllowance', 'bond', 'isa']);
    expect(s(strategySteps('preserve_pension'))).toEqual([
      'cash', 'gia:cgtExempt', 'isa', 'gia', 'bond:bondAllowance', 'bond', 'pension:personalAllowance', 'pension:basicRate', 'pension',
    ]);
  });

  it('Natural Yield takes the yield, then follows Standard order from its step 2', () => {
    expect(s(strategySteps('natural_yield'))).toEqual([
      'cash', 'gia:naturalIncome', 'isa:naturalIncome', ...s(strategySteps('tax_efficient')).slice(1),
    ]);
  });

  it('Equalised is the Standard order order with its pension steps shared', () => {
    expect(strategySteps('equalised')).toEqual(strategySteps('tax_efficient'));
    expect(FUNDING_STRATEGIES.filter(equalisesPensions)).toEqual(['equalised']);
  });

  it('every strategy ends able to take everything of every type it names, and each limit suits its type', () => {
    for (const id of FUNDING_STRATEGIES) {
      if (id === 'custom') continue;
      const steps = strategySteps(id);
      for (const st of steps) expect(LIMITS_FOR_KIND[st.kind]).toContain(st.limit);
      for (const kind of ['cash', 'pension', 'gia', 'isa', 'bond'] as const) {
        expect(steps.some((x) => x.kind === kind && x.limit === 'all'), `${id} takes all of ${kind}`).toBe(true);
      }
    }
  });

  it('the strategy setting names a strategy by index, Standard order by default', () => {
    for (const id of FUNDING_STRATEGIES) expect(strategyFromSetting(strategySettingValue(id))).toBe(id);
    expect(() => strategyFromSetting(7)).toThrow();
    expect(() => strategyFromSetting(0.5)).toThrow();
    const cfg = resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years[0];
    expect(strategyFromSetting(cfg.values['funding.strategy'] as number)).toBe('tax_efficient');
  });

  it('the defaults: a £0 floor or 6 months of essential spending, cash below floors used, everything held back', () => {
    const cfg = resolveConfig({ fromYear: 2026, toYear: 2026, overrides: [] }).years[0];
    expect(cfg.values['funding.reserveFloor']).toBe(0);
    expect(cfg.values['funding.reserveFloorMonths']).toBe(6);
    for (const k of ['funding.useCashBelowFloors', 'funding.holdBackVentureCapital', 'funding.holdBackLisa', 'funding.holdBackFixedTerm', 'funding.holdBackBondSurrender'] as const) {
      expect(cfg.values[k]).toBe(true);
    }
    for (const k of FUNDING_KEYS) expect(CONFIG_REGISTRY[k].group).toBe('Shortfall funding');
    expect(CONFIG_REGISTRY['funding.strategy'].options).toEqual(['Standard order', 'ISA First', 'Pension First', 'Preserve Pension', 'Natural Yield', 'Equalised', 'Custom']);
  });
});
