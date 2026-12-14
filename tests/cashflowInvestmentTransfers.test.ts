import { describe, expect, it } from 'vitest';
import {
  cashAccountAssetId, cashReserveId, checkInvariants, formatViolations, investmentAssetId, project,
  type CashAccountFacts, type CaseFacts, type ContributionFacts, type InvestmentFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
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
    for (const [s, t] of [['isa', 'lisa'], ['isa', 'gia'], ['gia', 'lisa'], ['cash_isa', 'cash'], ['cash', 'gia'], ['vct', 'gia'], ['gia', 'eis'], ['seis', 'isa']] as const) {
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
  amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null,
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

  it('Bed and ISA subscribes the amount, selling enough to pay the charges too', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('isa', 'isa', 0)],
      [move('gia', 'isa', { amount: 19_400, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 } })]);
    expect(flow(r, 'gia').outValue).toBeCloseTo(20_000, 6);
    expect(flow(r, 'isa').inValue).toBeCloseTo(19_400, 6);
    expect(gainsOf(r, ANN)).toBeCloseTo(20_000 - 12_000 - 400, 6);
    expect(r.isaUsed.get(ANN)).toBeCloseTo(19_400, 6);
  });

  it('Bed and ISA of everything fills what’s left of the ISA allowance', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('isa', 'isa', 0)], [move('gia', 'isa')], 15_000);
    expect(flow(r, 'gia').outValue).toBeCloseTo(15_000, 6);
    expect(flow(r, 'isa').inValue).toBeCloseTo(15_000, 6);
    expect(r.allowanceLeft.get(ANN)).toBeCloseTo(0, 6);
  });

  it('Bed and ISA over the allowance subscribes the allowance and sells no more', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('isa', 'isa', 0)], [move('gia', 'isa', { amount: 25_000 })]);
    expect(flow(r, 'gia').outValue).toBeCloseTo(20_000, 6);
    expect(flow(r, 'isa').inValue).toBeCloseTo(20_000, 6);
    expect(r.allowanceLeft.get(ANN)).toBeCloseTo(0, 6);
    expect(r.warnings).toContain('Ann Smith’s Bed and ISA from gia to isa in 2026/27 asks for £25,000.00, but only £20,000.00 of the ISA allowance is left: £20,000.00 is subscribed.');
  });

  it('two Bed and ISAs share the allowance', () => {
    const r = run([plan('gia', 'gia', 50_000, 30_000), plan('x', 'isa', 0), plan('y', 'isa', 0)], [move('gia', 'x', { amount: 15_000 }), move('gia', 'y', { amount: 15_000 })]);
    expect(flow(r, 'x').inValue).toBeCloseTo(15_000, 6);
    expect(flow(r, 'y').inValue).toBeCloseTo(5_000, 6);
    expect(flow(r, 'gia').outValue).toBeCloseTo(20_000, 6);
  });

  it('Bed and ISA from a GIA too small subscribes what it can', () => {
    const r = run([plan('gia', 'gia', 8_000, 6_000), plan('isa', 'isa', 0)], [move('gia', 'isa', { amount: 10_000, adviserFee: { basis: 'amount', value: 500 } })]);
    expect(flow(r, 'gia').outValue).toBeCloseTo(8_000, 6);
    expect(flow(r, 'isa').inValue).toBeCloseTo(7_500, 6);
    expect(r.warnings.some((w) => w.includes('only £8,000.00 is left'))).toBe(true);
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
    const fees = r.fees.reduce((t, f) => t + f.exitCharge + f.fromTransfer, 0);
    expect(sum('outValue')).toBeCloseTo(sum('inValue') + fees + r.lisaCharges, 6);
  });
});

// In the projection (FAT-174 Task 3)

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, dateOfBirth: string): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
});
const salary = (personId: string, amount: number): ProjectIncome => ({
  id: `salary-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const inv = (id: string, wrapper: InvestmentFacts['wrapper'], value: number, baseCost: number | null = null, over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
  id, name: id, wrapper, value, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null, baseCost: baseCost ?? (wrapper === 'gia' ? value : null), yieldRate: 0,
  incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }], ...over,
} as InvestmentFacts);
const cashIsa = (id: string, balance: number): CashAccountFacts => ({
  id, name: id, accountType: 'easy_access', balance, valueAsAt: '2026-06-01', interestRate: 0.04, isCashIsa: true, owners: [{ personId: 'p1', share: 1 }],
});
const caseFacts = (people: ProjectPerson[], over: Partial<CaseFacts>): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
  profiles: people.map((x) => ({ personId: x.id, ageAtDeath: 90 })), incomes: [], ...over,
});
let seq = 0;
const xfer = (from: string, to: string, year: number, params: Record<string, unknown>): ScenarioChoice => ({
  id: `x${++seq}`, eventType: 'transfer', statePensionId: null, dbPensionId: null, assetId: from, targetAssetId: to, triggerKind: 'tax_year', triggerValue: year, sortOrder: seq, params,
});
const runP = (f: CaseFacts, events: ScenarioChoice[]): Projection => {
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d2', caseId: CASE, isBase: false, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number, id: string) => yr(p, year).assets.find((a) => a.assetId === investmentAssetId(id))!;
const who = (p: Projection, year: number, pid = 'p1') => yr(p, year).people.find((x) => x.personId === pid)!;
const ann75 = person('p1', 'Ann', '1975-04-06');

describe('investment transfers in the projection', () => {
  it('a Bed and ISA in 2026: £20,000 goes in, and enough more is sold at the end of the year to pay its CGT', () => {
    const p = runP(caseFacts([ann75], { incomes: [salary('p1', 30_000)], investments: [inv('gia', 'gia', 50_000, 30_000), inv('isa', 'isa', 0)] }), [xfer('gia', 'isa', 2026, { amount: 20_000 })]);
    // the tax sale X has a 40% gain, at 18%: X = 18% × (£8,000 + 0.4X − £3,000), so X = £900 ÷ 0.928
    const x = 900 / 0.928;
    expect(asset(p, 2026, 'isa').closing).toBeCloseTo(20_000, 6);
    expect(asset(p, 2026, 'gia').closing).toBeCloseTo(30_000 - x, 6);
    expect(asset(p, 2026, 'gia').investment!.closingCost).toBeCloseTo(18_000 - 0.6 * x, 6);
    expect((who(p, 2026).capitalGains ?? []).reduce((t, g) => t + g.gain, 0)).toBeCloseTo(8_000 + 0.4 * x, 6);
    expect(who(p, 2026).capitalGainsTax).toBeCloseTo(x, 6);
    expect(asset(p, 2026, 'gia').investment!.transfers?.find((t) => t.direction === 'out')?.soldForTax).toBeCloseTo(x, 6);
    expect(yr(p, 2026).assets.find((a) => a.assetId === cashReserveId('p1'))!.transfersIn).toBeCloseTo(x, 6);
    expect(yr(p, 2026).lines.find((l) => l.id === '2026:note:p1:isa-allowance')?.explanation).toBe('£20,000.00 of the £20,000.00 ISA allowance used: £20,000.00 by Bed and ISA.');
  });

  it('a Bed and ISA within the annual exempt amount sells nothing more', () => {
    const p = runP(caseFacts([ann75], { incomes: [salary('p1', 30_000)], investments: [inv('gia', 'gia', 50_000, 45_000), inv('isa', 'isa', 0)] }), [xfer('gia', 'isa', 2026, { amount: 20_000 })]);
    expect(asset(p, 2026, 'gia').closing).toBeCloseTo(30_000, 6);
    expect(who(p, 2026).capitalGainsTax ?? 0).toBe(0);
  });

  it('a higher rate taxpayer’s Bed and ISA sells for the tax at 24%', () => {
    const p = runP(caseFacts([ann75], { incomes: [salary('p1', 80_000)], investments: [inv('gia', 'gia', 50_000, 30_000), inv('isa', 'isa', 0)] }), [xfer('gia', 'isa', 2026, { amount: 20_000 })]);
    const x = 1_200 / (1 - 0.24 * 0.4);
    expect(asset(p, 2026, 'gia').closing).toBeCloseTo(30_000 - x, 6);
    expect(who(p, 2026).capitalGainsTax).toBeCloseTo(x, 6);
  });

  it('a Bed and ISA of the whole GIA leaves the tax to the cash reserve', () => {
    const p = runP(caseFacts([ann75], { incomes: [salary('p1', 30_000)], investments: [inv('gia', 'gia', 20_000, 12_000), inv('isa', 'isa', 0)] }), [xfer('gia', 'isa', 2026, { amount: 20_000 })]);
    expect(asset(p, 2026, 'gia').closing).toBeCloseTo(0, 6);
    expect(who(p, 2026).capitalGainsTax).toBeCloseTo(900, 6);
    expect(p.warnings).toContain('Ann Smith’s Bed and ISA from gia in 2026/27 leaves too little in it to sell for the £900.00 of capital gains tax on it: the rest is paid from the cash reserve.');
  });

  it('Lifetime ISA payments use the allowance first', () => {
    const young = person('p1', 'Ann', '1990-04-06');
    const pay: ContributionFacts = {
      id: 'c1', personId: 'p1', assetId: 'lisa', employmentIncomeId: null, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: 4_000,
      employeeAmountIsNet: false, employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    } as ContributionFacts;
    const p = runP(caseFacts([young], {
      incomes: [salary('p1', 30_000)], contributions: [pay], investments: [inv('gia', 'gia', 50_000, 50_000), inv('isa', 'isa', 0), inv('lisa', 'lisa', 0)],
    }), [xfer('gia', 'isa', 2026, { amount: 20_000 })]);
    expect(asset(p, 2026, 'isa').closing).toBeCloseTo(16_000, 6);
    expect(asset(p, 2026, 'gia').closing).toBeCloseTo(34_000, 6);
    expect(p.warnings.some((w) => w.includes('only £16,000.00 of the ISA allowance is left: £16,000.00 is subscribed'))).toBe(true);
  });

  it('a cash ISA to an ISA', () => {
    const p = runP(caseFacts([ann75], { cashAccounts: [cashIsa('cash', 10_000)], investments: [inv('isa', 'isa', 0)] }), [xfer('cash', 'isa', 2026, { amount: 4_000 })]);
    const c = yr(p, 2026).assets.find((a) => a.assetId === cashAccountAssetId('cash'))!;
    expect(c.growth).toBeCloseTo(6_000 * 0.04, 6);
    expect(c.closing).toBeCloseTo(6_000 * 1.04, 6);
    expect(c.cashAccount!.transfers?.[0]).toMatchObject({ direction: 'out', gross: 4_000 });
    expect(asset(p, 2026, 'isa').closing).toBeCloseTo(4_000, 6);
  });

  it('a Lifetime ISA at the charge-free age moves free; younger, it pays the charge', () => {
    const at60 = runP(caseFacts([person('p1', 'Ann', '1966-04-06')], { investments: [inv('lisa', 'lisa', 8_000), inv('isa', 'isa', 0)] }), [xfer('lisa', 'isa', 2026, { amount: 'all' })]);
    expect(asset(at60, 2026, 'isa').closing).toBeCloseTo(8_000, 6);
    expect(yr(at60, 2026).household.transferCharges).toBe(0);
    const at46 = runP(caseFacts([person('p1', 'Ann', '1980-04-06')], { investments: [inv('lisa', 'lisa', 8_000), inv('isa', 'isa', 0)] }), [xfer('lisa', 'isa', 2026, { amount: 'all' })]);
    expect(asset(at46, 2026, 'isa').closing).toBeCloseTo(6_000, 6);
    expect(yr(at46, 2026).household.transferCharges).toBeCloseTo(2_000, 6);
  });

  it('an adviser fee from cash on a joint GIA is shared', () => {
    const bob = { ...person('p2', 'Bob', '1974-04-06'), sex: 'male' as const };
    const joint = [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }];
    const p = runP(caseFacts([ann75, bob], { investments: [inv('a', 'gia', 50_000, 30_000, { owners: joint }), inv('b', 'gia', 0, 0, { owners: joint })] }),
      [xfer('a', 'b', 2026, { amount: 'all', adviserFee: { basis: 'amount', value: 1_000 }, feeFrom: 'cash' })]);
    expect(who(p, 2026, 'p1').adviserFeesFromCash).toBe(500);
    expect(who(p, 2026, 'p2').adviserFeesFromCash).toBe(500);
    // all of it moves; with no other money, the fee is then paid by selling some of it (FAT-115)
    expect(asset(p, 2026, 'b').transfersIn).toBeCloseTo(50_000, 6);
  });

  it('a plan part-owned by someone who isn’t a client isn’t transferred', () => {
    const carol = { ...person('p3', 'Carol', '1990-04-06'), isClient: false };
    const withCarol = [{ personId: 'p1', share: 0.5 }, { personId: 'p3', share: 0.5 }];
    const p = runP(caseFacts([ann75, carol], { investments: [inv('gia', 'gia', 50_000, 50_000, { owners: withCarol }), inv('g2', 'gia', 0, 0, { owners: withCarol })] }),
      [xfer('gia', 'g2', 2026, { amount: 1_000 })]);
    expect(p.warnings).toContain('A transfer from gia in 2026/27 isn’t used: not every owner is a living client that year.');
    expect(asset(p, 2026, 'g2').closing).toBe(0);
  });

  it('after a death the plans pass on, and their transfers carry on, as sales do', () => {
    const bob = { ...person('p2', 'Bob', '1974-04-06'), sex: 'male' as const };
    const p = runP(caseFacts([ann75, bob], { profiles: [{ personId: 'p1', ageAtDeath: 52 }, { personId: 'p2', ageAtDeath: 90 }], investments: [inv('a', 'isa', 50_000), inv('b', 'isa', 0)] }),
      [xfer('a', 'b', 2028, { amount: 1_000 })]);
    expect(asset(p, 2028, 'b').closing).toBeCloseTo(1_000, 6);
  });

  it('VCT, EIS and SEIS can’t be transferred', () => {
    const p = runP(caseFacts([ann75], { investments: [inv('vct', 'vct', 10_000, 10_000), inv('gia', 'gia', 0)] }), [xfer('vct', 'gia', 2026, { amount: 'all' })]);
    expect(p.warnings).toContain('A transfer from vct isn’t used: these plans can’t be transferred between.');
  });
});
