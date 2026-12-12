// The Transfers page (FAT-189, board Transfers): one scenario's transfers between plans, on the FAT-168 engine
// unchanged. Which moves are allowed comes from the same helpers as each plan's own "Transfers in each scenario" card
// (transferKind and transferOwnersOk underneath), so the page and the cards can't disagree. No components here, so Vite
// can hot-reload.

import {
  eventParams, isTransfer, isVentureWrapper, resolveYearConfig, taxYearLabel,
  type AssumptionOverride, type Bond, type CashAccount, type DcPension, type InvestmentTransferKind, type Investment, type Person,
  type ScenarioEvent, type ScenarioEventSave, type TransferParams, type TransferPlanWrapper,
} from '@calc/core/cashflow';
import { formatMoney, formatPounds } from '../format';
import { bondTransferTargets, investmentTransferTargets, planWrapper, type TransferTarget } from './transfers';

type Owner = { personId: string; share: number };

/** A plan as the Transfers page sees it. */
export type TransferPlan = {
  id: string;
  name: string;
  /** What the plan is: a DC pension, a bond, or an investment's or cash account's wrapper. */
  wrapper: TransferPlanWrapper | 'bond';
  owners: Owner[];
  /** Its value today; a plan new in a scenario starts at nil. */
  value: number;
  /** The scenario it's new in, or null for the case's own plans. */
  scenarioId: string | null;
} & (
  | { kind: 'dc'; record: DcPension }
  | { kind: 'inv'; record: Investment }
  | { kind: 'cash'; record: CashAccount }
  | { kind: 'bond'; record: Bond }
);

/** Every plan in the case, in every scenario. */
export interface CasePlans {
  dcPensions: readonly DcPension[];
  investments: readonly Investment[];
  cashAccounts: readonly CashAccount[];
  bonds: readonly Bond[];
}

const inScenario = <T extends { scenarioId: string | null }>(list: readonly T[], scenarioId: string) =>
  list.filter((x) => x.scenarioId == null || x.scenarioId === scenarioId);

/** The plans a scenario sees, in the board's order (pensions, investments, cash, bonds), the case's own before new ones. */
export function transferPlans(all: CasePlans, scenarioId: string): TransferPlan[] {
  const plans: TransferPlan[] = [
    ...inScenario(all.dcPensions, scenarioId).map((r): TransferPlan => ({
      kind: 'dc', record: r, id: r.id, name: r.provider, wrapper: 'pension', owners: [{ personId: r.personId, share: 1 }], value: r.fundValue, scenarioId: r.scenarioId,
    })),
    ...inScenario(all.investments, scenarioId).map((r): TransferPlan => ({
      kind: 'inv', record: r, id: r.id, name: r.name, wrapper: r.wrapper, owners: r.owners, value: r.value, scenarioId: r.scenarioId,
    })),
    ...inScenario(all.cashAccounts, scenarioId).map((r): TransferPlan => ({
      kind: 'cash', record: r, id: r.id, name: r.name, wrapper: planWrapper(r), owners: r.owners, value: r.balance, scenarioId: r.scenarioId,
    })),
    ...inScenario(all.bonds, scenarioId).map((r): TransferPlan => ({
      kind: 'bond', record: r, id: r.id, name: r.name, wrapper: 'bond', owners: r.owners, value: r.value, scenarioId: r.scenarioId,
    })),
  ];
  const kinds = ['dc', 'inv', 'cash', 'bond'];
  return plans.map((p, n) => ({ p, n })).sort((a, b) => kinds.indexOf(a.p.kind) - kinds.indexOf(b.p.kind)
    || Number(a.p.scenarioId != null) - Number(b.p.scenarioId != null) || a.n - b.n).map((x) => x.p);
}

const WRAPPER_NAME: Record<TransferPlan['wrapper'], string> = {
  pension: 'Pension', isa: 'ISA', lisa: 'Lifetime ISA', gia: 'General account', vct: 'VCT', eis: 'EIS', seis: 'SEIS', cash: 'Cash', cash_isa: 'Cash ISA', bond: 'Bond',
};
const ARTICLE: Record<TransferPlan['wrapper'], string> = {
  pension: 'a pension', isa: 'an ISA', lisa: 'a Lifetime ISA', gia: 'a general account', vct: 'a VCT', eis: 'an EIS', seis: 'an SEIS', cash: 'a cash account', cash_isa: 'a cash ISA', bond: 'a bond',
};

export const isVenturePlan = (p: TransferPlan) => p.kind === 'inv' && isVentureWrapper(p.record.wrapper);

/** "Joint", or the one owner's first name. */
export function ownerText(p: Pick<TransferPlan, 'owners'>, people: readonly Pick<Person, 'id' | 'firstName'>[]): string {
  if (p.owners.length !== 1) return 'Joint';
  return people.find((x) => x.id === p.owners[0].personId)?.firstName ?? 'Someone no longer in the household';
}

/** A plan's line under its name: "Pension · Ann · £150,000"; one new in the scenario has `newText` instead of a value (none if null). */
export function planMeta(p: TransferPlan, people: readonly Pick<Person, 'id' | 'firstName'>[], newText: string | null = 'new'): string {
  return [WRAPPER_NAME[p.wrapper], ownerText(p, people), p.scenarioId ? newText : formatPounds(p.value)].filter(Boolean).join(' · ');
}

/** The board's form for a kind of transfer. */
export type FormKind = 'pension' | 'bedisa' | 'bedsipp' | 'gia' | 'isa' | 'cash' | 'cashisa' | 'bond';

/** A move that can happen: its kind, as the engine and the board name it. */
export interface PairKind {
  form: FormKind;
  /** The engine's kind for an investment or cash move. */
  kind?: InvestmentTransferKind;
  /** A bond's move: decided by the bond it goes to. */
  method?: TransferTarget['method'];
  label: string;
  why: string;
}

const KIND_TEXT: Record<InvestmentTransferKind, { form: FormKind; label: string; why: string }> = {
  isa_to_isa: { form: 'isa', label: 'ISA transfer', why: 'ISA to ISA: keeps the wrapper.' },
  lisa_to_lisa: { form: 'isa', label: 'Lifetime ISA transfer', why: 'Lifetime ISA to Lifetime ISA: keeps the wrapper.' },
  lisa_to_isa: { form: 'isa', label: 'Lifetime ISA to ISA', why: 'Into an ISA: before the charge-free age, the Lifetime ISA withdrawal charge comes off what moves.' },
  gia_in_specie: { form: 'gia', label: 'General account to general account', why: 'General account to general account, in specie or in cash.' },
  gia_cash: { form: 'gia', label: 'General account to general account', why: 'General account to general account, in specie or in cash.' },
  bed_and_isa: { form: 'bedisa', label: 'Bed and ISA', why: 'Sells from the general account (with CGT), then pays into the ISA.' },
  bed_and_sipp: { form: 'bedsipp', label: 'Bed and SIPP', why: 'Sells from the general account (with CGT), then pays into the pension with tax relief.' },
  cash_to_cash: { form: 'cash', label: 'Cash to cash', why: 'Cash to cash.' },
  cash_to_isa: { form: 'cashisa', label: 'Pay into an ISA', why: 'Pays cash into the ISA.' },
};
const PENSION_KIND: PairKind = { form: 'pension', label: 'Pension transfer', why: 'Pension to pension: no tax. Charges, fees and protections below.' };
const BOND_KIND = { form: 'bond' as const, label: 'Bond to bond', why: 'Surrender into another bond, or assign to the other client.' };

export const NOT_FROM_VENTURE = 'Nothing moves out of a VCT, EIS or SEIS';

/** Where a plan can go in a scenario: the same lists as its own transfers card. */
export function allowedTargets(src: TransferPlan, plans: readonly TransferPlan[], people: readonly Pick<Person, 'id' | 'firstName' | 'isClient'>[], scenarioName: string): TransferTarget[] {
  const of = <K extends TransferPlan['kind']>(k: K) => plans.filter((p) => p.kind === k).map((p) => p.record) as Extract<TransferPlan, { kind: K }>['record'][];
  if (src.kind === 'dc') {
    return of('dc').filter((t) => t.id !== src.id && t.personId === src.record.personId).map((t) => ({ id: t.id, label: t.provider, newInScenario: t.scenarioId != null }));
  }
  if (src.kind === 'bond') return bondTransferTargets(src.record, of('bond'), people as Pick<Person, 'id' | 'firstName' | 'isClient'>[], scenarioName);
  return investmentTransferTargets(src.record, of('inv'), of('cash'), scenarioName, of('dc'));
}

const isaLike = (w: TransferPlan['wrapper']) => w === 'isa' || w === 'cash_isa';

/** Why a move can't happen, in the board's words. */
function reasonFor(src: TransferPlan, tgt: TransferPlan, people: readonly Pick<Person, 'id' | 'isClient'>[], scenarioName: string): string {
  const s = src.wrapper, t = tgt.wrapper;
  if (s === 'pension' && t === 'pension') return 'Only into a pension of the same person';
  if (isaLike(s) && isaLike(t)) return 'An ISA moves only to the same person’s ISA';
  if (s === 'lisa' && (t === 'lisa' || isaLike(t))) return 'A Lifetime ISA moves only to the same person’s ISA or Lifetime ISA';
  if ((s === 'gia' && t === 'gia') || (s === 'cash' && t === 'cash')) return 'Needs the same owners and shares';
  if (s === 'gia' && t === 'isa') return 'The ISA must belong to someone who owns the general account';
  if (s === 'gia' && t === 'pension') return 'The pension must belong to someone who owns the general account';
  if (s === 'cash' && isaLike(t)) return 'The ISA must belong to one of the account’s owners';
  if (s === 'bond' && t === 'bond' && tgt.kind === 'bond') {
    const client = (o: Owner[]) => (o.length === 1 && people.some((p) => p.id === o[0].personId && p.isClient) ? o[0].personId : null);
    const from = client(src.owners), to = client(tgt.owners);
    if (from && to && from !== to) {
      if (!tgt.scenarioId) return `To assign it, the other client’s bond must be new in ${scenarioName}`;
      if (tgt.record.premiums.length > 0) return 'To assign it, the other client’s bond can’t have premiums of its own';
    }
    return 'Surrender: same owners. Assign: from one client to the other’s new bond';
  }
  return `Not allowed: ${ARTICLE[s]} to ${ARTICLE[t]}`;
}

/** A move's kind, or why it can't happen. */
export function pairKind(
  src: TransferPlan, tgt: TransferPlan, plans: readonly TransferPlan[], people: readonly Pick<Person, 'id' | 'firstName' | 'isClient'>[], scenarioName: string,
): PairKind | { no: string } {
  if (isVenturePlan(src)) return { no: NOT_FROM_VENTURE };
  const hit = allowedTargets(src, plans, people, scenarioName).find((x) => x.id === tgt.id);
  if (!hit) return { no: reasonFor(src, tgt, people, scenarioName) };
  if (src.kind === 'dc') return PENSION_KIND;
  if (src.kind === 'bond') return { ...BOND_KIND, method: hit.method };
  return { ...KIND_TEXT[hit.kind!], kind: hit.kind };
}

/** A scenario's transfers, in the order they happen (then the order they were added). */
export function scenarioTransfers(events: readonly ScenarioEvent[], scenarioId: string): ScenarioEvent[] {
  return events.map((e, n) => ({ e, n })).filter(({ e }) => e.scenarioId === scenarioId && isTransfer(e.eventType))
    .sort((a, b) => (a.e.triggerValue ?? 0) - (b.e.triggerValue ?? 0) || a.n - b.n).map((x) => x.e);
}

export const transferParams = (e: ScenarioEvent): TransferParams | null => {
  const p = eventParams(e);
  return p.ok && p.eventType === 'transfer' ? p.params : null;
};

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const cost = (c: NonNullable<TransferParams['exitCharge']>) => (c.basis === 'rate' ? pct(c.value) : formatMoney(c.value));
const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** How much moves: "All of it", "£20,000, net", "The rest of the ISA allowance", "All of it, surrendered". */
export function amountText(x: TransferParams, kind: PairKind | null): string {
  if (x.method === 'surrender') return 'All of it, surrendered';
  if (x.method === 'assign_to_spouse') return 'All of it, assigned';
  const k = kind?.kind;
  if (x.amount === 'all') {
    return k === 'bed_and_isa' || k === 'cash_to_isa' ? 'The rest of the ISA allowance' : k === 'bed_and_sipp' ? 'The most that gets tax relief' : 'All of it';
  }
  return `${formatMoney(x.amount)}${k === 'bed_and_isa' || k === 'bed_and_sipp' ? ', net' : ''}`;
}

/** "1% exit charge; £500 adviser fee from cash", or "None". */
export function costsText(x: TransferParams): string {
  const parts = [
    x.exitCharge ? `${cost(x.exitCharge)} exit charge` : null,
    x.adviserFee ? `${cost(x.adviserFee)} adviser fee from ${x.feeFrom === 'cash' ? 'cash' : 'the transfer'}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join('; ') : 'None';
}

/** What else is set on it: "In specie; 3 months out of the market; contributions follow". */
export function notesText(x: TransferParams, kind: PairKind | null): string {
  const pension = kind?.form === 'pension';
  return upperFirst([
    kind?.kind === 'gia_in_specie' ? 'in specie' : kind?.kind === 'gia_cash' ? 'in cash' : null,
    x.method === 'surrender' && x.segments != null ? `${x.segments} segment${x.segments === 1 ? '' : 's'} in the new bond` : null,
    pension && x.blockTransfer ? 'block transfer' : null,
    x.monthsOutOfMarket > 0 ? `${x.monthsOutOfMarket} month${x.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : null,
    pension && x.amount === 'all' ? (x.redirectContributions ? 'contributions follow' : 'contributions stay with the old plan') : null,
  ].filter(Boolean).join('; '));
}

/** A transfer as a row on the page. */
export interface TransferRow {
  event: ScenarioEvent;
  from: TransferPlan | null;
  to: TransferPlan | null;
  fromName: string;
  fromMeta: string;
  toName: string;
  toMeta: string;
  /** "New in Base", when the plan it goes to is new in the scenario. */
  newText: string | null;
  kind: string;
  amount: string;
  when: string;
  year: number;
  costs: string;
  notes: string;
  warnings: string[];
}

const GONE = 'A plan no longer in the case';

/** The scenario's transfers as rows, with the projection's warnings about each in its year. */
export function transferRows(
  events: readonly ScenarioEvent[], plans: readonly TransferPlan[], people: readonly Pick<Person, 'id' | 'firstName' | 'isClient'>[], scenario: { id: string; name: string },
  yearWarnings: (year: number) => readonly string[] = () => [],
): TransferRow[] {
  return scenarioTransfers(events, scenario.id).map((e) => {
    const x = transferParams(e);
    const from = plans.find((p) => p.id === e.assetId) ?? null;
    const to = plans.find((p) => p.id === e.targetAssetId) ?? null;
    const k = from && to ? pairKind(from, to, plans, people, scenario.name) : null;
    const kind = k && !('no' in k) ? k : null;
    const year = e.triggerValue ?? 0;
    const names = [from?.name, to?.name].filter((n): n is string => !!n);
    return {
      event: e, from, to,
      fromName: from?.name ?? GONE, fromMeta: from ? planMeta(from, people) : '',
      toName: to?.name ?? GONE, toMeta: to ? planMeta(to, people, null) : '',
      newText: to?.scenarioId ? `New in ${scenario.name}` : null,
      kind: kind?.label ?? 'Transfer',
      amount: x ? amountText(x, kind) : 'Can’t be read',
      when: taxYearLabel(year), year,
      costs: x ? costsText(x) : '',
      notes: x ? notesText(x, kind) : '',
      warnings: names.length === 2 ? yearWarnings(year).filter((w) => names.every((n) => w.includes(n))) : [],
    };
  });
}

/** The settings "What happens" uses, for the transfer's year. */
export interface HappenTerms {
  cgtExempt: number;
  cgtBasic: number;
  cgtHigher: number;
  isaLimit: number;
  basicRate: number;
}

export function happenTerms(year: number, overrides: readonly AssumptionOverride[], caseId: string, scenarioId: string): HappenTerms {
  const v = resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId }).values;
  return {
    cgtExempt: Number(v['cgt.annualExemptAmount']), cgtBasic: Number(v['cgt.basicRate']), cgtHigher: Number(v['cgt.higherRate']),
    isaLimit: Number(v['isa.annualLimit']), basicRate: Number(v['incomeTax.basicRate']),
  };
}

const SALE_STEPS = 20; // not-config: iterations to settle a sale that pays its own costs and tax

/**
 * "What happens", illustrative and at today's values (board Transfers): the lines and any warnings. The projection
 * works out the real figures for the year.
 */
export function whatHappens(
  src: TransferPlan, tgt: TransferPlan, kind: PairKind, x: TransferParams, year: number, terms: HappenTerms, people: readonly Pick<Person, 'id' | 'firstName'>[],
): { lines: string[]; warnings: string[] } {
  const lines: string[] = [], warnings: string[] = [];
  const holder = ownerText(tgt, people);
  const yearText = taxYearLabel(year);
  const april = `6 April ${year}`;
  const all = x.amount === 'all';
  const asked = x.amount === 'all' ? null : x.amount;
  const feeOn = (moved: number) => (x.adviserFee == null ? 0 : x.adviserFee.basis === 'rate' ? moved * x.adviserFee.value : x.adviserFee.value);
  const exitOn = (moved: number) => (x.exitCharge == null ? 0 : x.exitCharge.basis === 'rate' ? moved * x.exitCharge.value : x.exitCharge.value);
  const joint = src.owners.length > 1;
  const share = joint ? src.owners.find((o) => o.personId === tgt.owners[0]?.personId)?.share ?? 1 : 1;
  const available = src.value * share;

  if (kind.form === 'bedisa' || kind.form === 'bedsipp' || kind.kind === 'gia_cash') {
    const cost = src.kind === 'inv' ? src.record.baseCost : 0;
    const gainShare = src.value > 0 ? Math.max(0, (src.value - cost) / src.value) : 0;
    const cgt = (sale: number, rate: number) => Math.max(0, sale * gainShare - terms.cgtExempt) * rate;
    const net = kind.form === 'bedisa' ? (asked ?? terms.isaLimit) : kind.form === 'bedsipp' ? asked : (asked ?? available);
    if (net == null) {
      lines.push(`Sells enough of ${src.name} on ${april} to pay in the most that gets tax relief this year, with its costs and the capital gains tax it causes.`);
      lines.push(`The projection works out the most from ${holder}’s relevant earnings and other contributions that year.`);
    } else {
      let sale = net;
      const fromTransfer = (s: number) => (x.feeFrom === 'cash' ? 0 : feeOn(s)) + exitOn(s);
      for (let i = 0; i < SALE_STEPS; i++) sale = net + fromTransfer(sale) + cgt(sale, terms.cgtBasic);
      let into = net;
      if (sale > available) {
        into = Math.max(0, available - fromTransfer(available) - cgt(available, terms.cgtBasic));
        warnings.push(`Only ${formatPounds(available)} is in ${src.name}${joint ? ` (${holder}’s share)` : ''}, so that is all that is sold; about ${formatPounds(into)} goes in.`);
        sale = available;
      }
      lines.push(`Sells about ${formatPounds(sale)} of ${src.name} on ${april}: a gain of about ${formatPounds(sale * gainShare)}.`);
      lines.push(`Capital gains tax of about ${formatPounds(cgt(sale, terms.cgtBasic))} at the basic rate, or ${formatPounds(cgt(sale, terms.cgtHigher))} at the higher rate, after the ${formatPounds(terms.cgtExempt)} annual exempt amount${feeOn(sale) ? `; fee ${formatPounds(feeOn(sale))}` : ''}.`);
      if (kind.form === 'bedisa') lines.push(`${formatPounds(into)} goes into ${tgt.name}, using ${formatPounds(into)} of ${holder}’s ${formatPounds(terms.isaLimit)} ISA allowance for ${yearText}.`);
      if (kind.form === 'bedsipp') lines.push(`${formatPounds(into)} net goes into ${tgt.name}; ${formatPounds(into / (1 - terms.basicRate))} gross with basic-rate relief added.`);
      if (kind.kind === 'gia_cash') lines.push(`The proceeds after costs go into ${tgt.name} as new base cost.`);
      if (kind.form === 'bedisa' && net > terms.isaLimit) warnings.push(`Over the ${formatPounds(terms.isaLimit)} ISA allowance: only what is left of it goes in.`);
    }
    if (joint && kind.form !== 'gia') warnings.push(`Joint account: only ${holder}’s share is sold.`);
  } else if (kind.form === 'pension') {
    const moved = asked == null ? src.value : Math.min(asked, src.value);
    const exit = exitOn(moved), fee = feeOn(moved);
    const cashFee = x.feeFrom === 'cash';
    lines.push(`${all ? `All of ${src.name}` : `${formatPounds(moved)} of ${src.name}`} moves on ${april}, crystallised and uncrystallised parts separately. No tax.`);
    lines.push(`${formatPounds(Math.max(0, moved - exit - (cashFee ? 0 : fee)))} arrives in ${tgt.name} (at today’s value${exit ? `, less a ${formatPounds(exit)} exit charge` : ''}${fee && !cashFee ? `, less a ${formatPounds(fee)} fee` : ''}).`);
    if (fee && cashFee) lines.push(`The ${formatPounds(fee)} fee is paid from cash and shows as “Adviser fees” in the drill-down.`);
    if (all) lines.push(x.redirectContributions ? `Contributions to ${src.name} go to ${tgt.name} from that year. Its drawdown plans stop, with a note.` : `Contributions keep going to ${src.name}, which reopens it.`);
    if (asked != null && asked > src.value) warnings.push(`Only ${formatPounds(src.value)} is in ${src.name} today: if there’s less left, what’s left is moved.`);
    const block = x.blockTransfer && all && tgt.scenarioId != null;
    if (x.blockTransfer && !block) warnings.push('A block transfer needs everything moved into a new plan with nothing else transferred in.');
    if (src.kind === 'dc') {
      const r = src.record;
      const kept = [r.tfcRate != null ? 'protected tax-free cash' : null, r.protectedPensionAge != null ? 'protected pension age' : null].filter(Boolean);
      if (!kept.length && !r.hasGuaranteedAnnuityRate) lines.push(`${src.name} has no protected tax-free cash, protected pension age or guaranteed annuity rate, so nothing is lost.`);
      else {
        if (kept.length) (block ? lines : warnings).push(block ? `A block transfer keeps its ${kept.join(' and ')}.` : `It loses its ${kept.join(' and ')}.`);
        if (r.hasGuaranteedAnnuityRate) warnings.push(`It loses the guaranteed annuity rate on ${src.name}.`);
      }
    }
  } else if (kind.form === 'bond') {
    if (x.method === 'assign_to_spouse') {
      lines.push(`${src.name} is assigned to ${holder} in ${yearText}: not for money, so not a chargeable event.`);
      lines.push(`${tgt.name} takes the policy whole: its value, premiums, segments, withdrawals to date and allowance history.`);
    } else {
      lines.push(`Full surrender of ${src.name} in ${yearText}: a chargeable event, taxed with top-slicing.`);
      lines.push(`The proceeds become a new premium in ${tgt.name} with ${x.segments ?? 'as many'} segments${x.segments == null ? ' as it held' : ''} and its own allowance for tax-deferred withdrawals.`);
    }
  } else if (kind.form === 'isa') {
    lines.push('Keeps the ISA wrapper and doesn’t use any allowance.');
    if (kind.kind === 'lisa_to_isa') lines.push('Before the charge-free age, the Lifetime ISA withdrawal charge comes off what moves.');
  } else if (kind.form === 'cashisa') {
    lines.push(asked == null
      ? `The rest of ${holder}’s ${formatPounds(terms.isaLimit)} ISA allowance for ${yearText} is paid in from ${src.name}.`
      : `${formatPounds(asked)} from ${src.name} is paid into ${tgt.name}, using that much of ${holder}’s ${formatPounds(terms.isaLimit)} ISA allowance for ${yearText}.`);
    if (asked != null && asked > terms.isaLimit) warnings.push(`Over the ${formatPounds(terms.isaLimit)} ISA allowance: only what is left of it goes in.`);
    if (joint) warnings.push(`Joint account: only ${holder}’s share is paid in.`);
  } else if (kind.form === 'cash') {
    lines.push('A straight move between accounts with the same owners.');
  } else if (kind.kind === 'gia_in_specie') {
    lines.push('In specie: not a sale. The base cost moves in proportion, so no CGT now.');
  }
  if (kind.form !== 'pension' && kind.form !== 'bedisa' && kind.form !== 'bedsipp' && kind.form !== 'bond' && kind.form !== 'cashisa' && asked != null && asked > src.value && kind.kind !== 'gia_cash') {
    warnings.push(`Only ${formatPounds(src.value)} is in ${src.name} today: if there’s less left, what’s left is moved.`);
  }
  const m = x.monthsOutOfMarket;
  if (m > 0) lines.push(`Out of the market for ${m} month${m === 1 ? '' : 's'}: ${12 - m}/12 of that year’s growth on the money moved.`); // not-config: months in a year
  return { lines, warnings };
}

/** Whether a transfer can be copied into another scenario: both plans must be in it. */
export function copyCheck(e: Pick<ScenarioEvent, 'assetId' | 'targetAssetId'>, all: CasePlans, from: { name: string }, to: { id: string }): { ok: true } | { ok: false; reason: string } {
  const plans = transferPlans(all, to.id);
  const names = new Map<string, string>([
    ...all.dcPensions.map((d) => [d.id, d.provider] as const), ...[...all.investments, ...all.cashAccounts, ...all.bonds].map((x) => [x.id, x.name] as const),
  ]);
  for (const id of [e.assetId, e.targetAssetId]) {
    if (!plans.some((p) => p.id === id)) {
      const name = id ? names.get(id) : undefined;
      return { ok: false, reason: name ? `${name} is new in ${from.name}, so it isn’t in this scenario` : 'A plan in it is no longer in the case' };
    }
  }
  return { ok: true };
}

/** The transfer as saved in another scenario. */
export function copiedTo(e: ScenarioEvent, scenarioId: string): ScenarioEventSave {
  return {
    caseId: e.caseId, scenarioId, eventType: e.eventType, personId: e.personId, assetId: e.assetId, targetAssetId: e.targetAssetId,
    triggerKind: e.triggerKind, triggerValue: e.triggerValue, params: e.params,
  } as ScenarioEventSave;
}
