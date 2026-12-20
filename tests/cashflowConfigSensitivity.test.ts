import { describe, expect, it } from 'vitest';
import {
  allocatePayments, annualAllowanceSettings, annualAllowanceYear,
  bondYear, CONFIG_CONSUMERS, CONFIG_KEYS, CONFIG_REGISTRY, CONFIG_USAGE, ECONOMIC_KEYS, TAX_KEYS, TAX_TABLE, UPRATE_METHODS,
  canHaveUpratingRule, checkConfigValue, cpiDeflator, escalationFactors, ratesFromConfig, resolveConfig, ESCALATION_RATE_KEYS,
  incomeTax, incomeTaxSettings, savingsTax, savingsTaxSettings, stackedIncomeTax, dividendTaxSettings, settingFlag, nationalInsurance, nationalInsuranceSettings, settingNumber, tradingProfit,
  planStatePension, qualifiesForYear, statePensionInYear, type StatePensionFacts,
  dbPensionInYear, planDbPension, type DbPensionFacts, AllowanceAccount, NO_ALLOWANCE_FACTS, withdrawFromPot, smallPotBlock, annuityInYear, type AnnuityFacts, priceAnnuity, type DcAnnuityParams, dcGrowthRate, RISK_LEVELS, growDcPot, pensionAccessFrom, scheduleDcPlan, dcStepsForYear, type DcPlanFacts, cashInterestRate, cashInterest,
  propertyGrowthRate, investmentGrowthRate, saleCostsRate, privateResidenceRelief, disposalDate, rentalInYear, propertyReliefs, propertyTaxSettings, section24Relief, pensionContributionsYear, settingNumberOrNull, type ContributionFacts, giftAidYear, lisaContributionsYear, lisaSettings, lisaWithdrawalCharge, ventureSettings, reliefForYear, sellFromLots, type VentureLot, studentLoanSettings, studentLoansForYear, studentLoanBalanceSettings, initialStudentLoanStates, type StudentLoanFacts, type StudentLoanStates,
  type AssumptionOverride, type ConfigConsumer, type ConfigKey, type EconomicKey, type OverrideLevel, type TaxKeyDef, type UprateMethod,
  capitalGainsTax, cgtSettings, bondGainsTax, mainRatesAsPropertyRates,
  investmentTransfersForYear, liabilityYear, startLiability, type LiabilityFacts, yearlyPremium, project, cashReserveId, otherAssetGrowth, otherAssetSale,
} from '@calc/core/cashflow';
import { fundingSummary, projectFunding, richHousehold, smallHousehold } from './cashflow/fundingHousehold';

// FAT-53: no hard-coded values. Every setting, changed at every level, must
// change what the resolver hands to the calculations; economic assumptions must
// move exactly the figures that rise with them; uprating rules must give the
// figure worked out here independently. Settings used by a calculation must
// change its output (probes below); later phases add their own probes.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d1';
const YEAR = 2032; // a projected year for every setting
const LAST = 2045;
const LEVELS: OverrideLevel[] = ['global', 'case', 'scenario'];

type Row = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;
let n = 0;
const row = (scope: OverrideLevel, key: string, value: number, from: number | null, to: number | null, uprateBy: UprateMethod | null = null): Row => ({
  id: `r${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note: null, uprateBy,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? SCEN : null,
});
const resolve = (overrides: Row[], toYear = YEAR + 1, levels: OverrideLevel[] = LEVELS) =>
  resolveConfig({ fromYear: 2026, toYear, overrides, caseId: CASE, scenarioId: SCEN, levels });
const at = (r: ReturnType<typeof resolve>, year: number) => r.years.find((y) => y.year === year)!;
const asNumber = (v: unknown) => (typeof v === 'boolean' ? Number(v) : (v as number));

const base = resolve([], LAST);

/** A different allowed value, in the setting's own units. */
function testValue(key: ConfigKey, current: number): number {
  const d = CONFIG_REGISTRY[key];
  switch (d.unit) {
    case 'flag': return 1 - current;
    case 'choice': return (current + 1) % (d.max + 1);
    case 'age': return current < d.max ? current + 1 : current - 1;
    case 'years': return current < d.max ? current + 1 : current - 1;
    case 'months': { const step = d.integer ? 1 : 1.5; return current + step <= d.max ? current + step : current - step; }
    case 'rate': {
      const step = d.kind === 'economic' ? 0.03 : 0.05;
      return Number((current + step <= d.max ? current + step : current - step).toFixed(6));
    }
    default: return Math.round((current * 1.1 + 7) * 100) / 100;
  }
}
const outOfRange = (key: ConfigKey) => {
  const d = CONFIG_REGISTRY[key];
  return d.unit === 'flag' ? 2 : d.max + (d.unit === 'rate' ? 0.01 : d.unit === 'months' ? 0.5 : 1);
};

describe('every setting changes at every level', () => {
  it.each(CONFIG_KEYS)('%s', (key) => {
    const b = asNumber(at(base, YEAR).values[key] ?? 0);
    const v1 = testValue(key, b);
    const v2 = testValue(key, v1);
    const v3 = testValue(key, v2);
    for (const v of [v1, v2, v3]) expect(checkConfigValue(key, v), `${key} = ${v}`).toBeNull();
    const rows = [row('global', key, v1, YEAR, YEAR), row('case', key, v2, YEAR, YEAR), row('scenario', key, v3, YEAR, YEAR)];

    // each level alone
    for (const [i, level] of LEVELS.entries()) {
      const y = at(resolve([rows[i]]), YEAR);
      expect(asNumber(y.values[key])).toBeCloseTo([v1, v2, v3][i], 6);
      expect(y.sources[key]).toMatchObject({ kind: 'override', level });
    }
    // stacked: the most specific level wins, and each level sees only itself and below
    expect(asNumber(at(resolve(rows), YEAR).values[key])).toBeCloseTo(v3, 6);
    expect(asNumber(at(resolve(rows, YEAR, ['global', 'case']), YEAR).values[key])).toBeCloseTo(v2, 6);
    expect(asNumber(at(resolve(rows, YEAR, ['global']), YEAR).values[key])).toBeCloseTo(v1, 6);

    // out of range: refused, and ignored if stored
    const bad = outOfRange(key);
    expect(checkConfigValue(key, bad)).not.toBeNull();
    const r = resolve([row('case', key, bad, YEAR, YEAR)]);
    expect(r.ignored.map((i) => i.key)).toEqual([key]);
    expect(at(r, YEAR).values[key]).toEqual(at(base, YEAR).values[key]);
  });
});

// ------------------------------------------------------------ economic drivers

const def = (key: string) => (TAX_TABLE as Record<string, TaxKeyDef>)[key];
type Driver = 'cpi' | 'rpi' | 'earnings' | 'tripleLock';
/** Which uprating indices an economic assumption moves (RPI is the same as CPI from 2030/31). */
const DRIVES: Partial<Record<EconomicKey, Driver[]>> = {
  'economic.cpi': ['cpi', 'rpi', 'tripleLock'],
  'economic.rpi': ['rpi'],
  'economic.earnings': ['earnings', 'tripleLock'],
  'economic.tripleLockMinimum': ['tripleLock'],
};

/** Tax figures expected to move, worked out from the table definitions: indexed by a driver, or summing one that moves. */
function expectedMoves(drivers: Driver[]): Set<string> {
  const moved = new Set<string>();
  for (const k of TAX_KEYS) {
    const p = def(k).projection;
    if (def(k).knownTo < LAST && p.kind === 'index' && drivers.includes(p.by)) moved.add(k);
    // student loan interest follows RPI for the year before (FAT-87)
    if (def(k).knownTo < LAST && p.kind === 'rpiPlus' && drivers.includes('rpi')) moved.add(k);
  }
  for (const k of TAX_KEYS) {
    const p = def(k).projection;
    if (def(k).knownTo < LAST && p.kind === 'sum' && p.of.some((x) => moved.has(x))) moved.add(k);
  }
  return moved;
}

describe('economic assumptions move exactly the figures that rise with them', () => {
  it.each(Object.keys(DRIVES) as EconomicKey[])('%s', (key) => {
    // +3% a year from 2026/27 makes each the highest of the triple lock's three
    const r = resolve([row('case', key, asNumber(at(base, 2026).values[key]) + 0.03, null, null)], LAST);
    const moved = new Set(TAX_KEYS.filter((k) => r.years.some((y, i) => y.values[k] !== base.years[i].values[k])));
    expect([...moved].sort()).toEqual([...expectedMoves(DRIVES[key]!)].sort());
    expect(moved.size).toBeGreaterThan(0);
  });

  it('every economic assumption is used now (drivers here are used by the tax tables) or planned for a later phase', () => {
    for (const key of ECONOMIC_KEYS) {
      const use = CONFIG_USAGE[key];
      if (key in DRIVES) expect(use.usedBy, key).toContain('taxTableProjection');
      expect(use.usedBy.length + use.planned.length, key).toBeGreaterThan(0);
    }
  });
});

describe('an override for one year changes no other year (FAT-147)', () => {
  const ONE = 2033; // a projected year for every setting
  // CPI, RPI, earnings and the triple lock minimum are left out on purpose: a
  // one-year change in them is a real change in prices or pay, so the figures
  // that rise with them stay changed afterwards (tested in the resolver tests).
  it.each(CONFIG_KEYS.filter((k) => !(k in DRIVES)))('%s', (key) => {
    const r = resolve([row('case', key, testValue(key, asNumber(at(base, ONE).values[key] ?? 0)), ONE, ONE)], LAST);
    for (const [i, y] of r.years.entries()) {
      if (y.year === ONE) continue;
      // every setting, not just this one: nothing it feeds may move in another year either
      for (const k of TAX_KEYS) expect(y.values[k], `${k} in ${y.year}`).toEqual(base.years[i].values[k]);
    }
  });
});

// ------------------------------------------------------------ uprating rules

const RATE_IN_YEAR: Record<UprateMethod, number> = {
  // shipped defaults in YEAR: CPI 2%, RPI = CPI from 2030/31, earnings 3.5%, triple lock = max(2%, 3.5%, 2.5%)
  none: 0, cpi: 0.02, rpi: 0.02, earnings: 0.035, tripleLock: 0.035, fixed: 0.03,
};
const roundUp = (v: number, step: number) => Math.ceil(v / step - 1e-9) * step;
const roundTo = (v: number, step: number) => Math.round(v / step + 1e-9) * step;
/** The figure's statutory rounding if it has one, else nearest £1, or 1p for weekly figures. */
function expectedRound(key: string, v: number): number {
  const p = def(key).projection;
  const rule = p.kind === 'index' ? p.round : def(key).unit === 'gbpWeekly' ? 'nearest0.01' : 'nearest1';
  switch (rule) {
    case 'none': return v;
    case 'up1': return roundUp(v, 1);
    case 'up10': return roundUp(v, 10);
    case 'up100': return roundUp(v, 100);
    case 'up1000': return roundUp(v, 1000);
    case 'nearest5': return roundTo(v, 5);
    case 'nearest0.05': return Number(roundTo(v, 0.05).toFixed(2));
    case 'nearest1': return roundTo(v, 1);
    case 'nearest0.01': return Number(roundTo(v, 0.01).toFixed(2));
  }
}

const RULE_KEYS = TAX_KEYS.filter((k) => canHaveUpratingRule(k));
const MONEY_KEYS = RULE_KEYS.filter((k) => typeof at(base, YEAR - 1).values[k] === 'number');
/** £ figures with no value yet (a policy not in force): a rule leaves them blank. */
const BLANK_KEYS = RULE_KEYS.filter((k) => !MONEY_KEYS.includes(k));

describe('uprating rules: every £ figure, every method, every level', () => {
  it('covers every £ figure', () => {
    expect(MONEY_KEYS.length).toBeGreaterThan(50);
    expect(BLANK_KEYS).toEqual(['pensions.pensionTaxAllowanceThreshold', 'pensions.pensionTaxAllowanceTaperEnd']);
    for (const key of BLANK_KEYS) {
      const r = resolve([row('case', key, 0.1, YEAR, null, 'fixed')]);
      expect([at(r, YEAR).values[key], at(r, YEAR + 1).values[key]]).toEqual([null, null]);
    }
    expect(canHaveUpratingRule('economic.cpi')).toBe(false);
  });

  it.each(MONEY_KEYS)('%s', (key) => {
    const prev = at(base, YEAR - 1).values[key] as number;
    for (const method of UPRATE_METHODS) {
      const rate = RATE_IN_YEAR[method];
      const y1 = expectedRound(key, prev * (1 + rate));
      const y2 = expectedRound(key, y1 * (1 + rate));
      for (const level of LEVELS) {
        const r = resolve([row(level, key, method === 'fixed' ? rate : 0, YEAR, null, method)]);
        expect(at(r, YEAR - 1).values[key], `${method} at ${level}: year before`).toBe(prev);
        expect(at(r, YEAR).values[key], `${method} at ${level}`).toBeCloseTo(y1, 6);
        expect(at(r, YEAR + 1).values[key], `${method} at ${level}, next year`).toBeCloseTo(y2, 6);
        expect(at(r, YEAR).sources[key]).toMatchObject({ kind: 'rule', level, uprateBy: method });
      }
    }

    // within a level a value beats a rule, and the rule carries on from it
    const value = testValue(key, prev);
    const r = resolve([row('case', key, value, YEAR, YEAR), row('case', key, 0.1, YEAR, null, 'fixed')]);
    expect(at(r, YEAR).values[key]).toBe(value);
    expect(at(r, YEAR + 1).values[key]).toBeCloseTo(expectedRound(key, value * 1.1), 6);
    // a more specific level's rule beats a lower level's value
    const s = resolve([row('case', key, value, YEAR, YEAR), row('scenario', key, 0, YEAR, null, 'none')]);
    expect([at(s, YEAR).values[key], at(s, YEAR + 1).values[key]]).toEqual([prev, prev]);
    // a rule from the first year leaves that year alone
    const first = resolve([row('case', key, 0.1, 2026, null, 'fixed')], 2026);
    expect(at(first, 2026).values[key]).toBe(at(base, 2026).values[key]);
  });

  it('rules on figures that aren’t £ are ignored', () => {
    const others = CONFIG_KEYS.filter((k) => !canHaveUpratingRule(k));
    const r = resolve(others.map((k) => row('case', k, 0, YEAR, null, 'cpi')));
    expect(r.ignored).toHaveLength(others.length);
    expect(new Set(r.ignored.map((i) => i.reason))).toEqual(new Set(['Only £ figures can have an uprating rule']));
  });
});

// ------------------------------------------------------------ usage map and probes

/** What each calculation produces from the settings; changing a setting it uses must change this. */
const PROBES: Record<ConfigConsumer, (overrides: Row[]) => unknown> = {
  taxTableProjection: (overrides) => resolve(overrides, LAST).years.map((y) => TAX_KEYS.map((k) => y.values[k])),
  // every index-linked escalation's factors, 2026/27 to LAST
  incomeEscalation: (overrides) => {
    const rates = ratesFromConfig(resolve(overrides, LAST).years);
    return (Object.keys(ESCALATION_RATE_KEYS) as (keyof typeof ESCALATION_RATE_KEYS)[]).map((t) =>
      escalationFactors({ escalationType: t, escalationRate: null }, 2026, LAST, rates));
  },
  realTermsDeflator: (overrides) => {
    const rates = ratesFromConfig(resolve(overrides, LAST).years);
    return Array.from({ length: LAST - 2026 + 1 }, (_, i) => cpiDeflator(2026, 2026 + i, rates));
  },
  // incomes either side of every threshold, every year
  incomeTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      [5_000, 20_000, 60_000, 110_000, 130_000, 200_000].map((income) => incomeTax({ nonSavingsIncome: income }, incomeTaxSettings(y)).tax)),
  // savings on top of non-savings income either side of every threshold, and with dividends above them, every year
  savingsTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) => {
      const s = incomeTaxSettings(y);
      return [[8_000, 20_000, 0], [15_000, 4_000, 0], [45_000, 6_000, 0], [50_000, 271, 0], [125_000, 500, 0], [150_000, 2_000, 0], [30_000, 1_000, 20_000]]
        .map(([nonSavingsIncome, savingsIncome, above]) => {
          const nonSavings = incomeTax({ nonSavingsIncome, adjustedNetIncome: nonSavingsIncome + savingsIncome + above }, s);
          return savingsTax({ savingsIncome, nonSavings, taxableIncomeAbove: above }, s, savingsTaxSettings(y)).tax;
        });
    }),
  // dividends either side of every threshold, alone and on top of other income and savings (where the allowance's order matters), every year
  dividendTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      [[0, 0, 600], [0, 5_000, 20_000], [50_000, 0, 10_000], [8_000, 4_000, 20_000], [12_570, 0, 50_000], [30_000, 0, 30_000], [45_000, 1_000, 20_000], [100_000, 0, 30_000], [150_000, 0, 10_000]]
        .map(([nonSavingsIncome, savingsIncome, dividendIncome]) => stackedIncomeTax(
          { nonSavingsIncome, savingsIncome, dividendIncome }, incomeTaxSettings(y), savingsTaxSettings(y), dividendTaxSettings(y),
          { allowancesAgainstOtherIncomeFirst: settingFlag(y, 'incomeTax.allowancesAgainstOtherIncomeFirst') },
        ).tax)),
  tradingProfit: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      [500, 2_500, 10_000].map((amount) => tradingProfit([{ amount, usesTradingAllowance: true }], settingNumber(y, 'trading.tradingAllowance')).profit)),
  // earnings and profits either side of every threshold, alone and together, every year
  nationalInsurance: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      [[5_000, 0], [20_000, 0], [60_000, 0], [0, 5_000], [0, 20_000], [0, 60_000], [30_000, 40_000]].map(([earnings, profits]) =>
        nationalInsurance({ taxYear: y.year, employmentEarnings: [earnings], class4Profits: profits, statePensionAge: { date: '2060-01-01', description: '68' } }, nationalInsuranceSettings(y)).total)),
  // a forecast, a deferred part pension from years, a pre-2016 pension, and earnings and profits either side of the thresholds, every year
  statePension: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const settings = (y: number) => years[y - 2026];
    const sp = (over: Partial<StatePensionFacts>): StatePensionFacts => ({
      id: 'sp', personId: 'p', forecastWeekly: null, basicWeekly: null, additionalWeekly: null, weeklyAsAt: null,
      qualifyingYears: null, qualifyingYearsAsAt: null, continueAccruing: false, deferralYears: 0, ...over,
    });
    const spa = { date: '2027-06-01', description: '67' };
    const plans = [
      planStatePension(sp({ forecastWeekly: 200, weeklyAsAt: '2026-06-01' }), 'new', spa, 2026, 'A', []),
      planStatePension(sp({ qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01', deferralYears: 2 }), 'new', spa, 2026, 'B', []),
      planStatePension(sp({ basicWeekly: 150, additionalWeekly: 40, weeklyAsAt: '2026-06-01' }), 'pre2016', null, 2026, 'C', []),
    ];
    return years.map((y) => [
      ...plans.map((plan) => statePensionInYear(plan!, y.year, settings, rates, 2026).amount),
      ...[[7_000, 0], [7_500, 0], [8_000, 0], [0, 7_000], [0, 7_500], [0, 8_000]].map(([employment, selfEmployedProfits]) =>
        qualifiesForYear({ employment, selfEmployedProfits }, y).qualifies),
    ]);
  },
  // deferred schemes revalued by CPI and RPI and taken early (at 54, under the minimum pension age) with the most tax-free cash,
  // one big enough to hit the Lump Sum Allowance, one for someone with most of their Lump Sum and Death Benefit Allowance
  // used (so it binds), and one in payment rising with RPI; amounts and warnings, every year
  dbPension: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const settings = (y: number) => years[y - 2026];
    const db = (over: Partial<DbPensionFacts>): DbPensionFacts => ({
      id: 'db', personId: 'p', schemeName: 'Acme', annualPension: 20_000, pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 60,
      startAgeYears: 54, startAgeMonths: 0, revaluationType: 'cpi', revaluationRate: null, revaluationCap: null, increaseType: 'rpi', increaseRate: null,
      increaseCap: null, earlyRetirementFactor: 0.03, lateRetirementFactor: 0, commutationFactor: 15, taxFreeCash: 'maximum', taxFreeCashAmount: null, ...over,
    });
    const warnings: string[] = [];
    const plans = [
      planDbPension(db({}), '1980-01-01', 2026, 'A', warnings)!,
      planDbPension(db({ revaluationType: 'rpi', annualPension: 200_000 }), '1980-01-01', 2026, 'B', warnings)!,
      planDbPension(db({ inPayment: true, startAgeYears: null, taxFreeCash: 'none' }), '1950-01-01', 2026, 'C', warnings)!,
      planDbPension(db({ annualPension: 100_000 }), '1980-01-01', 2026, 'D', warnings)!,
    ];
    const accounts = plans.map((_, i) => new AllowanceAccount({ ...NO_ALLOWANCE_FACTS, lsdbaUsed: i === 3 ? 1_000_000 : 0 }));
    const amounts = years.map((y) => plans.map((plan, i) => { const r = dbPensionInYear(plan, y.year, settings, rates, 2026, warnings, 'x', accounts[i]); return [r.pension, r.lumpSum]; }));
    return [amounts, warnings];
  },
  // annuities rising with CPI and with RPI (uncapped, so every rate change shows), every year
  annuity: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const a = (increaseType: AnnuityFacts['increaseType']): AnnuityFacts => ({
      id: 'a', personId: 'p', provider: 'Acme', annualAmount: 6_000, amountAsAt: '2026-06-01', increaseType, increaseRate: null, increaseCap: null, endDate: null,
    });
    return years.map((y) => [annuityInYear(a('cpi'), y.year, rates, 2026).amount, annuityInYear(a('rpi'), y.year, rates, 2026).amount]);
  },
  // £100,000 buying a level and a rising annuity each year, at every age from 50 to 90 (FAT-200)
  annuityPurchase: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const params = (increase: 'none' | 'rpi'): DcAnnuityParams => ({
      portion: 'all', portionAmount: null, portionPercent: null, taxFreeCash: 'none', taxFreeCashAmount: null, increase, increaseRate: null, rate: null,
      provider: null, frequency: 'monthly', timing: 'advance', guaranteeYears: 0, jointLifePersonId: null, jointLifeRate: null, charge: 'none', chargeAmount: null, chargePercent: null,
    });
    return years.map((y) => Array.from({ length: 41 }, (_, i) => [priceAnnuity(100_000, params('none'), 50 + i, y.year, rates).annualAmount, priceAnnuity(100_000, params('rpi'), 50 + i, y.year, rates).annualAmount]));
  },
  // a DC pot growing at its risk level's rate (Balanced) each year, the rate at every level, when people born each year from 1966 to 1990 can first draw on it,
  // drawdown income rising with CPI each year (FAT-68), and £400,000 crystallised each year by someone with most of their
  // Lump Sum Allowance used, and by someone with most of their Lump Sum and Death Benefit Allowance used (FAT-69)
  dcPension: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const minimum = (y: number) => settingNumber(years[y - 2026], 'pensions.normalMinimumPensionAge');
    let value = 100_000;
    const values = years.map((y) => (value = growDcPot({ crystallised: 0, uncrystallised: value }, dcGrowthRate({ growthRate: null }, y.year, rates), 0).uncrystallised.closing));
    // the growth rate at each risk level, every year (FAT-171)
    const byLevel = years.map((y) => RISK_LEVELS.map((riskLevel) => dcGrowthRate({ growthRate: null, riskLevel }, y.year, rates)));
    const access = Array.from({ length: 25 }, (_, i) => pensionAccessFrom(`${1966 + i}-07-01`, null, minimum, 2026, LAST).from);
    const plan: DcPlanFacts = {
      id: 'p', dcPensionId: 'dc', startAge: 60, sortOrder: 0, eventType: 'dc_drawdown',
      params: { crystallise: 'none', crystalliseAmount: null, annualIncome: 10_000, endAge: null, increase: 'cpi', increaseRate: null },
    };
    const schedule = scheduleDcPlan(plan, '1966-01-01', { from: '2026-04-06', age: 55, protected: false }, 2026, LAST, 'x', []);
    const income = years.map((y) => dcStepsForYear([schedule], y.year, rates).map((s) => (s.kind === 'small_pot' || s.kind === 'annuity' ? 0 : s.amount)));
    const taxFree = years.map((y) => [{ lsaUsed: 250_000 }, { lsdbaUsed: 1_000_000 }].map((used) => {
      const account = new AllowanceAccount({ ...NO_ALLOWANCE_FACTS, ...used });
      return withdrawFromPot({ crystallised: 0, uncrystallised: 400_000 }, [{ kind: 'crystallise', planId: 'p', amount: 'all' }], null, (due) => account.take(y, y.year, due)).taxFree;
    }));
    // a £10,500 pot as a small pot each year (FAT-160): allowed or not by the limit
    const smallPot = years.map((y) => smallPotBlock(10_500, y, false, 0)?.reason ?? 'ok');
    return [values, byLevel, access, income, taxFree, smallPot];
  },
  // a year's interest on £10,000 in an account with no rate of its own, every year
  cashAccount: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    return years.map((y) => cashInterest(10_000, cashInterestRate({ interestRate: null }, y.year, rates), [{ personId: 'p', share: 1 }]).interest);
  },
  // the interest on a cash reserve built from a £30,000 salary, every year (FAT-109)
  cashReserve: (overrides) => {
    const p = project({
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
      people: [{ id: 'p', firstName: 'P', lastName: 'Q', dateOfBirth: '1980-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null }],
      profiles: [{ personId: 'p', ageAtDeath: 90 }],
      incomes: [{ id: 'pay', personId: 'p', incomeType: 'employment', description: null, amount: 30_000, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null }],
    }, { id: SCEN, caseId: CASE }, { overrides });
    return p.years.filter((y) => y.year <= LAST).map((y) => y.assets.find((a) => a.assetId === cashReserveId('p'))?.growth ?? 0);
  },
  // the shortfall funding (FAT-114, FAT-115): Ann's draws from plans of every kind, and Bob's from the cash he keeps
  shortfallFunding: (overrides) => [
    fundingSummary(projectFunding(richHousehold(), overrides), 10),
    fundingSummary(projectFunding(smallHousehold(), overrides), 3),
  ],
  // a business with no rate of its own, every year, and the gain on art sold for £9,000 at a cost of £1,000 (FAT-107)
  otherAsset: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    return years.map((y) => [
      otherAssetGrowth({ kind: 'business', growthRate: null, projectValue: true }, y.year, rates).rate,
      otherAssetSale({ kind: 'art', isWasting: false, value: 9_000, cost: 1_000, params: { price: null, saleCostsRate: null }, chattelsExemption: settingNumber(y, 'cgt.chattelsExemption') }).gain,
    ]);
  },
  // the growth rate of a property with no rate of its own, every year
  property: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    return years.map((y) => propertyGrowthRate({ growthRate: null }, y.year, rates));
  },
  // sale costs on a sale with no rate of its own, and relief on a home lived in for its first five years, every year (FAT-90)
  propertySale: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    return years.map((y) => [
      saleCostsRate({ saleCostsRate: null }, y.year, rates),
      privateResidenceRelief({
        use: 'buy_to_let', purchaseDate: '2010-04-06', periods: [{ fromDate: '2010-04-06', toDate: '2015-04-06' }], disposalDate: disposalDate(y.year),
        finalPeriodMonths: settingNumber(y, 'cgt.prrFinalPeriodMonths'),
      }).fraction,
    ]);
  },
  // a £20,000 gain on £30,000 of taxable income, straddling the basic rate band, every year (FAT-91)
  capitalGainsTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      capitalGainsTax({ gains: [20_000], lossesBroughtForward: 0, taxableIncome: 30_000, basicRateLimit: incomeTaxSettings(y).basicRateLimit }, cgtSettings(y)).tax),
  // the growth rate of an investment with no rate of its own, at each risk level, every year (FAT-89, FAT-171)
  investment: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    return years.map((y) => RISK_LEVELS.map((riskLevel) => investmentGrowthRate({ growthRate: null, riskLevel }, y.year, rates)));
  },
  // a £100,000 bond from 6 April 2020, no rate of its own: each year's allowance added and growth on £100,000 (FAT-93)
  // bond gains on top of pay and interest, onshore and offshore, 1 or 10 years, either side of every savings threshold, every year
  bondGainsTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) => {
      const s = incomeTaxSettings(y);
      const ss = savingsTaxSettings(y);
      const ds = dividendTaxSettings(y);
      const stack = (pay: number, interest: number, gains: number) => stackedIncomeTax(
        { nonSavingsIncome: pay, savingsIncome: interest, dividendIncome: 0, adjustedNetIncome: pay + interest + gains, incomeAbove: gains }, s, ss, ds,
        { allowancesAgainstOtherIncomeFirst: true },
      );
      return [[0, 0, 15_000, 1, true], [14_000, 0, 6_000, 1, false], [20_000, 0, 10_000, 10, true], [45_000, 400, 30_000, 5, false], [60_000, 0, 1_000, 1, true], [130_000, 0, 50_000, 3, true]]
        .map(([pay, interest, gain, years, onshore]) => {
          const actual = stack(pay as number, interest as number, gain as number);
          return bondGainsTax({
            gains: [{ gain: gain as number, years: years as number, onshore: onshore as boolean }], deficiency: 0,
            actual: { stacked: actual, settings: s, property: mainRatesAsPropertyRates(s), charged: actual.tax },
            forRelief: (g) => ({ stacked: stack(pay as number, interest as number, g), settings: s }), savings: ss, dividends: ds,
          }).totalIncomeTax;
        });
    }),
  investmentBonds: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const premiums = [{ date: '2020-04-06', amount: 100_000, segments: 1 }];
    return years.map((y) => {
      const r = bondYear({ premiums }, { value: 100_000, allowance: { available: 0, asAt: `${y.year - 1}-04-06`, withdrawalsToDate: 0, gainsTaxed: 0 }, segments: { segments: 1, premiums: 100_000, share: 1 } }, y.year, [],
        { growth: rates('economic.investmentReturn', y.year), charge: 0 }, { rate: settingNumber(y, 'bonds.allowanceRate'), years: settingNumber(y, 'bonds.allowanceYears') });
      return [r.allowance.added, r.growth];
    });
  },
  // £1,000 a month rent with £2,000 of expenses, rising with rental growth, voids from the setting, every year
  rentalIncome: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const r = {
      amount: 1_000, frequency: 'monthly' as const, startTaxYear: null, endTaxYear: null, escalationType: 'rental' as const, escalationRate: null,
      rental: { propertyAssetId: 'x', voidMonths: null, annualExpenses: 2_000 },
    };
    return years.map((y) => rentalInYear(r, y.year, 2026, rates));
  },
  // the reliefs on £5,000 of rent and an £8,000 lodger, no expenses; and property income in each band above a salary, every year
  propertyTax: (overrides) =>
    resolve(overrides, LAST).years.map((y) => {
      const reliefs = propertyReliefs(
        { rentARoom: { receipts: 8_000, expenses: 0, shared: false }, other: { receipts: 5_000, expenses: 0 } },
        { propertyAllowance: settingNumber(y, 'property.propertyAllowance'), rentARoomLimit: settingNumber(y, 'property.rentARoomLimit') },
      ).profit;
      const rules = { allowancesAgainstOtherIncomeFirst: settingFlag(y, 'incomeTax.allowancesAgainstOtherIncomeFirst') };
      const taxes = [[20_000, 10_000], [45_000, 20_000], [110_000, 100_000]].map(([n, r]) =>
        stackedIncomeTax({ nonSavingsIncome: n, propertyIncome: r, savingsIncome: 0, dividendIncome: 0 }, incomeTaxSettings(y), savingsTaxSettings(y), dividendTaxSettings(y), rules, propertyTaxSettings(y)).propertyTax!.tax);
      return [reliefs, ...taxes];
    }),
  // £8,000 of finance costs against £16,000 of profits, every year
  section24: (overrides) =>
    resolve(overrides, LAST).years.map((y) =>
      section24Relief({ financeCosts: 8_000, broughtForward: 0, adjustedProfits: 16_000, adjustedTotalIncome: 33_430, rate: propertyTaxSettings(y).basicRate }).reduction),
  // £5,000 of salary sacrifice from £60,000 (NI pay, over any cap), and £5,000 net relief at source on £2,000 of earnings (the basic amount), every year
  pensionContributions: (overrides) =>
    resolve(overrides, LAST).years.flatMap((y) => {
      const s = {
        basicRate: settingNumber(y, 'incomeTax.basicRate'), reliefBasicAmount: settingNumber(y, 'pensions.reliefBasicAmount'),
        salarySacrificeNiCap: settingNumberOrNull(y, 'ni.salarySacrificeNicExemptCap'),
      };
      const c = (over: Partial<ContributionFacts>): ContributionFacts => ({
        id: 'c', personId: 'p', assetId: 'a', employmentIncomeId: 'job', method: 'salary_sacrifice', employeeBasis: 'amount', employeeValue: 5_000, employeeAmountIsNet: false,
        employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null, ...over,
      });
      const sacrifice = pensionContributionsYear([c({})], y.year, y.year, () => 0, new Map([['job', { salary: 60_000, bonus: 0 }]]), 0, s);
      const ras = pensionContributionsYear([c({ method: 'relief_at_source', employmentIncomeId: null, employeeAmountIsNet: true })], y.year, y.year, () => 0, new Map([['job', { salary: 2_000, bonus: 0 }]]), 0, s);
      return [sacrifice.payForNi.get('job')!, ras.contributions[0].topUp];
    }),
  // £800 a year Gift Aid, grossed up at the basic rate, every year
  giftAid: (overrides) =>
    resolve(overrides, LAST).years.map((y) => giftAidYear([{
      id: 'g', personId: 'p', assetId: null, employmentIncomeId: null, method: 'gift_aid', employeeBasis: 'amount', employeeValue: 800, employeeAmountIsNet: true,
      employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    }], y.year, y.year, () => 0, settingNumber(y, 'incomeTax.basicRate')).gross),
  // Lifetime ISAs (FAT-97): £5,000 a year asked to be paid in at 18 and at 50 (over the limit, at each age edge), and
  // £10,000 withdrawn for another reason at 45 and at 60, every year
  // a £50,000 Bed and ISA in each year: what's subscribed is the allowance (FAT-174)
  isaAllowance: (overrides) =>
    resolve(overrides, LAST).years.map((y) => {
      const params = { amount: 'all' as const, exitCharge: null, adviserFee: null, feeFrom: 'transfer' as const, monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false, method: null, segments: null };
      const r = investmentTransfersForYear(y.year, [{ id: 't', sourceId: 'g', targetId: 'i', year: y.year, sortOrder: 0, params }], [
        { id: 'g', assetId: 'g', label: 'g', wrapper: 'gia', owners: [{ personId: 'p', share: 1 }], value: 50_000, cost: 50_000 },
        { id: 'i', assetId: 'i', label: 'i', wrapper: 'isa', owners: [{ personId: 'p', share: 1 }], value: 0, cost: 0 },
      ], { allowanceLeft: new Map([['p', settingNumber(y, 'isa.annualLimit')]]), lisaCharge: () => 0, holderName: () => 'P' });
      return r.isaUsed.get('p') ?? 0;
    }),
  // payments into ISAs (FAT-103): £50,000 into an ISA, and into a cash ISA under 65 with the allowance no limit
  isaPayments: (overrides) =>
    resolve(overrides, LAST).years.flatMap((y) => {
      const claim = (kind: 'isa' | 'cash_isa') => ({ paymentId: 'p', targetId: 't', targetLabel: 'T', kind, paidFrom: 'cash' as const, requested: 50_000 });
      return [
        allocatePayments([claim('isa')], 0, settingNumber(y, 'isa.annualLimit'), null).total,
        allocatePayments([claim('cash_isa')], 0, 1e9, settingNumber(y, 'isa.cashLimitUnder65')).total,
      ];
    }),
  // the pension annual allowance (FAT-103): £70,000 in on modest income; £15,000 in with the MPAA; and the taper at
  // threshold income £210,000 and adjusted income £300,000, and at £400,000 and £500,000 (the minimum), every year
  annualAllowance: (overrides) =>
    resolve(overrides, LAST).years.flatMap((y) => {
      const s = annualAllowanceSettings(y);
      const run = (input: number, threshold: number, adjusted: number, mpaa = false) =>
        annualAllowanceYear({ year: y.year, input, thresholdIncome: threshold, adjustedIncome: adjusted, mpaaApplies: mpaa, member: true, carriedIn: [] }, s);
      return [run(70_000, 50_000, 50_000).excess, run(15_000, 50_000, 50_000, true).excess, run(0, 210_000, 300_000).allowance, run(0, 400_000, 500_000).allowance];
    }),
  lisa: (overrides) =>
    resolve(overrides, LAST).years.flatMap((y) => {
      const s = lisaSettings(y);
      const c: ContributionFacts = {
        id: 'l', personId: 'p', assetId: 'a', employmentIncomeId: null, method: 'personal_no_relief', employeeBasis: 'amount', employeeValue: 5_000, employeeAmountIsNet: false,
        employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
      };
      return [
        ...[18, 50].flatMap((age) => { const r = lisaContributionsYear([c], y.year, y.year, () => 0, age, s); return [r.paid, r.bonus]; }),
        ...[45, 60].map((age) => lisaWithdrawalCharge(10_000, { age, reason: 'other', dying: false }, s)),
      ];
    }),
  // VCT, EIS and SEIS (FAT-98): £3m subscribed to each scheme in the year (over every limit), with tax to absorb it;
  // and, for each scheme, a lot held 1 to 10 years sold in full, every year
  ventureCapital: (overrides) =>
    resolve(overrides, LAST).years.flatMap((y) => {
      const s = ventureSettings(y);
      const lot = (id: string, scheme: VentureLot['scheme'], year: number): VentureLot => ({
        id, assetId: 'a', personId: 'p', scheme, date: `${year}-04-06`, cost: 3_000_000, held: 1, rate: s.rate[scheme], claimYear: year,
        reliefDue: s.rate[scheme] * 3_000_000, reliefGiven: s.rate[scheme] * 3_000_000, newInProjection: true,
      });
      const r = reliefForYear((['vct', 'eis', 'seis'] as const).map((k) => lot(k, k, y.year)), 10_000_000, s);
      const sales = (['vct', 'eis', 'seis'] as const).flatMap((k) => Array.from({ length: 10 }, (_, i) =>
        sellFromLots([lot(k, k, y.year - 1 - i)], 4_000_000, 4_000_000, `${y.year}-04-06`, s).parts[0].withdrawn));
      return [r.byScheme.vct.due, r.byScheme.eis.due, r.byScheme.seis.due, ...sales];
    }),
  // Three people's loans run through every year, the balances carried on (FAT-86, FAT-87):
  //  - a loan on every plan, through self-assessment on £150,000 earned and £2,100 unearned (just over the
  //    unearned income threshold), each written off by its term during the run (first due 2035 less the term),
  //    and an older Plan 1 written off at 65 (born 1975, so in 2040/41);
  //  - Plan 2 on £40,000 (between the interest thresholds, so the lowest rate, margin and upper threshold count);
  //  - Plan 2 before repayments are due (the highest rate).
  // a mortgage fixed for a year, then the base rate plus 1%: the rate and the year's interest after the fix, every year (FAT-101)
  liabilities: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const f: LiabilityFacts = {
      id: 'm', category: 'mortgage', name: 'M', balance: 100_000, interestRate: 0.04, repaymentType: 'interest_only', interestOnlyPart: null,
      termEnd: '2060-03-01', fixedUntil: '2026-04-01', reversion: 'base', reversionMargin: 0.01, reversionRate: null, monthlyPayment: null,
      overpayYearly: null, ercRate: null, clearedMonthly: false,
    };
    return years.map((y) => liabilityYear(f, startLiability(f), { year: y.year, baseRate: rates('economic.baseRate', y.year) }).interest);
  },
  // an indexed premium of £100 a month from the case's start: each year's premium (FAT-104)
  protectionPremiums: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const rates = ratesFromConfig(years);
    const p = { premiumAmount: 100, premiumFrequency: 'monthly' as const, premiumBasis: 'indexed' as const };
    return years.map((y) => yearlyPremium(p, y.year, years[0].year, rates));
  },
  studentLoans: (overrides) => {
    const years = resolve(overrides, LAST).years;
    const people: { loans: StudentLoanFacts[]; earned: number; unearned: number; trading: boolean }[] = [
      {
        loans: [
          ...(['plan_1', 'plan_2', 'plan_4', 'plan_5', 'postgraduate'] as const).map((plan) => ({
            id: plan, personId: 'p', plan, balance: 500_000, balanceAsAt: '2026-04-06', firstRepaymentTaxYear: 2035 - ({ plan_1: 25, plan_2: 30, plan_4: 30, plan_5: 40, postgraduate: 30 })[plan], firstLoanBeforeCutoff: false,
          })),
        ],
        earned: 150_000, unearned: 2_100, trading: true,
      },
      { loans: [{ id: 'older', personId: 'p', plan: 'plan_1', balance: 500_000, balanceAsAt: '2026-04-06', firstRepaymentTaxYear: 2000, firstLoanBeforeCutoff: true }], earned: 30_000, unearned: 0, trading: true },
      { loans: [{ id: 'p2', personId: 'p', plan: 'plan_2', balance: 500_000, balanceAsAt: '2026-04-06', firstRepaymentTaxYear: 2020, firstLoanBeforeCutoff: false }], earned: 40_000, unearned: 0, trading: true },
      { loans: [{ id: 'studying', personId: 'p', plan: 'plan_2', balance: 50_000, balanceAsAt: '2026-04-06', firstRepaymentTaxYear: 2100, firstLoanBeforeCutoff: false }], earned: 0, unearned: 0, trading: false },
    ];
    return people.map((who) => {
      let states: StudentLoanStates = initialStudentLoanStates(who.loans);
      return years.map((y, i) => {
        const r = studentLoansForYear({
          loans: who.loans, states, year: y.year, dateOfBirth: '1975-06-15', finalYear: false,
          income: { jobs: [], earned: who.earned, unearned: who.unearned, reliefAtSourceGross: 0, hasTradingOrPropertyIncome: { trading: who.trading, property: false }, higherRateReliefToClaim: false },
          repayment: studentLoanSettings(y), balance: studentLoanBalanceSettings(y, i > 0 ? years[i - 1] : null),
        });
        states = r.states;
        return r.balances.map((b) => [b.interest, b.repayment, b.writtenOff, b.closing]);
      });
    });
  },
};

describe('which calculations use each setting', () => {
  it('lists every setting, each used now or planned for a phase', () => {
    expect(Object.keys(CONFIG_USAGE).sort()).toEqual([...CONFIG_KEYS].sort());
    for (const key of CONFIG_KEYS) {
      const use = CONFIG_USAGE[key];
      expect(use.usedBy.length + use.planned.length, key).toBeGreaterThan(0);
      for (const p of use.planned) expect(p, key).toMatch(/^Phase \d+[a-z]?: /);
    }
  });

  it('every consumer has a probe', () => {
    expect(Object.keys(PROBES).sort()).toEqual(Object.keys(CONFIG_CONSUMERS).sort());
  });

  const used = CONFIG_KEYS.flatMap((key) => CONFIG_USAGE[key].usedBy.map((c) => [key, c] as const));
  it.each(used)('changing %s changes %s', (key, consumer) => {
    const current = asNumber(at(base, 2026).values[key]);
    const changed = PROBES[consumer]([row('case', key, testValue(key, current), null, null)]);
    expect(changed).not.toEqual(PROBES[consumer]([]));
  });
});
