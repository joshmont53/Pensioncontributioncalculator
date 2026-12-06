// The new State Pension's rules: Pensions Act 2014, Part 1, and the State
// Pension Regulations 2015. Law, not assumptions, so they are data here (like
// State Pension age, spaTables.ts). The money figures (the full rates, the
// lower earnings limit, the small profits threshold) and the deferral increase
// are settings: they change each year and an adviser can override them.

export const NEW_STATE_PENSION_SOURCE = {
  title: 'Pensions Act 2014, Part 1 (State pension), and the State Pension Regulations 2015',
  url: 'https://www.legislation.gov.uk/ukpga/2014/19/part/1',
  checked: '2026-12-06',
};

/** Qualifying years for the full new State Pension (s.4); fewer give a proportion of it. */
export const FULL_RATE_YEARS = 35;

/** Fewer qualifying years than this and no new State Pension is paid (s.2(2)). */
export const MINIMUM_YEARS = 10;

/** A weekly benefit: a year is 52 weeks, as DWP's annual figures are (full rate × 52). */
export const WEEKS_IN_A_YEAR = 52;

/** Days in a week, for counting whole weeks between dates. */
export const DAYS_IN_A_WEEK = 7;

/** Deferral (s.17, reg. 10): the increase is the deferral setting for every this many whole weeks, pro rata. */
export const DEFERRAL_WEEKS_PER_STEP = 9;

/**
 * Who gets the new State Pension: everyone reaching State Pension age on or
 * after 6 April 2016, i.e. men born on or after 6 April 1951 and women born on
 * or after 6 April 1953. Anyone older gets the basic State Pension and any
 * additional State Pension (SERPS/S2P) instead.
 */
export const NEW_STATE_PENSION_BORN_FROM = { male: '1951-04-06', female: '1953-04-06' } as const;
