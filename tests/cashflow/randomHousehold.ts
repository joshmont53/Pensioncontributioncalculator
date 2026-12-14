import {
  minAgeAtDeath,
  type BondFacts, type CaseFacts, type CashAccountFacts, type DcPensionFacts, type GiftAidFacts, type InvestmentFacts, type OtherAssetFacts,
  type ProjectIncome, type ProjectPerson, type PropertyFacts, type ScenarioChoice,
} from '@calc/core/cashflow';
import { makeLiability, makeOutgoing, makePolicy, makeStudentLoan } from './fakeRepository';

// Random households for the projection's property tests (FAT-108, FAT-112). Each holds a random mix of every kind of
// asset (DC pensions, cash including cash ISAs and Premium Bonds, investments in every wrapper, bonds, property, a
// business, car, art or other asset), with contributions, spending, and a scenario that sells, withdraws, transfers
// and pays in. withDebtsAndGifts adds mortgages, loans, student loans, gifts and protection from its own stream, so
// the FAT-108 households (and the seeds that found faults) stay as they were.

export const CASE = '00000000-0000-4000-8000-0000000000c8';
export const SCEN = '00000000-0000-4000-8000-0000000000d8';

/** mulberry32: a small seeded generator, so a failing seed can be run again. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  const chance = (p: number) => next() < p;
  const money = (lo: number, hi: number) => Math.round((lo + next() * (hi - lo)) / 100) * 100;
  const rate = (lo: number, hi: number) => Math.round((lo + next() * (hi - lo)) * 1000) / 1000;
  return { next, int, pick, chance, money, rate };
}

export interface Household { facts: CaseFacts; events: ScenarioChoice[] }

export function randomHousehold(seed: number): Household {
  const r = rng(seed);
  const couple = r.chance(0.6);
  const people: ProjectPerson[] = [];
  for (let i = 1; i <= (couple ? 2 : 1); i++) {
    people.push({
      id: `p${i}`, firstName: `Person${i}`, lastName: 'Random', dateOfBirth: `${r.int(1945, 1995)}-${String(r.int(1, 12)).padStart(2, '0')}-15`,
      sex: r.pick(['female', 'male'] as const), taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
    });
  }
  const ids = people.map((p) => p.id);
  const one = () => [{ personId: r.pick(ids), share: 1 }];
  const owners = () => (couple && r.chance(0.5) ? [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] : one());
  const valueAsAt = '2026-06-01';
  const growth = () => (r.chance(0.4) ? null : r.rate(-0.03, 0.08));
  const charge = () => (r.chance(0.5) ? null : r.rate(0, 0.015));

  const incomes: ProjectIncome[] = ids.filter(() => r.chance(0.7)).map((personId, n) => ({
    id: `job${n}`, personId, incomeType: 'employment', description: null, amount: r.money(15_000, 150_000), frequency: 'annual',
    startTaxYear: null, endTaxYear: r.chance(0.5) ? r.int(2027, 2045) : null, escalationType: r.pick(['none', 'salary'] as const), escalationRate: null,
    employment: { bonusAmount: 0 }, selfEmployment: null,
  }));

  const dcPensions: DcPensionFacts[] = Array.from({ length: r.int(0, 3) }, (_, n) => {
    const fund = r.money(0, 500_000);
    return {
      id: `dc${n}`, personId: r.pick(ids), provider: `Pot ${n}`, fundValue: fund, valueAsAt, crystallisedValue: r.chance(0.3) ? r.money(0, fund) : 0,
      growthRate: growth(), annualCharge: charge(), protectedPensionAge: null, pensionType: r.pick(['sipp', 'personal', 'workplace', 'gpp', 'ssas'] as const),
    };
  });

  const cashAccounts: CashAccountFacts[] = Array.from({ length: r.int(0, 3) }, (_, n) => {
    const kind = r.pick(['taxable', 'isa', 'pb'] as const);
    return {
      id: `cash${n}`, name: `Account ${n}`, accountType: 'easy_access', balance: r.money(0, 80_000), valueAsAt,
      interestRate: kind === 'pb' || r.chance(0.5) ? null : r.rate(0, 0.05), isCashIsa: kind === 'isa', isPremiumBonds: kind === 'pb',
      owners: kind === 'taxable' ? owners() : one(),
    };
  });

  const investments: InvestmentFacts[] = Array.from({ length: r.int(0, 4) }, (_, n) => {
    const wrapper = r.pick(['gia', 'gia', 'isa', 'lisa', 'vct', 'eis', 'seis'] as const);
    const value = r.money(1_000, 300_000);
    return {
      id: `inv${n}`, name: `Investment ${n}`, wrapper, value, valueAsAt, growthRate: growth(), annualCharge: charge(),
      baseCost: wrapper === 'gia' ? r.money(0, value * 1.2) : 0, yieldRate: r.chance(0.5) ? r.rate(0, 0.05) : 0,
      incomeTreatment: r.pick(['reinvest', 'distribute'] as const), owners: wrapper === 'gia' ? owners() : one(),
    };
  });

  const bonds: BondFacts[] = Array.from({ length: r.int(0, 2) }, (_, n) => {
    const premium = r.money(10_000, 200_000);
    return {
      id: `bond${n}`, name: `Bond ${n}`, wrapper: r.pick(['onshore_bond', 'offshore_bond'] as const), value: r.money(premium * 0.7, premium * 1.6), valueAsAt,
      growthRate: growth(), annualCharge: charge(), premiums: [{ date: `${r.int(2005, 2025)}-07-01`, amount: premium, segments: r.int(1, 100) }],
      withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: 0, owners: owners(),
    };
  });

  const properties: PropertyFacts[] = Array.from({ length: r.int(0, 2) }, (_, n) => ({
    id: `prop${n}`, name: `House ${n}`, propertyUse: n === 0 ? 'main_residence' : 'buy_to_let', value: r.money(100_000, 900_000), valueAsAt,
    growthRate: growth(), jointTenancy: false, owners: owners(), purchasePrice: r.money(50_000, 400_000), purchaseDate: '2010-04-06', purchaseCosts: 0,
    capitalImprovements: 0, residencePeriods: [],
  }));

  const otherAssets: OtherAssetFacts[] = Array.from({ length: r.int(0, 3) }, (_, n) => {
    const kind = r.pick(['business', 'car', 'art', 'other_asset'] as const);
    const projectValue = r.chance(0.6);
    return {
      id: `other${n}`, kind, name: `Asset ${n}`, value: r.money(2_000, 400_000), valueAsAt,
      growthRate: projectValue && (kind !== 'business' || r.chance(0.5)) ? r.rate(-0.15, 0.06) : null, projectValue,
      baseCost: r.chance(0.5) ? r.money(0, 200_000) : null, isWasting: (kind === 'art' || kind === 'other_asset') && r.chance(0.3),
      businessRelief: kind === 'business' && r.chance(0.5), owners: owners(),
    };
  });

  const contributions: GiftAidFacts[] = [];
  for (const dc of dcPensions) {
    if (!r.chance(0.5)) continue;
    const job = incomes.find((i) => i.personId === dc.personId);
    const method = job ? r.pick(['salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only'] as const) : 'relief_at_source';
    contributions.push({
      id: `contribution${contributions.length}`, personId: dc.personId, assetId: dc.id, employmentIncomeId: method === 'relief_at_source' ? null : job!.id,
      method, employeeBasis: method === 'employer_only' ? null : 'amount', employeeValue: method === 'employer_only' ? null : r.money(1_000, 20_000),
      employeeAmountIsNet: false, employerBasis: job && method !== 'relief_at_source' ? 'amount' : null,
      employerValue: job && method !== 'relief_at_source' ? r.money(500, 10_000) : null, frequency: 'annual', startTaxYear: null,
      endTaxYear: r.chance(0.5) ? r.int(2027, 2040) : null, escalationType: 'none', escalationRate: null,
    });
  }

  const outgoings = r.chance(0.7)
    ? [makeOutgoing({ id: CASE, clientId: CASE }, { amount: r.money(10_000, 90_000), escalationType: r.pick(['cpi', 'none'] as const) })]
    : [];

  const events: ScenarioChoice[] = [];
  let order = 0;
  const base = { statePensionId: null, dbPensionId: null, triggerKind: 'tax_year' as const };
  const add = (e: Omit<ScenarioChoice, 'id' | 'statePensionId' | 'dbPensionId' | 'sortOrder'>) =>
    events.push({ ...base, ...e, id: `e${order}`, sortOrder: order++ } as ScenarioChoice);
  const year = () => r.int(2026, 2040);

  for (const i of investments) {
    if (r.chance(0.4)) {
      const all = r.chance(0.3);
      add({ eventType: 'investment_sale', investmentId: i.id, triggerValue: year(), params: all
        ? { sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null }
        : { sell: 'amount', amount: r.money(500, 30_000), endTaxYear: r.chance(0.5) ? 2045 : null, increase: 'none', increaseRate: null } });
    }
    if (['vct', 'eis', 'seis'].includes(i.wrapper) && r.chance(0.3)) {
      add({ eventType: 'investment_subscription', investmentId: i.id, triggerValue: year(), params: { amount: r.money(1_000, 30_000), endTaxYear: null, increase: 'none', increaseRate: null, carryBack: false } });
    }
    if (['gia', 'isa'].includes(i.wrapper) && r.chance(0.3)) {
      add({ eventType: 'account_payment', targetAssetId: i.id, personId: null, triggerValue: year(), params: {
        amount: r.money(500, 25_000), frequency: r.pick(['annual', 'one_off'] as const), endTaxYear: null, increase: 'none', increaseRate: null, paidFrom: r.pick(['cash', 'surplus'] as const),
      } });
    }
  }
  for (const c of cashAccounts) {
    if (!c.isPremiumBonds && r.chance(0.3)) {
      add({ eventType: 'account_payment', targetAssetId: c.id, personId: null, triggerValue: year(), params: {
        amount: r.money(500, 20_000), frequency: 'annual', endTaxYear: r.chance(0.5) ? 2040 : null, increase: 'none', increaseRate: null, paidFrom: r.pick(['cash', 'surplus'] as const),
      } });
    }
  }
  for (const b of bonds) {
    if (r.chance(0.5)) {
      const basis = r.pick(['amount', 'premiums', 'all'] as const);
      add({ eventType: 'bond_withdrawal', bondId: b.id, triggerValue: year(), params: {
        basis, amount: basis === 'amount' ? r.money(500, 20_000) : null, rate: basis === 'premiums' ? 0.05 : null,
        endTaxYear: basis === 'all' ? null : r.chance(0.5) ? 2040 : null, increase: 'none', increaseRate: null, method: basis === 'all' ? 'across' : r.pick(['across', 'segments'] as const),
      } });
    }
  }
  for (const p of properties) {
    if (r.chance(0.3)) add({ eventType: 'property_sale', propertyId: p.id, triggerValue: year(), params: { price: r.chance(0.5) ? null : r.money(100_000, 900_000), saleCostsRate: r.chance(0.5) ? null : 0.02 } });
  }
  for (const o of otherAssets) {
    if (r.chance(0.4)) add({ eventType: 'asset_sale', assetId: o.id, triggerValue: year(), params: { price: r.chance(0.5) ? null : r.money(0, 400_000), saleCostsRate: r.chance(0.5) ? null : 0.05 } });
  }
  for (const dc of dcPensions) {
    if (!r.chance(0.6)) continue;
    const kind = r.pick(['dc_drawdown', 'dc_ufpls', 'dc_tfc_only'] as const);
    const params = kind === 'dc_drawdown'
      ? { crystallise: r.pick(['all', 'none'] as const), crystalliseAmount: null, annualIncome: r.money(1_000, 40_000), endAge: null, increase: r.pick(['none', 'cpi'] as const), increaseRate: null }
      : kind === 'dc_ufpls'
        ? { annualAmount: r.money(1_000, 30_000), endAge: r.chance(0.5) ? r.int(66, 80) : null, increase: 'none', increaseRate: null }
        : { crystallise: 'all', crystalliseAmount: null };
    add({ eventType: kind, dcPensionId: dc.id, triggerKind: 'age', triggerValue: r.int(57, 75), params });
  }
  // transfers: a pot into another pot of the same person, and an account into another account of the same kind
  const transfer = (from: string, to: string) => add({ eventType: 'transfer', assetId: from, targetAssetId: to, triggerValue: year(), params: {
    amount: r.chance(0.5) ? 'all' : r.money(1_000, 50_000), exitCharge: r.chance(0.3) ? { basis: 'rate', value: 0.01 } : null,
    adviserFee: r.chance(0.3) ? { basis: 'amount', value: 500 } : null, feeFrom: r.pick(['transfer', 'cash'] as const),
    monthsOutOfMarket: r.int(0, 3), redirectContributions: true, blockTransfer: false, method: null, segments: null,
  } });
  for (const a of dcPensions) {
    const b = dcPensions.find((x) => x !== a && x.personId === a.personId);
    if (b && r.chance(0.3)) transfer(a.id, b.id);
  }
  for (const a of investments) {
    const b = investments.find((x) => x !== a && x.wrapper === a.wrapper && a.wrapper === 'gia');
    if (b && r.chance(0.3)) transfer(a.id, b.id);
  }
  for (const a of cashAccounts) {
    const b = cashAccounts.find((x) => x !== a && !x.isPremiumBonds && !a.isPremiumBonds && x.isCashIsa === a.isCashIsa && x.owners.length === a.owners.length && x.owners[0].personId === a.owners[0].personId);
    if (b && r.chance(0.3)) transfer(a.id, b.id);
  }

  return {
    facts: {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
      // at least their age at the end of the first year, as the app requires
      profiles: people.map((p) => ({ personId: p.id, ageAtDeath: Math.max(minAgeAtDeath(p.dateOfBirth!, 2026), r.int(70, 100)) })),
      incomes, dcPensions, cashAccounts, investments, bonds, properties, otherAssets, contributions, outgoings,
    },
    events,
  };
}


/**
 * The household with debts, gifts and protection as well (FAT-112): mortgages on its properties, personal loans and
 * credit cards, student loans, gifts and inheritances received, and life cover that pays out on a death. Drawn from a
 * stream of its own, so the assets and scenario are the same as randomHousehold(seed)'s.
 */
export function withDebtsAndGifts(seed: number): Household {
  const h = randomHousehold(seed);
  const r = rng(seed + 1_000_000);
  const c = { id: CASE, clientId: CASE };
  const ids = h.facts.people.map((p) => p.id);
  const one = () => [{ personId: r.pick(ids), share: 1 }];

  const liabilities = [
    ...(h.facts.properties ?? []).filter(() => r.chance(0.6)).map((pr) => makeLiability(c, pr.owners[0].personId, {
      id: `mortgage-${pr.id}`, category: 'mortgage', name: `Mortgage on ${pr.name}`, balance: r.money(20_000, pr.value * 0.7), balanceAsAt: '2026-04-01',
      interestRate: r.rate(0.02, 0.07), securedOnAssetId: pr.id, repaymentType: r.pick(['repayment', 'interest_only'] as const),
      termEnd: `${r.int(2030, 2055)}-03-01`, monthlyPayment: null, owners: pr.owners.map((o) => ({ ...o })),
    })),
    ...Array.from({ length: r.int(0, 2) }, (_, n) => r.chance(0.5)
      ? makeLiability(c, r.pick(ids), { id: `loan${n}`, name: `Loan ${n}`, balance: r.money(1_000, 30_000), interestRate: r.rate(0.03, 0.12), monthlyPayment: r.money(100, 900), owners: one() })
      : makeLiability(c, r.pick(ids), { id: `card${n}`, category: 'credit_card', name: `Card ${n}`, balance: r.money(200, 6_000), clearedMonthly: r.chance(0.5), interestRate: r.rate(0.15, 0.3), monthlyPayment: r.money(50, 400), owners: one() })),
  ];

  // student loans for the people born from 1980
  const studentLoans = h.facts.people.filter((p) => p.dateOfBirth! >= '1980' && r.chance(0.6)).map((p, n) => makeStudentLoan(c, {
    id: `sl${n}`, personId: p.id, plan: r.pick(['plan_1', 'plan_2', 'plan_4', 'plan_5'] as const), balance: r.money(5_000, 70_000),
    firstRepaymentTaxYear: r.int(2005, 2026), firstLoanBeforeCutoff: r.chance(0.5),
  }));

  // gifts and inheritances received: money in, but not income
  const gifts: ProjectIncome[] = ids.filter(() => r.chance(0.4)).map((personId, n) => ({
    id: `gift${n}`, personId, incomeType: r.pick(['gift_received', 'inheritance_received'] as const), description: null, amount: r.money(1_000, 200_000),
    frequency: 'one_off', startTaxYear: r.int(2026, 2045), endTaxYear: null, escalationType: 'none', escalationRate: null, employment: null, selfEmployment: null,
  }));

  // life cover on each client, paid out to the survivor's cash on a death
  const protectionPolicies = ids.filter(() => r.chance(0.4)).map((personId, n) => {
    const p = makePolicy(c, personId, { coverAmount: r.money(50_000, 500_000), premiumAmount: r.money(10, 150), endDate: `${r.int(2030, 2060)}-04-01` });
    return { ...p, id: `policy${n}` };
  });

  return {
    facts: { ...h.facts, incomes: [...h.facts.incomes, ...gifts], liabilities, studentLoans, protectionPolicies },
    events: h.events,
  };
}
