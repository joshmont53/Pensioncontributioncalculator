import { describe, expect, it } from 'vitest';
import {
  investmentTransfersForYear, transferKind, transferOwnersOk,
  type InvestmentTransferFacts, type InvestmentTransferPlan, type TransferParams, type TransferPlanWrapper,
} from '@calc/core/cashflow';

// FAT-177: Bed and SIPP, a GIA sold to make a net relief at source contribution into a DC pension.

const ANN = 'ann';
const BOB = 'bob';
const one = (personId: string) => [{ personId, share: 1 }];
const half = [{ personId: ANN, share: 0.5 }, { personId: BOB, share: 0.5 }];

describe('the kind', () => {
  it('a GIA into a pension is Bed and SIPP; nothing else goes into a pension', () => {
    expect(transferKind('gia', 'pension', null)).toBe('bed_and_sipp');
    expect(transferKind('isa', 'pension', null)).toBeNull();
    expect(transferKind('cash', 'pension', null)).toBeNull();
    expect(transferKind('lisa', 'pension', null)).toBeNull();
  });

  it('the pot’s holder must own the GIA, alone or jointly', () => {
    expect(transferOwnersOk('bed_and_sipp', half, one(ANN))).toBe(true);
    expect(transferOwnersOk('bed_and_sipp', half, one('carol'))).toBe(false);
  });
});

// A year's Bed and SIPP (Task 2): plans named by id, Ann's unless owners are given

const plan = (id: string, wrapper: TransferPlanWrapper, value: number, cost = 0, owners = one(ANN)): InvestmentTransferPlan =>
  ({ id, assetId: `asset:${id}`, label: id, wrapper, owners, value, cost });
const DEFAULTS: TransferParams = {
  amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: false, blockTransfer: false, method: null, segments: null,
};
let n = 0;
const move = (from: string, to: string, params: Partial<TransferParams> = {}): InvestmentTransferFacts =>
  ({ id: `t${++n}`, sourceId: from, targetId: to, year: 2026, sortOrder: n, params: { ...DEFAULTS, ...params } });
const run = (plans: InvestmentTransferPlan[], transfers: InvestmentTransferFacts[], room = 40_000) => {
  const pensionRoom = new Map([[ANN, room], [BOB, room]]);
  const r = investmentTransfersForYear(2026, transfers, plans, {
    allowanceLeft: new Map([[ANN, 20_000], [BOB, 20_000]]), lisaCharge: () => 0, holderName: (id) => (id === ANN ? 'Ann Smith' : 'Bob Smith'), pensionRoom,
  });
  return { ...r, pensionRoom };
};
const pot = plan('sipp', 'pension', 0);

describe('a year’s Bed and SIPP', () => {
  it('sells the net contribution from the GIA, with its gain, and contributes it to the pot', () => {
    const t = move('gia', 'sipp', { amount: 8_000 });
    const r = run([plan('gia', 'gia', 100_000, 50_000), pot], [t]);
    const out = r.entries.get('gia')![0];
    expect(out).toMatchObject({ kind: 'bed_and_sipp', direction: 'out', gross: 8_000, arrives: 8_000, gain: 4_000, ownerId: ANN });
    expect(r.flows.get('gia')!.outValue).toBe(8_000);
    expect(r.flows.has('sipp')).toBe(false);
    expect(r.entries.has('sipp')).toBe(false);
    expect(r.pensionContributions.get(ANN)).toEqual([{ eventId: t.id, potId: 'sipp', net: 8_000, fromLabel: 'gia' }]);
    expect(r.isaUsed.size).toBe(0);
  });

  it('sells enough to pay an exit charge taken from the transfer', () => {
    const r = run([plan('gia', 'gia', 100_000, 50_000), pot], [move('gia', 'sipp', { amount: 8_000, exitCharge: { basis: 'rate', value: 0.01 } })]);
    const out = r.entries.get('gia')![0];
    expect(out.gross).toBeCloseTo(8_080.81, 2);
    expect(r.pensionContributions.get(ANN)![0].net).toBeCloseTo(8_000, 6);
  });

  it('the most that gets tax relief is the room given', () => {
    const r = run([plan('gia', 'gia', 100_000, 50_000), pot], [move('gia', 'sipp')], 2_880);
    expect(r.pensionContributions.get(ANN)![0].net).toBeCloseTo(2_880, 6);
    expect(r.pensionRoom.get(ANN)).toBeCloseTo(0, 6);
  });

  it('an amount over the room still goes in (it gets no top-up on the excess)', () => {
    const r = run([plan('gia', 'gia', 100_000, 50_000), pot], [move('gia', 'sipp', { amount: 8_000 })], 2_880);
    expect(r.pensionContributions.get(ANN)![0].net).toBe(8_000);
    expect(r.pensionRoom.get(ANN)).toBe(0);
  });

  it('from a joint GIA only the holder’s share is sold, and if that’s short what there is goes in', () => {
    const r = run([plan('gia', 'gia', 10_000, 10_000, half), pot], [move('gia', 'sipp', { amount: 8_000 })]);
    expect(r.pensionContributions.get(ANN)![0].net).toBeCloseTo(5_000, 6);
    expect(r.warnings.some((w) => w.includes('Bed and SIPP') && w.includes('left to sell'))).toBe(true);
    expect(r.owners.get('gia')).toEqual([{ personId: ANN, share: 0 }, { personId: BOB, share: 1 }]);
  });

  it('two with the most that gets relief share the room', () => {
    const r = run([plan('gia', 'gia', 100_000, 50_000), pot, plan('sipp2', 'pension', 0)], [move('gia', 'sipp'), move('gia', 'sipp2')], 10_000);
    // the second finds no room left, so nothing is sold for it
    const made = r.pensionContributions.get(ANN)!;
    expect(made).toHaveLength(1);
    expect(made[0].net).toBeCloseTo(10_000, 6);
    expect(r.entries.get('gia')).toHaveLength(1);
  });
});
