import { describe, expect, it } from 'vitest';
import { ScenarioEventSaveSchema, transferKind, transferOwnersOk } from '@calc/core/cashflow';

// FAT-174: transfers between investments, and a cash ISA and an ISA.

const ANN = 'ann';
const BOB = 'bob';
const one = (personId: string) => [{ personId, share: 1 }];
const half = [{ personId: ANN, share: 0.5 }, { personId: BOB, share: 0.5 }];

describe('which plans can transfer', () => {
  it('names the kind of each allowed move', () => {
    expect(transferKind('isa', 'isa', null)).toBe('isa_to_isa');
    expect(transferKind('cash_isa', 'isa', null)).toBe('isa_to_isa');
    expect(transferKind('isa', 'cash_isa', null)).toBe('isa_to_isa');
    expect(transferKind('lisa', 'lisa', null)).toBe('lisa_to_lisa');
    expect(transferKind('lisa', 'isa', null)).toBe('lisa_to_isa');
    expect(transferKind('lisa', 'cash_isa', null)).toBe('lisa_to_isa');
    expect(transferKind('gia', 'gia', null)).toBe('gia_in_specie');
    expect(transferKind('gia', 'gia', 'in_specie')).toBe('gia_in_specie');
    expect(transferKind('gia', 'gia', 'cash')).toBe('gia_cash');
    expect(transferKind('gia', 'isa', null)).toBe('bed_and_isa');
  });

  it('refuses the rest', () => {
    for (const [s, t] of [['isa', 'lisa'], ['isa', 'gia'], ['gia', 'lisa'], ['cash', 'cash'], ['cash', 'isa'], ['vct', 'gia'], ['gia', 'eis'], ['seis', 'isa']] as const) {
      expect(transferKind(s, t, null)).toBeNull();
    }
  });

  it('checks the owners', () => {
    expect(transferOwnersOk('gia_in_specie', half, half)).toBe(true);
    expect(transferOwnersOk('gia_in_specie', half, [{ personId: ANN, share: 0.6 }, { personId: BOB, share: 0.4 }])).toBe(false);
    expect(transferOwnersOk('bed_and_isa', half, one(BOB))).toBe(true);
    expect(transferOwnersOk('bed_and_isa', half, one('carol'))).toBe(false);
    expect(transferOwnersOk('isa_to_isa', one(ANN), one(ANN))).toBe(true);
    expect(transferOwnersOk('isa_to_isa', one(ANN), one(BOB))).toBe(false);
  });

  it('saves a method, null by default', () => {
    const save = (params: Record<string, unknown>) => ScenarioEventSaveSchema.safeParse({
      caseId: crypto.randomUUID(), scenarioId: crypto.randomUUID(), eventType: 'transfer', assetId: crypto.randomUUID(), targetAssetId: crypto.randomUUID(), triggerValue: 2027,
      params: { amount: 'all', exitCharge: null, adviserFee: null, ...params },
    });
    const ok = save({});
    expect(ok.success && (ok.data.params as { method: unknown }).method).toBeNull();
    expect(save({ method: 'cash' }).success).toBe(true);
    expect(save({ method: 'swap' }).success).toBe(false);
  });
});
