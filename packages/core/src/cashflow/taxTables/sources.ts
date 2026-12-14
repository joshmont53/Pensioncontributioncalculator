// Every tax table value cites one of these. `checked` is the date the figure
// was last confirmed against the page; null means cited but not re-verified.

export interface Source {
  title: string;
  url: string;
  checked: string | null;
}

const CHECKED = '2026-12-04';

export const SOURCES = {
  ootlar2026: {
    title: 'Budget 2026 OOTLAR, Annex A: rates and allowances (2026-27 and 2027-28)',
    url: 'https://www.gov.uk/government/publications/budget-2026-overview-of-tax-legislation-and-rates-ootlar/annex-a-rates-and-allowances',
    checked: CHECKED,
  },
  ootlar2025: {
    title: 'Budget 2025 OOTLAR (threshold freezes to 2030-31, IHT bands, starting rate for savings)',
    url: 'https://www.gov.uk/government/publications/budget-2025-overview-of-tax-legislation-and-rates-ootlar/budget-2025-overview-of-tax-legislation-and-rates-ootlar',
    checked: CHECKED,
  },
  thresholds2031: {
    title: 'Maintaining Income Tax and equivalent NICs thresholds until 5 April 2031',
    url: 'https://www.gov.uk/government/publications/maintaining-income-tax-and-equivalent-national-insurance-contributions-thresholds-until-5-april-2031',
    checked: CHECKED,
  },
  employers2026: {
    title: 'Rates and thresholds for employers 2026 to 2027',
    url: 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027',
    checked: CHECKED,
  },
  newStatePension: {
    title: 'The new State Pension: what you\'ll get',
    url: 'https://www.gov.uk/new-state-pension/what-youll-get',
    checked: CHECKED,
  },
  deferStatePension: {
    title: 'Delay (defer) your State Pension: what you get',
    url: 'https://www.gov.uk/deferring-state-pension/what-you-get',
    checked: '2026-12-06',
  },
  benefitRates2026: {
    title: 'Benefit and pension rates 2026 to 2027',
    url: 'https://www.gov.uk/government/publications/benefit-and-pension-rates-2026-to-2027/proposed-benefit-and-pension-rates-2026-to-2027',
    checked: CHECKED,
  },
  benefitRates2027: {
    title: 'Proposed benefit and pension rates 2027 to 2028',
    url: 'https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028/proposed-benefit-and-pension-rates-2027-to-2028',
    checked: CHECKED,
  },
  pensionTaxAllowance: {
    title: 'Pension Tax Allowance explainer',
    url: 'https://www.gov.uk/government/publications/pension-tax-allowance-explainer/pension-tax-allowance-explainer',
    checked: CHECKED,
  },
  pensionSchemeRates: {
    title: 'Pension schemes rates and allowances',
    url: 'https://www.gov.uk/government/publications/rates-and-allowances-pension-schemes/pension-schemes-rates',
    checked: CHECKED,
  },
  ittoia507: {
    title: 'ITTOIA 2005 s507: periodic calculations for life insurance policies (each premium\u2019s 5% allowable element for each insurance year from the year it was paid, up to 20)',
    url: 'https://www.legislation.gov.uk/ukpga/2005/5/section/507',
    checked: '2026-12-10',
  },
  chattels: {
    title: 'Chattels and capital gains tax (HMRC CG76550, TCGA 1992 s262): no gain on a chattel sold for \u00a36,000 or less; above that the gain is at most 5/3 of the excess',
    url: 'https://www.gov.uk/hmrc-internal-manuals/capital-gains-manual/cg76550',
    checked: '2026-12-13',
  },
  prrFinalPeriod: {
    title: 'Private residence relief (HS283): final period exemption of 9 months from 6 April 2020 (TCGA 1992 s223)',
    url: 'https://www.gov.uk/government/publications/private-residence-relief-hs283-self-assessment-helpsheet',
    checked: '2026-12-09',
  },
  pensionDeathBenefits: {
    title: 'Pension death benefits: tax-free if the member dies before 75, taxed as the beneficiary’s income from 75 (HMRC Pensions Tax Manual PTM073000)',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm073000',
    checked: '2026-12-14',
  },
  minimumPensionAge: {
    title: 'Increasing normal minimum pension age (55 to 57 from 6 April 2028, Finance Act 2022)',
    url: 'https://www.gov.uk/government/publications/increasing-normal-minimum-pension-age',
    checked: CHECKED,
  },
  salarySacrifice2029: {
    title: 'Changes to salary sacrifice for pensions from April 2029',
    url: 'https://www.gov.uk/government/publications/changes-to-salary-sacrifice-for-pensions-from-april-2029/changes-to-salary-sacrifice-for-pensions-from-april-2029',
    checked: CHECKED,
  },
  ihtPensions: {
    title: 'Inheritance Tax: unused pension funds and death benefits (from 6 April 2027)',
    url: 'https://www.gov.uk/government/publications/inheritance-tax-unused-pension-funds-and-death-benefits/inheritance-tax-unused-pension-funds-and-death-benefits',
    checked: CHECKED,
  },
  aprBpr: {
    title: 'Agricultural property relief and business property relief changes',
    url: 'https://www.gov.uk/government/publications/changes-to-agricultural-property-relief-and-business-property-relief/agricultural-property-relief-and-business-property-relief-changes',
    checked: CHECKED,
  },
  ihtGifts: {
    title: 'How Inheritance Tax works: rules on giving gifts',
    url: 'https://www.gov.uk/inheritance-tax/gifts',
    checked: CHECKED,
  },
  isaReporting: {
    title: 'ISA: changes to reporting (cash ISA limit reduction not implemented, Budget 2026)',
    url: 'https://www.gov.uk/government/publications/changes-to-individual-savings-account-reporting/individual-savings-account-changes-to-reporting',
    checked: CHECKED,
  },
  lifetimeIsa: {
    title: 'Lifetime ISA',
    url: 'https://www.gov.uk/lifetime-isa',
    checked: CHECKED,
  },
  ventureCapital: {
    title: 'Tax relief for investors using venture capital schemes',
    url: 'https://www.gov.uk/guidance/venture-capital-schemes-tax-relief-for-investors',
    checked: CHECKED,
  },
  tradingAllowance: {
    title: 'Increasing the trading allowance (to £3,000 from 6 April 2027)',
    url: 'https://www.gov.uk/government/publications/income-tax-increasing-the-trading-allowance/increasing-the-trading-allowance',
    checked: CHECKED,
  },
  propertyTradingAllowances: {
    title: 'Tax Confident: extra income (property and trading allowances)',
    url: 'https://taxconfident.campaign.gov.uk/working-life/changing-work-income/extra-income/',
    checked: CHECKED,
  },
  rentARoom: {
    title: 'HS223 Rent a Room Scheme (2026)',
    url: 'https://www.gov.uk/government/publications/rent-a-room-for-traders-hs223-self-assessment-helpsheet/hs223-rent-a-room-scheme-2026',
    checked: CHECKED,
  },
  studentLoans2027: {
    title: 'Student loans interest rates and repayment threshold announcement (2027 to 2028)',
    url: 'https://www.gov.uk/government/news/student-loans-interest-rates-and-repayment-threshold-announcement--7',
    checked: CHECKED,
  },
  budget2025: {
    title: 'Budget 2025 (Plan 2 student loan threshold maintained 2027-28 to 2029-30)',
    url: 'https://www.gov.uk/government/publications/budget-2025-document/budget-2025-html',
    checked: CHECKED,
  },
  slcInterestPlan1: { title: 'SLC: How interest is calculated, Plan 1', url: 'https://www.gov.uk/guidance/how-interest-is-calculated-plan-1', checked: '2026-12-08' },
  slcInterestPlan2: { title: 'SLC: How interest is calculated, Plan 2 (sliding scale, thresholds and cap)', url: 'https://www.gov.uk/guidance/how-interest-is-calculated-plan-2', checked: '2026-12-08' },
  slcInterestPlan4: { title: 'SLC: How interest is calculated, Plan 4', url: 'https://www.gov.uk/guidance/how-interest-is-calculated-plan-4', checked: '2026-12-08' },
  slcInterestPlan5: { title: 'SLC: How interest is calculated, Plan 5', url: 'https://www.gov.uk/guidance/how-interest-is-calculated-plan-5', checked: '2026-12-08' },
  slcInterestPostgraduate: { title: 'SLC: How interest is calculated, Postgraduate Loan', url: 'https://www.gov.uk/guidance/how-interest-is-calculated-postgraduate-loan', checked: '2026-12-08' },
  repayingWhatYouPay: { title: 'Repaying your student loan: how much you repay (current interest rates)', url: 'https://www.gov.uk/repaying-your-student-loan/what-you-pay', checked: '2026-12-08' },
  studentLoanWriteOff: { title: 'Repaying your student loan: when your student loan gets written off or cancelled', url: 'https://www.gov.uk/repaying-your-student-loan/when-your-student-loan-gets-written-off-or-cancelled', checked: '2026-12-08' },
  studentLoanRepayment: {
    title: 'Tell HMRC about a student or postgraduate loan in your tax return (unearned income over £2,000)',
    url: 'https://www.gov.uk/guidance/tell-hmrc-about-a-student-loan-in-your-tax-return',
    checked: CHECKED,
  },
  smallPots: {
    title: 'HMRC Pensions Tax Manual PTM063700: small pension payments (regulations 11, 11A and 12, SI 2009/1171)',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm063700',
    checked: CHECKED,
  },
  pensionTaxRelief: {
    title: 'Tax on your private pension contributions: tax relief (£2,880 net / £3,600 gross with no earnings)',
    url: 'https://www.gov.uk/tax-on-your-private-pension/pension-tax-relief',
    checked: CHECKED,
  },
  ita2007s25: {
    title: 'Income Tax Act 2007 s25: the order allowances are deducted in (s25(3A), other income first, from 2027-28: Finance Act 2026 s6)',
    url: 'https://www.legislation.gov.uk/ukpga/2007/3/section/25',
    checked: '2026-12-07',
  },
} as const satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;
