// State Pension age: Pensions Act 1995, Schedule 4, Part 1, as amended by the
// Pensions Acts 2007, 2011 and 2014. This is law, not an assumption, so it is
// data here rather than a setting. Births are grouped by date of birth; dates
// are ISO (YYYY-MM-DD) and ranges include both ends.

export const SPA_SOURCE = {
  title: 'Pensions Act 1995, Schedule 4 (State Pension age), as amended',
  url: 'https://www.legislation.gov.uk/ukpga/1995/26/schedule/4',
  checked: '2026-12-05',
};

/**
 * Born before this date: State Pension age was reached before 6 October 2020
 * (65, or a date in the phased equalisation and rise to 66), so before any
 * year this tool projects.
 */
export const SPA_FIRST_COVERED_BIRTH = '1954-10-06';

/** Born 6 October 1954 to 5 April 1960: 66. */
export const SPA_66 = { bornFrom: '1954-10-06', bornTo: '1960-04-05', age: 66 };

/**
 * Table 3 (Pensions Act 2014): born 6 April 1960 to 5 March 1961, 66 years
 * and some months. Where the day doesn't exist in the target month, it is the
 * last day of that month (e.g. born 31 July 1960 → 30 November 2026).
 */
export const SPA_TABLE_3_AGE = 66;
export const SPA_TABLE_3: readonly { bornFrom: string; bornTo: string; months: number }[] = [
  { bornFrom: '1960-04-06', bornTo: '1960-05-05', months: 1 },
  { bornFrom: '1960-05-06', bornTo: '1960-06-05', months: 2 },
  { bornFrom: '1960-06-06', bornTo: '1960-07-05', months: 3 },
  { bornFrom: '1960-07-06', bornTo: '1960-08-05', months: 4 },
  { bornFrom: '1960-08-06', bornTo: '1960-09-05', months: 5 },
  { bornFrom: '1960-09-06', bornTo: '1960-10-05', months: 6 },
  { bornFrom: '1960-10-06', bornTo: '1960-11-05', months: 7 },
  { bornFrom: '1960-11-06', bornTo: '1960-12-05', months: 8 },
  { bornFrom: '1960-12-06', bornTo: '1961-01-05', months: 9 },
  { bornFrom: '1961-01-06', bornTo: '1961-02-05', months: 10 },
  { bornFrom: '1961-02-06', bornTo: '1961-03-05', months: 11 },
];

/** Born 6 March 1961 to 5 April 1977: 67. */
export const SPA_67 = { bornFrom: '1961-03-06', bornTo: '1977-04-05', age: 67 };

/** Table 4 (Pensions Act 2007): born 6 April 1977 to 5 April 1978, a fixed date. */
export const SPA_TABLE_4: readonly { bornFrom: string; bornTo: string; date: string }[] = [
  { bornFrom: '1977-04-06', bornTo: '1977-05-05', date: '2044-05-06' },
  { bornFrom: '1977-05-06', bornTo: '1977-06-05', date: '2044-07-06' },
  { bornFrom: '1977-06-06', bornTo: '1977-07-05', date: '2044-09-06' },
  { bornFrom: '1977-07-06', bornTo: '1977-08-05', date: '2044-11-06' },
  { bornFrom: '1977-08-06', bornTo: '1977-09-05', date: '2045-01-06' },
  { bornFrom: '1977-09-06', bornTo: '1977-10-05', date: '2045-03-06' },
  { bornFrom: '1977-10-06', bornTo: '1977-11-05', date: '2045-05-06' },
  { bornFrom: '1977-11-06', bornTo: '1977-12-05', date: '2045-07-06' },
  { bornFrom: '1977-12-06', bornTo: '1978-01-05', date: '2045-09-06' },
  { bornFrom: '1978-01-06', bornTo: '1978-02-05', date: '2045-11-06' },
  { bornFrom: '1978-02-06', bornTo: '1978-03-05', date: '2046-01-06' },
  { bornFrom: '1978-03-06', bornTo: '1978-04-05', date: '2046-03-06' },
];

/** Born after 5 April 1978: 68. */
export const SPA_LATEST = { bornFrom: '1978-04-06', age: 68 };
