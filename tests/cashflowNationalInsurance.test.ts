import { describe, expect, it } from 'vitest';
import {
  ANNUAL_BASIS_NOTE, nationalInsurance, nationalInsuranceSettings, resolveYearConfig, shareOfYearBeforeStatePensionAge, statePensionAge,
  type AssumptionOverride, type OverrideLevel, type StatePensionAge,
} from '@calc/core/cashflow';

// FAT-58: State Pension age, and employee (Class 1) and self-employed (Class 4)
// National Insurance. Expected figures are worked by hand from the 2026/27
// settings: primary threshold and lower profits limit £12,570; upper earnings
// and upper profits limits £50,270; Class 1 8% / 2%; Class 4 6% / 2%.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d1';
type Row = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;
let n = 0;
const override = (scope: OverrideLevel, key: string, value: number, from: number | null, to: number | null): Row => ({
  id: `o${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note: null, uprateBy: null,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? SCEN : null,
});
const settings = (year = 2026, overrides: Row[] = []) => nationalInsuranceSettings(resolveYearConfig(year, { overrides, caseId: CASE, scenarioId: SCEN }));
const s2026 = settings();
const YOUNG: StatePensionAge = { date: '2060-01-01', description: '68' };
const ni = (employmentEarnings: number[], class4Profits = 0, spa = YOUNG, taxYear = 2026, s = s2026) =>
  nationalInsurance({ taxYear, employmentEarnings, class4Profits, statePensionAge: spa }, s);

describe('State Pension age (Pensions Act 1995 Schedule 4)', () => {
  it.each([
    // born before 6 October 1954: reached before any projected year
    ['1954-10-05', null, 'Reached before October 2020'],
    // 66
    ['1954-10-06', '2020-10-06', '66'],
    ['1960-04-05', '2026-04-05', '66'],
    // Table 3: 66 and some months
    ['1960-04-06', '2026-05-06', '66 and 1 month'],
    ['1960-05-05', '2026-06-05', '66 and 1 month'],
    ['1960-05-06', '2026-07-06', '66 and 2 months'],
    ['1960-07-31', '2026-11-30', '66 and 4 months'], // no 31 November: the last day of the month
    ['1960-12-31', '2027-09-30', '66 and 9 months'],
    ['1961-01-31', '2027-11-30', '66 and 10 months'],
    ['1961-02-06', '2028-01-06', '66 and 11 months'],
    ['1961-03-05', '2028-02-05', '66 and 11 months'],
    // 67
    ['1961-03-06', '2028-03-06', '67'],
    ['1964-02-29', '2031-03-01', '67'], // a 29 February birthday falls on 1 March in 2031
    ['1977-04-05', '2044-04-05', '67'],
    // Table 4: a fixed date
    ['1977-04-06', '2044-05-06', '6 May 2044'],
    ['1977-05-05', '2044-05-06', '6 May 2044'],
    ['1977-05-06', '2044-07-06', '6 July 2044'],
    ['1977-12-25', '2045-09-06', '6 September 2045'],
    ['1978-04-05', '2046-03-06', '6 March 2046'],
    // 68
    ['1978-04-06', '2046-04-06', '68'],
    ['1980-02-29', '2048-02-29', '68'],
    ['1990-01-15', '2058-01-15', '68'],
  ])('born %s → %s (%s)', (dob, date, description) => {
    expect(statePensionAge(dob)).toEqual({ date, description });
  });

  it('refuses a date that isn’t YYYY-MM-DD', () => {
    expect(() => statePensionAge('15/01/1990')).toThrow('Expected a YYYY-MM-DD date of birth');
  });
});

describe('Class 1 edges, 2026/27 (£1 below, at and above)', () => {
  it.each([
    [12_569, 0],
    [12_570, 0],
    [12_571, 0.08],
    [50_269, 37_699 * 0.08],
    [50_270, 3_016],
    [50_271, 3_016.02],
    [100_000, 3_016 + 49_730 * 0.02],
  ])('earnings £%d → £%d', (earnings, expected) => {
    const r = ni([earnings]);
    expect(r.class1.total).toBeCloseTo(expected, 8);
    expect(r.class4.total).toBe(0);
    expect(r.total).toBeCloseTo(expected, 8);
  });

  it('shows what fell in each band', () => {
    expect(ni([60_000]).class1.jobs).toEqual([
      { earnings: 60_000, chargeableEarnings: 60_000, mainRateAmount: 37_700, upperRateAmount: 9_730, main: 3_016, upper: expect.closeTo(194.6, 8) },
    ]);
  });

  it('notes that it uses the annual basis', () => {
    expect(ni([30_000]).notes).toEqual([ANNUAL_BASIS_NOTE]);
    expect(ni([], 30_000).notes).toEqual([]);
  });
});

describe('Class 4 edges, 2026/27', () => {
  it.each([
    [12_569, 0],
    [12_570, 0],
    [12_571, 0.06],
    [50_269, 37_699 * 0.06],
    [50_270, 2_262],
    [50_271, 2_262.02],
    [80_000, 2_262 + 29_730 * 0.02],
  ])('profits £%d → £%d', (profits, expected) => {
    const r = ni([], profits);
    expect(r.class4.total).toBeCloseTo(expected, 8);
    expect(r.class4.annualMaximum).toBeNull();
    expect(r.class1.total).toBe(0);
  });
});

describe('nothing else is charged', () => {
  it('no earnings and no profits: nothing to pay (pensions, dividends, property and savings never reach NI)', () => {
    expect(ni([], 0)).toMatchObject({ total: 0, notes: [] });
  });

  it('refuses negative amounts', () => {
    expect(() => ni([-1])).toThrow('Earnings must be zero or more');
    expect(() => ni([], -1)).toThrow('Class 4 profits must be zero or more');
  });
});

describe('State Pension age cut-off', () => {
  const reachedOn = (date: string): StatePensionAge => ({ date, description: '' });

  it('Class 1 only on the share of the year before State Pension age', () => {
    // 6 April to 6 October 2026 is 183 of the year’s 365 days; earnings and thresholds both scale
    const spa = reachedOn('2026-10-06');
    expect(shareOfYearBeforeStatePensionAge(2026, spa)).toBe(183 / 365);
    const r = ni([60_000], 0, spa);
    expect(r.class1.jobs[0].chargeableEarnings).toBeCloseTo(60_000 * 183 / 365, 8);
    expect(r.class1.total).toBeCloseTo((3_016 + 194.6) * 183 / 365, 8);
    expect(r.notes[1]).toBe('State Pension age is reached on 6 October 2026, during 2026/27. Employee National Insurance is charged only on earnings before then, taken as spread evenly through the year.');
  });

  it('no Class 1 at all in later years', () => {
    expect(ni([60_000], 0, reachedOn('2026-10-06'), 2027).class1.total).toBe(0);
  });

  it('Class 4 is paid in full in the year State Pension age is reached, and stops the next year', () => {
    const spa = reachedOn('2026-10-06');
    expect(ni([], 30_000, spa, 2026).class4.total).toBeCloseTo(17_430 * 0.06, 8);
    expect(ni([], 30_000, spa, 2026).notes).toEqual(['State Pension age is reached on 6 October 2026, during 2026/27. Class 4 is still due in full for 2026/27 and stops from 2027/28.']);
    expect(ni([], 30_000, spa, 2027).class4).toMatchObject({ overStatePensionAge: true, total: 0 });
  });

  it('reached on 6 April: over State Pension age for the whole of that year', () => {
    const spa = reachedOn('2027-04-06');
    expect(shareOfYearBeforeStatePensionAge(2026, spa)).toBe(1);
    expect(shareOfYearBeforeStatePensionAge(2027, spa)).toBe(0);
    // the whole year counts: the same as someone years from State Pension age (Class 4 capped at £927 by reg 100)
    expect(ni([30_000], 30_000, spa, 2026).total).toBeCloseTo(1_394.4 + 927, 8);
    expect(ni([30_000], 30_000, spa, 2026)).toEqual(ni([30_000], 30_000));
    expect(ni([30_000], 30_000, spa, 2027).total).toBe(0);
  });

  it('reached on 5 April: everything but the last day, then nothing', () => {
    const spa = reachedOn('2027-04-05');
    expect(shareOfYearBeforeStatePensionAge(2026, spa)).toBe(364 / 365);
    expect(ni([], 30_000, spa, 2027).class4.total).toBe(0);
  });

  it('uses State Pension age from the date of birth: born 31 January 1961, reached 30 November 2027', () => {
    // 6 April 2027 to 30 November 2027 is 238 days of 366 (2027/28 includes 29 February 2028)
    const spa = statePensionAge('1961-01-31');
    expect(shareOfYearBeforeStatePensionAge(2027, spa)).toBe(238 / 366);
    expect(ni([40_000], 0, spa, 2027).class1.total).toBeCloseTo((40_000 - 12_570) * 0.08 * 238 / 366, 8);
  });

  it('unknown (no date of birth): charged as if under State Pension age all year', () => {
    expect(shareOfYearBeforeStatePensionAge(2040, null)).toBe(1);
    expect(nationalInsurance({ taxYear: 2026, employmentEarnings: [30_000], class4Profits: 0, statePensionAge: null }, s2026).total).toBeCloseTo(17_430 * 0.08, 8);
  });

  it('born before 6 October 1954: over State Pension age; earlier years aren’t worked out', () => {
    const spa = statePensionAge('1950-06-01');
    expect(ni([30_000], 30_000, spa).total).toBe(0);
    expect(() => ni([30_000], 0, spa, 2019)).toThrow('State Pension age for people born before 6 October 1954 isn’t worked out');
  });
});

describe('employed and self-employed together (Class 4 annual maximum, reg 100)', () => {
  it('£30,000 job and £40,000 profits: Class 1 uses up part of the Class 4 main-rate band', () => {
    // Class 1 at 8% = £1,394.40. Step 4 = £37,700 × 6% − £1,394.40 = £867.60; step 5 = £14,460;
    // step 8 = (£27,430 − £14,460) × 2% = £259.40; maximum £1,127 (instead of £1,645.80)
    const r = ni([30_000], 40_000);
    expect(r.class1.total).toBeCloseTo(1_394.4, 8);
    expect(r.class4.main).toBeCloseTo(1_645.8, 8);
    expect(r.class4.annualMaximum).toBeCloseTo(1_127, 8);
    expect(r.class4.annualMaximumReduction).toBeCloseTo(518.8, 8);
    expect(r.class4.total).toBeCloseTo(1_127, 8);
    expect(r.total).toBeCloseTo(2_521.4, 8);
  });

  it('a job above the upper earnings limit leaves only the 2% rate for profits', () => {
    // Class 1 at 8% = £3,016, more than step 2 (£2,262): profits pay 2% only
    const r = ni([60_000], 20_000);
    expect(r.class4.total).toBeCloseTo(7_430 * 0.02, 8);
  });

  it('small amounts of each: the maximum doesn’t bite', () => {
    const r = ni([13_000], 15_000);
    expect(r.class1.total).toBeCloseTo(34.4, 8);
    expect(r.class4.total).toBeCloseTo(145.8, 8);
    expect(r.class4.annualMaximumReduction).toBe(0);
  });

  it('profits above the upper profits limit still pay 2% above it', () => {
    // step 4 = £2,262 − £1,394.40 = £867.60, step 8 = (£37,700 − £14,460) × 2% = £464.80, step 9 = £9,730 × 2%
    expect(ni([30_000], 60_000).class4.total).toBeCloseTo(867.6 + 464.8 + 194.6, 8);
  });
});

describe('two jobs (Class 1 annual maximum, reg 21)', () => {
  // weekly thresholds £242 and £967: 53 × £725 = £38,425 at 8% (£3,074), everything else at 2%
  it('£45,000 each: capped', () => {
    const r = ni([45_000, 45_000]);
    expect(r.class1.jobs.map((j) => j.main)).toEqual([32_430 * 0.08, 32_430 * 0.08].map((v) => expect.closeTo(v, 8)));
    expect(r.class1.annualMaximum).toBeCloseTo(3_074 + (64_860 - 38_425) * 0.02, 8);
    expect(r.class1.total).toBeCloseTo(3_602.7, 8);
    expect(r.class1.annualMaximumReduction).toBeCloseTo(5_188.8 - 3_602.7, 8);
    expect(r.class1.mainRatePaid).toBeCloseTo(3_074, 8);
  });

  it('£60,000 each: earnings above the limit at 2% on top', () => {
    expect(ni([60_000, 60_000]).class1.total).toBeCloseTo(3_074 + (75_400 - 38_425) * 0.02 + 19_460 * 0.02, 8);
  });

  it('£20,000 and £25,000: under the maximum, so each job’s own NI', () => {
    const r = ni([20_000, 25_000]);
    expect(r.class1.total).toBeCloseTo((7_430 + 12_430) * 0.08, 8);
    expect(r.class1.annualMaximumReduction).toBe(0);
  });

  it('one job: no annual maximum', () => {
    expect(ni([45_000]).class1.annualMaximum).toBeNull();
  });

  it('two jobs and profits: Class 1 already past step 2, so profits pay 2%', () => {
    expect(ni([45_000, 45_000], 30_000).class4.total).toBeCloseTo(17_430 * 0.02, 8);
  });
});

describe('settings for other years and overrides', () => {
  it('2031/32: thresholds follow the allowance and basic rate band (£12,830 and £51,330)', () => {
    const s = settings(2031);
    expect([s.primaryThreshold, s.upperEarningsLimit, s.class4LowerProfitsLimit, s.class4UpperProfitsLimit]).toEqual([12_830, 51_330, 12_830, 51_330]);
    expect(ni([60_000], 0, YOUNG, 2031, s).class1.total).toBeCloseTo(38_500 * 0.08 + 8_670 * 0.02, 8);
  });

  it('a case override of the employee main rate for one year', () => {
    const rows = [override('case', 'ni.employeeMainRate', 0.06, 2026, 2026)];
    expect(ni([30_000], 0, YOUNG, 2026, settings(2026, rows)).class1.total).toBeCloseTo(17_430 * 0.06, 8);
    expect(ni([30_000], 0, YOUNG, 2027, settings(2027, rows)).class1.total).toBeCloseTo(17_430 * 0.08, 8);
  });

  it('a scenario Class 4 main rate beats the case one, and feeds the annual maximum', () => {
    const rows = [override('case', 'ni.class4MainRate', 0.09, null, null), override('scenario', 'ni.class4MainRate', 0.05, null, null)];
    const s = settings(2026, rows);
    expect(ni([], 30_000, YOUNG, 2026, s).class4.total).toBeCloseTo(17_430 * 0.05, 8);
    // step 4 = £37,700 × 5% − £1,394.40 = £490.60; step 5 = £9,812; step 8 = (£27,430 − £9,812) × 2%
    expect(ni([30_000], 40_000, YOUNG, 2026, s).class4.total).toBeCloseTo(490.6 + (27_430 - 9_812) * 0.02, 8);
  });

  it('refuses a year whose settings are missing', () => {
    const y = resolveYearConfig(2026, { overrides: [], caseId: CASE, scenarioId: SCEN });
    expect(() => nationalInsuranceSettings({ year: 2026, values: { ...y.values, 'ni.class4MainRate': null } })).toThrow('Setting ni.class4MainRate has no figure for 2026/27');
  });
});
