import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, planStatePension, project, qualifiesForYear, ratesFromConfig, resolveConfig, statePensionAge, statePensionInYear,
  statePensionScheme, weeksPaidIn, wholeWeeksBetween, cpiDeflator,
  type CaseFacts, type ProjectIncome, type ProjectPerson, type Projection, type StatePensionFacts,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-63: State Pension. Hand-worked from the published rates: new State
// Pension £241.30 a week in 2026/27 and £250.70 in 2027/28; basic State
// Pension £184.90 in 2026/27; lower earnings limit £129 a week (2026/27) and
// £133 (2027/28); small profits threshold £7,105 (2026/27). A year is 52 weeks.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const scenario = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };

const years = resolveConfig({ fromYear: 2026, toYear: 2080, overrides: [] }).years;
const settings = (y: number) => years[y - 2026];
const rates = ratesFromConfig(years);
const full = (y: number) => settings(y).values['statePension.newFullWeekly'] as number;

const sp = (over: Partial<StatePensionFacts> = {}): StatePensionFacts => ({
  id: 'sp1', personId: 'p1', forecastWeekly: null, basicWeekly: null, additionalWeekly: null, weeklyAsAt: null,
  qualifyingYears: null, qualifyingYearsAsAt: null, continueAccruing: false, deferralYears: 0, ...over,
});
/** A plan for someone whose State Pension age is `spaDate`. */
const plan = (facts: StatePensionFacts, spaDate: string | null, warnings: string[] = []) =>
  planStatePension(facts, 'new', { date: spaDate, description: '67' }, 2026, 'Ann', warnings)!;
const paid = (facts: StatePensionFacts, spaDate: string | null, year: number) => statePensionInYear(plan(facts, spaDate), year, settings, rates, 2026);

describe('who gets the new State Pension', () => {
  it('men born from 6 April 1951 and women from 6 April 1953', () => {
    expect(statePensionScheme('1951-04-05', 'male')).toBe('pre2016');
    expect(statePensionScheme('1951-04-06', 'male')).toBe('new');
    expect(statePensionScheme('1953-04-05', 'female')).toBe('pre2016');
    expect(statePensionScheme('1953-04-06', 'female')).toBe('new');
    expect(statePensionScheme('1951-04-05', 'female')).toBe('pre2016');
    expect(statePensionScheme('1965-01-01', null)).toBe('new');
    expect(statePensionScheme('1940-01-01', null)).toBe('pre2016');
  });
  it('between the two dates it depends on sex; no sex or no date of birth means it can’t be told', () => {
    expect(statePensionScheme('1952-01-01', null)).toBeNull();
    expect(statePensionScheme(null, 'female')).toBeNull();
  });
});

describe('the amount from qualifying years', () => {
  it('under 10 years: nothing, with a note saying why', () => {
    const r = paid(sp({ qualifyingYears: 9, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', 2027);
    expect(r.amount).toBe(0);
    expect(r.note).toBe('No State Pension: 9 qualifying years, fewer than the 10 needed.');
  });
  it('exactly 10 years: 10/35 of the full rate', () => {
    expect(paid(sp({ qualifyingYears: 10, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', 2026).amount).toBeCloseTo((241.3 * 10) / 35 * 52, 9);
  });
  it('a part pension: 28 years is 28/35 of £250.70 = £200.56 a week, £10,429.12 a year (2027/28)', () => {
    const r = paid(sp({ qualifyingYears: 28, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', 2027);
    expect(r.weekly).toBeCloseTo(200.56, 9);
    expect(r.amount).toBeCloseTo(10_429.12, 9);
    expect(r.explanation).toBe('28 of 35 qualifying years × full rate £250.70 a week: £200.56 a week × 52 weeks.');
  });
  it('a full pension: 35 or more years is the full rate (£241.30 × 52 = £12,547.60 in 2026/27)', () => {
    expect(paid(sp({ qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', 2026).amount).toBeCloseTo(12_547.6, 9);
    expect(paid(sp({ qualifyingYears: 44, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', 2026).amount).toBeCloseTo(12_547.6, 9);
  });
  it('rises with the full rate (the triple lock) in later years', () => {
    for (const y of [2030, 2045]) {
      expect(paid(sp({ qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' }), '2020-01-01', y).amount).toBeCloseTo(full(y) * 52, 9);
      expect(full(y)).toBeGreaterThan(full(y - 1));
    }
  });
});

describe('a DWP forecast', () => {
  it('takes priority over qualifying years, and rises with the full rate from its own year', () => {
    const facts = sp({ forecastWeekly: 221.2, weeklyAsAt: '2026-11-01', qualifyingYears: 12, qualifyingYearsAsAt: '2026-11-01' });
    expect(paid(facts, '2020-01-01', 2026).amount).toBeCloseTo(221.2 * 52, 9);
    expect(paid(facts, '2020-01-01', 2027).weekly).toBeCloseTo((221.2 * 250.7) / 241.3, 9);
  });
});

describe('when it starts', () => {
  it('pays whole weeks from State Pension age to 5 April in the first year, then 52', () => {
    // 1 June 2027 to 6 April 2028 is 310 days: 44 whole weeks
    expect(wholeWeeksBetween('2027-06-01', '2028-04-06')).toBe(44);
    expect(weeksPaidIn(2026, '2027-06-01')).toBe(0);
    expect(weeksPaidIn(2027, '2027-06-01')).toBe(44);
    expect(weeksPaidIn(2028, '2027-06-01')).toBe(52);
    expect(weeksPaidIn(2027, '2027-04-06')).toBe(52); // from the first day of the tax year
    expect(weeksPaidIn(2026, '2027-04-05')).toBe(0); // the last day: no whole week
  });

  // Edges of the State Pension age timetable (Pensions Act 1995 Schedule 4, as amended)
  it.each([
    ['1960-04-05', '2026-04-05', 2026, 52], // 66: reached on the last day of 2025/26, so 2026/27 is a full year
    ['1960-04-06', '2026-05-06', 2026, 47], // 66 and 1 month: 6 May 2026 to 6 April 2027 is 335 days
    ['1961-03-05', '2028-02-05', 2027, 8], // 66 and 11 months: 5 February to 6 April 2028 is 61 days
    ['1961-03-06', '2028-03-06', 2027, 4], // 67: 31 days
    ['1977-04-06', '2044-05-06', 2044, 47], // the rise to 68 begins: 6 May 2044
    ['1978-04-06', '2046-04-06', 2046, 52], // 68
  ])('born %s: State Pension age %s; in tax year %i, %i weeks', (dob, spaDate, taxYear, weeks) => {
    const spa = statePensionAge(dob);
    expect(spa.date).toBe(spaDate);
    const p = planStatePension(sp({ qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' }), 'new', spa, 2026, 'Ann', [])!;
    expect(weeksPaidIn(taxYear, p.start)).toBe(weeks);
    if (taxYear >= 2026) {
      expect(statePensionInYear(p, taxYear, settings, rates, 2026).amount).toBeCloseTo(full(taxYear) * weeks, 9);
      if (weeks < 52) expect(statePensionInYear(p, taxYear - 1, settings, rates, 2026).amount).toBe(0);
    }
  });

  it('reached before October 2020 (no date): paid in full every year', () => {
    expect(paid(sp({ forecastWeekly: 230, weeklyAsAt: '2026-06-01' }), null, 2026).weeks).toBe(52);
  });
});

describe('deferral', () => {
  const facts = sp({ qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01', deferralYears: 1 });
  it('starts a year later, increased by 1% for every 9 weeks (52 weeks: 52/9%)', () => {
    const p = plan(facts, '2027-06-01');
    expect(p.start).toBe('2028-06-01');
    expect(p.deferredWeeks).toBe(52);
    expect(statePensionInYear(p, 2027, settings, rates, 2026).amount).toBe(0);
    const first = statePensionInYear(p, 2028, settings, rates, 2026);
    expect(first.weeks).toBe(44);
    expect(first.weekly).toBeCloseTo(full(2028) * (1 + 52 / 9 / 100), 9);
  });
  it('the extra rises with CPI, the rest with the full rate', () => {
    const p = plan(facts, '2027-06-01');
    const extraAtClaim = full(2028) * (52 / 9 / 100);
    const cpi = cpiDeflator(2028, 2031, rates);
    expect(statePensionInYear(p, 2031, settings, rates, 2026).weekly).toBeCloseTo(full(2031) + extraAtClaim * cpi, 9);
  });
  it('under 9 weeks gives no increase', () => {
    const p = planStatePension(facts, 'new', { date: '2027-06-01', description: '67' }, 2026, 'Ann', [])!;
    expect(statePensionInYear({ ...p, deferredWeeks: 8 }, 2029, settings, rates, 2026).weekly).toBeCloseTo(full(2029), 9);
  });
  it('a 29 February State Pension age deferred a year starts on 28 February', () => {
    expect(plan(facts, '2028-02-29').start).toBe('2029-02-28');
  });
});

describe('reached State Pension age before 6 April 2016', () => {
  it('the basic part rises with the full basic rate, the additional part with CPI', () => {
    const p = planStatePension(sp({ basicWeekly: 169.5, additionalWeekly: 40, weeklyAsAt: '2026-04-06' }), 'pre2016', null, 2026, 'Ann', [])!;
    expect(statePensionInYear(p, 2026, settings, rates, 2026).amount).toBeCloseTo((169.5 + 40) * 52, 9);
    const basicRatio = (settings(2030).values['statePension.basicFullWeekly'] as number) / 184.9;
    expect(statePensionInYear(p, 2030, settings, rates, 2026).weekly).toBeCloseTo(169.5 * basicRatio + 40 * cpiDeflator(2026, 2030, rates), 9);
  });
  it('without the amounts being paid it isn’t projected, with a warning', () => {
    const w: string[] = [];
    expect(planStatePension(sp({ qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01' }), 'pre2016', null, 2026, 'Ann', w)).toBeNull();
    expect(w[0]).toMatch(/needs the basic and additional amounts/);
  });
});

describe('qualifying years still to come', () => {
  it('a year counts when earnings reach the lower earnings limit × 52 (£6,708) or profits the small profits threshold (£7,105)', () => {
    expect(qualifiesForYear({ employment: 6_708, selfEmployedProfits: 0 }, settings(2026)).qualifies).toBe(true);
    expect(qualifiesForYear({ employment: 6_707.99, selfEmployedProfits: 0 }, settings(2026)).qualifies).toBe(false);
    expect(qualifiesForYear({ employment: 0, selfEmployedProfits: 7_105 }, settings(2026)).qualifies).toBe(true);
    expect(qualifiesForYear({ employment: 0, selfEmployedProfits: 7_104.99 }, settings(2026)).qualifies).toBe(false);
    expect(qualifiesForYear({ employment: 6_900, selfEmployedProfits: 0 }, settings(2027)).qualifies).toBe(false); // £133 × 52 = £6,916
  });
});

// ------------------------------------------------------------ in the projection

let n = 0;
const person = (p: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id: `p${++n}`, firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1962-01-01', sex: 'female', taxResidency: 'ruk',
  isClient: true, dateOfDeath: null, archivedAt: null, ...p,
});
const salary = (personId: string, amount: number, endTaxYear: number | null = null): ProjectIncome => ({
  id: `i${++n}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual',
  startTaxYear: null, endTaxYear, escalationType: 'none', escalationRate: null, employment: null, selfEmployment: null,
});
const run = (people: ProjectPerson[], statePensions: StatePensionFacts[], incomes: ProjectIncome[] = []): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
    people, profiles: people.map((p) => ({ personId: p.id, ageAtDeath: 80 })), incomes, statePensions,
  };
  const p = project(f, scenario, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const lineOf = (p: Projection, y: number, id: string) => year(p, y).lines.find((l) => l.id === id);

describe('in the projection', () => {
  // Born 1 January 1962: State Pension age 67 on 1 January 2029 (2028/29); qualifying years can be added for 2026/27 and 2027/28.
  it('is taxed as income from State Pension age, with no National Insurance', () => {
    const ann = person();
    const p = run([ann], [sp({ personId: ann.id, qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' })]);
    expect(lineOf(p, 2027, `2027:income:state-pension:${ann.id}`)).toBeUndefined();
    const first = lineOf(p, 2028, `2028:income:state-pension:${ann.id}`)!;
    expect(first).toMatchObject({ category: 'income', label: 'State Pension', statePensionId: 'sp1' });
    expect(first.amount).toBeCloseTo(full(2028) * 13, 9); // 1 January to 6 April 2029: 95 days, 13 weeks
    const y = year(p, 2030);
    const amount = full(2030) * 52;
    expect(y.people[0].grossIncome).toBeCloseTo(amount, 9);
    const pa = settings(2030).values['incomeTax.personalAllowance'] as number;
    expect(y.people[0].tax).toBeCloseTo(Math.max(0, amount - pa) * 0.2, 6);
    expect(y.people[0].taxDetail!.nationalInsurance.total).toBe(0);
  });

  it('adds a qualifying year for each year before State Pension age with earnings over the limit', () => {
    const ann = person();
    const p = run([ann], [sp({ personId: ann.id, qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01' })], [salary(ann.id, 20_000, 2027)]);
    expect(lineOf(p, 2026, `2026:note:${ann.id}:state-pension-year`)!.explanation).toMatch(/31 years so far/);
    expect(lineOf(p, 2027, `2027:note:${ann.id}:state-pension-year`)!.explanation).toMatch(/32 years so far/);
    expect(lineOf(p, 2028, `2028:note:${ann.id}:state-pension-year`)).toBeUndefined(); // the tax year of State Pension age
    expect(year(p, 2030).people[0].grossIncome).toBeCloseTo((full(2030) * 32) / 35 * 52, 9);
  });

  it('low earnings add nothing; the credits tick box adds a year every year', () => {
    const ann = person();
    const low = run([ann], [sp({ personId: ann.id, qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01' })], [salary(ann.id, 5_000)]);
    expect(year(low, 2030).people[0].grossIncome).toBeCloseTo(5_000 + (full(2030) * 30) / 35 * 52, 9);
    const credits = run([ann], [sp({ personId: ann.id, qualifyingYears: 30, qualifyingYearsAsAt: '2026-06-01', continueAccruing: true })]);
    expect(year(credits, 2030).people[0].grossIncome).toBeCloseTo((full(2030) * 32) / 35 * 52, 9);
  });

  it('years counted to a date before the projection: added with the tick box, otherwise a warning', () => {
    const ann = person();
    const facts = sp({ personId: ann.id, qualifyingYears: 30, qualifyingYearsAsAt: '2024-06-01' });
    const plain = run([ann], [facts]);
    expect(plain.warnings).toContain('Ann Smith’s qualifying years are counted to 1 June 2024. Tax years from 2024/25 to the start of the projection aren’t added, because no earnings are modelled for them.');
    expect(year(plain, 2030).people[0].grossIncome).toBeCloseTo((full(2030) * 30) / 35 * 52, 9);
    const credits = run([ann], [{ ...facts, continueAccruing: true }]);
    expect(year(credits, 2030).people[0].grossIncome).toBeCloseTo((full(2030) * 34) / 35 * 52, 9); // 2024/25 to 2027/28
  });

  it('under 10 years: a note in the first year, no income', () => {
    const ann = person();
    const p = run([ann], [sp({ personId: ann.id, qualifyingYears: 5, qualifyingYearsAsAt: '2026-06-01' })]);
    expect(lineOf(p, 2028, `2028:note:${ann.id}:state-pension`)!.explanation).toBe('No State Pension: 5 qualifying years, fewer than the 10 needed.');
    expect(lineOf(p, 2029, `2029:note:${ann.id}:state-pension`)).toBeUndefined();
    expect(year(p, 2030).people[0].grossIncome).toBe(0);
  });

  it('a forecast dated before the case’s first year rises from its own year’s full rate', () => {
    const ann = person();
    const p = project({
      caseRecord: { id: CASE, startTaxYear: 2027, valuationDate: '2027-06-01' }, people: [ann], profiles: [{ personId: ann.id, ageAtDeath: 80 }], incomes: [],
      statePensions: [sp({ personId: ann.id, forecastWeekly: 241.3, weeklyAsAt: '2026-11-01' })],
    }, scenario, { overrides: [NO_RESERVE_INTEREST] });
    expect(year(p, 2029).people[0].grossIncome).toBeCloseTo(full(2029) * 52, 9);
  });

  it('a deferred claim is an event', () => {
    const ann = person();
    const p = run([ann], [sp({ personId: ann.id, qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01', deferralYears: 2 })]);
    expect(lineOf(p, 2030, `2030:event:${ann.id}:state-pension-claimed`)!.explanation).toBe('Ann Smith claims their State Pension on 1 January 2031, 2 years after State Pension age.');
    expect(lineOf(p, 2029, `2029:income:state-pension:${ann.id}`)).toBeUndefined();
  });

  it('isn’t projected for someone who isn’t a client, or whose scheme can’t be told', () => {
    const ann = person();
    const kid = person({ firstName: 'Kit', isClient: false });
    const unsure = person({ firstName: 'Lee', dateOfBirth: '1952-06-01', sex: null });
    const p = run([ann, kid, unsure], [sp({ id: 'a', personId: kid.id, qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' }), sp({ id: 'b', personId: unsure.id, qualifyingYears: 35, qualifyingYearsAsAt: '2026-06-01' })]);
    expect(p.warnings).toContain('The State Pension of Kit Smith, who isn’t a client, isn’t projected.');
    expect(p.warnings).toContain('Lee Smith’s State Pension isn’t projected: it needs their sex to tell whether they get the new State Pension.');
  });
});
