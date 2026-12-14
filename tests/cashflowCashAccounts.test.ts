import { describe, expect, it } from 'vitest';
import {
  cashAccountAssetId, cashReserveId, checkInvariants, formatViolations, passShare, project,
  type CaseFacts, type CashAccountFacts, type OverrideRow, type ProjectIncome, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';
import { NO_CASH_BELOW_FLOORS, NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-73: cash accounts. Interest on the balance at 6 April, at the account's
// own rate or the cash interest setting (3% from 2026/27), stays in the
// account; each owner's share is their savings income, taxed by FAT-72's
// rules (or tax-free in a cash ISA). Every figure is worked by hand from the
// shipped settings: personal allowance £12,570, basic rate band £37,700,
// starting rate band £5,000 at 0%, savings allowance £1,000/£500/£0, savings
// rates 20/40/45% in 2026/27 and 24/44/49% in 2027/28.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const salary = (personId: string, amount: number): ProjectIncome => ({
  id: `salary-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const account = (id: string, balance: number, over: Partial<CashAccountFacts> = {}): CashAccountFacts => ({
  id, name: `Account ${id}`, accountType: 'easy_access', balance, valueAsAt: '2026-06-01', interestRate: null, isCashIsa: false,
  owners: [{ personId: 'p1', share: 1 }], ...over,
});
const facts = (cashAccounts: CashAccountFacts[], incomes: ProjectIncome[] = [], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes, cashAccounts, ...over,
});
const run = (f: CaseFacts, overrides: OverrideRow[] = []): Projection => {
  const p = project(f, BASE, { overrides });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number, id: string) => y(p, year).assets.find((a) => a.assetId === cashAccountAssetId(id))!;
const who = (p: Projection, year: number, pid = 'p1') => y(p, year).people.find((x) => x.personId === pid)!;
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);
const savingsTax = (p: Projection, year: number, pid = 'p1') => who(p, year, pid).taxDetail?.savingsTax;

describe('interest', () => {
  it('on the balance at 6 April at the account’s own rate, staying in the account year after year', () => {
    // £20,000 at 4%: £800 in 2026/27, then £832 on £20,800
    const p = run(facts([account('a', 20_000, { interestRate: 0.04 })], [salary('p1', 30_000)]));
    expect(asset(p, 2026, 'a')).toMatchObject({ opening: 20_000, growth: 800, contributions: 0, withdrawals: 0, closing: 20_800, personId: 'p1', label: 'Account a' });
    expect(asset(p, 2026, 'a').cashAccount).toEqual({
      cashAccountId: 'a', accountType: 'easy_access', isCashIsa: false, interestRate: 0.04, rateSource: 'own', owners: [{ personId: 'p1', share: 1 }],
    });
    expect(asset(p, 2027, 'a')).toMatchObject({ opening: 20_800, growth: 832, closing: 21_632 });
    expect(line(p, 2026, 'income:savings-interest:a:p1')).toMatchObject({
      amount: 800, personId: 'p1', cashAccountId: 'a', label: 'Savings interest: Account a',
      explanation: '4% (the account’s own rate) on £20,000.00, the balance on 6 April. It stays in the account. Taxed as savings income.',
    });
  });

  it('at the cash interest setting when the account has no rate of its own', () => {
    const p = run(facts([account('a', 10_000)]));
    expect(asset(p, 2026, 'a')).toMatchObject({ growth: 300, closing: 10_300 });
    expect(asset(p, 2026, 'a').cashAccount).toMatchObject({ interestRate: 0.03, rateSource: 'setting' });
  });

  it('is income, but stays in the account: only the rest of net income goes to the cash reserve', () => {
    // salary £30,000 + £800 interest; interest within the £1,000 allowance, so no savings tax
    const p = run(facts([account('a', 20_000, { interestRate: 0.04 })], [salary('p1', 30_000)]));
    const me = who(p, 2026);
    expect(me.grossIncome).toBe(30_800);
    expect(savingsTax(p, 2026)).toMatchObject({ tax: 0, personalSavingsAllowance: { tier: 'basic', amount: 800 } });
    // income tax (£30,000 − £12,570) × 20% = £3,486; Class 1 × 8% = £1,394.40
    expect(me.tax).toBeCloseTo(4_880.4, 9);
    const reserve = y(p, 2026).assets.find((a) => a.assetId === cashReserveId('p1'))!;
    expect(reserve.contributions).toBeCloseTo(30_000 - 4_880.4, 9);
    expect(y(p, 2026).household.externalIncome).toBe(30_000);
  });
});

describe('tax on the interest', () => {
  it('a higher rate taxpayer: £500 allowance, the rest at 40%', () => {
    // salary £60,000 (£47,430 taxable); £50,000 at 5% = £2,500: £500 allowance, £2,000 at 40% = £800
    const p = run(facts([account('a', 50_000, { interestRate: 0.05 })], [salary('p1', 60_000)]));
    expect(savingsTax(p, 2026)).toMatchObject({ tax: 800, personalSavingsAllowance: { tier: 'higher', amount: 500 } });
    expect(line(p, 2026, 'tax:p1:savings-tax')).toMatchObject({
      amount: 800, label: 'Income tax on savings',
      explanation: 'On £2,500.00 of savings interest, taxed after other income: £500.00 in the £500.00 personal savings allowance; £2,000.00 at 40%. The personal savings allowance is £500.00 because some income reaches the higher rate.',
    });
    expect(line(p, 2026, 'tax:p1:income-tax')?.explanation).toMatch(/^On £60,000.00 of taxable income other than savings interest\./);
  });

  it('no other income: the personal allowance, the starting rate and the allowance', () => {
    // £400,000 at 5% = £20,000: £12,570 personal allowance, £5,000 at 0%, £1,000 allowance, £1,430 at 20% = £286
    // the account keeps all of it, so the tax isn't drawn from it on 6 April (FAT-113): left unpaid, as there's no other money
    const p = run(facts([account('a', 400_000, { interestRate: 0.05, keepAtLeast: 400_000 })]), [NO_CASH_BELOW_FLOORS]);
    expect(savingsTax(p, 2026)).toMatchObject({ personalAllowanceUsed: 12_570, startingRate: { amount: 5_000 }, personalSavingsAllowance: { amount: 1_000 } });
    expect(savingsTax(p, 2026)!.tax).toBeCloseTo(286, 9);
    expect(who(p, 2026).tax).toBeCloseTo(286, 9);
  });

  it('the allowance taper counts the interest', () => {
    // salary £95,000 + £10,000 interest: adjusted net income £105,000, allowance £10,070; savings £500 allowance, £9,500 at 40% = £3,800
    const p = run(facts([account('a', 200_000, { interestRate: 0.05 })], [salary('p1', 95_000)]));
    expect(who(p, 2026).taxDetail!.incomeTax.personalAllowance).toBe(10_070);
    expect(savingsTax(p, 2026)!.tax).toBeCloseTo(3_800, 9);
  });

  it('2027/28: the savings rates rise to 24%, 44% and 49%', () => {
    // salary £30,000 (£17,430 taxable). 2026/27: £5,000 interest, £1,000 allowance, £4,000 at 20% = £800.
    // 2027/28: £5,250 on £105,000, £1,000 allowance, £4,250 at 24% = £1,020. The cash interest setting at 0%, so the
    // 2026/27 surplus in the cash reserve earns nothing (FAT-109) and the account's interest is the only savings income.
    const p = run(facts([account('a', 100_000, { interestRate: 0.05 })], [salary('p1', 30_000)]), [NO_RESERVE_INTEREST]);
    expect(savingsTax(p, 2026)!.tax).toBeCloseTo(800, 9);
    expect(savingsTax(p, 2027)!.tax).toBeCloseTo(1_020, 9);
  });

  it('a cash ISA: tax-free', () => {
    const p = run(facts([account('a', 20_000, { interestRate: 0.04, isCashIsa: true })], [salary('p1', 60_000)]));
    expect(line(p, 2026, 'income:cash-isa-interest:a:p1')).toMatchObject({ amount: 800, label: 'Cash ISA interest: Account a' });
    expect(line(p, 2026, 'income:cash-isa-interest:a:p1')?.explanation).toMatch(/Tax-free \(cash ISA\)\.$/);
    expect(savingsTax(p, 2026)).toBeUndefined();
    expect(who(p, 2026).grossIncome).toBe(60_800);
  });
});

describe('joint accounts', () => {
  const both = { people: [ann, bob] };

  it('the interest is split by the owners’ shares, each taxed on their own', () => {
    // £50,000 at 4% = £2,000: Ann 60% £1,200, Bob 40% £800. Ann (salary £60,000): £500 allowance, £700 at 40% = £280.
    // Bob, no other income: his personal allowance covers it.
    const joint = account('j', 50_000, { interestRate: 0.04, owners: [{ personId: 'p1', share: 0.6 }, { personId: 'p2', share: 0.4 }] });
    const p = run(facts([joint], [salary('p1', 60_000)], both));
    expect(line(p, 2026, 'income:savings-interest:j:p1')?.amount).toBeCloseTo(1_200, 9);
    expect(line(p, 2026, 'income:savings-interest:j:p2')?.amount).toBeCloseTo(800, 9);
    expect(line(p, 2026, 'income:savings-interest:j:p1')?.explanation).toBe(
      '4% (the account’s own rate) on £50,000.00, the balance on 6 April: Ann Smith’s 60% share of £2,000.00. It stays in the account. Taxed as savings income.',
    );
    expect(savingsTax(p, 2026)!.tax).toBeCloseTo(280, 9);
    expect(savingsTax(p, 2026, 'p2')).toMatchObject({ personalAllowanceUsed: 800, tax: 0 });
    expect(asset(p, 2026, 'j').personId).toBeUndefined();
  });

  it('on a death, the share passes to the other owner; a sole account passes to the survivor', () => {
    // Ann's final year is 2027/28 (age 61); Bob lives on
    const p = run(facts(
      [account('j', 50_000, { interestRate: 0.04, owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] }), account('s', 10_000, { interestRate: 0.04 })],
      [], { ...both, profiles: [{ personId: 'p1', ageAtDeath: 61 }, { personId: 'p2', ageAtDeath: 90 }] },
    ));
    expect(asset(p, 2027, 'j').cashAccount!.owners).toEqual([{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }]);
    expect(line(p, 2027, 'asset:cash-account:j:share-passes:p1')).toMatchObject({ label: 'Ann Smith’s share of Account j passes to Bob Smith' });
    expect(asset(p, 2028, 'j').cashAccount!.owners).toEqual([{ personId: 'p2', share: 1 }]);
    expect(asset(p, 2028, 's').cashAccount!.owners).toEqual([{ personId: 'p2', share: 1 }]);
    // 2028/29: all the interest is Bob's: £50,000 × 1.04² × 4% = £2,163.20
    expect(line(p, 2028, 'income:savings-interest:j:p2')?.amount).toBeCloseTo(2_163.2, 9);
    expect(line(p, 2028, 'income:savings-interest:j:p1')).toBeUndefined();
  });

  it('passing a share on, on its own', () => {
    const live = (id: string) => id !== 'x';
    // a's half goes to b and c in proportion to their shares, 3:2
    const r = passShare([{ personId: 'a', share: 0.5 }, { personId: 'b', share: 0.3 }, { personId: 'c', share: 0.2 }], 'a', live, null)!;
    expect(r.map((o) => o.personId)).toEqual(['b', 'c']);
    expect(r[0].share).toBeCloseTo(0.6, 12);
    expect(r[1].share).toBeCloseTo(0.4, 12);
    expect(passShare([{ personId: 'a', share: 1 }], 'a', live, 'b')).toEqual([{ personId: 'b', share: 1 }]);
    expect(passShare([{ personId: 'a', share: 0.5 }, { personId: 'x', share: 0.5 }], 'a', live, 'b')).toEqual([{ personId: 'x', share: 0.5 }, { personId: 'b', share: 0.5 }]);
    expect(passShare([{ personId: 'a', share: 1 }], 'a', live, null)).toBeNull();
    expect(passShare([{ personId: 'b', share: 1 }], 'a', live, 'c')).toBeNull();
  });
});

describe('warnings', () => {
  it('a share owned by someone who isn’t a client: added to the account, not taxed', () => {
    const child = person('p3', 'Cat', { isClient: false, dateOfBirth: '2010-01-01' });
    const p = run(facts([account('j', 10_000, { owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p3', share: 0.5 }] })], [], { people: [ann, child] }));
    expect(p.warnings).toContain('Cat Smith, who isn’t a client, owns 50% of the Account j account: the interest on that share is added to the account but isn’t taxed in the projection.');
    expect(asset(p, 2026, 'j').growth).toBe(300);
    expect(line(p, 2026, 'income:savings-interest:j:p1')?.amount).toBe(150);
  });

  it('a balance dated outside the first tax year', () => {
    const p = run(facts([account('a', 10_000, { valueAsAt: '2025-12-01' })]));
    expect(p.warnings).toContain('The Account a balance is at 1 December 2025, outside 2026/27; it’s used as the balance on 6 April 2026, so update it if it has changed.');
  });
});
