// The Add asset page's products, its check step and its live preview (FAT-188, board AddAsset). No components here,
// so Vite can hot-reload.

import {
  canBeWasting, DEFAULT_RISK_LEVEL, hasNoBaseCost, isRiskLevel, OTHER_ASSET_KIND_LABELS, resolveYearConfig, RISK_LEVELS, riskReturnKey, taxYearLabel,
  type RiskLevel,
  type AssumptionOverride, type BondSave, type CashAccountSave, type InvestmentSave, type InvestmentWrapper, type OtherAssetSave, type Person, type PropertySave,
} from '@calc/core/cashflow';
import { formatDate, formatMoney, formatPounds } from '../format';
import { BOND_PILLS, CASH_TYPE_PILLS, INCOME_PILLS, USE_PILLS, WRAPPER_PILLS, type AssetKind } from './assetList';
import type { BondPreset } from './components/BondForm';
import type { CashAccountPreset } from './components/CashAccountForm';
import type { InvestmentPreset } from './components/InvestmentForm';
import type { OtherAssetPreset } from './components/OtherAssetForm';
import type { PropertyPreset } from './components/PropertyForm';
import { newInText } from './scenarios';

export type ProductGroup = 'Investments' | 'Cash and savings' | 'Investment bonds' | 'Property' | 'Other assets';

export interface Product {
  id: string;
  label: string;
  desc: string;
  group: ProductGroup;
  /** The form it opens; null for a type a later ticket builds. */
  kind: AssetKind | null;
  preset: CashAccountPreset | InvestmentPreset | BondPreset | PropertyPreset | OtherAssetPreset;
  badge?: 'New';
  /** Why it can't be picked yet: the tile's title. */
  later?: string;
}

/** The product tiles, word for word from the AddAsset board. The presets carry only the type and a name (and a business is projected, as the board's). */
export const PRODUCTS: Product[] = [
  { id: 'ssisa', label: 'Stocks and shares ISA', desc: 'Tax-free; £20,000 a year allowance', group: 'Investments', kind: 'inv', preset: { wrapper: 'isa', name: 'Stocks and shares ISA', riskLevel: '5' } },
  { id: 'lisa', label: 'Lifetime ISA', desc: '25% bonus; 18 to 50; charge before 60', group: 'Investments', kind: 'inv', preset: { wrapper: 'lisa', name: 'Lifetime ISA' } },
  { id: 'gia', label: 'General account', desc: 'Dividends and capital gains taxed', group: 'Investments', kind: 'inv', preset: { wrapper: 'gia', name: 'General account' } },
  { id: 'vct', label: 'VCT', desc: '30% relief, 5-year hold, tax-free dividends', group: 'Investments', kind: 'inv', preset: { wrapper: 'vct', name: 'VCT holding', riskLevel: '7' } },
  { id: 'eis', label: 'EIS', desc: 'Relief, CGT deferral, business relief', group: 'Investments', kind: 'inv', preset: { wrapper: 'eis', name: 'EIS portfolio', riskLevel: '7' } },
  { id: 'seis', label: 'SEIS', desc: '50% relief, 3-year hold', group: 'Investments', kind: 'inv', preset: { wrapper: 'seis', name: 'SEIS holding', riskLevel: '7' } },
  { id: 'cur', label: 'Current account', desc: 'Day-to-day money', group: 'Cash and savings', kind: 'cash', preset: { accountType: 'current', name: 'Current account' } },
  { id: 'sav', label: 'Savings account', desc: 'Easy access or notice', group: 'Cash and savings', kind: 'cash', preset: { accountType: 'easy_access', name: 'Savings account' } },
  { id: 'fix', label: 'Fixed-term deposit', desc: 'Locked until a date', group: 'Cash and savings', kind: 'cash', preset: { accountType: 'fixed_term', name: 'Fixed-term deposit' } },
  { id: 'cisa', label: 'Cash ISA', desc: 'Tax-free interest', group: 'Cash and savings', kind: 'cash', preset: { tax: 'isa', name: 'Cash ISA' } },
  { id: 'pb', label: 'Premium Bonds', desc: 'Tax-free prizes; prize rate as interest', group: 'Cash and savings', kind: 'cash', preset: { tax: 'pb', name: 'Premium Bonds' } },
  { id: 'onb', label: 'Onshore bond', desc: 'Basic-rate tax credit; 5% withdrawals', group: 'Investment bonds', kind: 'bond', preset: { wrapper: 'onshore_bond', name: 'Onshore bond' } },
  { id: 'offb', label: 'Offshore bond', desc: 'Gross roll-up; time apportionment', group: 'Investment bonds', kind: 'bond', preset: { wrapper: 'offshore_bond', name: 'Offshore bond' } },
  { id: 'home', label: 'Main home', desc: 'Private residence relief', group: 'Property', kind: 'prop', preset: { propertyUse: 'main_residence', name: 'Family home' } },
  { id: 'second', label: 'Second home', desc: 'CGT on sale', group: 'Property', kind: 'prop', preset: { propertyUse: 'second_home', name: 'Second home' } },
  { id: 'btl', label: 'Buy-to-let', desc: 'Rent on Income; mortgage on Liabilities', group: 'Property', kind: 'prop', preset: { propertyUse: 'buy_to_let', name: 'Buy-to-let' } },
  { id: 'hol', label: 'Holiday let', desc: 'Taxed as a rental from April 2025', group: 'Property', kind: 'prop', preset: { propertyUse: 'holiday_let', name: 'Holiday let' } },
  { id: 'comm', label: 'Commercial or land', desc: 'Including farmland', group: 'Property', kind: 'prop', preset: { propertyUse: 'commercial', name: 'Commercial property' } },
  { id: 'over', label: 'Overseas property', desc: 'Same treatment, in pounds', group: 'Property', kind: 'prop', preset: { propertyUse: 'overseas', name: 'Overseas property' } },
  { id: 'bus', label: 'Business', desc: 'Shares in a company; business relief', group: 'Other assets', kind: 'other', preset: { kind: 'business', name: 'Business shares', projectValue: true }, badge: 'New' },
  { id: 'car', label: 'Car', desc: 'Usually held at value or falls', group: 'Other assets', kind: 'other', preset: { kind: 'car', name: 'Car' }, badge: 'New' },
  { id: 'art', label: 'Art and collectables', desc: 'Chattels rules for CGT', group: 'Other assets', kind: 'other', preset: { kind: 'art', name: 'Art and collectables' }, badge: 'New' },
  { id: 'oth', label: 'Something else', desc: 'Held at value unless projected', group: 'Other assets', kind: 'other', preset: { kind: 'other_asset', name: 'Other asset' }, badge: 'New' },
];
export const PRODUCT_GROUPS: ProductGroup[] = ['Investments', 'Cash and savings', 'Investment bonds', 'Property', 'Other assets'];

/** The "Elsewhere" links under the tiles, as the board. */
export const ELSEWHERE = [
  { label: 'A pension', desc: 'Workplace, SIPP, defined benefit and the State Pension are on Pensions', section: 'pensions' as const },
  { label: 'A mortgage, loan or card', desc: 'Debts are on Liabilities', section: 'liabilities' as const },
];

/** Step 3's line per type, from the board, without what isn't built yet (top-ups and saving: FAT-103; downsizing: FAT-119). */
export const STEP3_INTRO: Record<AssetKind, string> = {
  inv: 'What happens to it in each scenario. You can skip this and add plans later from the record.',
  cash: 'Moves to other accounts, in each scenario. You can skip this and add plans later from the record.',
  bond: 'Withdrawals and moves, in each scenario. You can skip this and add plans later from the record.',
  prop: 'Sales in each scenario, and the records that link to it. You can skip this and add plans later from the record.',
  other: 'An optional sale in a scenario. Otherwise it is held at its value. You can skip this and add plans later from the record.',
};

export type AssetValues = CashAccountSave | InvestmentSave | BondSave | PropertySave | OtherAssetSave;

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const blank = (v: unknown) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));
const money = (v: number | null | undefined) => (blank(v) ? '—' : formatMoney(v as number));
const rate = (v: number | null | undefined) => (blank(v) ? '—' : pct(v as number));
const date = (v: string | null | undefined) => (blank(v) ? '—' : formatDate(v));
const text = (v: string | null | undefined) => (blank(v) || !String(v).trim() ? '—' : String(v));

/** "Ann", or "Joint, Ann 50%"; "—" before an owner is chosen. */
export function ownerText(owners: { personId: string; share: number }[] | undefined, people: Person[]): string {
  const name = (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Someone';
  if (!owners || owners.length === 0) return '—';
  if (owners.length === 1) return name(owners[0].personId);
  return `Joint, ${name(owners[0].personId)} ${pct(owners[0].share)}`;
}

type Row = { l: string; v: string };
export interface CheckGroup { title: string; rows: Row[] }

/**
 * Step 4: one group per section of the form, every field's value ("—" when blank, Yes or No for a switch).
 * `scenarioName` is the open scenario, for the "new plan" switch; `allowanceRate` names the bond's allowance.
 */
export function checkRows(kind: AssetKind, values: AssetValues, people: Person[], opts: { scenarioName?: string | null; allowanceRateText?: string } = {}): CheckGroup[] {
  const owner = { l: 'Owner', v: ownerText(values.owners as { personId: string; share: number }[], people) };
  const scenarioPlan = 'scenarioId' in values && values.scenarioId != null;
  const scenario: CheckGroup[] = opts.scenarioName && kind !== 'prop' && kind !== 'other'
    ? [{ title: 'Scenario', rows: [{ l: `A new plan in the open scenario (${opts.scenarioName})`, v: scenarioPlan ? 'Yes' : 'No' }] }]
    : [];
  if (kind === 'cash') {
    const v = values as CashAccountSave;
    return [
      {
        title: 'The account',
        rows: [
          { l: 'Name', v: text(v.name) },
          { l: 'Account type', v: CASH_TYPE_PILLS[v.accountType ?? 'easy_access'] },
          { l: 'Tax', v: v.isPremiumBonds ? 'Tax-free (Premium Bonds)' : v.isCashIsa ? 'Cash ISA' : 'Taxable' },
          ...(scenarioPlan ? [] : [{ l: 'Balance', v: money(v.balance) }, { l: 'As at', v: date(v.valueAsAt) }]),
          { l: 'Interest a year', v: rate(v.interestRate) },
        ],
      },
      { title: 'Ownership', rows: [owner] },
      ...scenario,
    ];
  }
  if (kind === 'inv') {
    const v = values as InvestmentSave;
    const wrapper: InvestmentWrapper = v.wrapper ?? 'gia';
    return [
      {
        title: 'The account',
        rows: [
          { l: 'Account type', v: WRAPPER_PILLS[wrapper] },
          { l: 'Name', v: text(v.name) },
          ...(scenarioPlan ? [] : [
            { l: 'Value', v: money(v.value) },
            { l: 'Valued at', v: date(v.valueAsAt) },
            ...(hasNoBaseCost(wrapper) ? [] : [{ l: 'Base cost', v: money(v.baseCost) }]),
          ]),
        ],
      },
      {
        title: 'Growth, charges and income',
        rows: [
          { l: 'Risk level', v: v.riskLevel == null ? '—' : String(v.riskLevel) },
          { l: 'Growth a year', v: rate(v.growthRate) },
          { l: 'Annual charge', v: rate(v.annualCharge) },
          { l: 'Income yield', v: rate(v.yieldRate) },
          { l: 'Income', v: INCOME_PILLS[v.incomeTreatment ?? 'reinvest'] },
        ],
      },
      { title: 'Ownership', rows: [owner] },
      ...scenario,
    ];
  }
  if (kind === 'bond') {
    const v = values as BondSave;
    const premiums = v.premiums ?? [];
    return [
      {
        title: 'The bond',
        rows: [
          { l: 'Type', v: v.wrapper ? BOND_PILLS[v.wrapper] : '—' },
          { l: 'Name', v: text(v.name) },
          ...(scenarioPlan ? [] : [{ l: 'Value', v: money(v.value) }, { l: 'Valued at', v: date(v.valueAsAt) }]),
          { l: 'Growth a year', v: rate(v.growthRate) },
          { l: 'Annual charge', v: rate(v.annualCharge) },
        ],
      },
      ...(scenarioPlan ? [] : [
        {
          title: 'Premiums',
          rows: premiums.length
            ? premiums.map((p, i) => ({ l: `Premium ${i + 1}`, v: `${money(p.amount)} on ${date(p.date)}, ${p.segments ?? '—'} segments` }))
            : [{ l: 'Premiums', v: 'None' }],
        },
        {
          title: 'History before the valuation date',
          rows: [
            { l: 'Withdrawals to date', v: money(v.withdrawalsToDate) },
            { l: 'Gains already taxed', v: money(v.gainsTaxed) },
            { l: `${opts.allowanceRateText ?? 'Withdrawal'} allowance available`, v: money(v.allowanceAvailable) },
          ],
        },
      ]),
      { title: 'Ownership', rows: [owner] },
      ...scenario,
    ];
  }
  if (kind === 'other') {
    const v = values as OtherAssetSave;
    const k = v.kind ?? 'other_asset';
    return [
      {
        title: 'The asset',
        rows: [
          { l: 'Name', v: text(v.name) },
          { l: 'Category', v: OTHER_ASSET_KIND_LABELS[k] },
          { l: 'Value', v: money(v.value) },
          { l: 'Valued at', v: date(v.valueAsAt) },
          { l: 'Growth a year', v: rate(v.growthRate) },
          { l: 'Project its value', v: v.projectValue ? 'Yes' : 'No' },
          { l: 'Base cost', v: money(v.baseCost) },
          ...(canBeWasting(k) ? [{ l: 'A wasting asset', v: v.isWasting ? 'Yes' : 'No' }] : []),
        ],
      },
      { title: 'Ownership and inheritance tax', rows: [owner, ...(k === 'business' ? [{ l: 'Business relief applies', v: v.businessRelief ? 'Yes' : 'No' }] : [])] },
    ];
  }
  const v = values as PropertySave;
  const joint = (v.owners?.length ?? 0) > 1;
  const periods = v.residencePeriods ?? [];
  return [
    {
      title: 'The property',
      rows: [
        { l: 'Name', v: text(v.name) },
        { l: 'Use', v: USE_PILLS[v.propertyUse ?? 'buy_to_let'] },
        { l: 'Value', v: money(v.value) },
        { l: 'Valued at', v: date(v.valueAsAt) },
        { l: 'Growth a year', v: rate(v.growthRate) },
      ],
    },
    { title: 'Ownership', rows: [owner, ...(joint ? [{ l: 'Held as', v: v.jointTenancy ? 'Joint tenants' : 'Tenants in common' }] : [])] },
    {
      title: 'Purchase, for capital gains tax',
      rows: [
        { l: 'Purchase price', v: money(v.purchasePrice) },
        { l: 'Purchase date', v: date(v.purchaseDate) },
        { l: 'Purchase costs', v: money(v.purchaseCosts) },
        { l: 'Capital improvements', v: money(v.capitalImprovements) },
        { l: 'Lived in as the main home', v: periods.length ? periods.map((p) => `${date(p.fromDate)} to ${p.toDate ? date(p.toDate) : 'the sale'}`).join(' · ') : '—' },
      ],
    },
  ];
}

/** The settings the preview grows a blank rate at, in the case's first year (as `bondAllowanceTerms` reads them). */
export interface PreviewTerms {
  /** An investment bond's growth (bonds have no risk level). */
  investmentReturn: number;
  /** Each risk level's growth (FAT-171): an investment with no rate of its own grows at its level's. */
  riskReturns?: Partial<Record<RiskLevel, number>>;
  cashReturn: number;
  propertyGrowth: number;
  /** A business's growth when projected with no rate of its own (FAT-107). */
  businessGrowth: number;
  /** The bond allowance, e.g. "5%". */
  allowanceRateText: string;
  startYear: number;
}

export function previewTerms(year: number, overrides: readonly AssumptionOverride[], caseId: string, scenarioId: string | null, allowanceRateText: string): PreviewTerms {
  const v = resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId: scenarioId ?? undefined }).values;
  return {
    investmentReturn: Number(v['economic.investmentReturn']), cashReturn: Number(v['economic.cashReturn']), propertyGrowth: Number(v['economic.propertyGrowth']),
    businessGrowth: Number(v['economic.businessGrowth']),
    riskReturns: Object.fromEntries(RISK_LEVELS.map((l) => [l, Number(v[riskReturnKey(l)])])),
    allowanceRateText, startYear: year,
  };
}

const BAR_COUNT = 9; // not-config: the board's chart, nine bars
const BAR_STEP = 5; // not-config: the board's chart, five years apart

/** The board's tax tag per account type, without what isn't modelled yet (business relief: Phase 6). */
const TAX_TAG: Record<InvestmentWrapper, string> = {
  isa: 'Tax-free', lisa: 'Tax-free · 25% bonus', gia: 'CGT and dividend tax', vct: 'Income tax relief · tax-free dividends', eis: 'Income tax relief', seis: 'Income tax relief',
};

export interface Preview {
  kind: string;
  name: string;
  value: string;
  tags: string[];
  bars: { year: number; value: number; tip: string }[];
  note: string;
  facts: Row[];
  where: string[];
}

/**
 * The live preview on the right (board AddAsset): the card, "Value if left alone" (nine bars, five years apart, at its
 * own growth less charges, or the setting when blank), the facts and "Where it will show", only what's true today.
 */
export function previewFor(
  product: Pick<Product, 'label'>, kind: AssetKind, values: Partial<AssetValues>, people: Person[], terms: PreviewTerms, current: { count: number; total: number },
  scenarioName?: string | null,
): Preview {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const scenarioPlan = 'scenarioId' in values && values.scenarioId != null;
  const start = scenarioPlan ? 0 : num(kind === 'cash' ? (values as CashAccountSave).balance : (values as InvestmentSave).value);
  const own = (k: 'growthRate' | 'interestRate') => {
    const v = (values as Record<string, unknown>)[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const charge = num((values as InvestmentSave).annualCharge);
  let growth: number;
  let note: string;
  const tags: string[] = [];
  if (kind === 'inv') {
    const g = own('growthRate');
    const lv = (values as InvestmentSave).riskLevel;
    const level: RiskLevel = isRiskLevel(lv) ? lv : DEFAULT_RISK_LEVEL;
    growth = (g ?? terms.riskReturns?.[level] ?? terms.investmentReturn) - charge;
    note = `${pct(growth)} a year after charges${g == null ? ` (risk ${level})` : ''}`;
    tags.push(`Risk ${level}`, TAX_TAG[(values as InvestmentSave).wrapper ?? 'gia']);
  } else if (kind === 'cash') {
    const g = own('interestRate');
    growth = g ?? terms.cashReturn;
    note = `${pct(growth)} interest a year${g == null ? ' (the cash interest setting)' : ''}`;
    const c = values as CashAccountSave;
    tags.push(c.isPremiumBonds ? 'Tax-free (Premium Bonds)' : c.isCashIsa ? 'Cash ISA' : 'Taxable');
  } else if (kind === 'bond') {
    const g = own('growthRate');
    growth = (g ?? terms.investmentReturn) - charge;
    note = `${pct(growth)} a year after charges${g == null ? ' (the investment bond return setting)' : ''}`;
    const w = (values as BondSave).wrapper;
    tags.push(`${w ? BOND_PILLS[w] : 'Onshore'} bond · ${terms.allowanceRateText} a year tax-deferred`);
  } else if (kind === 'other') {
    const o = values as OtherAssetSave;
    const g = own('growthRate');
    const business = o.kind === 'business';
    growth = !o.projectValue ? 0 : g ?? (business ? terms.businessGrowth : 0);
    note = !o.projectValue ? 'held at today’s value' : `${pct(growth)} a year${g == null && business ? ' (the business growth setting)' : ''}`;
    tags.push(OTHER_ASSET_KIND_LABELS[o.kind ?? 'other_asset'], o.projectValue ? 'Projected' : 'Held at value');
  } else {
    const g = own('growthRate');
    growth = g ?? terms.propertyGrowth;
    note = `${pct(growth)} a year${g == null ? ' (property growth)' : ''}`;
    tags.push(USE_PILLS[(values as PropertySave).propertyUse ?? 'buy_to_let']);
  }
  if (scenarioPlan && scenarioName) tags.push(newInText(scenarioName));
  const bars = Array.from({ length: BAR_COUNT }, (_, i) => {
    const year = terms.startYear + i * BAR_STEP;
    const value = start * (1 + growth) ** (year - terms.startYear);
    return { year, value, tip: `${taxYearLabel(year)} · ${formatPounds(value)}` };
  });
  const isHome = (values as PropertySave).propertyUse === 'main_residence';
  const where: Record<AssetKind, string[]> = {
    inv: ['Assets: Cards, Table and Visual', 'Year drill-down › Assets'],
    cash: ['Assets: Cards, Table and Visual', 'Year drill-down › Assets, Income (interest)'],
    bond: ['Assets and the year drill-down', 'Withdrawals in each scenario; chargeable gains with top-slicing'],
    prop: ['Assets: Cards, Table and Visual', 'Rent on Income can link to it', isHome ? 'No capital gains tax on a sale while it’s the main home' : 'Capital gains tax on a sale'],
    // without the board's inheritance tax line, as the other types: inheritance tax arrives in Phase 8
    other: ['Assets: Cards, Table and Visual', 'Not drawn on in a shortfall unless a sale is planned'],
  };
  const name = (values as { name?: string }).name?.trim();
  return {
    kind: `${product.label} · ${ownerText(values.owners as { personId: string; share: number }[] | undefined, people)}`,
    name: name || product.label,
    value: start > 0 ? formatMoney(start) : 'Not yet valued',
    tags,
    bars,
    note: `Illustrative: ${note}, ${kind === 'other' ? 'before any sale' : 'before payments in, sales and transfers'}.`,
    facts: [
      { l: 'Assets today', v: `${formatMoney(current.total)} → ${formatMoney(current.total + start)}` },
      { l: 'Assets', v: `${current.count} → ${current.count + 1}` },
    ],
    where: where[kind],
  };
}

