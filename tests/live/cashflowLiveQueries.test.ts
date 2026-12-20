import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { describe, expect, it } from 'vitest';
import type { Database } from '../../src/app/cashflow/data/database.types';
import { RepositoryError } from '../../src/app/cashflow/data/errors';
import { createCashFlowRepository, type CashFlowRepository } from '../../src/app/cashflow/data/repository';

// Runs every repository method against the REAL Supabase API in .env (the dev
// project), signed out. The other tests use a stand-in for the database, so
// they can't tell whether PostgREST accepts the app's requests; this one can.
// That gap let an ambiguous embed (PGRST201) through in FAT-56.
//
// Signed out, every table and function refuses with "permission denied"
// (42501), and nothing is read or written. PostgREST checks the request
// first, so any other answer means the app is asking for something that
// doesn't exist or can't be resolved: an ambiguous or unknown embed
// (PGRST200/201), a missing column (42703) or table (PGRST205), or a function
// with different argument names (PGRST202).
//
// Run with: pnpm test:live (skipped in the normal test run: it needs the network).

const live = process.env.CASHFLOW_LIVE === '1';
const env = loadEnv('development', process.cwd(), 'VITE_');
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Well-formed ids that match nothing
const ID = '00000000-0000-4000-8000-00000000f001';
const ID2 = '00000000-0000-4000-8000-00000000f002';

type Calls = { [G in keyof CashFlowRepository]: { [M in keyof CashFlowRepository[G]]: () => Promise<unknown> } };

/** One call per repository method, with input that passes the app's own checks (so it reaches the API). */
const calls = (r: CashFlowRepository): Calls => ({
  clients: {
    list: () => r.clients.list({ includeArchived: true }),
    get: () => r.clients.get(ID),
    create: () => r.clients.create({ name: 'Live check' }),
    update: () => r.clients.update(ID, { name: 'Live check' }),
    archive: () => r.clients.archive(ID),
    restore: () => r.clients.restore(ID),
  },
  clientOpens: {
    list: () => r.clientOpens.list(),
    markOpened: () => r.clientOpens.markOpened(ID),
  },
  viewPreferences: {
    list: () => r.viewPreferences.list(),
    set: () => r.viewPreferences.set('facts.income', 'cards'),
  },
  people: {
    listAll: () => r.people.listAll({ includeArchived: true }),
    listByClient: () => r.people.listByClient(ID, { includeArchived: true }),
    get: () => r.people.get(ID),
    create: () => r.people.create({ clientId: ID, firstName: 'Live' }),
    update: () => r.people.update(ID, { firstName: 'Live' }),
    archive: () => r.people.archive(ID),
    restore: () => r.people.restore(ID),
  },
  relationships: {
    listByClient: () => r.relationships.listByClient(ID),
    create: () => r.relationships.create({ clientId: ID, personId: ID, relatedPersonId: ID2, relationshipType: 'spouse' }),
    update: () => r.relationships.update(ID, { notes: 'Live check' }),
    delete: () => r.relationships.delete(ID),
  },
  cases: {
    listAll: () => r.cases.listAll({ includeArchived: true }),
    listByClient: () => r.cases.listByClient(ID, { includeArchived: true }),
    get: () => r.cases.get(ID),
    create: () => r.cases.create({ clientId: ID, name: 'Live check', valuationDate: '2026-12-01', notes: 'Live check' }),
    update: () => r.cases.update(ID, { name: 'Live check' }),
    clone: () => r.cases.clone(ID, { name: 'Live check', valuationDate: '2026-12-01' }),
    archive: () => r.cases.archive(ID),
    restore: () => r.cases.restore(ID),
  },
  scenarios: {
    listAll: () => r.scenarios.listAll({ includeArchived: true }),
    listByCase: () => r.scenarios.listByCase(ID, { includeArchived: true }),
    get: () => r.scenarios.get(ID),
    create: () => r.scenarios.create({ caseId: ID, name: 'Live check' }),
    update: () => r.scenarios.update(ID, { name: 'Live check' }),
    archive: () => r.scenarios.archive(ID),
    restore: () => r.scenarios.restore(ID),
    duplicate: () => r.scenarios.duplicate(ID, { name: 'Live check' }),
    setBase: () => r.scenarios.setBase(ID),
  },
  profiles: {
    listAll: () => r.profiles.listAll(),
    listByCase: () => r.profiles.listByCase(ID),
    setAgeAtDeath: () => r.profiles.setAgeAtDeath({ caseId: ID, clientId: ID, personId: ID2, ageAtDeath: 90 }),
    setPensionAllowances: () => r.profiles.setPensionAllowances({
      caseId: ID, clientId: ID, personId: ID2, lsaUsed: 1, lsdbaUsed: 1, pensionProtection: 'ip2014', protectedAmount: 1_400_000, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: '2022-05-01', smallPotsTaken: 1,
    }),
    setSection24BroughtForward: () => r.profiles.setSection24BroughtForward({ caseId: ID, clientId: ID, personId: ID2, section24FinanceCostsBf: 1 }),
    setCapitalLossesBroughtForward: () => r.profiles.setCapitalLossesBroughtForward({ caseId: ID, clientId: ID, personId: ID2, capitalLossesBf: 1 }),
    setUnusedAnnualAllowance: () => r.profiles.setUnusedAnnualAllowance({ caseId: ID, clientId: ID, personId: ID2, unusedAa1: 1, unusedAa2: null, unusedAa3: null }),
    setAttitudeToRisk: () => r.profiles.setAttitudeToRisk({ caseId: ID, clientId: ID, personId: ID2, attitudeToRisk: 4 }),
  },
  incomes: {
    listAll: () => r.incomes.listAll(),
    listByCase: () => r.incomes.listByCase(ID),
    save: () =>
      r.incomes.save(null, {
        caseId: ID, clientId: ID, personId: ID2, incomeType: 'employment', amount: 1, frequency: 'annual', escalationType: 'salary',
        employment: { bonusAmount: 1, isDirector: false },
      }),
    delete: () => r.incomes.delete(ID),
  },
  dbPensions: {
    listAll: () => r.dbPensions.listAll(),
    listByCase: () => r.dbPensions.listByCase(ID),
    save: () => r.dbPensions.save(null, { caseId: ID, clientId: ID, personId: ID2, schemeName: 'Live check', annualPension: 1, pensionAsAt: '2026-11-01', normalRetirementAge: 65 }),
    delete: () => r.dbPensions.delete(ID),
  },
  contributions: {
    listAll: () => r.contributions.listAll(),
    listByCase: () => r.contributions.listByCase(ID),
    save: () => r.contributions.save(null, { caseId: ID, clientId: ID, personId: ID2, assetId: ID, method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 1 }),
    delete: () => r.contributions.delete(ID),
  },
  outgoings: {
    listAll: () => r.outgoings.listAll(),
    listByCase: () => r.outgoings.listByCase(ID),
    save: () => r.outgoings.save(null, {
      caseId: ID, clientId: ID, kind: 'regular', description: 'Live check', category: 'living_costs', isEssential: true, amount: 1, frequency: 'annual',
      startKind: 'now', endKind: 'never', escalationType: 'cpi',
    }),
    delete: () => r.outgoings.delete(ID),
  },
  liabilities: {
    listAll: () => r.liabilities.listAll(),
    listByCase: () => r.liabilities.listByCase(ID),
    save: () => r.liabilities.save(null, {
      caseId: ID, clientId: ID, category: 'personal_loan', name: 'Live check', balance: 1, balanceAsAt: '2026-11-01', interestRate: 0.05, monthlyPayment: 1,
      owners: [{ personId: ID2, share: 1 }],
    }),
    delete: () => r.liabilities.delete(ID),
  },
  otherAssets: {
    listAll: () => r.otherAssets.listAll(),
    listByCase: () => r.otherAssets.listByCase(ID),
    save: () => r.otherAssets.save(null, {
      caseId: ID, clientId: ID, kind: 'car', name: 'Live check', value: 1, valueAsAt: '2026-11-01', owners: [{ personId: ID2, share: 1 }],
    }),
    delete: () => r.otherAssets.delete(ID),
  },
  protectionPolicies: {
    listAll: () => r.protectionPolicies.listAll(),
    listByCase: () => r.protectionPolicies.listByCase(ID),
    save: () => r.protectionPolicies.save(null, {
      caseId: ID, clientId: ID, policyType: 'critical_illness', basis: 'single', coverAmount: 1, coverShape: 'level', endDate: '2041-03-01',
      premiumAmount: 1, premiumFrequency: 'monthly', premiumBasis: 'guaranteed', lives: [ID2],
    }),
    delete: () => r.protectionPolicies.delete(ID),
  },
  studentLoans: {
    listAll: () => r.studentLoans.listAll(),
    listByCase: () => r.studentLoans.listByCase(ID),
    save: () => r.studentLoans.save(null, { caseId: ID, clientId: ID, personId: ID2, plan: 'plan_2', balance: 1, balanceAsAt: '2026-11-01', firstRepaymentTaxYear: 2020 }),
    delete: () => r.studentLoans.delete(ID),
  },
  annuities: {
    listAll: () => r.annuities.listAll(),
    listByCase: () => r.annuities.listByCase(ID),
    save: () => r.annuities.save(null, { caseId: ID, clientId: ID, personId: ID2, provider: 'Live check', annualAmount: 1, amountAsAt: '2026-11-01' }),
    delete: () => r.annuities.delete(ID),
  },
  dcPensions: {
    listAll: () => r.dcPensions.listAll(),
    listByCase: () => r.dcPensions.listByCase(ID),
    save: () => r.dcPensions.save(null, { caseId: ID, clientId: ID, personId: ID2, provider: 'Live check', fundValue: 1, valueAsAt: '2026-11-01' }),
    delete: () => r.dcPensions.delete(ID),
  },
  cashAccounts: {
    listAll: () => r.cashAccounts.listAll(),
    listByCase: () => r.cashAccounts.listByCase(ID),
    save: () => r.cashAccounts.save(null, { caseId: ID, clientId: ID, name: 'Live check', balance: 1, valueAsAt: '2026-11-01', owners: [{ personId: ID2, share: 1 }] }),
    delete: () => r.cashAccounts.delete(ID),
  },
  scenarioFunding: {
    listAll: () => r.scenarioFunding.listAll(),
    listByCase: () => r.scenarioFunding.listByCase(ID),
    save: () => r.scenarioFunding.save(ID, { plans: [], order: [] }),
  },
  retirementAges: {
    listAll: () => r.retirementAges.listAll(),
    listByCase: () => r.retirementAges.listByCase(ID),
    set: () => r.retirementAges.set(ID, { personId: ID2, retirementAge: 60 }),
  },
  properties: {
    listAll: () => r.properties.listAll(),
    listByCase: () => r.properties.listByCase(ID),
    save: () => r.properties.save(null, { caseId: ID, clientId: ID, name: 'Live check', propertyUse: 'buy_to_let', value: 1, valueAsAt: '2026-11-01', owners: [{ personId: ID2, share: 1 }] }),
    delete: () => r.properties.delete(ID),
  },
  investments: {
    listAll: () => r.investments.listAll(),
    listByCase: () => r.investments.listByCase(ID),
    save: () => r.investments.save(null, { caseId: ID, clientId: ID, name: 'Live check', value: 1, valueAsAt: '2026-11-01', baseCost: 1, owners: [{ personId: ID2, share: 1 }] }),
    delete: () => r.investments.delete(ID),
  },
  bonds: {
    listAll: () => r.bonds.listAll(),
    listByCase: () => r.bonds.listByCase(ID),
    save: () => r.bonds.save(null, { caseId: ID, clientId: ID, name: 'Live check', wrapper: 'onshore_bond', value: 1, valueAsAt: '2026-11-01', premiums: [{ date: '2020-01-01', amount: 1 }], owners: [{ personId: ID2, share: 1 }] }),
    delete: () => r.bonds.delete(ID),
  },
  subscriptionLots: {
    listAll: () => r.subscriptionLots.listAll(),
    listByCase: () => r.subscriptionLots.listByCase(ID),
    save: () => r.subscriptionLots.save(null, { caseId: ID, assetId: ID2, subscriptionDate: '2025-01-15', amount: 1, reliefRate: 0.3, reliefAmount: null, claimTaxYear: 2024 }),
    delete: () => r.subscriptionLots.delete(ID),
  },
  scenarioEvents: {
    listAll: () => r.scenarioEvents.listAll(),
    listByCase: () => r.scenarioEvents.listByCase(ID),
    save: () => r.scenarioEvents.save(null, { caseId: ID, scenarioId: ID, eventType: 'defer_state_pension', statePensionId: ID2, params: { deferralYears: 1 } }),
    delete: () => r.scenarioEvents.delete(ID),
  },
  statePensions: {
    listAll: () => r.statePensions.listAll(),
    listByCase: () => r.statePensions.listByCase(ID),
    save: () => r.statePensions.save({ caseId: ID, clientId: ID, personId: ID2, forecastWeekly: 221.2, weeklyAsAt: '2026-11-01', deferralYears: 1 }),
    delete: () => r.statePensions.delete(ID),
  },
  overrides: {
    listAll: () => r.overrides.listAll(),
    listGlobal: () => r.overrides.listGlobal(),
    listForCase: () => r.overrides.listForCase(ID),
    create: () => r.overrides.create({ scope: 'case', caseId: ID, key: 'economic.cpi', value: 0.02 }),
    set: () => r.overrides.set({ scope: 'case', caseId: ID, key: 'economic.cpi', fromTaxYear: 2027, toTaxYear: 2028, value: 0.02, note: 'Live check' }),
    clear: () => r.overrides.clear({ scope: 'case', caseId: ID, key: 'economic.cpi', fromTaxYear: 2027, toTaxYear: 2028 }),
    update: () => r.overrides.update(ID, { value: 0.02 }),
    delete: () => r.overrides.delete(ID),
  },
});

describe.skipIf(!live)(`repository requests against the live API (${url ? new URL(url).host : 'no VITE_SUPABASE_URL'})`, () => {
  // vitest still runs a skipped describe's body to collect its tests, and
  // createClient throws without a URL (as in CI, which has no .env)
  if (!live) return;
  const repo = createCashFlowRepository(
    createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  );
  const all = calls(repo);

  it('has a call for every repository method', () => {
    const methods = (o: object) => Object.entries(o).flatMap(([g, v]) => Object.keys(v as object).map((m) => `${g}.${m}`)).sort();
    expect(methods(all)).toEqual(methods(repo));
  });

  // extra calls for request shapes a method sends besides the one above
  const extra = [
    ['outgoings.save (a gift with steps, one person\'s, FAT-100)', () => repo.outgoings.save(ID, {
      caseId: ID, clientId: ID, kind: 'gift', description: 'Live check', category: 'gifts_support', isEssential: false, amount: 1, frequency: 'annual',
      personId: ID2, startKind: 'now', endKind: 'first_death', escalationType: 'none', gift: { recipientPersonId: null, recipientName: 'Live check', treatment: 'pet' },
    })],
    ['outgoings.save (a regular item with steps, FAT-100)', () => repo.outgoings.save(ID, {
      caseId: ID, clientId: ID, kind: 'regular', description: 'Live check', category: 'living_costs', isEssential: true, amount: 1, frequency: 'monthly',
      startKind: 'now', endKind: 'never', escalationType: 'cpi', steps: [{ fromKind: 'retirement', amount: 1 }],
    })],
    ['scenarioEvents.save (a spending change, FAT-100)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'spending_change', outgoingId: ID2, triggerKind: 'tax_year', triggerValue: 2030, params: { change: 'amount', amount: 1 },
    })],
    ['liabilities.save (a joint mortgage, fixed then the base rate, offset, FAT-101)', () => repo.liabilities.save(ID, {
      caseId: ID, clientId: ID, category: 'mortgage', name: 'Live check', balance: 1, balanceAsAt: '2026-11-01', interestRate: 0.039, securedOnAssetId: ID2,
      repaymentType: 'part_and_part', interestOnlyPart: 1, termEnd: '2036-03-01', fixedUntil: '2028-06-01', reversion: 'base', reversionMargin: 0.015,
      overpayYearly: 1, ercRate: 0.03, offsetAssetId: ID2, owners: [{ personId: ID, share: 0.5 }, { personId: ID2, share: 0.5 }],
    })],
    ['scenarioEvents.save (a change to a liability, FAT-101)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'liability_change', liabilityId: ID2, triggerValue: 2030, params: { change: 'overpay', amount: 1, paidFrom: 'cash' },
    })],
    ['otherAssets.save (a joint business, projected, with a base cost and business relief, FAT-107)', () => repo.otherAssets.save(ID, {
      caseId: ID, clientId: ID, kind: 'business', name: 'Live check', value: 1, valueAsAt: '2026-11-01', growthRate: 0.03, projectValue: true, baseCost: 1,
      businessRelief: true, owners: [{ personId: ID, share: 0.5 }, { personId: ID2, share: 0.5 }],
    })],
    ['otherAssets.save (art, a wasting asset, FAT-107)', () => repo.otherAssets.save(ID, {
      caseId: ID, clientId: ID, kind: 'art', name: 'Live check', value: 1, valueAsAt: '2026-11-01', isWasting: true, owners: [{ personId: ID2, share: 1 }],
    })],
    ['cashAccounts.save (a fixed term with Keep at least and its end date, FAT-113)', () => repo.cashAccounts.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', accountType: 'fixed_term', balance: 1, valueAsAt: '2026-11-01', keepAtLeast: 1, endDate: '2029-01-01', owners: [{ personId: ID2, share: 1 }],
    })],
    ['scenarioFunding.save (plans left out, put back and kept, and a custom order, FAT-113)', () => repo.scenarioFunding.save(ID, {
      plans: [{ assetId: ID, excluded: true }, { assetId: ID2, putBack: true, keepAtLeast: 1 }],
      order: [{ assetId: ID, drawLimit: 'cgtExempt' }, { assetId: ID2 }],
    })],
    ['retirementAges.set (removing one, FAT-199)', () => repo.retirementAges.set(ID, { personId: ID2, retirementAge: null })],
    ['incomes.save (ending at retirement, FAT-199)', () => repo.incomes.save(ID, {
      caseId: ID, clientId: ID, personId: ID2, incomeType: 'self_employment', amount: 1, frequency: 'annual', escalationType: 'earnings', endAtRetirement: true,
    })],
    ['cashAccounts.save (Premium Bonds, FAT-107)', () => repo.cashAccounts.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', balance: 1, valueAsAt: '2026-11-01', interestRate: 0.036, isPremiumBonds: true, owners: [{ personId: ID2, share: 1 }],
    })],
    ['scenarioEvents.save (a sale of an other asset, FAT-107)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'asset_sale', assetId: ID2, triggerKind: 'tax_year', triggerValue: 2030, params: { price: 1, saleCostsRate: 0.05 },
    })],
    ['protectionPolicies.save (joint decreasing life cover falling with a mortgage, FAT-104)', () => repo.protectionPolicies.save(ID, {
      caseId: ID, clientId: ID, policyType: 'life', lifeKind: 'decreasing_term', basis: 'joint_first', coverAmount: 1, coverFallsWith: 'mortgage',
      fallsWithLiabilityId: ID2, endDate: '2036-03-01', premiumAmount: 1, premiumFrequency: 'monthly', premiumBasis: 'indexed', inTrust: true,
      payoutTo: 'clear_mortgage', lives: [ID, ID2],
    })],
    ['protectionPolicies.save (death in service paid by the employer, no premium, FAT-198)', () => repo.protectionPolicies.save(ID, {
      caseId: ID, clientId: ID, policyType: 'life', lifeKind: 'level_term', basis: 'single', coverAmount: 1, endDate: '2046-03-01',
      premiumAmount: null, premiumFrequency: 'monthly', premiumBasis: 'guaranteed', inTrust: true, payoutTo: 'survivor_cash',
      employmentIncomeId: ID2, premiumPaidBy: 'employer', lives: [ID],
    })],
    ['protectionPolicies.save (income protection through a job, FAT-104)', () => repo.protectionPolicies.save(ID, {
      caseId: ID, clientId: ID, policyType: 'income_protection', basis: 'single', benefitAmount: 1, waitingWeeks: 13, benefitPeriod: 'to_age', endAge: 60,
      benefitIncrease: 'rate', benefitIncreaseRate: 0.03, ownOccupation: true, premiumAmount: 1, premiumFrequency: 'annual', premiumBasis: 'reviewable',
      employmentIncomeId: ID2, lives: [ID],
    })],
    ['scenarioEvents.save (a change to a protection policy, FAT-104)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'protection_change', policyId: ID2, triggerValue: 2030, params: { change: 'stop_paying' },
    })],
    ['scenarioEvents.save (a DC withdrawal plan, FAT-68)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'dc_ufpls', personId: ID2, dcPensionId: ID2, triggerValue: 60,
      params: { annualAmount: 10_000, endAge: null, increase: 'none', increaseRate: null },
    })],
    ['scenarioEvents.save (an annuity bought from a DC pension, FAT-200)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'dc_annuity', personId: ID2, dcPensionId: ID2, triggerKind: 'tax_year', triggerValue: 2036,
      params: {
        portion: 'percent', portionAmount: null, portionPercent: 0.6, taxFreeCash: 'max', taxFreeCashAmount: null, increase: 'rpi', increaseRate: null,
        rate: 0.06, provider: 'Live check', frequency: 'monthly', timing: 'arrears', guaranteeYears: 5, jointLifePersonId: ID, jointLifeRate: 0.5,
        charge: 'percent', chargeAmount: null, chargePercent: 0.01,
      },
    })],
    ['cashAccounts.save (joint, FAT-73)', () => repo.cashAccounts.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', balance: 1, valueAsAt: '2026-11-01', interestRate: 0.04, owners: [{ personId: ID, share: 0.6 }, { personId: ID2, share: 0.4 }],
    })],
    ['properties.save (joint tenants, with purchase details, FAT-78)', () => repo.properties.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', propertyUse: 'main_residence', value: 1, valueAsAt: '2026-11-01', growthRate: 0.02,
      purchasePrice: 1, purchaseDate: '2010-01-01', purchaseCosts: 1, jointTenancy: true, owners: [{ personId: ID, share: 0.5 }, { personId: ID2, share: 0.5 }],
    })],
    ['investments.save (joint, paid out, FAT-89)', () => repo.investments.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', value: 1, valueAsAt: '2026-11-01', baseCost: 1, growthRate: 0.05, annualCharge: 0.005, yieldRate: 0.02,
      incomeTreatment: 'distribute', owners: [{ personId: ID, share: 0.6 }, { personId: ID2, share: 0.4 }],
    })],
    ['scenarioEvents.save (investment sale, FAT-89)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'investment_sale', investmentId: ID2, triggerValue: 2027,
      params: { sell: 'amount', amount: 1, endTaxYear: 2030, increase: 'cpi', increaseRate: null },
    })],
    ['investments.save (an EIS holding, FAT-98)', () => repo.investments.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', wrapper: 'eis', value: 1, valueAsAt: '2026-11-01', owners: [{ personId: ID, share: 1 }],
    })],
    ['scenarioEvents.save (new subscription carried back, FAT-98)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'investment_subscription', investmentId: ID2, triggerValue: 2027,
      params: { amount: 1, endTaxYear: 2030, increase: 'none', increaseRate: null, carryBack: true },
    })],
    ['properties.save (improvements and periods lived in, FAT-90)', () => repo.properties.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', propertyUse: 'buy_to_let', value: 1, valueAsAt: '2026-11-01',
      purchasePrice: 1, purchaseDate: '2010-01-01', purchaseCosts: 1, capitalImprovements: 1, owners: [{ personId: ID, share: 1 }],
      residencePeriods: [{ fromDate: '2010-01-01', toDate: '2015-01-01' }, { fromDate: '2020-01-01', toDate: null }],
    })],
    ['scenarioEvents.save (property sale, FAT-90)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'property_sale', propertyId: ID2, triggerValue: 2030,
      params: { price: 1, saleCostsRate: 0.015 },
    })],
    ['bonds.save (joint, with a top-up and its history, FAT-93)', () => repo.bonds.save(ID, {
      caseId: ID, clientId: ID, name: 'Live check', wrapper: 'offshore_bond', value: 1, valueAsAt: '2026-11-01', growthRate: 0.05, annualCharge: 0.01,
      premiums: [{ date: '2016-01-01', amount: 1, segments: 10 }, { date: '2020-01-01', amount: 1, segments: 5 }],
      withdrawalsToDate: 1, gainsTaxed: 1, allowanceAvailable: 1, owners: [{ personId: ID, share: 0.5 }, { personId: ID2, share: 0.5 }],
    })],
    ['scenarioEvents.save (bond withdrawal, FAT-93)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'bond_withdrawal', bondId: ID2, triggerValue: 2027,
      params: { basis: 'premiums', amount: null, rate: 0.05, endTaxYear: 2046, increase: 'none', increaseRate: null },
    })],
    ['scenarioEvents.save (bond surrender and whole segments, FAT-94)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'bond_withdrawal', bondId: ID2, triggerValue: 2030,
      params: { basis: 'all', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, method: 'across' },
    })],
    ['scenarioEvents.save (bond withdrawal by whole segments, FAT-94)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'bond_withdrawal', bondId: ID2, triggerValue: 2027,
      params: { basis: 'amount', amount: 10_000, rate: null, endTaxYear: 2030, increase: 'cpi', increaseRate: null, method: 'segments' },
    })],
    ['dcPensions.save (a new plan in a scenario, at nil, FAT-172)', () => repo.dcPensions.save(null, {
      caseId: ID, clientId: ID, personId: ID2, provider: 'Live check', pensionType: 'sipp', fundValue: 0, valueAsAt: '2026-11-01', scenarioId: ID,
    })],
    ['scenarioEvents.save (a pension transfer with charges and fees, FAT-173)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'transfer', assetId: ID, targetAssetId: ID2, triggerValue: 2027,
      params: { amount: 'all', exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1500 }, feeFrom: 'cash', monthsOutOfMarket: 3, redirectContributions: true, blockTransfer: false },
    })],
    ['scenarioEvents.save (a Bed and ISA transfer, FAT-174)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'transfer', assetId: ID, targetAssetId: ID2, triggerValue: 2027,
      params: { amount: 20000, exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: false, blockTransfer: false, method: 'cash' },
    })],
    ['scenarioEvents.save (a bond surrender transfer, FAT-175)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'transfer', assetId: ID, targetAssetId: ID2, triggerValue: 2027,
      params: { amount: 'all', exitCharge: { basis: 'rate', value: 0.01 }, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 1, redirectContributions: false, blockTransfer: false, method: 'surrender', segments: 20 },
    })],
    ['scenarioEvents.save (a Bed and SIPP transfer, FAT-177)', () => repo.scenarioEvents.save(null, {
      caseId: ID, scenarioId: ID, eventType: 'transfer', assetId: ID, targetAssetId: ID2, triggerValue: 2027,
      params: { amount: 'all', exitCharge: null, adviserFee: { basis: 'amount', value: 500 }, feeFrom: 'cash', monthsOutOfMarket: 0, redirectContributions: false, blockTransfer: false, method: null, segments: null },
    })],
    ['dcPensions.save (a guaranteed annuity rate, FAT-173)', () => repo.dcPensions.save(null, {
      caseId: ID, clientId: ID, personId: ID2, provider: 'Live check', pensionType: 'personal', fundValue: 1, valueAsAt: '2026-11-01', hasGuaranteedAnnuityRate: true,
    })],
    ['bonds.save (a new bond in a scenario, no premiums, FAT-172)', () => repo.bonds.save(null, {
      caseId: ID, clientId: ID, name: 'Live check', wrapper: 'offshore_bond', value: 0, valueAsAt: '2026-11-01', scenarioId: ID, owners: [{ personId: ID2, share: 1 }],
    })],
    ['incomes.save (rental, a room in the home, as a yield, FAT-78, FAT-79, FAT-163)', () => repo.incomes.save(null, {
      caseId: ID, clientId: ID, personId: null, incomeType: 'rental', amount: 1, frequency: 'monthly', escalationType: 'rental',
      rental: { propertyAssetId: ID2, voidMonths: 1, annualExpenses: 1, rentARoom: true, grossYield: 0.05 },
    })],
  ] as const;
  const cases = [...Object.entries(all).flatMap(([g, ms]) => Object.entries(ms).map(([m, fn]) => [`${g}.${m}`, fn] as const)), ...extra];
  it.each(cases)('%s is accepted by the API (refused only for being signed out)', async (_name, fn) => {
    const outcome = await fn().then(
      () => 'succeeded signed out',
      (e: unknown) => {
        const cause = (e as RepositoryError).cause as { code?: string; message?: string } | undefined;
        return e instanceof RepositoryError && e.code === 'permission' ? 'permission denied' : `${cause?.code ?? (e as Error).name}: ${cause?.message ?? (e as Error).message}`;
      },
    );
    expect(outcome).toBe('permission denied');
  });
});
