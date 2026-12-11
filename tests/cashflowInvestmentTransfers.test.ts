import { describe, expect, it } from 'vitest';
import {
  ScenarioEventSaveSchema, investmentTransfersForYear, transferKind, transferOwnersOk,
  type InvestmentTransferFacts, type InvestmentTransferPlan, type TransferParams, type TransferPlanWrapper,
} from '@calc/core/cashflow';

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

// A year's transfers (FAT-174 Task 2): plans named by id, Ann's unless owners are given

const plan = (id: string, wrapper: TransferPlanWrapper, value: number, cost = 0, owners = one(ANN)): InvestmentTransferPlan =>
  ({ id, assetId: `asset:${id}`, label: id, wrapper, owners, value, cost });
const DEFAULTS: TransferParams = {
  amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null,
};
let n = 0;
const move = (from: string, to: string, params: Partial<TransferParams> = {}, year = 2026): InvestmentTransferFacts =>
  ({ id: `t${++n}`, sourceId: from, targetId: to, year, sortOrder: n, params: { ...DEFAULTS, ...params } });
const NAMES: Record<string, string> = { [ANN]: 'Ann Smith', [BOB]: 'Bob Smith' };
const run = (plans: InvestmentTransferPlan[], transfers: InvestmentTransferFacts[], allowance = 20_000, lisaRate = 0.25) => {
  const allowanceLeft = new Map([[ANN, allowance], [BOB, allowance]]);
  const r = investmentTransfersForYear(2026, transfers, plans, { allowanceLeft, lisaCharge: (amount) => amount * lisaRate, holderName: (id) => NAMES[id] });
  return { ...r, allowanceLeft };
};
const flow = (r: ReturnType<typeof run>, id: string) => r.flows.get(id) ?? { outValue: 0, outCost: 0, inValue: 0, inCost: 0, outOfMarket: 0 };
const gainsOf = (r: ReturnType<typeof run>, personId: string) => (r.gains.get(personId) ?? []).reduce((t, g) => t + g.gain, 0);

describe('a year’s investment transfers', () => {
  it('moves ISA to ISA without using the allowance', () => {
    const r = run([plan('a', 'isa', 30_000), plan('b', 'isa', 0)], [move('a', 'b', { amount: 10_000 })]);
    expect(flow(r, 'a').outValue).toBe(10_000);
    expect(flow(r, 'b').inValue).toBe(10_000);
    expect(r.isaUsed.size).toBe(0);
    expect(r.gains.size).toBe(0);
  });

  it('a cash ISA moves into an ISA', () => {
    const r = run([plan('cash', 'cash_isa', 5_000), plan('isa', 'isa', 0)], [move('cash', 'isa')]);
    expect(flow(r, 'cash').outValue).toBe(5_000);
    expect(flow(r, 'isa').inValue).toBe(5_000);
  });

  it('moves a GIA in specie with its base cost in proportion', () => {
    const r = run([plan('a', 'gia', 50_000, 30_000), plan('b', 'gia', 0)], [move('a', 'b', { amount: 20_000, adviserFee: { basis: 'rate', value: 0.01 } })]);
    expect(flow(r, 'a').outCost).toBeCloseTo(12_000, 6);
    expect(flow(r, 'b').inCost).toBeCloseTo(12_000, 6);
    expect(flow(r, 'b').inValue).toBeCloseTo(19_800, 6);
    expect(r.gains.size).toBe(0);
  });

  it('sells for a GIA to GIA in cash, the exit charge a cost of the sale', () => {
    const r = run([plan('a', 'gia', 50_000, 30_000), plan('b', 'gia', 0)], [move('a', 'b', { amount: 20_000, method: 'cash', exitCharge: { basis: 'amount', value: 200 } })]);
    expect(gainsOf(r, ANN)).toBeCloseTo(7_800, 6);
    expect(flow(r, 'b').inValue).toBeCloseTo(19_800, 6);
    expect(flow(r, 'b').inCost).toBeCloseTo(19_800, 6);
  });

  it('Bed and ISA sells, taxes the gain and subscribes up to the allowance', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('isa', 'isa', 0)], [move('gia', 'isa', { amount: 25_000 })]);
    expect(gainsOf(r, ANN)).toBeCloseTo(10_000, 6);
    expect(flow(r, 'isa').inValue).toBe(20_000);
    expect(r.toCash.get(ANN)).toBeCloseTo(5_000, 6);
    expect(r.isaUsed.get(ANN)).toBe(20_000);
    expect(r.allowanceLeft.get(ANN)).toBe(0);
    expect(r.warnings).toContain('Ann Smith’s Bed and ISA from gia to isa in 2026/27 subscribes £20,000.00, what’s left of the ISA allowance; the other £5,000.00 goes to the cash reserve.');
  });

  it('two Bed and ISAs share the allowance', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('x', 'isa', 0), plan('y', 'isa', 0)], [move('gia', 'x', { amount: 15_000 }), move('gia', 'y', { amount: 15_000 })]);
    expect(flow(r, 'x').inValue).toBe(15_000);
    expect(flow(r, 'y').inValue).toBe(5_000);
    expect(r.toCash.get(ANN)).toBeCloseTo(10_000, 6);
  });

  it('a joint GIA sells only the ISA owner’s share', () => {
    const r = run([plan('gia', 'gia', 100_000, 60_000, half), plan('isa', 'isa', 0)], [move('gia', 'isa')], 100_000);
    expect(flow(r, 'gia').outValue).toBe(50_000);
    expect(r.owners.get('gia')).toEqual([{ personId: ANN, share: 0 }, { personId: BOB, share: 1 }]);
    expect(gainsOf(r, ANN)).toBeCloseTo(20_000, 6);
    expect(r.gains.get(BOB)).toBeUndefined();
  });

  it('a joint GIA: an amount over the owner’s share is capped', () => {
    const r = run([plan('gia', 'gia', 100_000, 60_000, half), plan('isa', 'isa', 0)], [move('gia', 'isa', { amount: 60_000 })], 100_000);
    expect(flow(r, 'gia').outValue).toBe(50_000);
    expect(r.warnings.some((w) => w.includes('asks for £60,000.00, but only £50,000.00 is left'))).toBe(true);
  });

  it('a Lifetime ISA to an ISA pays the charge', () => {
    const r = run([plan('lisa', 'lisa', 8_000), plan('isa', 'isa', 0)], [move('lisa', 'isa')]);
    expect(flow(r, 'isa').inValue).toBe(6_000);
    expect(r.lisaCharges).toBe(2_000);
    expect(r.warnings).toContain('Ann Smith’s transfer from lisa to isa in 2026/27 pays the Lifetime ISA withdrawal charge of £2,000.00.');
  });

  it('a Lifetime ISA to a Lifetime ISA is free', () => {
    const r = run([plan('a', 'lisa', 8_000), plan('b', 'lisa', 0)], [move('a', 'b')]);
    expect(r.lisaCharges).toBe(0);
    expect(flow(r, 'b').inValue).toBe(8_000);
  });

  it('money out of the market', () => {
    const r = run([plan('a', 'isa', 20_000), plan('b', 'isa', 0)], [move('a', 'b', { monthsOutOfMarket: 3 })]);
    expect(flow(r, 'b').outOfMarket).toBe(5_000);
  });

  it('shares a fee from cash on a joint GIA by the owners’ shares', () => {
    const r = run([plan('a', 'gia', 50_000, 30_000, half), plan('b', 'gia', 0, 0, half)], [move('a', 'b', { adviserFee: { basis: 'amount', value: 1_000 }, feeFrom: 'cash' })]);
    expect(r.fees.map((f) => [f.personId, f.fromCash])).toEqual([[ANN, 500], [BOB, 500]]);
  });

  it('money in balances money out', () => {
    const r = run(
      [plan('gia', 'gia', 50_000, 30_000), plan('isa', 'isa', 0), plan('lisa', 'lisa', 8_000), plan('g2', 'gia', 0)],
      [move('gia', 'isa', { amount: 25_000, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 } }), move('lisa', 'isa'), move('gia', 'g2', { amount: 5_000, method: 'cash' })],
    );
    const sum = (k: 'outValue' | 'inValue') => [...r.flows.values()].reduce((t, f) => t + f[k], 0);
    const cash = [...r.toCash.values()].reduce((t, v) => t + v, 0);
    const fees = r.fees.reduce((t, f) => t + f.exitCharge + f.fromTransfer, 0);
    expect(sum('outValue')).toBeCloseTo(sum('inValue') + cash + fees + r.lisaCharges, 6);
  });
});
