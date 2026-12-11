import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, dcPensionAssetId, formatViolations, investmentAssetId, investmentTransfersForYear, project, transferKind, transferOwnersOk,
  type CaseFacts, type DcPensionFacts, type InvestmentFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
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

// In the projection (Task 3): Ann, born 1975, a GIA of £100,000 with a base cost of £50,000 and no growth, a SIPP new in the scenario

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d2';
const annP: ProjectPerson = { id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1975-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null };
const salary = (amount: number): ProjectIncome => ({
  id: 'salary-p1', personId: 'p1', incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const gia = (value: number, baseCost: number): InvestmentFacts => ({
  id: 'gia', name: 'GIA', wrapper: 'gia', value, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null, baseCost, yieldRate: 0,
  incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }],
} as InvestmentFacts);
const isa: InvestmentFacts = { ...gia(0, 0), id: 'isa', name: 'ISA', wrapper: 'isa' };
const sippP: DcPensionFacts = {
  id: 'sipp', personId: 'p1', provider: 'Aviva SIPP', fundValue: 0, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: 0,
  protectedPensionAge: null, tfcRate: null, scenarioId: SCEN,
} as DcPensionFacts;
const facts = (incomes: ProjectIncome[], value = 100_000, baseCost = 50_000, more: InvestmentFacts[] = []): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [annP], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes,
  investments: [gia(value, baseCost), ...more], dcPensions: [sippP],
});
let seq = 0;
const xfer = (to: string, params: Record<string, unknown>, year = 2026): ScenarioChoice => ({
  id: `x${++seq}`, eventType: 'transfer', statePensionId: null, dbPensionId: null, assetId: 'gia', targetAssetId: to, triggerKind: 'tax_year', triggerValue: year, sortOrder: seq, params,
});
const runP = (f: CaseFacts, events: ScenarioChoice[]): Projection => {
  const p = project(f, { id: SCEN, caseId: CASE, isBase: false, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const giaYear = (p: Projection, year: number) => yr(p, year).assets.find((a) => a.assetId === investmentAssetId('gia'))!;
const potYear = (p: Projection, year: number) => yr(p, year).assets.find((a) => a.assetId === dcPensionAssetId('sipp'))!;
const annYear = (p: Projection, year: number) => yr(p, year).people.find((x) => x.personId === 'p1')!;

describe('Bed and SIPP in the projection', () => {
  it('£8,000 net goes in as £10,000, and the GIA sells enough more to pay its CGT, in the band the contribution extends', () => {
    const p = runP(facts([salary(60_000)]), [xfer('sipp', { amount: 8_000 })]);
    // taxable income £47,430; the basic rate band £37,700 + £10,000 leaves £270. The gain is £4,000 + half the tax sale
    // X, less the £3,000 exempt: X = 18% × £270 + 24% × (£730 + 0.5X), so X = £223.80 ÷ 0.88
    const x = 223.8 / 0.88;
    expect(potYear(p, 2026).contributions).toBeCloseTo(10_000, 6);
    expect(annYear(p, 2026).taxDetail?.bandExtension?.reliefAtSource).toBeCloseTo(10_000, 6);
    expect(annYear(p, 2026).capitalGainsTax).toBeCloseTo(x, 6);
    expect(giaYear(p, 2026).closing).toBeCloseTo(92_000 - x, 6);
    expect(giaYear(p, 2026).investment!.transfers?.find((t) => t.kind === 'bed_and_sipp')?.soldForTax).toBeCloseTo(x, 6);
    expect(yr(p, 2026).assets.find((a) => a.assetId === cashReserveId('p1'))!.transfersIn).toBeCloseTo(8_000 + x, 6);
    expect(yr(p, 2026).lines.find((l) => l.id.includes(':bed-and-isa-tax:'))?.label).toBe('Sold for the capital gains tax: GIA');
    expect(yr(p, 2026).lines.find((l) => l.id.startsWith('2026:note:p1:bed-and-sipp:'))?.explanation)
      .toBe('Bed and SIPP: £8,000.00 of GIA sold to pay £8,000.00 net into Aviva SIPP, which the provider grosses up to £10,000.00.');
    // one-off: nothing the next year
    expect(potYear(p, 2027).contributions).toBe(0);
  });

  it('the most that gets tax relief, with no earnings, is £2,880 net (£3,600 gross)', () => {
    const p = runP(facts([]), [xfer('sipp', { amount: 'all' })]);
    expect(potYear(p, 2026).contributions).toBeCloseTo(3_600, 6);
    expect(giaYear(p, 2026).closing).toBeCloseTo(100_000 - 2_880, 6);
    expect(annYear(p, 2026).capitalGainsTax ?? 0).toBe(0);
  });

  it('the most that gets tax relief is what’s left after other relief at source contributions', () => {
    const own = {
      id: 'c1', personId: 'p1', assetId: 'sipp', employmentIncomeId: null, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 20_000, employeeAmountIsNet: false,
      employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    };
    const p = runP({ ...facts([salary(30_000)]), contributions: [own] } as CaseFacts, [xfer('sipp', { amount: 'all' })]);
    // £30,000 of earnings less £20,000 gross already: £10,000 gross more, £8,000 net
    expect(potYear(p, 2026).contributions).toBeCloseTo(30_000, 6);
    expect(giaYear(p, 2026).investment!.transfers?.find((t) => t.kind === 'bed_and_sipp')?.arrives).toBeCloseTo(8_000, 6);
  });

  it('a GIA too small sells everything and contributes that, with a warning', () => {
    const p = runP(facts([salary(60_000)], 3_000, 3_000), [xfer('sipp', { amount: 8_000 })]);
    expect(potYear(p, 2026).contributions).toBeCloseTo(3_750, 6);
    expect(p.warnings).toContain('Ann Smith’s Bed and SIPP from GIA to Aviva SIPP in 2026/27 asks for £8,000.00, but only £3,000.00 is left to sell: £3,000.00 is contributed.');
  });

  it('a Bed and SIPP and a Bed and ISA from one GIA share the tax sale', () => {
    const p = runP(facts([salary(60_000)], 100_000, 50_000, [isa]), [xfer('sipp', { amount: 8_000 }), xfer('isa', { amount: 20_000 })]);
    const out = giaYear(p, 2026).investment!.transfers!.filter((t) => t.direction === 'out');
    expect(out.map((t) => t.kind).sort()).toEqual(['bed_and_isa', 'bed_and_sipp']);
    // shared by gain: £4,000 and £10,000
    const [sipp, isaOut] = [out.find((t) => t.kind === 'bed_and_sipp')!, out.find((t) => t.kind === 'bed_and_isa')!];
    expect(sipp.soldForTax! / isaOut.soldForTax!).toBeCloseTo(0.4, 6);
    expect(giaYear(p, 2026).closing).toBeGreaterThan(0);
  });
});
