import { describe, expect, it } from 'vitest';
import {
  ScenarioEventSaveSchema, TransferParamsSchema, bondTransferKind, transferKind, transferOwnersOk,
} from '@calc/core/cashflow';

// FAT-175: transfers between cash accounts, from cash into an ISA, and between investment bonds.

const ANN = 'ann';
const BOB = 'bob';
const one = (personId: string) => [{ personId, share: 1 }];
const half = [{ personId: ANN, share: 0.5 }, { personId: BOB, share: 0.5 }];

describe('which cash accounts and bonds can transfer', () => {
  it('names the cash moves', () => {
    expect(transferKind('cash', 'cash', null)).toBe('cash_to_cash');
    expect(transferKind('cash', 'cash_isa', null)).toBe('cash_to_isa');
    expect(transferKind('cash', 'isa', null)).toBe('cash_to_isa');
    expect(transferKind('cash_isa', 'cash', null)).toBeNull();
    expect(transferKind('cash', 'gia', null)).toBeNull();
    expect(transferKind('cash', 'lisa', null)).toBeNull();
  });

  it('checks the cash owners', () => {
    expect(transferOwnersOk('cash_to_cash', half, half)).toBe(true);
    expect(transferOwnersOk('cash_to_cash', half, one(ANN))).toBe(false);
    expect(transferOwnersOk('cash_to_isa', half, one(BOB))).toBe(true);
    expect(transferOwnersOk('cash_to_isa', one(ANN), one(BOB))).toBe(false);
  });

  it('names the bond moves by their method', () => {
    expect(bondTransferKind('surrender')).toBe('bond_surrender');
    expect(bondTransferKind('assign_to_spouse')).toBe('bond_assign');
    expect(bondTransferKind(null)).toBeNull();
    expect(bondTransferKind('in_specie')).toBeNull();
  });

  it('saves the segments a surrender’s premium buys, null by default', () => {
    expect(TransferParamsSchema.parse({ amount: 'all' }).segments).toBeNull();
    const save = (segments: unknown) => ScenarioEventSaveSchema.safeParse({
      caseId: '00000000-0000-4000-8000-000000000001', scenarioId: '00000000-0000-4000-8000-000000000002', eventType: 'transfer',
      assetId: '00000000-0000-4000-8000-000000000003', targetAssetId: '00000000-0000-4000-8000-000000000004', triggerKind: 'tax_year', triggerValue: 2027,
      params: { amount: 'all', method: 'surrender', segments },
    }).success;
    expect(save(50)).toBe(true);
    expect(save(0)).toBe(false);
    expect(save(1.5)).toBe(false);
  });
});
