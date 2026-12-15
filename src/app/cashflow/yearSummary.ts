import { isTaxFreeWrapper, taxYearLabel, taxYearOf, type AssetYear, type PersonYear, type ProjectionYear, type StudentLoanBalanceYear } from '@calc/core/cashflow';
import { assetActiveInYear, yearCash } from './drilldown';

// The year drill-down's figures as the FAT-190 boards lay them out (DrillSummary, DrillIncome, DrillAssets). All come
// from the engine's year; nothing here is worked out afresh, only added up and grouped.

const NIL = 0.005; // not-config: under half a penny is nothing
/** Spending left unpaid under 50p is the projection settling, not a shortfall: figures are shown in whole pounds. */
export const UNPAID_NIL = 0.5; // not-config: rounding to the pound

// ------------------------------------------------------------------ the year's status

export type StatusTone = 'good' | 'bad' | 'plain';

/** The badge beside the year: "Shortfall, funded from savings", "Surplus, saved". */
export function yearStatus(year: ProjectionYear): { label: string; tone: StatusTone } {
  const cash = yearCash(year);
  if (year.household.unfundedShortfall >= UNPAID_NIL) return { label: 'Shortfall, not all funded', tone: 'bad' };
  if (cash.drawn > NIL) return { label: 'Shortfall, funded from savings', tone: 'bad' };
  if (cash.saved > NIL) return { label: 'Surplus, saved', tone: 'good' };
  return { label: 'Balanced', tone: 'plain' };
}

// ------------------------------------------------------------------ money in against money out

export interface FlowPart { key: string; label: string; amount: number }

/**
 * The two bars on the Summary: money in (income, gifts and payouts, drawn from savings, and anything left unfunded) and
 * money out (spending, tax, and money put into savings). Parts of nothing are left out.
 */
export function moneyFlows(year: ProjectionYear): { in: FlowPart[]; out: FlowPart[]; inTotal: number; outTotal: number } {
  const h = year.household;
  const cash = yearCash(year);
  const parts = (xs: FlowPart[]) => xs.filter((x) => x.amount > NIL);
  const moneyIn = parts([
    { key: 'income', label: 'Regular income', amount: cash.gross },
    { key: 'inflows', label: 'Gifts and payouts', amount: cash.inflows },
    { key: 'drawn', label: 'Drawn from savings', amount: cash.drawn },
    { key: 'unfunded', label: 'Unfunded', amount: h.unfundedShortfall },
  ]);
  const moneyOut = parts([
    { key: 'spending', label: 'Spending', amount: h.outgoings },
    { key: 'tax', label: 'Tax', amount: h.tax + h.capitalGainsTax + cash.lisaCharge },
    { key: 'saved', label: 'Into savings', amount: cash.paidIn + cash.accountsPaid + cash.topUps + cash.lisaPaid + cash.subscribed + cash.kept + cash.saved },
  ]);
  const sum = (xs: FlowPart[]) => xs.reduce((t, x) => t + x.amount, 0);
  return { in: moneyIn, out: moneyOut, inTotal: sum(moneyIn), outTotal: sum(moneyOut) };
}

// ------------------------------------------------------------------ asset groups

export type AssetGroupKey = 'pensions' | 'bonds' | 'isas' | 'general' | 'cash' | 'property' | 'other';

export const ASSET_GROUPS: { key: AssetGroupKey; label: string; title: string }[] = [
  { key: 'pensions', label: 'Pensions', title: 'Pensions and allowances' },
  { key: 'bonds', label: 'Investment bonds', title: 'Investment bonds and the 5% allowance' },
  { key: 'isas', label: 'ISAs', title: 'ISAs and Lifetime ISAs' },
  { key: 'general', label: 'General accounts', title: 'General accounts and tax-advantaged shares' },
  { key: 'cash', label: 'Cash and savings', title: 'Cash and savings' },
  { key: 'property', label: 'Property', title: 'Property' },
  { key: 'other', label: 'Other assets', title: 'Other assets' },
];

export const isCashReserve = (a: AssetYear) => a.assetId.startsWith('cash-reserve:');

/** Which group an asset of the year is in, or null for one the drill-down doesn't list. */
export function assetGroup(a: AssetYear): AssetGroupKey | null {
  if (a.dcPension) return 'pensions';
  if (a.bond) return 'bonds';
  if (a.investment) return isTaxFreeWrapper(a.investment.wrapper) ? 'isas' : 'general';
  if (a.cashAccount) return a.cashAccount.isCashIsa ? 'isas' : 'cash';
  if (a.property) return 'property';
  if (a.otherAsset) return 'other';
  if (isCashReserve(a)) return 'cash';
  return null;
}

export interface AssetGroup { key: AssetGroupKey; label: string; title: string; assets: AssetYear[]; opening: number; closing: number }

/**
 * The assets of the year in the board's groups, with their totals. An asset already at nil from an earlier year (sold,
 * used up) isn't listed; one that reaches nil this year is. The cash reserves are always listed, under cash.
 */
export function assetGroups(year: ProjectionYear): AssetGroup[] {
  const shown = year.assets.filter((a) => assetGroup(a) && (isCashReserve(a) || assetActiveInYear(a)));
  return ASSET_GROUPS.map((g) => {
    const assets = shown.filter((a) => assetGroup(a) === g.key);
    return { ...g, assets, opening: assets.reduce((t, a) => t + a.opening, 0), closing: assets.reduce((t, a) => t + a.closing, 0) };
  }).filter((g) => g.assets.length > 0);
}

/** The assets not listed because they were nil all year. */
export function hiddenAssets(year: ProjectionYear): AssetYear[] {
  return year.assets.filter((a) => assetGroup(a) && !isCashReserve(a) && !assetActiveInYear(a));
}

/** An asset's movement this year, as the Cards and Table views show it: growth after charges; transfers count as in and out. */
export function assetMovement(a: AssetYear): { start: number; growth: number; paidIn: number; takenOut: number; end: number } {
  return { start: a.opening, growth: a.growth - a.charges, paidIn: a.contributions + a.transfersIn, takenOut: a.withdrawals + a.transfersOut, end: a.closing };
}

// ------------------------------------------------------------------ liabilities

export function studentLoans(year: ProjectionYear): { personId: string; loan: StudentLoanBalanceYear }[] {
  return year.people.flatMap((p) => (p.studentLoans ?? []).map((loan) => ({ personId: p.personId, loan })));
}

/** What's owed at the end of the year, in words: "mortgages, loans and credit and student loans" (FAT-101). */
export function owedKinds(year: ProjectionYear): string {
  const owing = year.liabilities.filter((l) => l.closing > 0.005); // not-config: under half a penny is nothing
  const kinds = [
    ...(owing.some((l) => l.category === 'mortgage') ? ['mortgages'] : []),
    ...(owing.some((l) => l.category !== 'mortgage') ? ['loans and credit'] : []),
    ...(studentLoans(year).some((l) => l.loan.closing > 0.005) ? ['student loans'] : []), // not-config: under half a penny is nothing
  ];
  return kinds.length <= 1 ? kinds[0] ?? '' : `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}`;
}

/** The debts still owed at the end of the year, counted: "1 mortgage, 2 student loans" (FAT-101). */
export function owedCount(year: ProjectionYear): string {
  const owing = year.liabilities.filter((l) => l.closing > 0.005); // not-config: under half a penny is nothing
  const n = (count: number, one: string, many: string) => (count ? [`${count} ${count === 1 ? one : many}`] : []);
  return [
    ...n(owing.filter((l) => l.category === 'mortgage').length, 'mortgage', 'mortgages'),
    ...n(owing.filter((l) => l.category !== 'mortgage').length, 'loan', 'loans'),
    ...n(studentLoans(year).length, 'student loan', 'student loans'),
  ].join(', ');
}

// ------------------------------------------------------------------ balance sheet

export interface BalanceSheet {
  assetsStart: number; assetsEnd: number;
  growth: number; paidIn: number; takenOut: number;
  /** Whatever else moved the total (none expected): shown only if not nil, so the rows always add up. */
  other: number;
  owedStart: number; owedEnd: number;
  netStart: number; netEnd: number;
  categories: { key: AssetGroupKey; label: string; amount: number }[];
}

/** Net worth at the start and end of the year, and what moved it. Owed is the student loans, mortgages, loans and credit (FAT-101). */
export function balanceSheet(year: ProjectionYear): BalanceSheet {
  const all = year.assets.filter((a) => assetGroup(a));
  const sum = (f: (a: AssetYear) => number) => all.reduce((t, a) => t + f(a), 0);
  const assetsStart = sum((a) => a.opening);
  const assetsEnd = sum((a) => a.closing);
  const growth = sum((a) => a.growth - a.charges);
  const paidIn = sum((a) => a.contributions + a.transfersIn);
  const takenOut = sum((a) => a.withdrawals + a.transfersOut);
  const loans = studentLoans(year);
  const owedStart = loans.reduce((t, l) => t + l.loan.opening, 0) + year.liabilities.reduce((t, l) => t + l.opening, 0);
  const owedEnd = loans.reduce((t, l) => t + l.loan.closing, 0) + year.liabilities.reduce((t, l) => t + l.closing, 0);
  const groups = assetGroups(year);
  return {
    assetsStart, assetsEnd, growth, paidIn, takenOut,
    other: assetsEnd - (assetsStart + growth + paidIn - takenOut),
    owedStart, owedEnd,
    netStart: assetsStart - owedStart, netEnd: assetsEnd - owedEnd,
    categories: groups.map((g) => ({ key: g.key, label: g.label, amount: g.closing })),
  };
}

/** The main residence's value at the end of the year: the owners' home, left out of "Without the home". */
export function mainHomeValue(year: ProjectionYear): number {
  return year.assets.filter((a) => a.property?.propertyUse === 'main_residence').reduce((t, a) => t + a.closing, 0);
}

/** Liquid assets at the end of the year, for "years of spending in savings". */
export function liquidAssets(year: ProjectionYear): number {
  return year.assets.filter((a) => a.liquid && assetGroup(a)).reduce((t, a) => t + a.closing, 0);
}

// ------------------------------------------------------------------ allowances

export interface Ring {
  key: 'personal' | 'basic' | 'savings' | 'cgt' | 'isa' | 'pension' | 'lsa';
  label: string;
  used: number;
  /** The allowance; null when the year doesn't say (no savings income, so the tier isn't known). */
  of: number | null;
  /** A limit that's a problem to go over (the ISA allowance): amber from 80%, red over it. Tax bands fill up as normal. */
  limit: boolean;
  note: string;
}

/** The share of an allowance used at which a limit ring turns amber, as on the board. */
export const NEAR_LIMIT = 0.8; // not-config: the board's display threshold, not a tax figure

export function ringState(r: Pick<Ring, 'used' | 'of' | 'limit'>): 'over' | 'near' | 'ok' {
  if (!r.limit || !r.of) return 'ok';
  if (r.used > r.of + NIL) return 'over';
  return r.used / r.of >= NEAR_LIMIT ? 'near' : 'ok';
}

type Settings = Record<string, unknown>;
const setting = (s: Settings, key: string) => Number(s[key] ?? 0);

/** What they put into ISAs this year: Bed and ISA, Lifetime ISA payments and payments in (FAT-103), as the engine counts them (FAT-174). */
export function isaUsed(p: PersonYear): number {
  return (p.isaSubscriptions ?? 0) + (p.lisaPayments ?? []).reduce((t, x) => t + x.paid, 0) + (p.isaPayments ?? 0);
}

/** How much of the basic rate band their income fills: taxable income from all sources, up to the (extended) band. */
function basicBandUsed(p: PersonYear): { used: number; of: number } {
  const d = p.taxDetail!;
  const taxable = d.incomeTax.taxableIncome
    + (d.propertyTax?.taxableProperty ?? 0)
    + Math.max(0, (d.savingsTax?.savingsIncome ?? 0) - (d.savingsTax?.personalAllowanceUsed ?? 0))
    + Math.max(0, (d.dividendTax?.dividendIncome ?? 0) - (d.dividendTax?.personalAllowanceUsed ?? 0))
    + Math.max(0, (d.bondGains?.gains ?? 0) - (d.bondGains?.slice.personalAllowanceUsed ?? 0));
  const of = d.incomeTaxSettings.basicRateLimit;
  return { used: Math.min(of, Math.max(0, taxable)), of };
}

/** Each allowance ring for a person this year, from their tax working where they have one, else the settings. */
export function allowanceRings(p: PersonYear, settings: Settings, money: (v: number) => string, year?: number): Ring[] {
  const d = p.taxDetail;
  const cgt = d?.capitalGainsTax;
  const st = d?.savingsTax;
  const bg = d?.bondGains;
  const rings: Ring[] = [];
  if (d) {
    const it = d.incomeTax;
    const s = d.personalAllowanceSplit;
    const used = s.nonSavings + s.property + s.savings + s.dividends;
    rings.push({ key: 'personal', label: 'Personal allowance', used, of: it.personalAllowance, limit: false,
      note: it.personalAllowanceLost > 0 ? `${money(it.personalAllowanceLost)} lost to the allowance taper` : used >= it.personalAllowance - NIL ? 'Fully used' : `${money(it.personalAllowance - used)} unused` });
    const b = basicBandUsed(p);
    rings.push({ key: 'basic', label: 'Basic-rate band', used: b.used, of: b.of, limit: false,
      note: d.bandExtension ? `Extended by ${money(d.bandExtension.total)} for relief at source and Gift Aid` : b.of - b.used > NIL ? `Room for ${money(b.of - b.used)} more at the basic rate` : 'Fully used' });
  } else {
    rings.push({ key: 'personal', label: 'Personal allowance', used: 0, of: setting(settings, 'incomeTax.personalAllowance'), limit: false, note: 'No income this year' });
    rings.push({ key: 'basic', label: 'Basic-rate band', used: 0, of: setting(settings, 'incomeTax.basicRateLimit'), limit: false, note: 'No income this year' });
  }
  const psa = st?.personalSavingsAllowance ?? bg?.slice.personalSavingsAllowance;
  rings.push(psa
    ? { key: 'savings', label: 'Savings allowance', used: (st?.personalSavingsAllowance.amount ?? 0) + (bg?.slice.personalSavingsAllowance.amount ?? 0), of: psa.allowance, limit: false,
      note: psa.allowance > 0 ? 'Set by the highest band their income reaches' : 'None: some income in the additional rate band' }
    : { key: 'savings', label: 'Savings allowance', used: 0, of: null, limit: false, note: 'No savings income' });
  rings.push(cgt
    ? { key: 'cgt', label: 'CGT exempt amount', used: cgt.exemptUsed, of: cgt.annualExemptAmount, limit: false,
      note: [
        `Gains ${money(cgt.gains)}`,
        cgt.losses > 0 ? `${money(cgt.losses)} of losses this year` : '',
        cgt.broughtForwardUsed > 0 ? `${money(cgt.broughtForwardUsed)} of losses brought forward used` : '',
        `${money(cgt.taxableGains)} taxed`,
        cgt.lossesCarriedForward > 0 ? `${money(cgt.lossesCarriedForward)} of losses carried forward` : '',
      ].filter(Boolean).join('; ') }
    : { key: 'cgt', label: 'CGT exempt amount', used: 0, of: setting(settings, 'cgt.annualExemptAmount'), limit: false, note: 'No gains this year' });
  const isaOf = setting(settings, 'isa.annualLimit');
  const isa = isaUsed(p);
  rings.push({ key: 'isa', label: 'ISA allowance', used: isa, of: isaOf, limit: true,
    note: isa > 0 ? 'Payments in, Bed and ISA and Lifetime ISA payments count' : 'Nothing paid in' });
  // the pension annual allowance, or the MPAA once it applies (FAT-103)
  const aa = p.annualAllowance;
  const mpaa = p.mpaa;
  if (aa?.limitedBy === 'mpaa' && mpaa) {
    rings.push({ key: 'pension', label: 'Pension (MPAA)', used: aa.input, of: setting(settings, 'pensions.moneyPurchaseAnnualAllowance'), limit: true,
      note: `Triggered ${mpaa.how === 'before the projection' ? 'before the projection' : `by ${mpaa.how.replace(/^the first /, '')}`} in ${taxYearLabel(taxYearOf(mpaa.triggeredOn))}${aa.excess > 0 ? `; ${money(aa.excess)} over, charged` : ''}` });
  } else if (aa) {
    rings.push({ key: 'pension', label: 'Pension annual allowance', used: aa.input, of: aa.allowance + aa.carryForwardAvailable, limit: true,
      note: aa.excess > 0 ? `${money(aa.excess)} over, so the annual allowance charge applies`
        : [aa.taperReduction > 0 ? `Tapered to ${money(aa.allowance)}` : '', aa.carryForwardAvailable > 0 ? `${money(aa.carryForwardAvailable)} carried forward` : ''].filter(Boolean).join('; ') || (aa.input > 0 ? `${money(aa.unused)} unused` : 'Nothing paid in') });
  } else {
    rings.push({ key: 'pension', label: 'Pension annual allowance', used: 0, of: setting(settings, 'pensions.annualAllowance'), limit: true, note: 'Nothing paid in' });
  }
  const lsa = p.lumpSumAllowance;
  rings.push(lsa
    ? { key: 'lsa', label: 'Lump sum allowance', used: lsa.used, of: lsa.of, limit: true,
      note: lsa.paidThisYear > 0 ? (year == null ? 'Tax-free cash taken this year' : `Tax-free cash taken in ${taxYearLabel(year)}`) : lsa.used > 0 ? `${money(lsa.used)} used to date` : 'None taken yet' }
    : { key: 'lsa', label: 'Lump sum allowance', used: 0, of: setting(settings, 'pensions.lumpSumAllowance'), limit: true, note: 'None taken yet' });
  return rings;
}

// ------------------------------------------------------------------ the scenario's headline figures (FAT-191)

/** Savings outside the home at the end of the year: pensions, bonds, ISAs, general accounts and cash. */
export function savingsOutsideHome(year: ProjectionYear): number {
  return year.assets.filter((a) => { const g = assetGroup(a); return g != null && g !== 'property'; }).reduce((t, a) => t + a.closing, 0);
}

export interface ScenarioHeadlines {
  /** The first year with a shortfall nothing could fund; null if spending is covered every year. */
  shortfallYear: ProjectionYear | null;
  /** Net worth at the start of the first year: everything, the home included, less what's owed. */
  netWorthToday: number;
  /** The most held in pensions, investments and cash at any year end, and the year. */
  peakSavings: { amount: number; year: number } | null;
}

/** The four tiles at the top of the cash flow page (the CashFlow board), divided by each year's CPI index for today's money. */
export function scenarioHeadlines(years: ProjectionYear[], real: boolean): ScenarioHeadlines {
  const k = (y: ProjectionYear) => (real ? y.cpiIndex : 1);
  let peak: ScenarioHeadlines['peakSavings'] = null;
  for (const y of years) {
    const amount = savingsOutsideHome(y) / k(y);
    if (!peak || amount > peak.amount + NIL) peak = { amount, year: y.year };
  }
  return {
    shortfallYear: years.find((y) => y.household.unfundedShortfall > NIL) ?? null,
    netWorthToday: years.length ? balanceSheet(years[0]).netStart / k(years[0]) : 0,
    peakSavings: peak,
  };
}
