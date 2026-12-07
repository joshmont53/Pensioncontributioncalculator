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

// Small pot lump sums (FAT-160): HMRC PTM063700; the Registered Pension Schemes
// (Authorised Payments) Regulations 2009, regulations 11, 11A and 12. The most
// a pot can be is a setting (pensions.smallPotLimit).
export const SMALL_POT_SOURCE = {
  title: 'HMRC Pensions Tax Manual PTM063700: small pension payments',
  url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm063700',
  checked: '2026-12-07',
};

/** Taxed like a trivial commutation lump sum: a quarter of the uncrystallised part is tax-free; the rest, and all the crystallised part, is pension income. It uses none of the lump sum allowances. */
export const SMALL_POT_TAX_FREE_FRACTION = 0.25;

/** Non-occupational small pots allowed in a lifetime (regulation 11A); occupational ones (regulations 11 and 12) aren't counted. */
export const NON_OCCUPATIONAL_SMALL_POTS = 3;

/** DC pension types treated as occupational schemes for small pots (the user's decision, FAT-160); the rest count towards the three. */
export const OCCUPATIONAL_DC_PENSION_TYPES = ['workplace', 'ssas'] as const;
