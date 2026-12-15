import type { CaseFacts, OverrideRow, ProjectPerson, Projection, ScenarioChoice, ScenarioDecisions } from '@calc/core/cashflow';
import { project } from '@calc/core/cashflow';
import { makeOutgoing } from './fakeRepository';
import { NO_RESERVE_INTEREST } from './noReserveInterest';

// Households for the shortfall funding (FAT-113 to FAT-115, FAT-195), shared by the engine tests and the settings'
// sensitivity probe.

// the same ids as the sensitivity tests, so their case and scenario overrides apply
export const FUNDING_CASE = '00000000-0000-4000-8000-0000000000c1';
export const FUNDING_SCEN = '00000000-0000-4000-8000-0000000000d1';
const c = { id: FUNDING_CASE, clientId: FUNDING_CASE };
const valueAsAt = '2026-06-01';

// Ann, born 1 May 1968: 57 on 6 April 2026, so her pension can be drawn and her Lifetime ISA can't be drawn without
// the charge until 2028/29, when she's 60.
const ann: ProjectPerson = {
  id: 'ann', firstName: 'Ann', lastName: 'Fund', dateOfBirth: '1968-05-01', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};

/**
 * Ann has retired, with no income, £45,000 of essential spending and £15,000 of discretionary spending a year, and
 * plans of every kind to pay for it:
 *  - a £200,000 SIPP, none of it taken yet;
 *  - a £30,000 stocks and shares ISA, a £20,000 Lifetime ISA, and a £60,000 general account bought for £40,000;
 *  - a £20,000 VCT, subscribed in January 2024, so in its five-year holding period until January 2029;
 *  - £30,000 in a fixed-term account until 1 January 2029, and £5,000 in an easy access account she keeps;
 *  - a £50,000 onshore bond (£40,000 paid in 2015), surrendered in 2035/36.
 */
export function richHousehold(): { facts: CaseFacts; events: ScenarioChoice[] } {
  return {
    facts: {
      caseRecord: { id: FUNDING_CASE, startTaxYear: 2026, valuationDate: valueAsAt },
      people: [ann],
      profiles: [{ personId: 'ann', ageAtDeath: 90 }],
      incomes: [],
      dcPensions: [{
        id: 'sipp', personId: 'ann', provider: 'SIPP', fundValue: 200_000, valueAsAt, crystallisedValue: 0, growthRate: 0, annualCharge: 0,
        protectedPensionAge: null, pensionType: 'sipp',
      }],
      cashAccounts: [
        { id: 'fixed', name: 'Fixed term', accountType: 'fixed_term', balance: 30_000, valueAsAt, interestRate: 0, isCashIsa: false, isPremiumBonds: false, owners: [{ personId: 'ann', share: 1 }], endDate: '2029-01-01' },
        { id: 'easy', name: 'Easy access', accountType: 'easy_access', balance: 5_000, valueAsAt, interestRate: 0, isCashIsa: false, isPremiumBonds: false, owners: [{ personId: 'ann', share: 1 }], keepAtLeast: 5_000 },
      ],
      investments: [
        { id: 'isa', name: 'ISA', wrapper: 'isa', value: 30_000, valueAsAt, growthRate: 0, annualCharge: 0, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
        { id: 'lisa', name: 'Lifetime ISA', wrapper: 'lisa', value: 20_000, valueAsAt, growthRate: 0, annualCharge: 0, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
        { id: 'gia', name: 'General account', wrapper: 'gia', value: 60_000, valueAsAt, growthRate: 0, annualCharge: 0, baseCost: 40_000, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
        { id: 'vct', name: 'VCT', wrapper: 'vct', value: 20_000, valueAsAt, growthRate: 0, annualCharge: 0, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
      ],
      subscriptionLots: [{ id: 'vct-lot', assetId: 'vct', subscriptionDate: '2024-01-15', amount: 20_000, reliefRate: 0.3, reliefAmount: null, claimTaxYear: 2023 }],
      bonds: [{
        id: 'bond', name: 'Onshore bond', wrapper: 'onshore_bond', value: 50_000, valueAsAt, growthRate: 0, annualCharge: 0,
        premiums: [{ date: '2015-07-01', amount: 40_000, segments: 10 }], withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: 0, owners: [{ personId: 'ann', share: 1 }],
      }],
      outgoings: [
        makeOutgoing(c, { id: 'bills', amount: 45_000, escalationType: 'none', isEssential: true }),
        makeOutgoing(c, { id: 'holidays', description: 'Holidays', category: 'other', amount: 15_000, escalationType: 'none', isEssential: false }),
      ],
    },
    events: [{
      id: 'surrender', eventType: 'bond_withdrawal', bondId: 'bond', triggerKind: 'tax_year', triggerValue: 2035, statePensionId: null, dbPensionId: null, sortOrder: 0,
      params: { basis: 'all', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, method: 'across' },
    } as ScenarioChoice],
  };
}

/**
 * Bob has £20,000 in an easy access account he keeps, no income, and £15,000 of discretionary spending: no plan to
 * draw on, so the shortfall is paid from the cash he keeps or not at all.
 */
export function smallHousehold(): { facts: CaseFacts; events: ScenarioChoice[] } {
  return {
    facts: {
      caseRecord: { id: FUNDING_CASE, startTaxYear: 2026, valuationDate: valueAsAt },
      people: [{ ...ann, id: 'bob', firstName: 'Bob', dateOfBirth: '1960-05-01' }],
      profiles: [{ personId: 'bob', ageAtDeath: 90 }],
      incomes: [],
      cashAccounts: [
        { id: 'kept', name: 'Kept', accountType: 'easy_access', balance: 20_000, valueAsAt, interestRate: 0, isCashIsa: false, isPremiumBonds: false, owners: [{ personId: 'bob', share: 1 }], keepAtLeast: 20_000 },
      ],
      outgoings: [makeOutgoing(c, { id: 'treats', description: 'Treats', category: 'other', amount: 15_000, escalationType: 'none', isEssential: false })],
    },
    events: [],
  };
}

/**
 * Ann, with no income and no pension she can draw: a £150,000 ISA and a £60,000 general account bought for £40,000, both
 * growing at 5%, and £30,000 of essential spending rising with prices. With no income at all, the general account is
 * still sold up to the CGT exempt amount before the ISA.
 */
export function investorHousehold(): { facts: CaseFacts; events: ScenarioChoice[] } {
  return {
    facts: {
      caseRecord: { id: FUNDING_CASE, startTaxYear: 2026, valuationDate: valueAsAt },
      people: [ann],
      profiles: [{ personId: 'ann', ageAtDeath: 95 }],
      incomes: [],
      investments: [
        { id: 'isa', name: 'ISA', wrapper: 'isa', value: 150_000, valueAsAt, growthRate: 0.05, annualCharge: 0, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
        { id: 'gia', name: 'General account', wrapper: 'gia', value: 60_000, valueAsAt, growthRate: 0.05, annualCharge: 0, baseCost: 40_000, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'ann', share: 1 }] },
      ],
      outgoings: [makeOutgoing(c, { id: 'bills', amount: 30_000, escalationType: 'cpi', isEssential: true })],
    },
    events: [],
  };
}

/**
 * Ann, with no income: a £200,000 SIPP, a £100,000 ISA and a £60,000 general account bought for £40,000, all growing
 * at 5%, and £40,000 of essential spending rising with prices. The pension runs out in 2035/36, the last year of a plan.
 */
export function lastPlanHousehold(): { facts: CaseFacts; events: ScenarioChoice[] } {
  const h = investorHousehold();
  return {
    facts: {
      ...h.facts,
      dcPensions: [{
        id: 'sipp', personId: 'ann', provider: 'SIPP', fundValue: 200_000, valueAsAt, crystallisedValue: 0, growthRate: 0.05, annualCharge: 0,
        protectedPensionAge: null, pensionType: 'sipp',
      }],
      investments: h.facts.investments!.map((i) => (i.id === 'isa' ? { ...i, value: 100_000 } : i)),
      outgoings: [makeOutgoing(c, { id: 'bills', amount: 40_000, escalationType: 'cpi', isEssential: true })],
    },
    events: [],
  };
}

export function projectFunding(h: { facts: CaseFacts; events: ScenarioChoice[] }, overrides: OverrideRow[] = [], funding?: ScenarioDecisions['funding']): Projection {
  return project(h.facts, { id: FUNDING_SCEN, caseId: FUNDING_CASE, events: h.events, ...(funding ? { funding } : {}) }, { overrides: [NO_RESERVE_INTEREST, ...overrides] });
}

/** Each year's draws, floors and what's unpaid, rounded to the pound: what the funding settings change. */
export function fundingSummary(p: Projection, years = 6) {
  return p.years.slice(0, years).map((y) => {
    const f = y.household.funding;
    return {
      year: y.year,
      draws: (f?.draws ?? []).map((d) => `${d.planId}:${Math.round(d.gross)}`),
      floors: (f?.reserveFloors ?? []).map((x) => Math.round(x.floor)),
      givenUp: f?.floorsGivenUp ?? false,
      unpaid: [Math.round(f?.unpaidDiscretionary ?? 0), Math.round(f?.unpaidEssential ?? 0)],
    };
  });
}

/**
 * A couple: Ann earns £40,000 and Bob has no income; their £30,000 of essential spending is shared equally, so Bob is
 * short every year while Ann has money over. Their only savings are £50,000 in a joint easy access account.
 */
export function coupleHousehold(): { facts: CaseFacts; events: ScenarioChoice[] } {
  const bob: ProjectPerson = { ...ann, id: 'bob', firstName: 'Bob', dateOfBirth: '1966-05-01' };
  return {
    facts: {
      caseRecord: { id: FUNDING_CASE, startTaxYear: 2026, valuationDate: valueAsAt },
      people: [ann, bob],
      profiles: [{ personId: 'ann', ageAtDeath: 90 }, { personId: 'bob', ageAtDeath: 90 }],
      incomes: [{
        id: 'job', personId: 'ann', incomeType: 'employment', description: null, amount: 40_000, frequency: 'annual', startTaxYear: null, endTaxYear: null,
        escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
      } as CaseFacts['incomes'][number]],
      cashAccounts: [
        { id: 'joint', name: 'Joint savings', accountType: 'easy_access', balance: 50_000, valueAsAt, interestRate: 0, isCashIsa: false, isPremiumBonds: false, owners: [{ personId: 'ann', share: 0.5 }, { personId: 'bob', share: 0.5 }] },
      ],
      outgoings: [makeOutgoing(c, { id: 'bills', amount: 30_000, escalationType: 'none', isEssential: true })],
    },
    events: [],
  };
}
