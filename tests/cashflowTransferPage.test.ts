import { describe, expect, it } from 'vitest';
import type { Bond, CashAccount, DcPension, Investment, Person, ScenarioEvent, TransferParams } from '@calc/core/cashflow';
import {
  amountText, copiedTo, copyCheck, costsText, happenTerms, notesText, pairKind, planMeta, transferPlans, transferRows, whatHappens,
  type CasePlans, type PairKind, type TransferPlan,
} from '../src/app/cashflow/transferPage';

// FAT-189: the Transfers page's logic, on the board's household (Ann and Bob, Base and two other scenarios).

const ANN = 'ann';
const BOB = 'bob';
const BASE = 'base';
const EARLY = 'early';
const one = (personId: string) => [{ personId, share: 1 }];
const joint = [{ personId: ANN, share: 0.5 }, { personId: BOB, share: 0.5 }];
const people = [
  { id: ANN, firstName: 'Ann', isClient: true },
  { id: BOB, firstName: 'Bob', isClient: true },
] as Person[];

const dc = (id: string, provider: string, personId: string, fundValue: number, more: Partial<DcPension> = {}) =>
  ({ id, provider, personId, fundValue, scenarioId: null, tfcRate: null, protectedPensionAge: null, hasGuaranteedAnnuityRate: false, ...more }) as DcPension;
const inv = (id: string, name: string, wrapper: Investment['wrapper'], owners: Investment['owners'], value: number, more: Partial<Investment> = {}) =>
  ({ id, name, wrapper, owners, value, baseCost: 0, scenarioId: null, ...more }) as Investment;
const cash = (id: string, name: string, owners: CashAccount['owners'], balance: number, more: Partial<CashAccount> = {}) =>
  ({ id, name, owners, balance, isCashIsa: false, scenarioId: null, ...more }) as CashAccount;
const bond = (id: string, name: string, owners: Bond['owners'], value: number, more: Partial<Bond> = {}) =>
  ({ id, name, owners, value, premiums: [], scenarioId: null, ...more }) as unknown as Bond;

const all: CasePlans = {
  dcPensions: [
    dc('annwp', 'Ann’s workplace pension', ANN, 150_000),
    dc('bobsipp', 'Bob’s SIPP', BOB, 110_000),
    dc('annsipp', 'Ann’s SIPP', ANN, 0, { scenarioId: EARLY }),
  ],
  investments: [
    inv('annisa', 'Ann’s stocks and shares ISA', 'isa', one(ANN), 30_000),
    inv('bobgia', 'Bob’s general account', 'gia', one(BOB), 30_000, { baseCost: 22_000 }),
    inv('bobvct', 'Bob’s VCT', 'vct', one(BOB), 20_000),
    inv('bobisa', 'Bob’s stocks and shares ISA', 'isa', one(BOB), 0, { scenarioId: BASE }),
  ],
  cashAccounts: [cash('jsav', 'Joint savings', joint, 25_000), cash('cur', 'Current account', joint, 15_000)],
  bonds: [bond('jbond', 'Joint onshore bond', joint, 100_000), bond('newbond', 'New joint bond', joint, 0, { scenarioId: BASE })],
};
const base = transferPlans(all, BASE);
const plan = (id: string) => base.find((p) => p.id === id)!;
const kindOf = (a: string, b: string) => pairKind(plan(a), plan(b), base, people, 'Base');

describe('the plans a scenario sees', () => {
  it('lists pensions, investments, cash and bonds, the case’s own before new ones, never another scenario’s', () => {
    expect(base.map((p) => p.id)).toEqual(['annwp', 'bobsipp', 'annisa', 'bobgia', 'bobvct', 'bobisa', 'jsav', 'cur', 'jbond', 'newbond']);
    expect(transferPlans(all, EARLY).map((p) => p.id)).toContain('annsipp');
  });

  it('describes each one as the board does', () => {
    expect(planMeta(plan('annwp'), people)).toBe('Pension · Ann · £150,000');
    expect(planMeta(plan('jsav'), people)).toBe('Cash · Joint · £25,000');
    expect(planMeta(plan('bobisa'), people)).toBe('ISA · Bob · new');
    expect(planMeta(plan('bobisa'), people, null)).toBe('ISA · Bob');
  });
});

describe('the kind of each move, or why not', () => {
  const label = (a: string, b: string) => { const k = kindOf(a, b); return 'no' in k ? k.no : k.label; };

  it('names the allowed moves', () => {
    expect(label('bobgia', 'bobisa')).toBe('Bed and ISA');
    expect(label('bobgia', 'bobsipp')).toBe('Bed and SIPP');
    expect(label('jsav', 'annisa')).toBe('Pay into an ISA');
    expect(label('jsav', 'cur')).toBe('Cash to cash');
    expect(label('jbond', 'newbond')).toBe('Bond to bond');
    expect((kindOf('jbond', 'newbond') as PairKind).method).toBe('surrender');
    expect(label('annisa', 'bobisa')).toBe('An ISA moves only to the same person’s ISA');
  });

  it('pension to pension only for the same person', () => {
    const ann2 = transferPlans(all, EARLY);
    const k = pairKind(ann2.find((p) => p.id === 'annwp')!, ann2.find((p) => p.id === 'annsipp')!, ann2, people, 'Early');
    expect('no' in k ? k.no : k.label).toBe('Pension transfer');
    expect(label('annwp', 'bobsipp')).toBe('Only into a pension of the same person');
  });

  it('gives the board’s reasons', () => {
    expect(label('bobvct', 'bobisa')).toBe('Nothing moves out of a VCT, EIS or SEIS');
    expect(label('bobgia', 'annisa')).toBe('The ISA must belong to someone who owns the general account');
    expect(label('bobgia', 'annwp')).toBe('The pension must belong to someone who owns the general account');
    expect(label('jsav', 'bobgia')).toBe('Not allowed: a cash account to a general account');
    expect(label('annwp', 'annisa')).toBe('Not allowed: a pension to an ISA');
    expect(label('jbond', 'jsav')).toBe('Not allowed: a bond to a cash account');
  });
});

const params = (p: Partial<TransferParams> = {}): TransferParams => ({
  amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null, ...p,
});
const ev = (id: string, assetId: string, targetAssetId: string, year: number, p: Partial<TransferParams> = {}, scenarioId = BASE) =>
  ({ id, caseId: 'case', scenarioId, eventType: 'transfer', personId: null, assetId, targetAssetId, triggerKind: 'tax_year', triggerValue: year, params: params(p) }) as unknown as ScenarioEvent;

describe('a transfer as a row', () => {
  it('says how much moves, its costs and its notes', () => {
    const bed = kindOf('bobgia', 'bobisa') as PairKind;
    expect(amountText(params({ amount: 20_000 }), bed)).toBe('£20,000, net');
    expect(amountText(params(), bed)).toBe('The rest of the ISA allowance');
    expect(amountText(params(), kindOf('bobgia', 'bobsipp') as PairKind)).toBe('The most that gets tax relief');
    expect(amountText(params({ method: 'surrender' }), kindOf('jbond', 'newbond') as PairKind)).toBe('All of it, surrendered');
    expect(costsText(params())).toBe('None');
    expect(costsText(params({ exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 500 }, feeFrom: 'cash' }))).toBe('2% exit charge; £500 adviser fee from cash');
    expect(notesText(params({ monthsOutOfMarket: 3 }), { form: 'pension', label: 'Pension transfer', why: '' })).toBe('3 months out of the market; contributions follow');
    expect(notesText(params({ method: 'surrender', segments: 20 }), kindOf('jbond', 'newbond') as PairKind)).toBe('20 segments in the new bond');
  });

  it('lists the scenario’s transfers by year, with the projection’s warnings about each', () => {
    const events = [ev('b', 'jsav', 'annisa', 2027, { amount: 5_000 }), ev('a', 'bobgia', 'bobisa', 2026, { amount: 20_000 }), ev('x', 'cur', 'jsav', 2026, {}, EARLY)];
    const rows = transferRows(events, base, people, { id: BASE, name: 'Base' }, (y) => (y === 2026 ? ['The transfer from Bob’s general account to Bob’s stocks and shares ISA in 2026/27 isn’t used.', 'Something else'] : []));
    expect(rows.map((r) => r.event.id)).toEqual(['a', 'b']);
    expect(rows[0]).toMatchObject({
      fromName: 'Bob’s general account', fromMeta: 'General account · Bob · £30,000', toName: 'Bob’s stocks and shares ISA', toMeta: 'ISA · Bob',
      newText: 'New in Base', kind: 'Bed and ISA', amount: '£20,000, net', when: '2026/27', costs: 'None',
    });
    expect(rows[0].warnings).toHaveLength(1);
    expect(rows[1]).toMatchObject({ kind: 'Pay into an ISA', newText: null, warnings: [] });
  });
});

describe('what happens', () => {
  const terms = { cgtExempt: 3_000, cgtBasic: 0.18, cgtHigher: 0.24, isaLimit: 20_000, basicRate: 0.2 };
  const happen = (a: string, b: string, p: Partial<TransferParams>, plans: TransferPlan[] = base) =>
    whatHappens(plans.find((x) => x.id === a)!, plans.find((x) => x.id === b)!, pairKind(plans.find((x) => x.id === a)!, plans.find((x) => x.id === b)!, plans, people, 'Base') as PairKind, params(p), 2026, terms, people);

  it('Bed and ISA: the sale, its gain and tax, and the allowance used', () => {
    const { lines, warnings } = happen('bobgia', 'bobisa', { amount: 20_000 });
    expect(lines[0]).toMatch(/^Sells about £2\d,\d{3} of Bob’s general account on 6 April 2026: a gain of about £\d,\d{3}\.$/);
    expect(lines[1]).toContain('after the £3,000 annual exempt amount');
    expect(lines[2]).toBe('£20,000 goes into Bob’s stocks and shares ISA, using £20,000 of Bob’s £20,000 ISA allowance for 2026/27.');
    expect(warnings).toEqual([]);
  });

  it('warns when there isn’t enough to sell', () => {
    const { warnings } = happen('bobgia', 'bobisa', { amount: 40_000 });
    expect(warnings[0]).toMatch(/^Only £30,000 is in Bob’s general account, so that is all that is sold/);
    expect(warnings[1]).toBe('Over the £20,000 ISA allowance: only what is left of it goes in.');
  });

  it('a pension transfer: what moves, what arrives and what is lost', () => {
    const early = transferPlans(all, EARLY);
    const { lines, warnings } = happen('annwp', 'annsipp', { adviserFee: { basis: 'rate', value: 0.01 } }, early);
    expect(lines).toEqual([
      'All of Ann’s workplace pension moves on 6 April 2026, crystallised and uncrystallised parts separately. No tax.',
      '£148,500 arrives in Ann’s SIPP (at today’s value, less a £1,500 fee).',
      'Contributions to Ann’s workplace pension go to Ann’s SIPP from that year. Its drawdown plans stop, with a note.',
      'Ann’s workplace pension has no protected tax-free cash, protected pension age or guaranteed annuity rate, so nothing is lost.',
    ]);
    expect(warnings).toEqual([]);
  });

  it('a bond surrender and cash into an ISA', () => {
    expect(happen('jbond', 'newbond', { method: 'surrender', segments: 20 }).lines[1]).toBe('The proceeds become a new premium in New joint bond with 20 segments and its own allowance for tax-deferred withdrawals.');
    const pay = happen('jsav', 'annisa', { amount: 5_000 });
    expect(pay.lines).toEqual(['£5,000 from Joint savings is paid into Ann’s stocks and shares ISA, using that much of Ann’s £20,000 ISA allowance for 2026/27.']);
    expect(pay.warnings).toEqual(['Joint account: only Ann’s share is paid in.']);
  });

  it('reads its tax figures from Settings', () => {
    const t = happenTerms(2026, [], 'case', BASE);
    for (const v of Object.values(t)) expect(Number.isFinite(v) && v > 0).toBe(true);
  });
});

describe('copying to another scenario', () => {
  it('needs both plans in that scenario', () => {
    expect(copyCheck(ev('a', 'jsav', 'annisa', 2026), all, { name: 'Base' }, { id: EARLY })).toEqual({ ok: true });
    expect(copyCheck(ev('a', 'bobgia', 'bobisa', 2026), all, { name: 'Base' }, { id: EARLY }))
      .toEqual({ ok: false, reason: 'Bob’s stocks and shares ISA is new in Base, so it isn’t in this scenario' });
  });

  it('saves the same transfer in the other scenario', () => {
    const c = copiedTo(ev('a', 'jsav', 'annisa', 2026, { amount: 5_000 }), EARLY);
    expect(c).toMatchObject({ scenarioId: EARLY, assetId: 'jsav', targetAssetId: 'annisa', triggerValue: 2026, eventType: 'transfer' });
    expect('id' in c).toBe(false);
  });
});
