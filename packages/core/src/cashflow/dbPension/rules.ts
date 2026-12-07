// Tax-free cash from a defined benefit pension: Finance Act 2004, Schedule 29,
// paragraph 3 (the pension commencement lump sum). Law, not assumptions, so
// they are data here. The Lump Sum Allowance is a setting.

export const PCLS_SOURCE = {
  title: 'Finance Act 2004, Schedule 29, paragraph 3 (pension commencement lump sum)',
  url: 'https://www.legislation.gov.uk/ukpga/2004/12/schedule/29',
  checked: '2026-12-06',
};

/**
 * The most tax-free cash is a quarter of the benefit's value, where a defined
 * benefit pension is valued at 20 times the pension a year left after the
 * lump sum, plus the lump sum.
 */
export const PCLS_FRACTION = 0.25;
export const DB_VALUATION_FACTOR = 20;

/** Months in a year, for pro rata factors and first-year payments. */
export const MONTHS_IN_A_YEAR = 12;
