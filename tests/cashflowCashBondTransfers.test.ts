import { describe, expect, it } from 'vitest';
import {
  ScenarioEventSaveSchema, TransferParamsSchema, bondTransferKind, bondTransfersForYear, type BondTransferPlan, cashAccountAssetId, checkInvariants, formatViolations, investmentAssetId, investmentTransfersForYear, project,
  transferKind, transferOwnersOk,
  bondAssetId, type BondFacts, type CashAccountFacts, type CaseFacts, type InvestmentFacts, type InvestmentTransferFacts, type InvestmentTransferPlan, type ProjectIncome, type ProjectPerson,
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

const bondPlan = (id: string, value: number, segments = 100, owners = one(ANN)): BondTransferPlan => ({ id, assetId: `asset:${id}`, label: id, owners, value, segments });
const runBonds = (plans: BondTransferPlan[], transfers: InvestmentTransferFacts[]) =>
  bondTransfersForYear(2026, transfers, plans, { holderName: (id) => (id === ANN ? 'Ann Smith' : 'Bob Smith') });

describe('a year’s bond transfers', () => {
  it('a surrender pays what the provider pays out, less a fee from it, into the receiving bond', () => {
    const r = runBonds([bondPlan('a', 100_000), bondPlan('b', 0, 0)],
      [move('a', 'b', { method: 'surrender', exitCharge: { basis: 'rate', value: 0.01 }, adviserFee: { basis: 'amount', value: 1_000 } })]);
    expect(r.surrenders.get('a')).toMatchObject({ gross: 100_000, exitCharge: 1_000, fromTransfer: 1_000 });
    expect(r.premiums.get('b')).toEqual([expect.objectContaining({ amount: 98_000, segments: 100, from: 'a' })]);
    expect(r.entries.get('a')?.[0]).toMatchObject({ direction: 'out', kind: 'bond_surrender', gross: 100_000, arrives: 98_000 });
    expect(r.entries.get('b')?.[0]).toMatchObject({ direction: 'in', arrives: 98_000 });
    expect(r.fees).toEqual([{ eventId: expect.any(String), personId: ANN, exitCharge: 1_000, fromTransfer: 1_000, fromCash: 0 }]);
  });

  it('the new premium buys the segments asked for', () => {
    const r = runBonds([bondPlan('a', 50_000), bondPlan('b', 0, 0)], [move('a', 'b', { method: 'surrender', segments: 20 })]);
    expect(r.premiums.get('b')?.[0].segments).toBe(20);
  });

  it('an assignment moves the whole policy, with no costs', () => {
    const r = runBonds([bondPlan('a', 80_000), bondPlan('b', 0, 0, one(BOB))], [move('a', 'b', { method: 'assign_to_spouse' })]);
    expect(r.assignments.get('a')).toEqual({ eventId: expect.any(String), targetId: 'b' });
    expect(r.surrenders.size).toBe(0);
    expect(r.entries.get('b')?.[0]).toMatchObject({ direction: 'in', kind: 'bond_assign', gross: 80_000, arrives: 80_000 });
  });

  it('an assignment’s adviser fee is paid from cash, and an exit charge isn’t used', () => {
    const r = runBonds([bondPlan('a', 80_000), bondPlan('b', 0, 0, one(BOB))],
      [move('a', 'b', { method: 'assign_to_spouse', adviserFee: { basis: 'amount', value: 500 }, exitCharge: { basis: 'amount', value: 100 } })]);
    expect(r.fees).toEqual([{ eventId: expect.any(String), personId: ANN, exitCharge: 0, fromTransfer: 0, fromCash: 500 }]);
    expect(r.warnings).toContain('Ann Smith’s assignment of a to b in 2026/27 can’t take the adviser fee from the bond (that would be a withdrawal): the £500.00 is paid from cash.');
    expect(r.warnings).toContain('Ann Smith’s assignment of a to b in 2026/27 has no exit charge: the one entered isn’t used.');
  });

  it('a bond is moved once a year', () => {
    const r = runBonds([bondPlan('a', 50_000), bondPlan('b', 0, 0), bondPlan('c', 0, 0)],
      [move('a', 'b', { method: 'surrender' }), move('a', 'c', { method: 'surrender' })]);
    expect(r.premiums.has('c')).toBe(false);
    expect(r.warnings).toContain('The transfer from a to c in 2026/27 isn’t used: a has already been moved that year.');
  });

  it('a bond that receives money and is surrendered the same year moves only its opening value', () => {
    const r = runBonds([bondPlan('a', 50_000), bondPlan('b', 30_000), bondPlan('c', 0, 0)],
      [move('a', 'b', { method: 'surrender' }), move('b', 'c', { method: 'surrender' })]);
    expect(r.surrenders.get('b')?.gross).toBe(30_000);
    expect(r.premiums.get('b')?.[0].amount).toBe(50_000);
    expect(r.premiums.get('c')?.[0].amount).toBe(30_000);
  });

  it('money in balances money out', () => {
    const r = runBonds([bondPlan('a', 100_000), bondPlan('b', 0, 0), bondPlan('c', 60_000), bondPlan('d', 0, 0, one(BOB))],
      [move('a', 'b', { method: 'surrender', exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 } }), move('c', 'd', { method: 'assign_to_spouse' })]);
    const out = [...r.entries.values()].flat().filter((e) => e.direction === 'out').reduce((t, e) => t + e.gross, 0);
    const into = [...r.entries.values()].flat().filter((e) => e.direction === 'in').reduce((t, e) => t + e.arrives, 0);
    const fees = r.fees.reduce((t, f) => t + f.exitCharge + f.fromTransfer, 0);
    expect(out).toBeCloseTo(into + fees, 6);
  });
});

// Bonds in the projection: no growth or charges, so the numbers are the premiums and values entered

const bondFacts = (id: string, over: Partial<BondFacts> = {}): BondFacts => ({
  id, name: id, wrapper: 'onshore_bond', value: 100_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
  premiums: [{ date: '2010-07-01', amount: 60_000, segments: 100 }], withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: 0,
  owners: [{ personId: 'p1', share: 1 }], ...over,
});
const newBond = (id: string, personId = 'p1'): BondFacts => bondFacts(id, { value: 0, premiums: [], owners: [{ personId, share: 1 }] });
const bondOf = (p: Projection, year: number, id: string) => yr(p, year).assets.find((a) => a.assetId === bondAssetId(id));
const bondGain = (p: Projection, year: number, pid = 'p1') => (yr(p, year).people.find((x) => x.personId === pid)?.bondGains ?? []).reduce((t, g) => t + g.gain, 0);
const withdrawal = (bondId: string, year: number, params: Record<string, unknown>): ScenarioChoice => ({
  id: `w${++seq}`, eventType: 'bond_withdrawal', statePensionId: null, dbPensionId: null, bondId, triggerKind: 'tax_year', triggerValue: year,
  params: { basis: 'amount', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
});
const ann60 = person('p1', 'Ann', '1960-04-06');
const bob60 = { ...person('p2', 'Bob', '1960-04-06'), sex: 'male' as const };
const twoOf = (over: Partial<CaseFacts>, annDies?: number) => caseFacts([ann60, bob60], {
  ...over, profiles: [{ personId: 'p1', ageAtDeath: annDies ?? 90 }, { personId: 'p2', ageAtDeath: 90 }],
});

describe('bond transfers in the projection', () => {
  it('a surrender to a new provider: a chargeable event, and the new bond starts with the money as its premium', () => {
    const p = runP(caseFacts([ann60], { bonds: [bondFacts('a'), newBond('n')] }), [xfer('a', 'n', 2027, { amount: 'all', method: 'surrender' })]);
    const a = bondOf(p, 2027, 'a')!;
    expect(a.closing).toBe(0);
    expect(a.transfersOut).toBeCloseTo(100_000, 6);
    expect(a.bond!.events.map((e) => e.kind)).toEqual(['surrender']);
    expect(bondGain(p, 2027)).toBeCloseTo(40_000, 6);
    const n = bondOf(p, 2027, 'n')!;
    expect(n.opening).toBe(0);
    expect(n.transfersIn).toBeCloseTo(100_000, 6);
    expect(n.closing).toBeCloseTo(100_000, 6);
    expect(n.bond!).toMatchObject({ startDate: '2027-04-06', premiumsPaid: 100_000, segments: 100 });
    expect(n.bond!.allowance.added).toBeCloseTo(5_000, 6);
    expect(bondOf(p, 2026, 'n')).toBeUndefined();
    expect(bondOf(p, 2028, 'a')).toBeUndefined();
  });

  it('a top-up into a bond with half its segments cashed in: the new premium’s allowance counts in full', () => {
    const p = runP(caseFacts([ann60], { bonds: [bondFacts('a', { value: 50_000, premiums: [{ date: '2015-07-01', amount: 50_000, segments: 10 }] }), bondFacts('b')] }),
      [withdrawal('b', 2026, { amount: 50_000, method: 'segments' }), xfer('a', 'b', 2027, { amount: 'all', method: 'surrender' })]);
    const b = bondOf(p, 2027, 'b')!;
    // the older premium: 5% of the £30,000 of it still held; the new one: 5% of £50,000
    expect(b.bond!.allowance.added).toBeCloseTo(1_500 + 2_500, 6);
    expect(b.bond!.premiumsPaid).toBeCloseTo(30_000 + 50_000, 6);
    expect(b.transfersIn).toBeCloseTo(50_000, 6);
  });

  it('an exit charge and a fee from the transfer: the gain is on what the provider pays out', () => {
    const p = runP(caseFacts([ann60], { bonds: [bondFacts('a'), newBond('n')] }),
      [xfer('a', 'n', 2027, { amount: 'all', method: 'surrender', exitCharge: { basis: 'rate', value: 0.01 }, adviserFee: { basis: 'amount', value: 1_000 } })]);
    expect(bondGain(p, 2027)).toBeCloseTo(99_000 - 60_000, 6);
    expect(bondOf(p, 2027, 'n')!.closing).toBeCloseTo(98_000, 6);
    expect(yr(p, 2027).household.transferCharges).toBeCloseTo(1_000, 6);
    expect(yr(p, 2027).household.adviserFees).toBeCloseTo(1_000, 6);
  });

  it('the surrendered bond’s withdrawals that year aren’t taken', () => {
    const p = runP(caseFacts([ann60], { bonds: [bondFacts('a'), newBond('n')] }),
      [withdrawal('a', 2027, { amount: 5_000, endTaxYear: 2030 }), xfer('a', 'n', 2027, { amount: 'all', method: 'surrender' })]);
    expect(bondOf(p, 2027, 'n')!.closing).toBeCloseTo(100_000, 6);
    expect(p.warnings).toContain('The withdrawals from a in 2027/28 aren’t used: it’s surrendered on 6 April to move to n.');
  });

  it('an assignment to Bob: no chargeable event, the history goes with it, and a later gain is Bob’s', () => {
    const p = runP(twoOf({ bonds: [bondFacts('a', { withdrawalsToDate: 10_000 }), newBond('n', 'p2')] }),
      [xfer('a', 'n', 2027, { amount: 'all', method: 'assign_to_spouse' }), withdrawal('n', 2028, { basis: 'all' })]);
    expect(bondGain(p, 2027)).toBe(0);
    const n = bondOf(p, 2027, 'n')!;
    expect(n.transfersIn).toBeCloseTo(100_000, 6);
    expect(n.bond!).toMatchObject({ startDate: '2010-07-01', premiumsPaid: 60_000, segments: 100, withdrawalsToDate: 10_000 });
    expect(bondOf(p, 2027, 'a')!.transfersOut).toBeCloseTo(100_000, 6);
    expect(bondOf(p, 2027, 'a')!.closing).toBe(0);
    expect(bondGain(p, 2028, 'p2')).toBeCloseTo(100_000 + 10_000 - 60_000, 6);
    expect(bondGain(p, 2028, 'p1')).toBe(0);
    expect(p.warnings).toContain('Bob Smith is taken as the life assured of n from 2027/28, as the projection treats a bond’s owners as its lives assured. If a was written on Ann Smith’s life alone, it really ends on Ann Smith’s death.');
  });

  it('a bond that receives money and is surrendered the same year ends with only the money paid in', () => {
    const p = runP(caseFacts([ann60], { bonds: [bondFacts('a', { value: 50_000 }), bondFacts('b', { value: 30_000 }), newBond('c')] }),
      [xfer('a', 'b', 2027, { amount: 'all', method: 'surrender' }), xfer('b', 'c', 2027, { amount: 'all', method: 'surrender' })]);
    expect(bondOf(p, 2027, 'b')!.closing).toBeCloseTo(50_000, 6);
    expect(bondOf(p, 2027, 'c')!.closing).toBeCloseTo(30_000, 6);
  });

  it('a surrender in the year the owner dies: the death’s chargeable event is on the new bond', () => {
    // Bob outlives Ann, so the projection goes on past her death
    const p = runP(twoOf({ bonds: [bondFacts('a'), newBond('n')] }, 67), [xfer('a', 'n', 2027, { amount: 'all', method: 'surrender' })]);
    expect(bondOf(p, 2027, 'a')!.bond!.events.map((e) => e.kind)).toEqual(['surrender']);
    expect(bondOf(p, 2027, 'n')!.bond!.events.map((e) => e.kind)).toEqual(['death']);
  });

  it('an assignment in the year the assignor dies: no death event, and the bond goes on as Bob’s', () => {
    const p = runP(twoOf({ bonds: [bondFacts('a'), newBond('n', 'p2')] }, 67), [xfer('a', 'n', 2027, { amount: 'all', method: 'assign_to_spouse' })]);
    expect(bondOf(p, 2027, 'a')!.bond!.events).toEqual([]);
    expect(bondOf(p, 2027, 'n')!.bond!.events).toEqual([]);
    expect(bondOf(p, 2028, 'n')!.closing).toBeCloseTo(100_000, 6);
  });
});
