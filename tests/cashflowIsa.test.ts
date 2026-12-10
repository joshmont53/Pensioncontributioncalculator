import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, formatViolations, investmentAssetId, project, InvestmentSaveSchema,
  type CaseFacts, type InvestmentFacts, type InvestmentSaleFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-167: stocks and shares ISAs. The same growth, charges, yield and sales as a general investment account, but
// tax-free: the yield isn't dividend income, and a sale makes no capital gain. One owner; no base cost.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const ID = '00000000-0000-4000-8000-000000000001';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const salary = (amount: number): ProjectIncome => ({
  id: 'salary', personId: 'p1', incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const account = (id: string, wrapper: 'gia' | 'isa', over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
  id, name: `${wrapper.toUpperCase()} ${id}`, wrapper, value: 100_000, valueAsAt: '2026-06-01', growthRate: 0.05, annualCharge: null,
  baseCost: wrapper === 'isa' ? 0 : 60_000, yieldRate: 0.03, incomeTreatment: 'distribute', owners: [{ personId: 'p1', share: 1 }], ...over,
});
const sale = (investmentId: string, year: number, params: Partial<InvestmentSaleFacts['params']>): ScenarioChoice => ({
  id: `sale-${investmentId}`, eventType: 'investment_sale', statePensionId: null, dbPensionId: null, investmentId, triggerKind: 'tax_year', triggerValue: year,
  params: { sell: 'amount', amount: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
});
const run = (investments: InvestmentFacts[], incomes: ProjectIncome[] = [], events: ScenarioChoice[] = [], over: Partial<CaseFacts> = {}): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
    profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes, investments, ...over,
  };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const who = (p: Projection, y: number, pid = 'p1') => yr(p, y).people.find((x) => x.personId === pid)!;

describe('a stocks and shares ISA in the projection', () => {
  it('its yield is tax-free income, not dividends; a GIA’s is taxed', () => {
    // £100,000 with a 3% yield paid out: £3,000; on £60,000 of pay a GIA’s £3,000 is dividends over the £500 allowance
    const isa = who(run([account('i', 'isa')], [salary(60_000)]), 2026);
    const none = who(run([], [salary(60_000)]), 2026);
    const gia = who(run([account('g', 'gia')], [salary(60_000)]), 2026);
    expect(isa.tax).toBeCloseTo(none.tax, 9);
    expect(isa.grossIncome).toBeCloseTo(none.grossIncome + 3_000, 9);
    expect(isa.taxDetail!.dividendTax).toBeUndefined();
    expect(gia.taxDetail!.dividendTax!.dividendIncome).toBeCloseTo(3_000, 9);
    expect(gia.tax).toBeGreaterThan(isa.tax);
    const l = yr(run([account('i', 'isa')], [salary(60_000)]), 2026).lines.find((x) => x.id === '2026:income:isa-income:i:p1')!;
    expect(l.label).toBe('ISA income: ISA i');
    expect(l.amount).toBeCloseTo(3_000, 9);
    expect(l.explanation).toContain('Tax-free (stocks and shares ISA)');
  });

  it('a sale: the proceeds to the cash reserve, no capital gain, no CGT', () => {
    const p = run([account('i', 'isa', { yieldRate: 0, growthRate: 0 })], [salary(60_000)], [sale('i', 2026, { amount: 40_000 })]);
    const a = yr(p, 2026).assets.find((x) => x.assetId === investmentAssetId('i'))!;
    expect(a).toMatchObject({ opening: 100_000, transfersOut: 40_000, closing: 60_000 });
    expect(yr(p, 2026).assets.find((x) => x.assetId === cashReserveId('p1'))!.transfersIn).toBeGreaterThanOrEqual(40_000);
    expect(who(p, 2026).capitalGains).toBeUndefined();
    expect(who(p, 2026).capitalGainsTax).toBeUndefined();
    expect(who(p, 2026).isaSales).toEqual([{ investmentId: 'i', assetId: investmentAssetId('i'), saleId: 'sale-i', amount: 40_000, charge: 0 }]);
    expect(yr(p, 2026).lines.find((x) => x.id === `2026:asset:${investmentAssetId('i')}:sale:sale-i`)!.explanation).toContain('Tax-free (stocks and shares ISA): no capital gain.');
    // the same sale from a GIA (cost £60,000): £24,000 of cost, a £16,000 gain, taxed
    const g = run([account('g', 'gia', { yieldRate: 0, growthRate: 0 })], [salary(60_000)], [sale('g', 2026, { amount: 40_000 })]);
    expect(who(g, 2026).capitalGains![0].gain).toBeCloseTo(16_000, 9);
    expect(who(g, 2026).capitalGainsTax).toBeGreaterThan(0);
  });

  it('reinvested income stays in the account, tax-free', () => {
    const p = run([account('i', 'isa', { incomeTreatment: 'reinvest' })], [salary(60_000)]);
    const a = yr(p, 2026).assets.find((x) => x.assetId === investmentAssetId('i'))!;
    // 5% total return, the 3% yield part of it: £105,000, nothing paid out
    expect(a.closing).toBeCloseTo(105_000, 9);
    expect(a.withdrawals).toBe(0);
    expect(who(p, 2026).taxDetail!.dividendTax).toBeUndefined();
  });

  it('on death it passes to the surviving client, still tax-free', () => {
    const p = run([account('i', 'isa', { incomeTreatment: 'reinvest' })], [], [], { people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 62 }, { personId: 'p2', ageAtDeath: 90 }] });
    const died = p.years.find((y) => y.lines.some((l) => l.id.includes(`${investmentAssetId('i')}:share-passes:p1`)))!;
    expect(died.lines.find((l) => l.id.includes(':share-passes:p1'))!.explanation).toContain('the ISA passes to Bob Smith and stays tax-free');
    const next = yr(p, died.year + 1);
    expect(next.assets.find((x) => x.assetId === investmentAssetId('i'))!.investment!.owners).toEqual([{ personId: 'p2', share: 1 }]);
    expect(next.lines.find((l) => l.id === `${died.year + 1}:income:isa-income:i:p2`)).toBeDefined();
    expect(next.people.find((x) => x.personId === 'p2')!.taxDetail?.dividendTax).toBeUndefined();
  });
});

describe('saving an ISA', () => {
  const base = { caseId: ID, clientId: ID, name: 'Vanguard ISA', value: 50_000, valueAsAt: '2026-06-01', owners: [{ personId: ID, share: 1 }] };
  it('has no base cost: it’s saved as 0', () => {
    const r = InvestmentSaveSchema.safeParse({ ...base, wrapper: 'isa' });
    expect(r.success && r.data.baseCost).toBe(0);
    expect(InvestmentSaveSchema.parse({ ...base, wrapper: 'isa', baseCost: 30_000 }).baseCost).toBe(0);
  });
  it('a GIA still needs its base cost', () => {
    const r = InvestmentSaveSchema.safeParse({ ...base, wrapper: 'gia' });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.message)).toContain('Enter the base cost');
  });
  it('one owner', () => {
    const r = InvestmentSaveSchema.safeParse({ ...base, wrapper: 'isa', owners: [{ personId: ID, share: 0.5 }, { personId: '00000000-0000-4000-8000-000000000002', share: 0.5 }] });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.message)).toContain('An ISA has one owner');
  });
});
