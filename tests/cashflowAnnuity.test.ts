import { describe, expect, it } from 'vitest';
import {
  annuityInYear, annuityIsProjected, checkInvariants, formatViolations, indexationFactor, project, ratesFromConfig, resolveConfig,
  type AnnuityFacts, type CaseFacts, type ProjectPerson, type Projection, type RateLookup,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-65: annuities already being paid. Hand-worked with fixed rates where
// possible, so every figure can be checked on a calculator.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const scenario = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };
const years = resolveConfig({ fromYear: 2026, toYear: 2080, overrides: [] }).years;
const settings = (y: number) => years[y - 2026];
const rates = ratesFromConfig(years);
const cpi = (y: number) => settings(y).values['economic.cpi'] as number;
const rpi = (y: number) => settings(y).values['economic.rpi'] as number;

const annuity = (over: Partial<AnnuityFacts> = {}): AnnuityFacts => ({
  id: 'a1', personId: 'p1', provider: 'Acme Life', annualAmount: 6_000, amountAsAt: '2026-06-01', increaseType: 'none', increaseRate: null,
  increaseCap: null, endDate: null, ...over,
});
const paid = (facts: AnnuityFacts, year: number, r: RateLookup = rates) => annuityInYear(facts, year, r, 2026);

describe('each kind of increase', () => {
  it('level: the same every year', () => {
    expect(paid(annuity(), 2026).amount).toBe(6_000);
    expect(paid(annuity(), 2050).amount).toBe(6_000);
    expect(paid(annuity(), 2050).explanation).toBe('£6,000.00 a year (1 June 2026).');
  });
  it('fixed 3%: once each tax year after the amount’s year', () => {
    const a = annuity({ increaseType: 'fixed', increaseRate: 0.03 });
    expect(paid(a, 2026).amount).toBe(6_000);
    expect(paid(a, 2027).amount).toBeCloseTo(6_180, 9);
    expect(paid(a, 2030).amount).toBeCloseTo(6_000 * 1.03 ** 4, 9);
    expect(paid(a, 2030).explanation).toBe('£6,000.00 a year (1 June 2026), × 1.1255 with increases since 2026/27.');
  });
  it('CPI: by each year’s CPI setting', () => {
    const a = annuity({ increaseType: 'cpi' });
    expect(paid(a, 2027).amount).toBeCloseTo(6_000 * (1 + cpi(2027)), 9);
    expect(paid(a, 2029).amount).toBeCloseTo(6_000 * (1 + cpi(2027)) * (1 + cpi(2028)) * (1 + cpi(2029)), 9);
  });
  it('RPI: by each year’s RPI setting', () => {
    const a = annuity({ increaseType: 'rpi' });
    expect(paid(a, 2028).amount).toBeCloseTo(6_000 * (1 + rpi(2027)) * (1 + rpi(2028)), 9);
  });
  it('RPI capped at 5%, and never below 0', () => {
    const swings: RateLookup = (key, y) => (key === 'economic.rpi' ? (y === 2027 ? 0.08 : y === 2028 ? -0.02 : 0.03) : 0.02);
    const a = annuity({ increaseType: 'rpi', increaseCap: 0.05 });
    expect(paid(a, 2027, swings).amount).toBeCloseTo(6_300, 9);
    expect(paid(a, 2028, swings).amount).toBeCloseTo(6_300, 9);
    expect(paid(a, 2029, swings).amount).toBeCloseTo(6_300 * 1.03, 9);
    expect(paid(a, 2029, swings).amount).toBeCloseTo(6_000 * indexationFactor('rpi', null, 0.05, 2026, 2029, swings), 9);
  });
  it('an amount dated before the projection rises from its own year', () => {
    // 1 June 2024: 2025/26 and 2026/27 rises by 2026/27 (2 years at 3%)
    const a = annuity({ amountAsAt: '2024-06-01', increaseType: 'fixed', increaseRate: 0.03 });
    expect(annuityInYear(a, 2026, rates, 2024).amount).toBeCloseTo(6_000 * 1.03 ** 2, 9);
  });
});

describe('a fixed-term annuity', () => {
  it('stops at its end date: the last year pays the whole months from 6 April', () => {
    // ends 31 October 2031: 6 April to 1 November is 6 whole months
    const a = annuity({ endDate: '2031-10-31', increaseType: 'fixed', increaseRate: 0.02 });
    expect(paid(a, 2030).amount).toBeCloseTo(6_000 * 1.02 ** 4, 9);
    expect(paid(a, 2031).amount).toBeCloseTo((6_000 * 1.02 ** 5 * 6) / 12, 9);
    expect(paid(a, 2031).explanation).toBe('£6,000.00 a year (1 June 2026), × 1.1041 with increases since 2026/27; ends 31 October 2031: 6 months paid this year.');
    expect(paid(a, 2032).amount).toBe(0);
  });
  it('ending on 5 April pays the whole of that tax year', () => {
    expect(paid(annuity({ endDate: '2032-04-05' }), 2031).amount).toBe(6_000);
    expect(paid(annuity({ endDate: '2032-04-05' }), 2032).amount).toBe(0);
  });
  it('one that ended before the projection isn’t projected, with a warning', () => {
    const w: string[] = [];
    expect(annuityIsProjected(annuity({ amountAsAt: '2020-01-01', endDate: '2026-03-31' }), 2026, 'Ann Smith', w)).toBe(false);
    expect(w).toEqual(['Ann Smith’s Acme Life annuity ended on 31 March 2026, before the projection, so it isn’t projected.']);
    expect(annuityIsProjected(annuity({ endDate: '2026-05-01' }), 2026, 'Ann Smith', [])).toBe(true);
  });
});

// ------------------------------------------------------------ in the projection

const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1955-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const run = (annuities: AnnuityFacts[], ageAtDeath = 90): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: ann.id, ageAtDeath }], incomes: [], annuities,
  };
  const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;

describe('in the projection', () => {
  it('is taxed as pension income, with no NI', () => {
    const p = run([annuity({ annualAmount: 20_000 })]);
    const y = year(p, 2026);
    const line = y.lines.find((l) => l.id === '2026:income:annuity:a1')!;
    expect(line).toMatchObject({ category: 'income', label: 'Annuity: Acme Life', annuityId: 'a1', personId: 'p1', amount: 20_000 });
    expect(y.people[0].grossIncome).toBe(20_000);
    const pa = settings(2026).values['incomeTax.personalAllowance'] as number;
    expect(y.people[0].tax).toBeCloseTo((20_000 - pa) * 0.2, 6);
    expect(y.people[0].taxDetail!.nationalInsurance.total).toBe(0);
  });

  it('several add up, and stop when the person dies', () => {
    // Ann dies at 80 (last year 2034/35); Bob, born 1960, lives on, so the projection carries on past her death
    const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1960-01-01', sex: 'male' };
    const f: CaseFacts = {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann, bob],
      profiles: [{ personId: ann.id, ageAtDeath: 80 }, { personId: bob.id, ageAtDeath: 90 }], incomes: [],
      annuities: [annuity(), annuity({ id: 'a2', provider: 'Other', annualAmount: 1_000 })],
    };
    const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST] });
    expect(year(p, 2030).lines.filter((l) => l.annuityId)).toHaveLength(2);
    expect(year(p, 2030).people[0].grossIncome).toBe(7_000);
    const after = p.years.filter((y) => !y.people[0].alive);
    expect(after.length).toBeGreaterThan(10);
    expect(after.some((y) => y.lines.some((l) => l.annuityId))).toBe(false);
  });

  it('one belonging to someone who isn’t a client isn’t projected', () => {
    const f: CaseFacts = {
      caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
      people: [ann, { ...ann, id: 'p2', firstName: 'Kid', isClient: false }], profiles: [{ personId: ann.id, ageAtDeath: 90 }], incomes: [],
      annuities: [annuity({ personId: 'p2' })],
    };
    const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST] });
    expect(p.warnings).toContain('The Acme Life annuity of Kid Smith, who isn’t a client, isn’t projected.');
    expect(p.years.some((y) => y.lines.some((l) => l.annuityId))).toBe(false);
  });
});
