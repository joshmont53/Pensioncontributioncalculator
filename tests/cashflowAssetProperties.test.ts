import { describe, expect, it } from 'vitest';
import {
  checkDeterministic, checkInvariants, formatViolations, growDcPot, investmentAssetId, project,
  type CaseFacts, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { CASE, randomHousehold, SCEN } from './cashflow/randomHousehold';

// FAT-108: the asset projection, tested on random households. Each holds a random
// mix of every kind of asset (DC pensions, cash including cash ISAs and Premium
// Bonds, investments in every wrapper, bonds, property, a business, car, art or
// other asset), with contributions, spending, and a scenario that sells, withdraws,
// transfers and pays in. Every year of every asset must reconcile (opening + growth
// − charges + contributions − withdrawals + transfers in − transfers out = closing),
// and every other invariant must hold.

const projected = new Map<number, Projection>();
const runSeed = (seed: number): Projection => {
  let p = projected.get(seed);
  if (!p) {
    const { facts, events } = randomHousehold(seed);
    p = project(facts, { id: SCEN, caseId: CASE, isBase: events.length === 0, events }, { overrides: [] });
    projected.set(seed, p);
  }
  return p;
};

describe('the asset projection on random households (FAT-108)', { timeout: 300_000 }, () => {
  it('every asset reconciles every year, and every invariant holds, for 200 households', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const v = checkInvariants(runSeed(seed));
      expect(v, `seed ${seed}\n${formatViolations(v)}`).toEqual([]);
    }
  });

  it('the households that found faults (2,000 were run once) now hold too', () => {
    for (const seed of [784, 1372, 1895, 2062]) {
      const v = checkInvariants(runSeed(seed));
      expect(v, `seed ${seed}\n${formatViolations(v)}`).toEqual([]);
    }
  });

  it('covers every kind of asset and change', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const { facts, events } = randomHousehold(seed);
      for (const i of facts.investments ?? []) kinds.add(`investment:${i.wrapper}`);
      for (const c of facts.cashAccounts ?? []) kinds.add(c.isPremiumBonds ? 'cash:pb' : c.isCashIsa ? 'cash:isa' : 'cash:taxable');
      for (const o of facts.otherAssets ?? []) kinds.add(`other:${o.kind}`);
      for (const _ of facts.dcPensions ?? []) kinds.add('dc');
      for (const _ of facts.bonds ?? []) kinds.add('bond');
      for (const _ of facts.properties ?? []) kinds.add('property');
      for (const e of events) kinds.add(`event:${e.eventType}`);
    }
    expect([...kinds].sort()).toEqual([
      'bond', 'cash:isa', 'cash:pb', 'cash:taxable', 'dc',
      'event:account_payment', 'event:asset_sale', 'event:bond_withdrawal', 'event:dc_drawdown', 'event:dc_tfc_only', 'event:dc_ufpls',
      'event:investment_sale', 'event:investment_subscription', 'event:property_sale', 'event:transfer',
      'investment:eis', 'investment:gia', 'investment:isa', 'investment:lisa', 'investment:seis', 'investment:vct',
      'other:art', 'other:business', 'other:car', 'other:other_asset', 'property',
    ]);
  });

  it('is deterministic and leaves its input alone', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { facts, events } = randomHousehold(seed);
      expect(checkDeterministic((f: CaseFacts) => project(f, { id: SCEN, caseId: CASE, isBase: events.length === 0, events }, { overrides: [] }), facts)).toEqual([]);
    }
  });

  it('never sells an asset that isn’t liquid unless the scenario says so', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { facts, events } = randomHousehold(seed);
      const p = runSeed(seed);
      const sold = new Set(events.flatMap((e) => [e.propertyId, e.assetId].filter((x): x is string => x != null)));
      for (const y of p.years) {
        for (const a of y.assets) {
          const id = [...(facts.properties ?? []), ...(facts.otherAssets ?? [])].find((x) => a.assetId.endsWith(x.id))?.id;
          if (id && !sold.has(id)) expect(a.withdrawals, `seed ${seed} ${a.assetId} ${y.year}`).toBe(0);
        }
      }
    }
  });
});

describe('what the random households found (FAT-108)', () => {
  // money moved between pots with months out of the market (FAT-173): that money earns no growth for those months,
  // wherever it goes in the year, and never more than is left
  const t = (inUnc: number, inCry: number, months: number) => ({
    in: { crystallised: inCry, uncrystallised: inUnc }, out: { crystallised: 0, uncrystallised: 0 },
    outOfMarket: { crystallised: (inCry * months) / 12, uncrystallised: (inUnc * months) / 12 },
  });

  it('crystallising everything takes the money out of the market with it (seed 2062)', () => {
    // £100,000 arrives uncrystallised, 3 months out; everything (£150,000) is crystallised, a quarter as tax-free cash
    const parts = growDcPot({ crystallised: 0, uncrystallised: 50_000 }, 0.05, 0, {
      withdrawals: { crystallised: 0, uncrystallised: 37_500 }, crystallisedInYear: 112_500, transfers: t(100_000, 0, 3),
    });
    expect(parts.uncrystallised).toMatchObject({ growth: 0, closing: 0 });
    // the £25,000 out of the market (100,000 × 3/12) goes with the money: three quarters crystallised, a quarter paid out
    expect(parts.crystallised.growth).toBeCloseTo((112_500 - 18_750) * 0.05, 8);
  });

  it('a drawdown that pays out money just transferred in takes its time out of the market with it (seed 1372)', () => {
    // £48,000 arrives crystallised, 1 month out (£4,000); a £39,800 drawdown leaves £8,700
    const parts = growDcPot({ crystallised: 500, uncrystallised: 0 }, 0.05, 0.01, {
      withdrawals: { crystallised: 39_800, uncrystallised: 0 }, crystallisedInYear: 0, transfers: t(0, 48_000, 1),
    });
    expect(parts.crystallised.growth).toBeCloseTo((8_700 - 4_000) * 0.05, 8);
    // only £3,000 left: no growth, and never below nothing
    const less = growDcPot({ crystallised: 0, uncrystallised: 0 }, 0.05, 0.01, {
      withdrawals: { crystallised: 45_000, uncrystallised: 0 }, crystallisedInYear: 0, transfers: t(0, 48_000, 1),
    });
    expect(less.crystallised.growth).toBe(0);
    expect(less.crystallised.closing).toBeCloseTo(3_000 * 0.99, 8);
  });

  it('a VCT, EIS or SEIS subscription after the projection’s last year isn’t used, and says so', () => {
    const facts: CaseFacts = {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
      people: [{ id: 'p1', firstName: 'Ann', lastName: 'Lee', dateOfBirth: '1960-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null }],
      profiles: [{ personId: 'p1', ageAtDeath: 70 }],
      incomes: [{ id: 'job', personId: 'p1', incomeType: 'employment', description: null, amount: 60_000, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null }],
      investments: [{ id: 'v', name: 'VCT', wrapper: 'vct', value: 0, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null, baseCost: 0, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId: 'p1', share: 1 }] }],
    };
    const sub = (year: number, endTaxYear: number | null): ScenarioChoice => ({
      id: `s${year}`, eventType: 'investment_subscription', statePensionId: null, dbPensionId: null, investmentId: 'v', triggerKind: 'tax_year', triggerValue: year, sortOrder: 0,
      params: { amount: 1_000, endTaxYear, increase: 'none', increaseRate: null, carryBack: false },
    });
    const run = (e: ScenarioChoice) => project(facts, { id: SCEN, caseId: CASE, events: [e] }, { overrides: [] });
    const after = run(sub(2034, null));
    const last = after.years.at(-1)!.year;
    expect(after.warnings).toContain(`A new subscription to VCT in 2034/35 is after ${last}/${String(last + 1).slice(2)}, the projection’s last year, so it isn’t used.`);
    expect(after.years.every((y) => y.assets.find((a) => a.assetId === investmentAssetId('v'))!.contributions === 0)).toBe(true);
    // one running past the end: every year to the last
    const past = run(sub(2026, 2040));
    expect(checkInvariants(past)).toEqual([]);
    expect(past.years.filter((y) => y.assets.find((a) => a.assetId === investmentAssetId('v'))!.contributions > 0).map((y) => y.year))
      .toEqual(past.years.map((y) => y.year));
  });
});
