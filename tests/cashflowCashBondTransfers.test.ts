import { describe, expect, it } from 'vitest';
import {
  ScenarioEventSaveSchema, TransferParamsSchema, bondTransferKind, cashAccountAssetId, checkInvariants, formatViolations, investmentAssetId, investmentTransfersForYear, project,
  transferKind, transferOwnersOk,
  type CashAccountFacts, type CaseFacts, type InvestmentFacts, type InvestmentTransferFacts, type InvestmentTransferPlan, type ProjectIncome, type ProjectPerson,
  type Projection, type ScenarioChoice, type TransferParams, type TransferPlanWrapper,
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

const plan = (id: string, wrapper: TransferPlanWrapper, value: number, owners = one(ANN)): InvestmentTransferPlan =>
  ({ id, assetId: `asset:${id}`, label: id, wrapper, owners, value, cost: 0 });
const DEFAULTS: TransferParams = {
  amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null,
};
let n = 0;
const move = (from: string, to: string, params: Partial<TransferParams> = {}): InvestmentTransferFacts =>
  ({ id: `t${++n}`, sourceId: from, targetId: to, year: 2026, sortOrder: n, params: { ...DEFAULTS, ...params } });
const run = (plans: InvestmentTransferPlan[], transfers: InvestmentTransferFacts[], allowance = 20_000) => {
  const allowanceLeft = new Map([[ANN, allowance], [BOB, allowance]]);
  const r = investmentTransfersForYear(2026, transfers, plans, { allowanceLeft, lisaCharge: () => 0, holderName: (id) => (id === ANN ? 'Ann Smith' : 'Bob Smith') });
  return { ...r, allowanceLeft };
};
const flow = (r: ReturnType<typeof run>, id: string) => r.flows.get(id) ?? { outValue: 0, outCost: 0, inValue: 0, inCost: 0, outOfMarket: 0 };

describe('a year’s cash transfers', () => {
  it('moves cash to cash', () => {
    const r = run([plan('a', 'cash', 20_000, half), plan('b', 'cash', 0, half)], [move('a', 'b', { amount: 5_000 })]);
    expect(flow(r, 'a').outValue).toBe(5_000);
    expect(flow(r, 'b').inValue).toBe(5_000);
    expect(r.gains.size).toBe(0);
    expect(r.isaUsed.size).toBe(0);
  });

  it('pays cash into an ISA: the amount goes in, enough is moved to pay the fee too', () => {
    const r = run([plan('cash', 'cash', 40_000), plan('isa', 'isa', 0)], [move('cash', 'isa', { amount: 15_000, adviserFee: { basis: 'rate', value: 0.01 } })]);
    expect(flow(r, 'cash').outValue).toBeCloseTo(15_000 / 0.99, 6);
    expect(flow(r, 'isa').inValue).toBeCloseTo(15_000, 6);
    expect(r.isaUsed.get(ANN)).toBeCloseTo(15_000, 6);
    expect(r.cashIntoIsa.get(ANN)).toBeCloseTo(15_000, 6);
    expect(r.allowanceLeft.get(ANN)).toBeCloseTo(5_000, 6);
    expect(r.gains.size).toBe(0);
  });

  it('everything into an ISA fills what’s left of the allowance', () => {
    const r = run([plan('cash', 'cash', 40_000), plan('isa', 'cash_isa', 0)], [move('cash', 'isa')], 12_000);
    expect(flow(r, 'isa').inValue).toBeCloseTo(12_000, 6);
    expect(r.allowanceLeft.get(ANN)).toBeCloseTo(0, 6);
  });

  it('from a joint account, only the ISA holder’s share moves', () => {
    const r = run([plan('cash', 'cash', 30_000, half), plan('isa', 'isa', 0, one(BOB))], [move('cash', 'isa')]);
    expect(flow(r, 'cash').outValue).toBeCloseTo(15_000, 6);
    expect(r.owners.get('cash')).toEqual([{ personId: ANN, share: 1 }, { personId: BOB, share: 0 }]);
    expect(r.warnings.some((w) => w.includes('only £15,000.00 is left to move'))).toBe(true);
  });

  it('money in balances money out', () => {
    const r = run([plan('a', 'cash', 40_000), plan('b', 'cash', 0), plan('isa', 'isa', 0)],
      [move('a', 'b', { amount: 5_000, exitCharge: { basis: 'amount', value: 50 } }), move('a', 'isa', { amount: 10_000, adviserFee: { basis: 'amount', value: 100 } })]);
    const sum = (k: 'outValue' | 'inValue') => [...r.flows.values()].reduce((t, f) => t + f[k], 0);
    const fees = r.fees.reduce((t, f) => t + f.exitCharge + f.fromTransfer, 0);
    expect(sum('outValue')).toBeCloseTo(sum('inValue') + fees, 6);
  });
});

// In the projection

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, dateOfBirth: string): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
});
const salary = (personId: string, amount: number): ProjectIncome => ({
  id: `salary-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const account = (id: string, balance: number, isCashIsa = false): CashAccountFacts => ({
  id, name: id, accountType: 'easy_access', balance, valueAsAt: '2026-06-01', interestRate: 0.04, isCashIsa, owners: [{ personId: 'p1', share: 1 }],
});
const isaFacts = (id: string): InvestmentFacts => ({
  id, name: id, wrapper: 'isa', value: 0, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }],
} as InvestmentFacts);
const caseFacts = (people: ProjectPerson[], over: Partial<CaseFacts>): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people, profiles: people.map((x) => ({ personId: x.id, ageAtDeath: 90 })), incomes: [], ...over,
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
const ann75 = person('p1', 'Ann', '1975-04-06');

describe('cash transfers in the projection', () => {
  it('cash into an ISA in 2026: interest on what’s left, and the allowance note counts it', () => {
    const p = runP(caseFacts([ann75], { incomes: [salary('p1', 30_000)], cashAccounts: [account('saver', 50_000)], investments: [isaFacts('isa')] }),
      [xfer('saver', 'isa', 2026, { amount: 20_000 })]);
    const saver = yr(p, 2026).assets.find((a) => a.assetId === cashAccountAssetId('saver'))!;
    expect(saver.closing).toBeCloseTo(30_000 * 1.04, 6);
    expect(yr(p, 2026).assets.find((a) => a.assetId === investmentAssetId('isa'))!.closing).toBeCloseTo(20_000, 6);
    expect(yr(p, 2026).lines.find((l) => l.id === '2026:note:p1:isa-allowance')?.explanation).toBe('£20,000.00 of the £20,000.00 ISA allowance used: £20,000.00 paid in from cash.');
  });

  it('a joint account paying into one owner’s ISA is re-shared', () => {
    const bob = { ...person('p2', 'Bob', '1974-04-06'), sex: 'male' as const };
    const joint = [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }];
    const p = runP(caseFacts([ann75, bob], { cashAccounts: [{ ...account('saver', 40_000), owners: joint }], investments: [isaFacts('isa')] }),
      [xfer('saver', 'isa', 2026, { amount: 10_000 })]);
    const saver = yr(p, 2026).assets.find((a) => a.assetId === cashAccountAssetId('saver'))!;
    expect(saver.cashAccount!.owners).toEqual([{ personId: 'p1', share: 1 / 3 }, { personId: 'p2', share: 2 / 3 }].map((o) => ({ ...o, share: expect.closeTo(o.share, 9) })));
  });
});
