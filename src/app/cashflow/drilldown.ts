// What the year drill-down shows (FAT-60), worked out from one projected
// year. Every figure comes from the engine: income amounts from its audit
// lines, tax from each person's tax detail. No components here, so Vite can
// hot-reload the screens.

import { OUTGOING_CATEGORY_LABELS, statePensionScheme, type Annuity, type DividendTaxResult, type PropertyTaxResult, type SavingsTaxResult, type DbPension, type IncomeWithDetails, type Person, type ProjectionYear, type AssetYear } from '@calc/core/cashflow';
import { formatPounds, formatRate } from '../format';
import { INCOME_TYPE_LABELS, TAX_TREATMENT, type IncomeKind } from './labels';
import { pensionDrawn } from './shortfall';

export interface IncomeSourceRow {
  /** The audit line this row shows. */
  lineId: string;
  personId: string;
  incomeType: IncomeKind;
  category: string;
  description: string;
  amount: number;
  treatment: (typeof TAX_TREATMENT)[IncomeKind];
  escalation: string;
  /** The State Pension record a State Pension row comes from. */
  statePensionId?: string;
  /** The defined benefit scheme a DB pension or tax-free cash row comes from. */
  dbPensionId?: string;
  /** The annuity an annuity row comes from. */
  annuityId?: string;
  /** The DC pension a withdrawal row comes from (FAT-68). */
  dcPensionId?: string;
  /** The cash account an interest row comes from (FAT-73). */
  cashAccountId?: string;
  /** The property a rental row comes from (FAT-78). */
  propertyId?: string;
  /** The investment a dividend row comes from (FAT-89). */
  investmentId?: string;
  /** Paid out by the year's draws to cover the shortfall (FAT-116): shown with an Auto mark. */
  auto?: boolean;
}

/** How an income rose this year, e.g. "Salary growth 3.5%". */
export function escalationText(income: Pick<IncomeWithDetails, 'escalationType' | 'escalationRate'>, economic: ProjectionYear['economic']): string {
  switch (income.escalationType) {
    case 'none': return '—';
    case 'cpi': return `CPI ${formatRate(economic.cpi)}`;
    case 'rpi': return `RPI ${formatRate(economic.rpi)}`;
    case 'earnings': return `Average earnings ${formatRate(economic.earnings)}`;
    case 'salary': return `Salary growth ${formatRate(economic.salaryGrowth)}`;
    case 'rental': return `Rental growth ${formatRate(economic.rentalGrowth)}`;
    case 'fixed': return `Fixed ${formatRate(income.escalationRate ?? 0)}`;
  }
}

/** How a DB pension or annuity rises once paid, e.g. "CPI 2% (cap 2.5%)". */
export function dbIncreaseText(d: Pick<DbPension | Annuity, 'increaseType' | 'increaseRate' | 'increaseCap'>, economic: ProjectionYear['economic']): string {
  const cap = d.increaseCap == null ? '' : ` (cap ${formatRate(d.increaseCap)})`;
  switch (d.increaseType) {
    case 'none': return '—';
    case 'cpi': return `CPI ${formatRate(economic.cpi)}${cap}`;
    case 'rpi': return `RPI ${formatRate(economic.rpi)}${cap}`;
    case 'fixed': return `Fixed ${formatRate(d.increaseRate ?? 0)}`;
  }
}

/**
 * The year's incomes, one row per income line, in the order of the clients.
 * State Pension rows say how it rises, from the person's scheme; DB pension
 * and annuity rows from their increases.
 */
export function incomeSourceRows(
  year: ProjectionYear, incomes: IncomeWithDetails[], people: Pick<Person, 'id' | 'dateOfBirth' | 'sex'>[] = [], dbPensions: DbPension[] = [], annuities: Annuity[] = [],
): IncomeSourceRow[] {
  return lineRows(year, incomes, people, dbPensions, annuities, (id) => !isInflowLine(id));
}

/** Gifts, inheritances and protection payouts received this year (FAT-99): not income, so listed apart, one row per audit line. */
export function inflowRows(year: ProjectionYear, incomes: IncomeWithDetails[]): IncomeSourceRow[] {
  return lineRows(year, incomes, [], [], [], isInflowLine);
}

const isInflowLine = (lineId: string) => lineId.includes(':inflow:');

function lineRows(
  year: ProjectionYear, incomes: IncomeWithDetails[], people: Pick<Person, 'id' | 'dateOfBirth' | 'sex'>[], dbPensions: DbPension[], annuities: Annuity[],
  /** Which lines to list, chosen before the rows are built (a row may need a record only one list is given). */
  wanted: (lineId: string) => boolean,
): IncomeSourceRow[] {
  const order = new Map(year.people.map((p, i) => [p.personId, i]));
  return year.lines
    .filter((l) => l.category === 'income' && wanted(l.id) && (l.incomeId || l.statePensionId || l.dbPensionId || l.annuityId || l.dcPensionId || l.cashAccountId || l.investmentId) && l.personId)
    .map((l): IncomeSourceRow => {
      if (l.cashAccountId) {
        // the engine names the account in the line: "Savings interest: Nationwide", "Cash ISA interest: Marcus",
        // "Premium Bonds prizes: NS&I" (FAT-107)
        const isa = l.id.includes(':cash-isa-interest:');
        const pb = l.id.includes(':premium-bonds-prizes:');
        const kind = isa ? 'cash_isa_interest' : pb ? 'premium_bonds_prizes' : 'savings_interest';
        const acct = year.assets.find((a) => a.cashAccount?.cashAccountId === l.cashAccountId)?.cashAccount;
        const share = acct && acct.owners.length > 1 ? acct.owners.find((o) => o.personId === l.personId)?.share : undefined;
        return {
          lineId: l.id, personId: l.personId!, incomeType: kind, category: isa ? 'Cash ISA interest' : pb ? 'Premium Bonds prizes' : 'Savings interest',
          description: `${l.label.replace(/^[^:]*: /, '')}${share != null ? ` (joint, ${formatRate(share)} share)` : ''}`, amount: l.amount,
          treatment: TAX_TREATMENT[kind], escalation: acct ? `${pb ? 'Prize rate' : 'Interest'} ${formatRate(acct.interestRate)}, stays in the account` : 'Stays in the account', cashAccountId: l.cashAccountId,
        };
      }
      if (l.investmentId) {
        // the engine names the account in the line: "Dividends: Share portfolio", "ISA income: Vanguard ISA" (FAT-167)
        const inv = year.assets.find((a) => a.investment?.investmentId === l.investmentId)?.investment;
        const share = inv && inv.owners.length > 1 ? inv.owners.find((o) => o.personId === l.personId)?.share : undefined;
        const isa = l.id.includes(':isa-income:');
        const kind = isa ? 'isa_income' : 'investment_dividends';
        return {
          lineId: l.id, personId: l.personId!, incomeType: kind, category: isa ? 'ISA income' : 'Dividends (investments)',
          description: `${l.label.replace(/^[^:]*: /, '')}${share != null ? ` (joint, ${formatRate(share)} share)` : ''}`, amount: l.amount,
          treatment: TAX_TREATMENT[kind],
          escalation: inv ? `Yield ${formatRate(inv.yieldRate)}, ${inv.incomeTreatment === 'reinvest' ? 'reinvested' : 'paid out'}` : '—', investmentId: l.investmentId,
        };
      }
      if (l.dcPensionId) {
        // the engine names the pot in the line: "DC pension: Acme SIPP", "Tax-free cash: Acme SIPP"
        const cash = l.id.includes(':dc-tax-free-cash:');
        const kind = cash ? 'dc_tax_free_cash' : 'dc_pension';
        return {
          lineId: l.id, personId: l.personId!, incomeType: kind, category: cash ? 'Tax-free cash' : 'DC pension', description: l.label.replace(/^[^:]*: /, ''), amount: l.amount,
          treatment: TAX_TREATMENT[kind], escalation: 'Withdrawal plan', dcPensionId: l.dcPensionId,
        };
      }
      if (l.annuityId) {
        const a = annuities.find((x) => x.id === l.annuityId);
        if (!a) throw new Error(`Annuity ${l.annuityId} isn’t loaded`);
        return {
          lineId: l.id, personId: l.personId!, incomeType: 'annuity', category: 'Annuity', description: a.provider, amount: l.amount,
          treatment: TAX_TREATMENT.annuity, escalation: dbIncreaseText(a, year.economic), annuityId: a.id,
        };
      }
      if (l.dbPensionId) {
        const d = dbPensions.find((x) => x.id === l.dbPensionId);
        if (!d) throw new Error(`Defined benefit scheme ${l.dbPensionId} isn’t loaded`);
        const cash = l.id.includes(':db-tax-free-cash:');
        const kind = cash ? 'db_tax_free_cash' : 'db_pension';
        return {
          lineId: l.id, personId: l.personId!, incomeType: kind, category: cash ? 'Tax-free cash' : 'DB pension', description: d.schemeName, amount: l.amount,
          treatment: TAX_TREATMENT[kind], escalation: cash ? 'One-off' : dbIncreaseText(d, year.economic), dbPensionId: d.id,
        };
      }
      if (l.statePensionId) {
        const person = people.find((p) => p.id === l.personId);
        const pre2016 = person && statePensionScheme(person.dateOfBirth, person.sex) === 'pre2016';
        return {
          lineId: l.id, personId: l.personId!, incomeType: 'state_pension', category: 'State Pension', description: '—', amount: l.amount,
          treatment: TAX_TREATMENT.state_pension, escalation: pre2016 ? 'Basic: triple lock; additional: CPI' : 'Full rate (triple lock)',
          statePensionId: l.statePensionId,
        };
      }
      const income = incomes.find((i) => i.id === l.incomeId);
      if (!income) throw new Error(`Income ${l.incomeId} isn’t loaded`);
      if (l.propertyId) {
        // the engine names the property in the line ("Rental profit: Flat 2"); the amount is this owner's share of the profit
        const prop = year.assets.find((a) => a.property?.propertyId === l.propertyId)?.property;
        // rent as a yield follows the property's value (FAT-163)
        const gy = income.rental?.grossYield;
        const escalation = gy != null ? `${formatRate(gy)} of the value; property growth${prop ? ` ${formatRate(prop.growthRate)}` : ''}` : escalationText(income, year.economic);
        const share = prop && prop.owners.length > 1 ? prop.owners.find((o) => o.personId === l.personId)?.share : undefined;
        return {
          lineId: l.id, personId: l.personId!, incomeType: 'rental', category: 'Rental profit',
          description: `${l.label.replace(/^[^:]*: /, '')}${share != null ? ` (joint, ${formatRate(share)} share)` : ''}`, amount: l.amount,
          treatment: TAX_TREATMENT.rental, escalation, propertyId: l.propertyId,
        };
      }
      return {
        lineId: l.id,
        personId: l.personId!,
        incomeType: income.incomeType,
        category: INCOME_TYPE_LABELS[income.incomeType],
        description: income.description ?? '—',
        amount: l.amount,
        treatment: TAX_TREATMENT[income.incomeType],
        escalation: escalationText(income, year.economic),
      };
    })
    .flatMap((r) => withDraws(year, r))
    .sort((a, b) => (order.get(a.personId) ?? 0) - (order.get(b.personId) ?? 0));
}

/**
 * A DC pension's row, split in two when the year's draws to cover the shortfall paid out part of it (FAT-116): what its
 * own withdrawal plan paid, then the draw, marked Auto. The two add up to the engine's line.
 */
function withDraws(year: ProjectionYear, r: IncomeSourceRow): IncomeSourceRow[] {
  if (!r.dcPensionId) return [r];
  const d = pensionDrawn(year, r.dcPensionId);
  const auto = Math.min(r.amount, r.incomeType === 'dc_tax_free_cash' ? d.taxFree : d.taxable);
  if (auto < 0.5) return [r]; // not-config: under 50p is nothing, as the rows show whole pounds
  const draw: IncomeSourceRow = { ...r, lineId: `${r.lineId}:auto`, amount: auto, escalation: 'Drawn to cover the shortfall', auto: true };
  return r.amount - auto < 0.5 ? [draw] : [{ ...r, amount: r.amount - auto }, draw];
}

/**
 * What makes up a person's non-savings income, e.g. "Employment £60,000 +
 * Trading profit £19,000 = £79,000 non-savings income". `k` divides for
 * today's money.
 */
export function nonSavingsText(year: ProjectionYear, rows: IncomeSourceRow[], personId: string, k = 1): string | null {
  const mine = rows.filter((r) => r.personId === personId);
  const sum = (types: IncomeKind[]) => mine.filter((r) => types.includes(r.incomeType)).reduce((t, r) => t + r.amount, 0);
  const allowance = year.lines.find((l) => l.personId === personId && l.label === 'Trading allowance')?.amount ?? 0;
  const parts: [string, number][] = [
    ['Employment', sum(['employment'])],
    ['Trading profit', sum(['self_employment']) - allowance],
    ['Partnership', sum(['partnership'])],
    ['State Pension', sum(['state_pension'])],
    ['DB pension', sum(['db_pension'])],
    ['DC pension', sum(['dc_pension'])],
    ['Annuity', sum(['annuity'])],
    ['Other', sum(['other_taxable'])],
  ];
  const used = parts.filter(([, v]) => v > 0);
  if (used.length === 0) return null;
  const total = used.reduce((t, [, v]) => t + v, 0);
  return `${used.map(([label, v]) => `${label} ${formatPounds(v / k)}`).join(' + ')} = ${formatPounds(total / k)} non-savings income`;
}

/** One owner's share of one investment (FAT-89), ISA (FAT-167) or property (FAT-90) sale, for the "Asset sales" rows under the income sources. */
export interface CapitalSourceRow {
  id: string;
  personId: string;
  /** An ISA or Lifetime ISA sale is tax-free: no cost and no gain; a Lifetime ISA's may have a withdrawal charge (FAT-97). */
  kind: 'investment' | 'isa' | 'lisa' | 'property' | 'venture';
  /** A Lifetime ISA withdrawal's charge (FAT-97). */
  charge?: number;
  /** The exempt part of a VCT, EIS or SEIS sale (FAT-98; a chargeable part is an `investment` row): its scheme and any relief withdrawn on the sale. */
  scheme?: 'vct' | 'eis' | 'seis';
  withdrawn?: number;
  /** The investment or property sold. */
  sourceId: string;
  /** "Share portfolio (joint, 50% share)" */
  description: string;
  /** Their share of what the sale brought in (for a property, after sale costs). */
  proceeds: number;
  /** Their share of the base cost; null when it isn't known. */
  cost: number | null;
  /** After any private residence relief; negative is a loss. */
  gain: number;
  /** Property sales: the gain before relief, the relief and the share relieved. */
  gainBeforeRelief?: number;
  relief?: number;
  reliefFraction?: number;
  /** Capital gains tax (FAT-91): this gain's share of the annual exempt amount and of the tax; absent with no gain worked out. */
  exemptUsed?: number;
  cgt?: number;
}

/**
 * Investment and property sales this year, one row per owner per sale, in the people's order. Capital, not income: they're
 * shown apart from the income rows and never counted in gross income. Capital gains tax on the gains comes with FAT-91.
 */
export function capitalSourceRows(year: ProjectionYear): CapitalSourceRow[] {
  return year.people.flatMap((py) => [...(py.capitalGains ?? []).map((g, i): CapitalSourceRow => {
    const d = py.taxDetail?.capitalGainsTax?.disposals[i];
    const asset = year.assets.find((a) => a.assetId === g.assetId);
    const owners: { personId: string; share: number }[] = asset?.investment?.owners ?? asset?.property?.owners ?? [];
    const share = owners.length > 1 ? owners.find((o) => o.personId === py.personId)?.share : undefined;
    const property = g.propertyId != null;
    return {
      id: `${g.saleId}:${py.personId}`, personId: py.personId,
      kind: property ? 'property' : 'investment',
      sourceId: (property ? g.propertyId : g.investmentId) ?? g.assetId,
      description: `${asset?.label ?? (property ? 'Property' : 'Investment')}${share != null ? ` (joint, ${formatRate(share)} share)` : ''}`,
      proceeds: g.proceeds, cost: g.costUnknown ? null : g.cost, gain: g.gain,
      ...(property ? { gainBeforeRelief: g.gainBeforeRelief, relief: g.relief, reliefFraction: asset?.property?.sale?.prr.fraction } : {}),
      ...(d && !g.costUnknown ? { exemptUsed: d.exemptUsed, cgt: d.tax } : {}),
    };
  }), ...(py.isaSales ?? []).map((s): CapitalSourceRow => {
    // only a Lifetime ISA's sale has a reason (FAT-97)
    const lisa = s.reason !== undefined;
    return {
      id: `${s.saleId}:${py.personId}`, personId: py.personId, kind: lisa ? 'lisa' : 'isa', sourceId: s.investmentId,
      description: year.assets.find((a) => a.assetId === s.assetId)?.label ?? 'ISA', proceeds: s.amount, cost: null, gain: 0,
      ...(lisa ? { charge: s.charge } : {}),
    };
  }), ...(py.ventureSales ?? []).flatMap((s): CapitalSourceRow[] => {
    // the part of a VCT, EIS or SEIS sale with no chargeable gain (FAT-98); the chargeable part is in capitalGains above
    const charged = (py.capitalGains ?? []).filter((g) => g.saleId === s.saleId).reduce((t, g) => t + g.proceeds, 0);
    const exempt = s.proceeds - charged;
    const asset = year.assets.find((a) => a.assetId === s.assetId);
    const w = asset?.investment?.wrapper;
    if (exempt <= 0.005 || (w !== 'vct' && w !== 'eis' && w !== 'seis')) return []; // not-config: half a penny, a rounding tolerance
    return [{
      id: `${s.saleId}:${py.personId}:exempt`, personId: py.personId, kind: 'venture', scheme: w, withdrawn: s.withdrawn,
      sourceId: asset?.investment?.investmentId ?? s.assetId, description: asset?.label ?? 'Investment', proceeds: exempt, cost: null, gain: 0,
    }];
  })]);
}

/** One owner's share of an investment bond withdrawal (FAT-93), or of a payout after the last owner's death. */
export interface BondWithdrawalRow {
  id: string;
  personId: string;
  bondId: string;
  /** "Growth bond (joint, 50% share)" */
  description: string;
  amount: number;
  /** "Within the 5% allowance" / "£2,000 over the 5% allowance: a chargeable event gain" / "Paid out after the last owner's death" */
  note: string;
}

/** Bond withdrawals this year, one row per owner per withdrawal, in the people's order: capital, not income. */
export function bondWithdrawalRows(year: ProjectionYear, money: (v: number) => string): BondWithdrawalRow[] {
  return year.people.flatMap((py) => (py.bondWithdrawals ?? []).map((w): BondWithdrawalRow => {
    const asset = year.assets.find((a) => a.assetId === w.assetId);
    const b = asset?.bond;
    const share = b && b.owners.length > 1 ? b.owners.find((o) => o.personId === py.personId)?.share : undefined;
    const rate = b ? formatRate(b.allowance.rate) : 'the';
    // their share of the gains on this bond this year (FAT-94)
    const gains = (py.bondGains ?? []).filter((g) => g.bondId === w.bondId).reduce((t, g) => t + g.gain, 0);
    const method = b?.withdrawals.find((x) => x.withdrawalId === w.withdrawalId)?.method;
    const note = method === 'all' || method === 'segments'
        ? `${method === 'all' ? 'The bond surrendered' : 'Whole segments cashed in'}: a chargeable event gain of ${money(gains)} for them, taxed as income (see Total tax liability)`
        : b && b.allowance.excess > 0 ? `${money(b.allowance.excess)} over the ${rate} allowance: a chargeable event gain of ${money(gains)} for them, taxed as income (see Total tax liability)`
          : `Within the ${rate} allowance: no tax now`;
    return {
      id: `${w.withdrawalId}:${w.bondId}:${py.personId}`, personId: py.personId, bondId: w.bondId,
      description: `${asset?.label ?? 'Investment bond'}${share != null ? ` (joint, ${formatRate(share)} share)` : ''}`,
      amount: w.amount, note,
    };
  }));
}

/**
 * "Gain £40,000 less private residence relief £30,000 (75%) = £10,000 (cost £200,000); £3,000 of the annual exempt
 * amount; CGT £1,260"
 */
export function capitalSourceNote(r: CapitalSourceRow, money: (v: number) => string): string {
  const base = gainNote(r, money);
  if (r.cost == null || r.gain <= 0 || r.cgt == null) return base;
  return `${base}; ${money(r.exemptUsed ?? 0)} of the annual exempt amount; CGT ${money(r.cgt)}`;
}

function gainNote(r: CapitalSourceRow, money: (v: number) => string): string {
  if (r.kind === 'isa') return 'Tax-free: no capital gain in an ISA';
  if (r.kind === 'venture') {
    const why = r.scheme === 'vct' ? 'no capital gains tax on a VCT' : 'held for the holding period with the relief kept';
    return `Exempt: ${why}; ${(r.withdrawn ?? 0) > 0 ? `relief withdrawn ${money(r.withdrawn!)}` : 'no relief withdrawn'}`;
  }
  if (r.kind === 'lisa') {
    const charge = r.charge ?? 0;
    return charge > 0 ? `Tax-free, but a ${formatRate(Number((charge / r.proceeds).toFixed(6)))} withdrawal charge of ${money(charge)}` : 'Tax-free, with no withdrawal charge';
  }
  if (r.cost == null) return 'No purchase price, so the gain isn’t known';
  const gainOrLoss = (v: number) => (v >= 0 ? `Gain ${money(v)}` : `Loss ${money(-v)}`);
  const cost = ` (cost ${money(r.cost)})`;
  if (r.relief && r.gainBeforeRelief != null) {
    const pct = r.reliefFraction != null ? ` (${formatRate(Math.round(r.reliefFraction * 1000) / 1000)})` : '';
    return `${gainOrLoss(r.gainBeforeRelief)} less private residence relief ${money(Math.abs(r.relief))}${pct} = ${money(r.gain)}${cost}`;
  }
  return `${gainOrLoss(r.gain)}${cost}`;
}

/**
 * The year's money as the drill-down shows it. Gross income is everyone's,
 * DC pension withdrawals and savings interest included (the engine's
 * household external income leaves them out, as they come from an asset);
 * `kept` is the interest that stays in the cash accounts (FAT-73), so isn't
 * cash to spend or save; what was saved or drawn is the cash reserves' only.
 * `paidIn` is pension contributions; Lifetime ISA payments (`lisaPaid`) and
 * withdrawal charges (`lisaCharge`) are apart (FAT-97), and so are new VCT, EIS and SEIS subscriptions (`subscribed`, FAT-98).
 * `inflows` is gifts, inheritances and protection payouts received (FAT-99): not income, but paid into the reserves.
 */
/** The year's outgoings by category: Gift Aid donations (FAT-83) and adviser fees paid from cash (FAT-173). */
type OutflowFigures = Pick<ProjectionYear['household'], 'outgoings' | 'adviserFeesFromCash' | 'spending' | 'spendingItems' | 'debtRepayments' | 'protectionPremiums'>;
const DEBTS = 'Mortgage and loan repayments';
const PREMIUMS = 'Insurance premiums';

export function outflowCategories(h: OutflowFigures): { label: string; amount: number }[] {
  const fees = h.adviserFeesFromCash ?? 0;
  const spending = h.spending ?? 0;
  const debts = h.debtRepayments ?? 0;
  const premiums = h.protectionPremiums ?? 0;
  // spending by its category (FAT-100), largest first
  const byCategory = new Map<string, number>();
  for (const item of h.spendingItems ?? []) {
    const label = OUTGOING_CATEGORY_LABELS[item.category];
    byCategory.set(label, (byCategory.get(label) ?? 0) + item.amount);
  }
  return [
    ...[...byCategory].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
    // mortgages, loans and credit (FAT-101), with any early repayment charges
    { label: DEBTS, amount: debts },
    // protection premiums (FAT-104)
    { label: PREMIUMS, amount: premiums },
    { label: 'Gift Aid donations', amount: h.outgoings - fees - spending - debts - premiums },
    { label: 'Adviser fees', amount: fees },
  ].filter((c) => c.amount > 0.005); // not-config: under half a penny is nothing
}

/** The note on Total outflows: "Spending, mortgage and loan repayments, insurance premiums, Gift Aid donations and adviser fees". */
export function outflowNote(h: OutflowFigures): string {
  const names = [
    ...((h.spending ?? 0) > 0.005 ? ['Spending'] : []), // not-config: under half a penny is nothing
    ...outflowCategories(h).filter((c) => c.label === DEBTS || c.label === PREMIUMS || c.label === 'Gift Aid donations' || c.label === 'Adviser fees').map((c) => c.label),
  ].map((l, n) => (n > 0 && l !== 'Gift Aid donations' ? l.charAt(0).toLowerCase() + l.slice(1) : l));
  if (names.length === 0) return 'None this year';
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function yearCash(year: ProjectionYear): { gross: number; tax: number; net: number; kept: number; keptIn: string; reinvested: number; paidIn: number; accountsPaid: number; topUps: number; lisaPaid: number; lisaCharge: number; subscribed: number; inflows: number; saved: number; drawn: number } {
  const gross = year.people.reduce((t, p) => t + p.grossIncome, 0);
  const reserves = year.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));
  // interest kept in cash accounts and, from FAT-109, in the cash reserves
  const inAccounts = year.lines.filter((l) => l.category === 'income' && l.cashAccountId).reduce((t, l) => t + l.amount, 0);
  const inReserves = year.lines.filter((l) => l.category === 'income' && l.assetId?.startsWith('cash-reserve:')).reduce((t, l) => t + l.amount, 0);
  // investment income reinvested (FAT-117): income, but it stays in the ISA or account; each owner's income line × the
  // share of the year's yield that wasn't paid out
  const investments = new Map(year.assets.flatMap((a) => (a.investment ? [[a.investment.investmentId, a.investment] as const] : [])));
  const reinvested = year.lines.filter((l) => l.category === 'income' && l.investmentId).reduce((t, l) => {
    const i = investments.get(l.investmentId!);
    return t + (i && i.income > 0 ? l.amount * (i.reinvested / i.income) : 0);
  }, 0);
  const kept = inAccounts + inReserves + reinvested;
  // where it stays, for the drill-down's words: "cash accounts", "the cash reserve" or both
  const keptIn = inReserves > 0.005 ? (inAccounts > 0.005 ? 'cash accounts and the cash reserve' : 'the cash reserve') : 'cash accounts'; // not-config: under half a penny is nothing
  const saved = reserves.reduce((t, a) => t + a.contributions, 0);
  const lisaPaid = year.people.reduce((t, p) => t + (p.lisaPayments ?? []).reduce((u, x) => u + x.paid, 0), 0);
  // payments into ISAs, general and cash accounts, and bond top-ups (FAT-103), shown apart from pension contributions
  const accountsPaid = year.people.reduce((t, p) => t + (p.accountPayments ?? []).reduce((u, x) => u + x.paid, 0), 0);
  const topUps = year.people.reduce((t, p) => t + (p.bondTopUps ?? 0), 0);
  return {
    gross, tax: year.household.tax, net: gross - year.household.tax, kept, keptIn, reinvested,
    // paid into pensions (and from Phase 4 other savings) from take-home pay: what goes into assets other than the reserves, less what employers, providers
    // and the LISA bonus add (FAT-82), less the Lifetime ISA payments, which are shown apart (FAT-97)
    paidIn: Math.max(0, year.household.assetContributions - saved - year.household.externalContributions - lisaPaid - year.household.ventureSubscriptions - accountsPaid - topUps),
    accountsPaid,
    topUps,
    lisaPaid,
    subscribed: year.household.ventureSubscriptions,
    inflows: year.household.capitalInflows,
    lisaCharge: year.household.lisaWithdrawalCharge,
    saved,
    drawn: reserves.reduce((t, a) => t + a.withdrawals, 0),
  };
}

/**
 * What the year's kept income is, for the Summary and Income tabs: interest kept in cash accounts or the cash reserve,
 * investment income reinvested (FAT-117), or both.
 */
export function keptLabel(cash: Pick<ReturnType<typeof yearCash>, 'kept' | 'keptIn' | 'reinvested'>): string {
  const interest = cash.kept - cash.reinvested > 0.005; // not-config: under half a penny is nothing
  if (cash.reinvested <= 0.005) return `Interest kept in ${cash.keptIn}`; // not-config: under half a penny is nothing
  return interest ? `Interest kept in ${cash.keptIn} and investment income reinvested` : 'Investment income reinvested';
}

/** "Ann aged 45, Bob aged 48": living clients this year. */
export function agesText(year: ProjectionYear, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[]): string {
  return people
    .filter((p) => p.isClient)
    .map((p) => ({ p, py: year.people.find((x) => x.personId === p.id) }))
    .filter(({ py }) => py?.alive && py.age != null)
    .map(({ p, py }) => `${p.firstName} aged ${py!.age}`)
    .join(', ');
}

// ------------------------------------------------------------------ tax-band visual (FAT-61)

export type ZoneKind = 'nil' | 'basic' | 'higher' | 'additional' | 'propertyNil' | 'property' | 'savingsNil' | 'savings' | 'dividendsNil' | 'dividends' | 'netPay' | 'taxFree' | 'salarySacrifice';

/** The parts of the property income zone (FAT-79): any allowance set against it, then the property rates. */
export type PropertyPart = 'allowance' | 'basic' | 'higher' | 'additional';

/** The parts of the savings zone (FAT-73): the 0% parts, then the savings rates. */
export type SavingsPart = 'allowance' | 'starting' | 'psa' | 'basic' | 'higher' | 'additional';

/** The parts of the dividends zone (FAT-76): the 0% parts, then the dividend rates. */
export type DividendPart = 'allowance' | 'dividendAllowance' | 'ordinary' | 'upper' | 'additional';

export interface BandZone {
  kind: ZoneKind;
  /** Where the zone starts and ends on the person's income, from £0. */
  from: number;
  to: number;
  /** Income tax rate on the zone; null where none is charged yet. */
  rate: number | null;
  name: string;
  /** Which part of the property, savings or dividends zone this is (not for the non-savings bands or tax-free income). */
  part?: PropertyPart | SavingsPart | DividendPart;
}

/**
 * Part of a band that's there because the bands were extended (FAT-84): by gross relief at source pension
 * contributions, then by grossed up Gift Aid. At the basic rate limit it's income taxed at the basic rate, not the
 * higher; at the additional rate threshold, at the higher rate, not the additional. Drawn over the bands.
 */
export interface BandExtensionZone {
  kind: 'reliefAtSource' | 'giftAid';
  edge: 'basic' | 'higher';
  from: number;
  to: number;
}

export interface TaxBandPicture {
  gross: number;
  /** Where non-savings income other than property income (taxed first through the allowance and bands) ends. */
  nonSavingsTo: number;
  /** Where property income (FAT-79), taxed after other income and before savings, ends. */
  propertyTo: number;
  /** Where savings interest ends and dividends start. */
  savingsTo: number;
  /** Where taxable income ends: non-savings income, then property income, then savings interest, then dividends. */
  taxedTo: number;
  zones: BandZone[];
  /**
   * Where the allowance taper applies (shown over the bands, not a band of its
   * own). `effective` is its effective rate (1.5 × the higher rate) where only
   * non-savings income is in it; null where savings interest or dividends are
   * too, as the rate then depends on how the income is split.
   */
  taper: { from: number; to: number; effective: number | null } | null;
  /** Ticks under the bar: £0, the allowance, the higher rate threshold, the taper limit, the additional rate threshold. */
  thresholds: number[];
  /** How the property income was taxed (FAT-79), if there was any taxable property income. */
  property: PropertyTaxResult | null;
  /** Whether property income had rates of its own this year (from 2027/28), not the main rates. */
  propertyRates: boolean;
  /** How the savings interest was taxed (FAT-72), if there was any taxable interest. */
  savings: SavingsTaxResult | null;
  /** How the dividends were taxed (FAT-76), if there were any. */
  dividends: DividendTaxResult | null;
  /** What makes up the tax-free zone. */
  taxFreeParts: { label: string; amount: number }[];
  /** Where the extended bands (FAT-84) fall along the bar. */
  extensions: BandExtensionZone[];
  /** Adjusted net income, where the bands were extended: taxable income less gross relief at source contributions and Gift Aid (ITA 2007 s58). */
  adjustedNetIncome: { at: number; reliefAtSource: number; giftAid: number } | null;
  /** Rates for the tooltips of the relief zones. */
  rates: { basic: number; higher: number; additional: number };
  /**
   * Where the bar ends: the end of the last thing drawn. Every bar is drawn
   * the same length, from £0 to here. Gross income for now; Phase 3f's relief
   * zones extend the bands beyond it, and this must take them in.
   */
  end: number;
}

/** The engine's notes for rent that isn't taxed. */
const PROPERTY_RELIEF_NOTES = ['Rent-a-room relief', 'Property allowance', 'Rental losses brought forward'];

const BAND_NAMES = { basic: 'Basic rate', higher: 'Higher rate', additional: 'Additional rate' } as const;
const PROPERTY_BAND_NAMES = { basic: 'Property basic rate', higher: 'Property higher rate', additional: 'Property additional rate' } as const;
const SAVINGS_BAND_NAMES = { basic: 'Savings basic rate', higher: 'Savings higher rate', additional: 'Savings additional rate' } as const;
const DIVIDEND_PARTS = { basic: 'ordinary', higher: 'upper', additional: 'additional' } as const;
const DIVIDEND_BAND_NAMES = { basic: 'Dividend ordinary rate', higher: 'Dividend upper rate', additional: 'Dividend additional rate' } as const;

/**
 * One person's income laid along a bar, from the engine's figures:
 * non-savings income through the allowance and bands, then property income
 * (any allowance set against it, then the property rates: the main rates
 * before 2027/28), then taxable savings
 * interest (any allowance left, the starting rate for savings, the personal
 * savings allowance, then the savings rates), then dividends (any allowance
 * set against them, the dividend allowance, then the dividend rates), then
 * tax-free income (including any trading allowance and cash ISA interest).
 * Each part of the personal allowance sits at the start of the income it's set
 * against (ITA 2007 s25 can put some against savings or dividends).
 */
export function taxBandPicture(year: ProjectionYear, rows: IncomeSourceRow[], personId: string): TaxBandPicture | null {
  const p = year.people.find((x) => x.personId === personId);
  const d = p?.taxDetail;
  if (!p || !d || p.grossIncome <= 0) return null;
  const it = d.incomeTax;
  const s = d.incomeTaxSettings;
  const st = d.savingsTax ?? null;
  const dt = d.dividendTax ?? null;
  const pt = d.propertyTax ?? null;
  const ps = d.propertyTaxSettings;
  const propertyRates = Boolean(pt && ps && (ps.basicRate !== s.basicRate || ps.higherRate !== s.higherRate || ps.additionalRate !== s.additionalRate));
  const nonSavingsTo = it.personalAllowanceUsed + it.taxableIncome;
  const propertyTo = nonSavingsTo + (pt?.propertyIncome ?? 0);
  const savingsTo = propertyTo + (st?.savingsIncome ?? 0);
  const taxedTo = savingsTo + (dt?.dividendIncome ?? 0);
  const mine = rows.filter((r) => r.personId === personId);
  const allowance = year.lines.find((l) => l.personId === personId && l.label === 'Trading allowance')?.amount ?? 0;

  const zones: BandZone[] = [];
  if (it.personalAllowanceUsed > 0) zones.push({ kind: 'nil', from: 0, to: it.personalAllowanceUsed, rate: 0, name: 'Nil rate' });
  let at = it.personalAllowanceUsed;
  for (const b of it.bands) {
    if (b.amount <= 0) continue;
    zones.push({ kind: b.band, from: at, to: at + b.amount, rate: b.rate, name: BAND_NAMES[b.band] });
    at += b.amount;
  }
  const add = (kind: ZoneKind, part: PropertyPart | SavingsPart | DividendPart, amount: number, rate: number, name: string) => {
    if (amount <= 0) return;
    zones.push({ kind, part, from: at, to: at + amount, rate, name });
    at += amount;
  };
  if (pt) {
    at = nonSavingsTo;
    add('propertyNil', 'allowance', pt.personalAllowanceUsed, 0, 'Personal allowance');
    for (const b of pt.bands) add('property', b.band, b.amount, b.rate, PROPERTY_BAND_NAMES[b.band]);
  }
  if (st) {
    at = propertyTo;
    add('savingsNil', 'allowance', st.personalAllowanceUsed, 0, 'Personal allowance');
    add(st.startingRate.rate === 0 ? 'savingsNil' : 'savings', 'starting', st.startingRate.amount, st.startingRate.rate, 'Starting rate for savings');
    add('savingsNil', 'psa', st.personalSavingsAllowance.amount, 0, 'Personal savings allowance');
    for (const b of st.bands) add('savings', b.band, b.amount, b.rate, SAVINGS_BAND_NAMES[b.band]);
  }
  if (dt) {
    at = savingsTo;
    add('dividendsNil', 'allowance', dt.personalAllowanceUsed, 0, 'Personal allowance');
    add('dividendsNil', 'dividendAllowance', dt.dividendAllowance.amount, 0, 'Dividend allowance');
    for (const b of dt.bands) add('dividends', DIVIDEND_PARTS[b.band], b.amount, b.rate, DIVIDEND_BAND_NAMES[b.band]);
  }
  // net pay contributions: part of pay, taken off before income tax (FAT-82); then tax-free income; then pay given up by
  // salary sacrifice, which isn't income at all, past the total (FAT-84)
  const netPay = d.relief?.netPay?.amount ?? 0;
  if (netPay > 0) zones.push({ kind: 'netPay', from: taxedTo, to: taxedTo + netPay, rate: null, name: 'Net pay pension contribution' });
  if (p.grossIncome - taxedTo - netPay > 0.005) zones.push({ kind: 'taxFree', from: taxedTo + netPay, to: p.grossIncome, rate: null, name: 'Tax-free' });
  const sacrificed = d.relief?.salarySacrifice?.amount ?? 0;
  if (sacrificed > 0) zones.push({ kind: 'salarySacrifice', from: p.grossIncome, to: p.grossIncome + sacrificed, rate: null, name: 'Salary sacrifice' });

  // the taper works on adjusted net income, which counts savings interest and dividends: where the bar lies along it
  const limit = s.personalAllowanceIncomeLimit;
  const taperEnd = limit + 2 * s.personalAllowance;
  const taperTo = Math.min(taxedTo, taperEnd);
  const taper = it.adjustedNetIncome > limit && taxedTo > limit
    ? { from: limit, to: taperTo, effective: taperTo <= nonSavingsTo || (taperTo <= propertyTo && !propertyRates) ? s.higherRate * 1.5 : null }
    : null;

  // where taxable income reaches a band edge, along the bar: the allowance can be in more than one place (s25)
  const taxable: [number, number][] = [ // [bar position where a taxed stretch starts, its length]
    [it.personalAllowanceUsed, it.taxableIncome],
    ...(pt ? [[nonSavingsTo + pt.personalAllowanceUsed, pt.taxableProperty] as [number, number]] : []),
    ...(st ? [[nonSavingsTo + st.personalAllowanceUsed, st.taxableSavings] as [number, number]] : []),
    ...(dt ? [[savingsTo + dt.personalAllowanceUsed, dt.taxableDividends] as [number, number]] : []),
  ];
  const barAt = (t: number) => {
    let before = 0;
    for (const [from, length] of taxable) {
      if (before + length > t) return from + (t - before);
      before += length;
    }
    return Infinity;
  };
  const allowanceAt = taxedTo > it.personalAllowance ? barAt(0) : it.personalAllowance;
  const thresholds = [0, allowanceAt, ...[barAt(s.basicRateLimit), taper ? limit : NaN, barAt(Math.max(s.basicRateLimit, s.additionalRateThreshold))].filter((v) => v < taxedTo)]
    .filter((v, i, all) => Number.isFinite(v) && all.indexOf(v) === i)
    .sort((a, b) => a - b);

  const taxFreeParts = [
    ...mine.filter((r) => r.treatment.tone === 'free').map((r) => ({
      label: r.incomeType === 'db_tax_free_cash' || r.incomeType === 'dc_tax_free_cash' ? `Tax-free cash, ${r.description}`
        : r.incomeType === 'cash_isa_interest' ? `Cash ISA interest, ${r.description}`
          : r.incomeType === 'premium_bonds_prizes' ? `Premium Bonds prizes, ${r.description}`
          : r.description !== '—' ? r.description : r.category,
      amount: r.amount,
    })),
    ...(allowance > 0 ? [{ label: 'Trading allowance', amount: allowance }] : []),
    // rent that isn't taxed: the property allowance, rent-a-room relief and losses brought forward (FAT-78, FAT-79)
    ...year.lines
      .filter((l) => l.personId === personId && l.category === 'note' && l.amount > 0 && PROPERTY_RELIEF_NOTES.includes(l.label))
      .map((l) => ({ label: l.label, amount: l.amount })),
  ];
  // the extended part of each band edge, relief at source first, then Gift Aid, where income reaches it
  const ext = d.bandExtension;
  const extensions: BandExtensionZone[] = [];
  if (ext) {
    const edges: ['basic' | 'higher', number][] = [['basic', s.basicRateLimit], ['higher', Math.max(s.basicRateLimit, s.additionalRateThreshold)]];
    for (const [edge, limit] of edges) {
      const usual = limit - ext.total;
      const parts: [BandExtensionZone['kind'], number, number][] = [['reliefAtSource', usual, usual + ext.reliefAtSource], ['giftAid', usual + ext.reliefAtSource, limit]];
      for (const [kind, a, b] of parts) {
        const from = barAt(a);
        if (b - a <= 0 || !Number.isFinite(from) || from >= taxedTo) continue;
        extensions.push({ kind, edge, from, to: Math.min(taxedTo, Number.isFinite(barAt(b)) ? barAt(b) : taxedTo) });
      }
    }
  }
  const adjustedNetIncome = ext ? { at: it.adjustedNetIncome, reliefAtSource: ext.reliefAtSource, giftAid: ext.giftAid } : null;
  const end = Math.max(p.grossIncome, ...zones.map((z) => z.to), taper?.to ?? 0);
  return {
    gross: p.grossIncome, nonSavingsTo, propertyTo, savingsTo, taxedTo, zones, taper, thresholds, property: pt, propertyRates, savings: st, dividends: dt, taxFreeParts,
    extensions, adjustedNetIncome, rates: { basic: s.basicRate, higher: s.higherRate, additional: s.additionalRate }, end,
  };
}

/**
 * Whether an asset is worth a card in a year's Assets & liabilities tab: it had a value at some point in the year or
 * something moved through it. One that reached nil in an earlier year (sold, drawn down) isn't.
 */
export function assetActiveInYear(a: Pick<AssetYear, 'opening' | 'closing' | 'growth' | 'charges' | 'contributions' | 'withdrawals' | 'transfersIn' | 'transfersOut'>): boolean {
  const PENNY = 0.005; // not-config: display rounding, not a figure
  return [a.opening, a.closing, a.growth, a.charges, a.contributions, a.withdrawals, a.transfersIn, a.transfersOut].some((v) => Math.abs(v) >= PENNY);
}
