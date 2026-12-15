import { describe, expect, it } from 'vitest';
import { allocate, orderFor, orderForCustom, tieBreak, type FundingCandidate, type FundingPerson } from '@calc/core/cashflow';

// FAT-113, FAT-114: sharing a year's shortfall between the plans (docs/cashflow/shortfall-rules.md §2 to §6).
// 2026/27 rUK figures: £12,570 allowance, basic rate to £50,270, higher to £125,140.
const person = (personId: string, otherTaxable: number, extra: Partial<FundingPerson> = {}): FundingPerson => ({
  personId, otherTaxable, personalAllowance: 12_570, basicRateTop: 50_270,
  rates: [[0, 0], [12_570, 0.2], [50_270, 0.4], [125_140, 0.45]], aeaLeft: 3_000, cgtRate: 0.18, shortfall: 0, ...extra,
});
const ann = person('ann', 10_000, { shortfall: 5_000 });
const bob = person('bob', 30_000);
const cash = (planId: string, available: number, owner = 'ann'): FundingCandidate => ({ planId, kind: 'cash', name: planId, owners: [{ personId: owner, share: 1 }], available });
const isa = (planId: string, available: number, owner = 'ann', yieldIncome = 0): FundingCandidate => ({ planId, kind: 'isa', name: planId, owners: [{ personId: owner, share: 1 }], available, yieldIncome });
const gia = (planId: string, available: number, gainShare: number, owner = 'ann', yieldIncome = 0): FundingCandidate => ({ planId, kind: 'gia', name: planId, owners: [{ personId: owner, share: 1 }], available, gainShare, yieldIncome });
const pot = (planId: string, owner: string, crystallised: number, uncrystallised: number, taxFreeShare = 0.25): FundingCandidate => ({
  planId, kind: 'pension', name: planId, owners: [{ personId: owner, share: 1 }], available: crystallised + uncrystallised, pension: { crystallised, uncrystallised, taxFreeShare },
});
const bond = (planId: string, available: number, allowance: number, gainShare: number, owner = 'ann'): FundingCandidate => ({ planId, kind: 'bond', name: planId, owners: [{ personId: owner, share: 1 }], available, bond: { allowance, gainShare } });
const by = (r: ReturnType<typeof allocate>) => Object.fromEntries(r.draws.map((d) => [d.planId, d.yieldTaken > 0 ? { gross: d.gross, yield: d.yieldTaken } : d.gross]));

describe('tie-break (§3)', () => {
  it('the person with the larger shortfall first, joint plans with their first owner, then by name', () => {
    const joint: FundingCandidate = { ...cash('Joint savings', 1), owners: [{ personId: 'ann', share: 0.5 }, { personId: 'bob', share: 0.5 }] };
    const order = tieBreak([cash('Z Bob', 1, 'bob'), cash('B Ann', 1), joint, cash('A Ann', 1)], [bob, ann]).map((c) => c.name);
    expect(order).toEqual(['A Ann', 'B Ann', 'Joint savings', 'Z Bob']);
    // Bob short instead: his plans and the joint one come first
    expect(tieBreak([cash('Z Bob', 1, 'bob'), cash('A Ann', 1), joint], [{ ...bob, shortfall: 9 }, { ...ann, shortfall: 0 }]).map((c) => c.name)).toEqual(['Joint savings', 'Z Bob', 'A Ann']);
  });
});

describe('Standard order (§2)', () => {
  const plans = [cash('Savings', 2_000), pot('Ann pension', 'ann', 0, 100_000), gia('Ann GIA', 50_000, 0.5), isa('Ann ISA', 20_000)];

  it('cash, then pension up to the allowance left, then the GIA up to the exempt amount, then the ISA', () => {
    const r = allocate(30_000, orderFor('tax_efficient', plans, [ann]), [ann], 'tax_efficient');
    // allowance left £2,570 of taxable: an UFPLS of £3,426.67 (three quarters taxable), all net
    // GIA: a gain of half each £, £3,000 exempt: £6,000 sold, no tax
    // ISA: the rest, £30,000 − 2,000 − 3,426.67 − 6,000 = £18,573.33
    expect(r.left).toBeCloseTo(0, 6);
    const d = by(r);
    expect(d.Savings).toBeCloseTo(2_000, 6);
    expect(d['Ann pension']).toBeCloseTo(2_570 / 0.75, 6);
    expect(d['Ann GIA']).toBeCloseTo(6_000, 6);
    expect(d['Ann ISA']).toBeCloseTo(30_000 - 2_000 - 2_570 / 0.75 - 6_000, 6);
  });

  it('past the ISA: the rest of the GIA, its gain taxed, then pension within the basic rate band', () => {
    const r = allocate(80_000, orderFor('tax_efficient', plans, [ann]), [ann], 'tax_efficient');
    const d = by(r);
    expect(d['Ann ISA']).toBeCloseTo(20_000, 6);
    // the GIA's other £44,000: half gain at 18%, 91p a £1 → £40,040 net
    expect(d['Ann GIA']).toBeCloseTo(50_000, 6);
    // still to pay: 80,000 − 2,000 − 3,426.67 − 6,000 − 20,000 − 40,040 = 8,533.33, from the pension at 1 − 0.75 × 20% = 85p a £1
    expect(d['Ann pension']).toBeCloseTo(2_570 / 0.75 + (80_000 - 2_000 - 2_570 / 0.75 - 6_000 - 20_000 - 40_040) / 0.85, 4);
    expect(r.left).toBeCloseTo(0, 6);
  });

  it('crystallised money first, all of it taxable', () => {
    const r = allocate(5_000, orderFor('tax_efficient', [pot('P', 'ann', 1_000, 50_000)], [ann]), [ann], 'tax_efficient');
    // £1,000 crystallised (taxable, within the allowance), then UFPLS: £1,570 of allowance left = £2,093.33 gross;
    // then the basic rate band at 85p: (5,000 − 1,000 − 2,093.33) / 0.85
    expect(by(r).P).toBeCloseTo(1_000 + 1_570 / 0.75 + (5_000 - 1_000 - 1_570 / 0.75) / 0.85, 4);
  });

  it('bonds: within the 5% allowance first, untaxed; above it, the gain taxed at the owner’s rate', () => {
    const r = allocate(10_000, orderFor('tax_efficient', [bond('Bond', 100_000, 5_000, 0.3, 'bob')], [bob]), [bob], 'tax_efficient');
    // £5,000 within; then 30% gain at Bob's 20%: 94p a £1
    expect(by(r).Bond).toBeCloseTo(5_000 + 5_000 / 0.94, 4);
  });

  it('what nothing can pay is left', () => {
    const r = allocate(10_000, orderFor('tax_efficient', [cash('Savings', 4_000)], [ann]), [ann], 'tax_efficient');
    expect(r.left).toBeCloseTo(6_000, 6);
  });

  it('a general account sale that starts within the CGT exempt amount is taxed on the part past it (FAT-117)', () => {
    // Custom, the general account first, all of it: half of each £1 is gain; the first £6,000 uses the £3,000 exempt
    // amount, the rest is taxed at 18% (9p a £1): £6,000 + 0.91 × (S − £6,000) = £30,000, so S = £32,373.63
    const r = allocate(30_000, orderForCustom([{ planId: 'GIA', limit: 'all' }], [gia('GIA', 40_000, 0.5)], [ann]), [ann], 'custom');
    expect(by(r).GIA).toBeCloseTo(32_373.63, 2);
    expect(r.steps[0].net).toBeCloseTo(30_000, 6);
    expect(r.steps[0].gain).toBeCloseTo(16_186.81, 2);
    expect(r.left).toBeCloseTo(0, 6);
  });
});

describe('the other strategies', () => {
  const plans = [cash('Savings', 1_000), pot('Ann pension', 'ann', 0, 100_000), isa('Ann ISA', 5_000, 'ann', 300), gia('Ann GIA', 10_000, 0, 'ann', 400)];
  it('ISA First takes the ISA before the pension', () => {
    expect(by(allocate(5_000, orderFor('isa_first', plans, [ann]), [ann], 'isa_first'))).toEqual({ Savings: 1_000, 'Ann ISA': 4_000 });
  });
  it('Pension First takes the pension after cash', () => {
    expect(Object.keys(by(allocate(3_000, orderFor('pension_first', plans, [ann]), [ann], 'pension_first')))).toEqual(['Savings', 'Ann pension']);
  });
  it('Natural Yield pays out the yield before any capital', () => {
    const d = by(allocate(1_500, orderFor('natural_yield', plans, [ann]), [ann], 'natural_yield'));
    expect(d).toEqual({ Savings: 1_000, 'Ann GIA': { gross: 0, yield: 400 }, 'Ann ISA': { gross: 0, yield: 100 } });
  });
  it('Custom follows the list, plan by plan, with its limits', () => {
    const lines = orderForCustom([{ planId: 'Ann ISA', limit: 'all' }, { planId: 'gone', limit: 'all' }, { planId: 'Savings', limit: 'all' }], plans, [ann]);
    expect(by(allocate(5_500, lines, [ann], 'custom'))).toEqual({ 'Ann ISA': 5_000, Savings: 500 });
  });
  it('Custom with no list yet is the Standard order', () => {
    expect(orderForCustom([], plans, [ann])).toEqual(orderFor('tax_efficient', plans, [ann]));
  });
  it('Custom: a plan not on the list (added since) comes at the end, all of it, in the tie-break order', () => {
    const lines = orderForCustom([{ planId: 'Ann ISA', limit: 'all' }], plans, [ann]);
    expect(lines.map((l) => `${l.candidate.planId}:${l.limit}`)).toEqual(['Ann ISA:all', 'Ann GIA:all', 'Ann pension:all', 'Savings:all']);
  });
});

describe('Equalised (§2)', () => {
  it('the lower taxable income draws first, until the two are level, then both evenly', () => {
    const a = person('ann', 5_000);
    const b = person('bob', 8_000);
    const lines = orderFor('equalised', [pot('Ann pot', 'ann', 50_000, 0), pot('Bob pot', 'bob', 50_000, 0)], [a, b]);
    const r = allocate(5_000, lines, [a, b], 'equalised');
    const d = by(r);
    // Ann takes £3,000 to reach Bob's £8,000; the other £2,000 is shared, £1,000 each; all within their allowances
    expect(d['Ann pot']).toBeCloseTo(4_000, 0);
    expect(d['Bob pot']).toBeCloseTo(1_000, 0);
    expect(r.left).toBeCloseTo(0, 6);
  });

  it('levels the two taxable incomes to the penny, not to within £1 (FAT-117)', () => {
    const a = person('ann', 0);
    const b = person('bob', 30_000);
    // uncrystallised pots: each £1 of taxable income raises more than £1 net, so the lower income closes most of the gap each round
    const lines = orderFor('equalised', [pot('Ann pot', 'ann', 0, 200_000), pot('Bob pot', 'bob', 0, 200_000)], [a, b]);
    const r = allocate(40_000, lines, [a, b], 'equalised');
    const taxable = (id: string) => r.steps.filter((x) => x.planId === id).reduce((t, x) => t + (x.taxable ?? 0), 0);
    expect(0 + taxable('Ann pot')).toBeCloseTo(30_000 + taxable('Bob pot'), 2);
    expect(r.left).toBeCloseTo(0, 6);
  });
});
