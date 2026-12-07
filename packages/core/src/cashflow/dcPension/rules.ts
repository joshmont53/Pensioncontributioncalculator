// Tax-free cash from a defined contribution pension (FAT-68). Law, not
// assumptions, so they are data here. The Lump Sum Allowance is a setting,
// applied across a person's pensions in lumpSumAllowance/ (FAT-69).

export const DC_TAX_FREE_SOURCES = {
  pcls: {
    title: 'Finance Act 2004, Schedule 29, paragraph 3 (pension commencement lump sum)',
    url: 'https://www.legislation.gov.uk/ukpga/2004/12/schedule/29',
    checked: '2026-12-07',
  },
  ufpls: {
    title: 'Income Tax (Earnings and Pensions) Act 2003, section 636B (uncrystallised funds pension lump sum: 25% not taxed)',
    url: 'https://www.legislation.gov.uk/ukpga/2003/1/section/636B',
    checked: '2026-12-07',
  },
};

/** Tax-free cash when funds are crystallised for drawdown: a quarter of the amount crystallised, unless the pot has a protected rate. */
export const DC_PCLS_FRACTION = 0.25;

/** The tax-free part of each uncrystallised funds pension lump sum: a quarter; the rest is taxed as pension income. */
export const UFPLS_TAX_FREE_FRACTION = 0.25;
