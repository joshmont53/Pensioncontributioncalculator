import { describe, expect, it } from 'vitest';
import {
  ONS_COHORT_EX, ONS_COHORT_FIRST_YEAR, ONS_COHORT_LAST_YEAR, ONS_COHORT_SOURCE,
  ageOn6April, buildTimeline, cohortExpectation, deathTaxYear, exactAgeOn, minAgeAtDeath, onsAgeAtDeath,
} from '@calc/core/cashflow';

// FAT-48: ONS life expectancy defaults and the tax-year timeline.

describe('ONS cohort table', () => {
  it('has every year and every age 0-100 for both sexes, in sensible ranges', () => {
    for (const sex of ['female', 'male'] as const) {
      for (let y = ONS_COHORT_FIRST_YEAR; y <= ONS_COHORT_LAST_YEAR; y++) {
        const row = ONS_COHORT_EX[sex][y];
        expect(row).toHaveLength(101);
        row.forEach((e, age) => {
          expect(e).toBeGreaterThan(1);
          expect(e).toBeLessThan(110);
          if (age > 0) expect(e).toBeLessThan(row[age - 1]); // expectation falls with age
        });
      }
    }
  });
  it('matches the published ONS figures (2024-based, cohort eₓ)', () => {
    expect(ONS_COHORT_EX.male[2026][61]).toBe(23.62);
    expect(ONS_COHORT_EX.female[2026][61]).toBe(26.58);
    expect(ONS_COHORT_EX.male[2026][65]).toBe(20.17);
    expect(ONS_COHORT_EX.female[2026][65]).toBe(22.86);
    expect(ONS_COHORT_SOURCE.edition).toBe('2024-based');
  });
});

describe('exactAgeOn', () => {
  it.each([
    ['1965-04-06', '2026-04-06', 61],
    ['1965-04-06', '2026-04-05', 60 + 364 / 365],
    ['1965-01-01', '2026-07-02', 61 + 182 / 365],
    ['1963-01-01', '2024-07-01', 61 + 182 / 366], // the year from the last birthday has 29 Feb in it
    ['2000-02-29', '2027-03-01', 27], // leap-day birthday counts from 1 March in other years
    ['2000-02-29', '2027-02-28', 26 + 364 / 365],
  ])('born %s, on %s', (dob, on, age) => {
    expect(exactAgeOn(dob, on)).toBeCloseTo(age, 10);
  });
});

describe('cohortExpectation', () => {
  const m = ONS_COHORT_EX.male;
  it('reads whole ages straight from the table', () => {
    expect(cohortExpectation('male', 61, 2026)).toBe(23.62);
  });
  it('interpolates between whole ages', () => {
    expect(cohortExpectation('male', 61.25, 2026)).toBeCloseTo(m[2026][61] * 0.75 + m[2026][62] * 0.25, 10);
  });
  it('uses the nearest year in the table outside 2024-2060', () => {
    expect(cohortExpectation('female', 40, 2020)).toBe(ONS_COHORT_EX.female[2024][40]);
    expect(cohortExpectation('female', 40, 2070)).toBe(ONS_COHORT_EX.female[2060][40]);
  });
  it('uses the age-100 figure from 100 on', () => {
    expect(cohortExpectation('male', 100, 2026)).toBe(m[2026][100]);
    expect(cohortExpectation('male', 104.5, 2026)).toBe(m[2026][100]);
  });
});

describe('onsAgeAtDeath', () => {
  it('rounds exact age plus expectation to the nearest whole age', () => {
    // 61 exactly on 6 April 2026: male 61 + 23.62 = 84.62 → 85; female 61 + 26.58 = 87.58 → 88
    expect(onsAgeAtDeath('1965-04-06', 'male', '2026-04-06')).toMatchObject({ ageAtDeath: 85, expectation: 23.62, exactAge: 61, year: 2026 });
    expect(onsAgeAtDeath('1965-04-06', 'female', '2026-04-06')?.ageAtDeath).toBe(88);
    // 65 exactly: male 85.17 → 85; female 87.86 → 88
    expect(onsAgeAtDeath('1961-04-06', 'male', '2026-04-06')?.ageAtDeath).toBe(85);
    expect(onsAgeAtDeath('1961-04-06', 'female', '2026-04-06')?.ageAtDeath).toBe(88);
  });
  it('uses the calendar year of the valuation date', () => {
    const r = onsAgeAtDeath('1965-07-01', 'male', '2027-01-15')!;
    expect(r.year).toBe(2027);
    expect(r.expectation).toBeCloseTo(cohortExpectation('male', exactAgeOn('1965-07-01', '2027-01-15'), 2027), 10);
    expect(r.ageAtDeath).toBe(Math.round(r.exactAge + r.expectation));
  });
  it('is null for someone not yet born', () => {
    expect(onsAgeAtDeath('2027-01-01', 'female', '2026-12-01')).toBeNull();
  });
});

describe('ages and the year of death', () => {
  it('age on 6 April: birthdays on 5, 6 and 7 April', () => {
    expect(ageOn6April('1965-04-05', 2026)).toBe(61);
    expect(ageOn6April('1965-04-06', 2026)).toBe(61);
    expect(ageOn6April('1965-04-07', 2026)).toBe(60);
  });
  it('dies in the tax year in which they reach the age', () => {
    expect(deathTaxYear('1965-04-05', 85)).toBe(2049); // turns 85 on 5 Apr 2050 → 2049/50
    expect(deathTaxYear('1965-04-06', 85)).toBe(2050); // 6 Apr 2050 → 2050/51
    expect(deathTaxYear('1965-04-07', 85)).toBe(2050);
    expect(deathTaxYear('1965-12-25', 85)).toBe(2050); // 25 Dec 2050 → 2050/51
  });
  it('a 29 February birthday counts as 1 March in other years', () => {
    expect(deathTaxYear('1964-02-29', 86)).toBe(2049); // 1 Mar 2050 → 2049/50
    expect(deathTaxYear('1964-02-29', 84)).toBe(2047); // 29 Feb 2048 → 2047/48
  });
  it('the lowest age at death is the age reached in the first tax year', () => {
    expect(minAgeAtDeath('1965-04-05', 2026)).toBe(62); // turns 62 on 5 Apr 2027, still 2026/27
    expect(minAgeAtDeath('1965-04-06', 2026)).toBe(61); // turned 61 on 6 Apr 2026
    expect(minAgeAtDeath('1965-04-07', 2026)).toBe(61);
    expect(deathTaxYear('1965-04-05', 62)).toBe(2026);
  });
});

describe('buildTimeline', () => {
  const ann = { id: 'ann', dateOfBirth: '1965-04-06', isClient: true, ageAtDeath: 88 }; // final year 2053
  const bob = { id: 'bob', dateOfBirth: '1962-10-01', isClient: true, ageAtDeath: 85 }; // final year 2047
  const kid = { id: 'kid', dateOfBirth: '2001-04-07', isClient: false, ageAtDeath: null };

  it('runs from the start year to the last client death', () => {
    const t = buildTimeline(2026, [ann, bob, kid]);
    expect(t.years[0].taxYear).toBe(2026);
    expect(t.years[0].label).toBe('2026/27');
    expect(t.years.at(-1)!.taxYear).toBe(2053);
    expect(t.years).toHaveLength(28);
    expect(t.finalYear).toEqual({ ann: 2053, bob: 2047 });
  });
  it('shows each age on 6 April; a client has no age after their final year', () => {
    const t = buildTimeline(2026, [ann, bob, kid]);
    const y = (n: number) => t.years.find((r) => r.taxYear === n)!;
    expect(y(2026).ages).toEqual({ ann: 61, bob: 63, kid: 24 });
    expect(y(2047).ages).toEqual({ ann: 82, bob: 84, kid: 45 });
    expect(y(2047).finalYearOf).toEqual(['bob']);
    expect(y(2048).ages).toEqual({ ann: 83, bob: null, kid: 46 });
    expect(y(2053).finalYearOf).toEqual(['ann']);
  });
  it('a later age at death lengthens the axis', () => {
    expect(buildTimeline(2026, [{ ...ann, ageAtDeath: 95 }, bob]).years.at(-1)!.taxYear).toBe(2060);
  });
  it('people without a date of birth have no ages; with no usable client it is just the first year', () => {
    const t = buildTimeline(2026, [{ id: 'x', dateOfBirth: null, isClient: true, ageAtDeath: null }]);
    expect(t.years).toHaveLength(1);
    expect(t.years[0].ages).toEqual({ x: null });
    expect(t.finalYear).toEqual({});
  });
});
