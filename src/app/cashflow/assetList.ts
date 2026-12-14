// The Assets page's rows (FAT-188, boards FactAssets and Assets): cash accounts, investments, bonds, property and other
// assets (FAT-107), with the
// short description, owner, value and what happens to each in the open scenario. No components here, so Vite can hot-reload.

import { OTHER_ASSET_KIND_LABELS } from '@calc/core/cashflow';
import type {
  Bond, CashAccount, CashAccountType, Contribution, IncomeTreatment, DcPension, IncomeWithDetails, Investment, InvestmentWrapper, OtherAsset, Person, Property, PropertyUse, Scenario, ScenarioEvent,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { withdrawalSummary, withdrawalsFor } from './bonds';
import { contributionYearly } from './contributions';
import { saleSummary, salesFor } from './investments';
import { assetSaleFor, assetSaleSummary, otherAssetSub } from './otherAssets';
import { propertySaleFor, propertySaleSummary } from './properties';
import { newInText } from './scenarios';
import { transferSummary, transfersFor, type SummaryPlan } from './transfers';
import { planWrapper } from './transfers';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export type AssetKind = 'cash' | 'inv' | 'bond' | 'prop' | 'other';
export type AssetRec =
  | { kind: 'cash'; record: CashAccount } | { kind: 'inv'; record: Investment } | { kind: 'bond'; record: Bond } | { kind: 'prop'; record: Property }
  | { kind: 'other'; record: OtherAsset };
export type AssetGroup = 'Property' | 'Investments and bonds' | 'Cash' | 'Other';

export interface AssetRow {
  id: string;
  kind: AssetKind;
  group: AssetGroup;
  title: string;
  sub: string;
  /** Today's value; a plan new in a scenario is nil. */
  value: number;
  /** A first name, or "Joint". */
  owner: string;
  /** The specific type, for the Table: "Stocks and shares ISA", "Onshore bond", "Main home". */
  typeLabel: string;
  tags: string[];
  /** The Table's "Money in or out". */
  flow: string;
  /** Each owner's share, for "Who owns what". */
  owners: { personId: string; share: number }[];
}

/** The record panel's type names, as the FactAssets board's tiles. */
export const ASSET_TYPE_LABELS: Record<AssetKind, string> = { cash: 'Cash account', inv: 'Investment account', bond: 'Investment bond', prop: 'Property', other: 'Other asset' };

/** The pills' words, as the boards. */
export const CASH_TYPE_PILLS: Record<CashAccountType, string> = { current: 'Current', easy_access: 'Easy access', notice: 'Notice', fixed_term: 'Fixed term' };
export const WRAPPER_PILLS: Record<InvestmentWrapper, string> = { gia: 'General account', isa: 'Stocks and shares ISA', lisa: 'Lifetime ISA', vct: 'VCT', eis: 'EIS', seis: 'SEIS' };
export const USE_PILLS: Record<PropertyUse, string> = {
  main_residence: 'Main home', second_home: 'Second home', buy_to_let: 'Buy-to-let', holiday_let: 'Holiday let', commercial: 'Commercial', land: 'Land', overseas: 'Overseas',
};
export const INCOME_PILLS: Record<IncomeTreatment, string> = { reinvest: 'Reinvested', distribute: 'Paid out to cash' };
export const BOND_PILLS: Record<Bond['wrapper'], string> = { onshore_bond: 'Onshore', offshore_bond: 'Offshore' };

const GROUP_OF: Record<AssetKind, AssetGroup> = { prop: 'Property', inv: 'Investments and bonds', bond: 'Investments and bonds', cash: 'Cash', other: 'Other' };
const GROUP_ORDER: AssetGroup[] = ['Property', 'Investments and bonds', 'Cash', 'Other'];

const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export interface AssetContext {
  people: Person[];
  /** The open scenario: what happens to each asset in it. */
  scenario: Scenario | null;
  events: readonly ScenarioEvent[];
  contributions: readonly Contribution[];
  incomes: readonly IncomeWithDetails[];
  /** Pensions a transfer can go to, to name them. */
  dcPensions?: readonly DcPension[];
}

function ownerName(owners: { personId: string }[], people: Person[]): string {
  if (owners.length > 1) return 'Joint';
  return people.find((p) => p.id === owners[0]?.personId)?.firstName ?? 'Someone no longer in the household';
}

function describe(r: AssetRec): { sub: string; typeLabel: string; value: number } {
  if (r.kind === 'cash') {
    const a = r.record;
    const type = CASH_TYPE_PILLS[a.accountType];
    if (a.isPremiumBonds) {
      return { sub: ['Premium Bonds', a.interestRate == null ? 'cash setting' : `${pct(a.interestRate)} prize rate`].join(' · '), typeLabel: 'Premium Bonds', value: a.balance };
    }
    return {
      sub: [a.isCashIsa ? 'Cash ISA' : '', type, a.interestRate == null ? 'cash setting' : pct(a.interestRate)].filter(Boolean).join(' · '),
      typeLabel: a.isCashIsa ? 'Cash ISA' : type,
      value: a.balance,
    };
  }
  if (r.kind === 'inv') {
    const i = r.record;
    const income = i.incomeTreatment === 'distribute' ? 'income paid out' : 'income reinvested';
    return {
      sub: [WRAPPER_PILLS[i.wrapper], income, i.wrapper === 'gia' && i.baseCost != null ? `base cost ${formatMoney(i.baseCost)}` : ''].filter(Boolean).join(' · '),
      typeLabel: WRAPPER_PILLS[i.wrapper],
      value: i.value,
    };
  }
  if (r.kind === 'bond') {
    const b = r.record;
    const segments = b.premiums.reduce((t, p) => t + p.segments, 0);
    return {
      sub: [BOND_PILLS[b.wrapper], `${segments} segment${segments === 1 ? '' : 's'}`, b.premiums[0] ? monthYear(b.premiums[0].date) : ''].filter(Boolean).join(' · '),
      typeLabel: `${BOND_PILLS[b.wrapper]} bond`,
      value: b.value,
    };
  }
  if (r.kind === 'other') {
    const o = r.record;
    return { sub: otherAssetSub(o), typeLabel: OTHER_ASSET_KIND_LABELS[o.kind], value: o.value };
  }
  const p = r.record;
  const held = p.owners.length > 1 ? (p.jointTenancy ? 'joint tenants' : 'tenants in common') : '';
  return {
    sub: [USE_PILLS[p.propertyUse], held, p.growthRate == null ? 'property growth' : `${pct(p.growthRate)} a year`].filter(Boolean).join(' · '),
    typeLabel: USE_PILLS[p.propertyUse],
    value: p.value,
  };
}

/** The Assets page's rows, in the order given. */
export function assetRows(recs: readonly AssetRec[], ctx: AssetContext): AssetRow[] {
  const { scenario, events } = ctx;
  const plans: SummaryPlan[] = [
    ...recs.flatMap((r): SummaryPlan[] => (r.kind === 'cash' || r.kind === 'inv' ? [{ id: r.record.id, name: r.record.name, wrapper: planWrapper(r.record) }]
      : r.kind === 'bond' ? [{ id: r.record.id, name: r.record.name }] : [])),
    ...(ctx.dcPensions ?? []).map((d) => ({ id: d.id, provider: d.provider, wrapper: 'pension' as const })),
  ];
  return recs.map((r) => {
    const { sub, typeLabel, value } = describe(r);
    const id = r.record.id;
    const s = scenario;
    const newIn = s && 'scenarioId' in r.record && r.record.scenarioId === s.id ? [newInText(s.name)] : [];
    const happens = !s ? [] : [
      ...(r.kind === 'inv' ? salesFor(events, s.id, id).map(saleSummary) : []),
      ...(r.kind === 'bond' ? withdrawalsFor(events, s.id, id).map(withdrawalSummary) : []),
      ...(r.kind === 'prop' ? [propertySaleFor(events, s.id, id)].filter((e) => e != null).map(propertySaleSummary) : []),
      ...(r.kind === 'other' ? [assetSaleFor(events, s.id, id)].filter((e) => e != null).map(assetSaleSummary) : []),
      ...(r.kind !== 'prop' && r.kind !== 'other' ? transfersFor(events, s.id, id).map((e) => transferSummary(e, plans)) : []),
    ].map((t) => `${s.name}: ${t}`);
    const payments = r.kind === 'inv'
      ? ctx.contributions.filter((c) => c.assetId === id).map((c) => contributionYearly(c, ctx.incomes)).filter((v) => v != null)
        .map((v) => `${formatMoney(v)} a year in (Contributions)`)
      : [];
    return {
      id, kind: r.kind, group: GROUP_OF[r.kind], title: r.record.name, sub, typeLabel,
      value: newIn.length ? 0 : value,
      owner: ownerName(r.record.owners, ctx.people),
      tags: [...newIn, ...happens],
      flow: [...payments, ...happens].join('; ') || '—',
      owners: r.record.owners,
    };
  });
}

/** The rows grouped as the FactAssets board (Property, Investments and bonds, Cash, Other), with each group's total; empty groups dropped. */
export function assetGroups(rows: readonly AssetRow[]): { name: AssetGroup; total: number; rows: AssetRow[] }[] {
  return GROUP_ORDER
    .map((name) => {
      const mine = rows.filter((r) => r.group === name);
      return { name, total: mine.reduce((t, r) => t + r.value, 0), rows: mine };
    })
    .filter((g) => g.rows.length > 0);
}

/** "Who owns what": each client's own plans plus their share of joint ones, then the joint plans' total. */
export function ownerTotals(rows: readonly AssetRow[], people: Person[]): { name: string; value: number }[] {
  const clients = people.filter((p) => p.isClient);
  const each = clients.map((p) => ({
    name: p.firstName,
    value: rows.reduce((t, r) => t + r.value * (r.owners.find((o) => o.personId === p.id)?.share ?? 0), 0),
  }));
  const joint = rows.filter((r) => r.owners.length > 1).reduce((t, r) => t + r.value, 0);
  return joint > 0 ? [...each, { name: 'Joint', value: joint }] : each;
}
