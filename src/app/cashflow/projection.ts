// Running the engine for the scenario screen, and shaping its output for the
// chart (FAT-59). No components here, so Vite can hot-reload the screens.

import {
  cashReserveId, deathTaxYear, project, scenarioFacts, statePensionAge, taxYearLabel, taxYearOf,
  type AssumptionOverride, type Case, type CasePersonProfile, type IncomeWithDetails, type OtherAsset, type Person, type Projection, type ProjectionYear, type Scenario, type StatePension, type DbPension, type Annuity, type DcPension, type CashAccount, type Property, type Investment, type SubscriptionLot, type Bond, type ScenarioEvent, type Contribution, type StudentLoan, type Outgoing, type Liability, type ProtectionPolicy,
  scenarioFundingFor, type ScenarioFundingRows,
  retirementAgesFor, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { assetGroup, balanceSheet } from './yearSummary';

export interface ProjectionInputs {
  caseRecord: Case;
  scenario: Scenario;
  people: Person[];
  profiles: CasePersonProfile[];
  incomes: IncomeWithDetails[];
  statePensions: StatePension[];
  dbPensions: DbPension[];
  annuities?: Annuity[];
  dcPensions?: DcPension[];
  cashAccounts?: CashAccount[];
  properties?: Property[];
  /** General investment accounts (FAT-89); their sales are events. */
  investments?: Investment[];
  /** Existing VCT, EIS and SEIS subscriptions (FAT-98); new ones are events. */
  subscriptionLots?: SubscriptionLot[];
  /** Investment bonds (FAT-93); their withdrawals are events. */
  bonds?: Bond[];
  /** Pension contributions (FAT-82). */
  contributions?: Contribution[];
  /** Student loans (FAT-86). */
  studentLoans?: StudentLoan[];
  /** Spending (FAT-100); a scenario's changes to it are events. */
  outgoings?: Outgoing[];
  /** Mortgages, loans and credit (FAT-101); a scenario's changes to them are events. */
  liabilities?: Liability[];
  /** Protection policies (FAT-104); a scenario's changes to them are events. */
  protectionPolicies?: ProtectionPolicy[];
  /** A business, car, art or other asset (FAT-107); a sale is a scenario event. */
  otherAssets?: OtherAsset[];
  /** The case's scenario decisions; the scenario's own are used (never the base's: FAT-159). */
  events?: ScenarioEvent[];
  /** The case's shortfall funding choices (FAT-113); the scenario's own are used. */
  funding?: ScenarioFundingRows;
  /** The case's retirement ages (FAT-199), and its base scenario, whose ages a scenario without its own uses. */
  retirement?: { ages: ScenarioRetirementAge[]; baseScenarioId: string | null };
  overrides: AssumptionOverride[];
}

/** The scenario's projection. */
export function scenarioProjection(d: ProjectionInputs): Projection {
  // the case's plans and this scenario's own, never another scenario's (FAT-172)
  return project(
    scenarioFacts({ caseRecord: d.caseRecord, people: d.people, profiles: d.profiles, incomes: d.incomes, statePensions: d.statePensions, dbPensions: d.dbPensions, annuities: d.annuities ?? [], dcPensions: d.dcPensions ?? [], cashAccounts: d.cashAccounts ?? [], properties: d.properties ?? [], investments: d.investments ?? [], subscriptionLots: d.subscriptionLots ?? [], bonds: d.bonds ?? [], contributions: d.contributions ?? [], studentLoans: d.studentLoans ?? [], outgoings: d.outgoings ?? [], liabilities: d.liabilities ?? [], protectionPolicies: d.protectionPolicies ?? [], otherAssets: d.otherAssets ?? [] }, d.scenario.id),
    {
      id: d.scenario.id, caseId: d.scenario.caseId, isBase: d.scenario.isBase, events: (d.events ?? []).filter((e) => e.scenarioId === d.scenario.id),
      ...(() => { const funding = scenarioFundingFor(d.funding, d.scenario.id); return funding ? { funding } : {}; })(),
      ...(d.retirement ? { retirementAges: retirementAgesFor(d.retirement.ages, d.scenario.id, d.retirement.baseScenarioId) } : {}),
    },
    { overrides: d.overrides },
  );
}

/** Nominal: the money of each year. Real: today's money (the first projected year's prices). */
export type Basis = 'nominal' | 'real';

export interface ChartRow {
  year: number;
  label: string;
  /** Living clients' ages on 6 April, e.g. "Ann 61, Bob 63". */
  ages: string;
  /** Just the ages, for the axis: "61 / 63". */
  agesShort: string;
  gross: number;
  tax: number;
  net: number;
  /**
   * Proceeds of investment (FAT-89) and property (FAT-90) sales and investment bond withdrawals (FAT-93): capital, not
   * income, so outside gross and net.
   */
  sales: number;
  /** The part of `sales` that is investment bond withdrawals (FAT-93), for the wording. */
  withdrawals: number;
  /** Capital gains tax on them (FAT-91), paid from the proceeds: apart from `tax`, which is on income. */
  cgt: number;
  /** Lifetime ISA withdrawal charges (FAT-97), paid from the proceeds like CGT; not income tax. */
  lisaCharge: number;
  /** Gifts, inheritances and protection payouts received (FAT-99): capital, not income, so outside gross and net. */
  inflows: number;
  /**
   * Money that goes straight into plans and never reaches the bank (FAT-105): net pay pension contributions and the
   * interest and investment income left in their accounts. Part of net income, but not on the bar.
   */
  intoPlans: number;
  /**
   * For the bars: take-home income, net income less `intoPlans`, never below nil. Tax can be more than income, e.g. on a
   * bond's gain when it ends on a death; what's over is paid from the proceeds, so it comes off `salesAfterCgt` instead
   * (then the gifts and payouts, then what was drawn) and no bar goes below £0.
   */
  netBar: number;
  /** For the bars: the proceeds less the CGT and LISA charges (and anything over take-home income), and tax and NI with them. */
  salesAfterCgt: number;
  taxWithCgt: number;
  /** Outgoings (FAT-105): spending, debt repayments, premiums, Gift Aid and adviser fees paid from cash. */
  outgoings: number;
  /** The line over the bars (FAT-105): outgoings plus tax, NI, CGT and Lifetime ISA charges. */
  spendingAndTax: number;
  /**
   * How far the cash reserves fell over the year (FAT-105), stacked on the bar: what was drawn, less what went in (sale
   * proceeds, a surplus), so money that passes through them isn't counted twice. With what the shortfall funding took
   * from cash accounts (FAT-195), which passes through the reserves too.
   */
  drawn: number;
  /** The shortfall nothing could fund (FAT-105), stacked on the bar in red. */
  unfunded: number;
  /** Of it, the spending left unpaid (FAT-195): discretionary first, in light red, then essential, in dark red. */
  unpaidDiscretionary: number;
  unpaidEssential: number;
  /** For the bars: `inflows` and `drawn`, less anything over take-home income the proceeds couldn't cover (see `netBar`). */
  inflowsBar: number;
  drawnBar: number;
  /**
   * The Net assets chart (FAT-111): what they own at the end of the year by type, as the CashFlow board (investments are
   * ISAs, general accounts and bonds), what they owe, and net assets. The same totals as the year's balance sheet.
   */
  property: number;
  pensions: number;
  investments: number;
  cash: number;
  otherAssets: number;
  assetsEnd: number;
  owedEnd: number;
  netWorth: number;
}

/** One row per projected year, straight from the engine (divided by the year's CPI index for today's money). */
export function chartRows(p: Projection, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[], basis: Basis): ChartRow[] {
  const clients = people.filter((x) => x.isClient);
  return p.years.map((y) => {
    const k = basis === 'real' ? y.cpiIndex : 1;
    const sum = (f: (py: Projection['years'][number]['people'][number]) => number) => y.people.reduce((t, py) => t + f(py), 0) / k;
    const ages = clients
      .map((c) => ({ c, age: y.people.find((py) => py.personId === c.id && py.alive)?.age ?? null }))
      .filter((a) => a.age != null);
    const tax = sum((py) => py.tax);
    // a bond that ends on its last owner's death is paid out to the surviving client: on that year's bar, as a withdrawal
    const paidOutOnDeath = y.assets.reduce((t, a) => t + (a.bond?.paidOutOnDeath ?? 0), 0) / k;
    const withdrawals = sum((py) => (py.bondWithdrawals ?? []).reduce((t, w) => t + w.amount, 0)) + paidOutOnDeath;
    // stocks and shares ISA (FAT-167) and Lifetime ISA (FAT-97) sales make no gain, so aren't in capitalGains
    const isaSales = sum((py) => (py.isaSales ?? []).reduce((t, x) => t + x.amount, 0));
    // a VCT, EIS or SEIS sale (FAT-98) counts in full once: its capital gain covers only the chargeable part, if any
    const venture = (py: Projection['years'][number]['people'][number]) => new Set((py.ventureSales ?? []).map((x) => x.saleId));
    const ventureSales = sum((py) => (py.ventureSales ?? []).reduce((t, x) => t + x.proceeds, 0));
    const sales = sum((py) => { const v = venture(py); return (py.capitalGains ?? []).filter((g) => !v.has(g.saleId)).reduce((t, g) => t + g.proceeds, 0); }) + isaSales + ventureSales + withdrawals;
    const cgt = sum((py) => py.capitalGainsTax ?? 0);
    // the Lifetime ISA withdrawal charge (FAT-97) is paid from the proceeds, as CGT is, so it's stacked with it
    const lisaCharge = sum((py) => py.lisaWithdrawalCharge ?? 0);
    const net = sum((py) => py.netIncome);
    const intoPlans = (y.household.intoPlans ?? 0) / k;
    const inflows = y.household.capitalInflows / k;
    const cashIds = new Set(y.assets.flatMap((a) => (a.cashAccount ? [a.cashAccount.cashAccountId] : [])));
    const fromCash = (y.household.funding?.steps ?? []).filter((x) => cashIds.has(x.planId)).reduce((t, x) => t + x.gross, 0);
    const drawn = (Math.max(0, y.assets.filter((a) => a.assetId.startsWith('cash-reserve:')).reduce((t, a) => t + a.opening - a.closing, 0)) + fromCash) / k;
    // anything over take-home income (tax beyond income, or more into plans than net income) is paid from the year's
    // other money: the proceeds, then gifts and payouts, then what was drawn, so the bar never goes below £0
    let over = Math.max(0, intoPlans - net);
    const takeOff = (v: number) => { const t = Math.min(v, over); over -= t; return v - t; };
    const salesAfterCgt = takeOff(Math.max(0, sales - cgt - lisaCharge));
    return {
      year: y.year,
      label: taxYearLabel(y.year),
      ages: ages.map((a) => `${a.c.firstName} ${a.age}`).join(', '),
      agesShort: ages.map((a) => a.age).join(' / '),
      gross: sum((py) => py.grossIncome),
      tax,
      net,
      intoPlans,
      netBar: Math.max(0, net - intoPlans),
      sales,
      withdrawals,
      cgt,
      lisaCharge,
      inflows,
      salesAfterCgt,
      inflowsBar: takeOff(inflows),
      taxWithCgt: tax + cgt + lisaCharge,
      outgoings: y.household.outgoings / k,
      spendingAndTax: y.household.outgoings / k + tax + cgt + lisaCharge,
      drawn,
      drawnBar: takeOff(drawn),
      unfunded: y.household.unfundedShortfall / k,
      ...unpaidSplit(y, k),
      ...netAssets(y, k),
    };
  });
}

/** The spending left unpaid (FAT-195): discretionary, then essential; all essential when the engine doesn't split it. */
function unpaidSplit(y: ProjectionYear, k: number): { unpaidDiscretionary: number; unpaidEssential: number } {
  const f = y.household.funding;
  const all = y.household.unfundedShortfall / k;
  if (!f) return { unpaidDiscretionary: 0, unpaidEssential: all };
  const disc = Math.min(all, f.unpaidDiscretionary / k);
  return { unpaidDiscretionary: disc, unpaidEssential: Math.max(0, all - disc) };
}

/** The year's balance sheet at the end of the year, by the Net assets chart's types (FAT-111); cash ISAs are cash. */
function netAssets(y: ProjectionYear, k: number) {
  const b = balanceSheet(y);
  const by = { property: 0, pensions: 0, investments: 0, cash: 0, otherAssets: 0 };
  for (const a of y.assets) {
    const g = assetGroup(a);
    if (!g) continue;
    const type = g === 'property' ? 'property' : g === 'pensions' ? 'pensions' : g === 'other' ? 'otherAssets' : g === 'cash' || a.cashAccount ? 'cash' : 'investments';
    by[type] += a.closing / k;
  }
  return { ...by, assetsEnd: b.assetsEnd / k, owedEnd: b.owedEnd / k, netWorth: b.netEnd / k };
}

/**
 * One bar of the main chart (FAT-105), for the chart and its tests. Money in is everything that paid for the year, as the hover card lists it:
 * net income, tax and NI with CGT, sales and withdrawals, gifts, inheritances and payouts, and what was drawn from the
 * cash reserves. CGT is paid from the sales, so it is counted once: the sales part is after it. Detailed draws those
 * parts; Simple draws `moneyIn`, their total, so both bars are the same height. Only the shortfall nothing could fund is
 * red, on top in both, so a bar with a gap reaches the spending and tax line.
 */
export function barRow(r: ChartRow) {
  return { ...r, moneyIn: r.netBar + r.salesAfterCgt + r.inflowsBar + r.drawnBar + r.taxWithCgt, shortfall: r.unfunded, notPaidDiscretionary: r.unpaidDiscretionary, notPaidEssential: r.unpaidEssential };
}

/** One year's headline figures, for the key figures and the year panel under the chart (FAT-154). */
export interface YearSummary {
  year: number;
  label: string;
  /** Living clients' ages on 6 April, e.g. "Ann 61, Bob 63". */
  ages: string;
  gross: number;
  tax: number;
  net: number;
  /** Proceeds of asset sales and bond withdrawals (capital, not income). */
  sales: number;
  /** The part of it from bond withdrawals (FAT-93). */
  withdrawals: number;
  /** Gifts, inheritances and protection payouts received (FAT-99): capital, not income. */
  inflows: number;
  /** Capital gains tax on them (FAT-91). */
  cgt: number;
  /** Lifetime ISA withdrawal charges (FAT-97). */
  lisaCharge: number;
  /** Tax and NI as a share of gross income; null with no income. */
  taxRate: number | null;
  /** Saved to the cash reserves this year (Σ contributions). */
  saved: number;
  /** Taken from the cash reserves this year (Σ withdrawals). */
  drawn: number;
  /** Shortfall nothing could fund. */
  unfunded: number;
  /** The clients' cash reserves at the end of the year. */
  reserves: number;
  /** Paid out of income: spending (FAT-100), Gift Aid donations and adviser fees. */
  outgoings: number;
  /** The part of it that is spending. */
  spending: number;
}

/** A year's figures from the engine; today's money divides by the year's CPI index, as the chart does. */
export function yearSummary(y: ProjectionYear, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[], basis: Basis): YearSummary {
  const k = basis === 'real' ? y.cpiIndex : 1;
  const [row] = chartRows({ years: [y], warnings: [] }, people, basis);
  const reserveIds = new Set(people.filter((p) => p.isClient).map((p) => cashReserveId(p.id)));
  const h = y.household;
  return {
    year: y.year,
    label: row.label,
    ages: row.ages,
    gross: row.gross,
    tax: row.tax,
    net: row.net,
    sales: row.sales,
    withdrawals: row.withdrawals,
    inflows: row.inflows,
    cgt: row.cgt,
    lisaCharge: row.lisaCharge,
    taxRate: row.gross > 0 ? row.tax / row.gross : null,
    saved: y.assets.filter((a) => reserveIds.has(a.assetId)).reduce((t, a) => t + a.contributions, 0) / k,
    drawn: y.assets.filter((a) => reserveIds.has(a.assetId)).reduce((t, a) => t + a.withdrawals, 0) / k,
    unfunded: h.unfundedShortfall / k,
    reserves: y.assets.filter((a) => reserveIds.has(a.assetId)).reduce((t, a) => t + a.closing, 0) / k,
    outgoings: h.outgoings / k,
    spending: (h.spending ?? 0) / k,
  };
}

/** A life event marked along the bottom of the chart. */
export interface LifeEvent {
  year: number;
  personId: string;
  kind: 'statePension' | 'finalYear';
  text: string;
}

/**
 * Each client's State Pension age and final modelled year, within the projected years.
 * `ageAtDeath` is what the projection uses (the override, else the ONS default).
 */
export function lifeEvents(
  clients: { person: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>; ageAtDeath: number | null }[],
  firstYear: number,
  lastYear: number,
): LifeEvent[] {
  const out: LifeEvent[] = [];
  for (const { person: p, ageAtDeath } of clients) {
    if (!p.dateOfBirth) continue;
    const spa = statePensionAge(p.dateOfBirth).date;
    const final = ageAtDeath != null ? deathTaxYear(p.dateOfBirth, ageAtDeath) : null;
    if (spa && (final == null || taxYearOf(spa) <= final)) {
      out.push({ year: taxYearOf(spa), personId: p.id, kind: 'statePension', text: `${p.firstName}’s State Pension age` });
    }
    if (final != null) out.push({ year: final, personId: p.id, kind: 'finalYear', text: `${p.firstName}’s final year` });
  }
  return out.filter((e) => e.year >= firstYear && e.year <= lastYear).sort((a, b) => a.year - b.year || a.text.localeCompare(b.text));
}

/**
 * The annuities bought from DC pensions in the projection (FAT-200), as annuity records, so the year's drill-down can
 * show them with the annuities already in payment, from the year they're bought. They aren't saved: they're the
 * scenario's decision.
 */
export function boughtAnnuityRecords(p: Projection | null | undefined, c: Pick<Case, 'id' | 'clientId' | 'ownerId'>, byYear = Infinity): Annuity[] {
  return (p?.boughtAnnuities ?? []).filter((b) => b.taxYear <= byYear).map((b) => ({
    id: b.id, ownerId: c.ownerId, caseId: c.id, clientId: c.clientId, personId: b.personId, provider: b.provider,
    annualAmount: b.annualAmount, amountAsAt: `${b.taxYear}-04-06`, increaseType: b.increaseType, increaseRate: b.increaseRate, increaseCap: null,
    endDate: null, guaranteeYears: b.guaranteeYears || null, jointLifePersonId: b.jointLifePersonId, jointLifeRate: b.jointLifeRate,
    createdAt: '', updatedAt: '',
  }));
}
