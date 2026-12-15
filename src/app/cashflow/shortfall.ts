// FAT-116: how a year's shortfall was funded (board ShortfallWorking), worked out from one projected year. Every
// figure comes from the engine's record of the year's draws (household.funding.steps): each line of the draw order,
// what it took, and what it raised after tax. No components here, so Vite can hot-reload.

import { FUNDING_STRATEGY_LABELS, type FundingStepTaken, type ProjectionYear } from '@calc/core/cashflow';
import { UNPAID_NIL } from './yearSummary';

/** Under half a penny is nothing. */
const NOTHING = 0.005; // not-config: rounding
const percent = (r: number) => `${Number((r * 100).toFixed(1))}%`; // not-config: a share shown to one decimal place

type Money = (v: number) => string;
type Name = (id: string) => string;

/** The steps of the year, or none. */
export const yearSteps = (year: ProjectionYear): readonly FundingStepTaken[] => year.household.funding?.steps ?? [];

/** What a step took: what it sold or withdrew, and any yield it paid out. */
export const takenBy = (s: FundingStepTaken) => s.gross + (s.yieldTaken ?? 0);
/** The tax on a step: what it took less what it raised. */
export const taxOn = (s: FundingStepTaken) => Math.max(0, takenBy(s) - s.net);

/** "Bob’s SIPP"; a joint plan by its own name. */
export function planName(s: Pick<FundingStepTaken, 'name' | 'owners'>, name: Name): string {
  return s.owners.length === 1 ? `${name(s.owners[0])}’s ${s.name}` : s.name;
}

/**
 * The step a line belongs to, as the board words it: "Pension up to the personal allowance left", "General accounts,
 * the rest". `earlier`: a line of the same type came before it this year.
 */
export function stepLabel(s: Pick<FundingStepTaken, 'kind' | 'limit'>, earlier: boolean, settings: Record<string, unknown>): string {
  const bondRate = Number(settings['bonds.allowanceRate'] ?? 0);
  switch (s.limit) {
    case 'belowFloor': return 'Cash below what it keeps';
    case 'personalAllowance': return 'Pension up to the personal allowance left';
    case 'basicRate': return 'Pension within the basic rate band';
    case 'cgtExempt': return 'General accounts up to the CGT exempt amount';
    case 'bondAllowance': return `Bonds up to the ${percent(bondRate)} allowance`;
    case 'naturalIncome': return s.kind === 'isa' ? 'ISAs, natural income only' : 'General accounts, natural income only';
    case 'all':
      switch (s.kind) {
        case 'cash': return 'Cash above what it keeps';
        case 'isa': return 'ISAs';
        case 'gia': return earlier ? 'General accounts, the rest' : 'General accounts';
        case 'bond': return earlier ? 'Bonds, the rest' : 'Bonds';
        case 'pension': return earlier ? 'Pension, the rest' : 'Pensions';
      }
  }
}

/** Why a line took what it did, in words: "£13,125 sold: 22.9% of it is gain, so a £3,000 gain, all exempt". */
export function stepHow(s: FundingStepTaken, money: Money, name: Name): string {
  const who = s.owners.length === 1 ? name(s.owners[0]) : 'the owners';
  const tax = taxOn(s);
  if (takenBy(s) <= NOTHING) {
    if (s.empty) return 'Nothing: it’s empty';
    switch (s.limit) {
      case 'personalAllowance': return `Nothing: ${who}’s personal allowance is already used`;
      case 'basicRate': return `Nothing: ${who}’s basic rate band is already used`;
      case 'cgtExempt': return `Nothing: ${who === 'the owners' ? 'the owners’' : `${who}’s`} CGT exempt amount is already used`;
      case 'bondAllowance': return 'Nothing: the allowance is already used';
      case 'naturalIncome': return 'Nothing: no yield left to pay out';
      default: return 'Nothing taken';
    }
  }
  const yieldPart = (s.yieldTaken ?? 0) > NOTHING ? `this year’s yield, ${money(s.yieldTaken!)}, paid out instead of reinvested` : '';
  switch (s.kind) {
    case 'cash':
      return s.limit === 'belowFloor' ? `${money(s.gross)} below what it keeps, as nothing else could pay` : `${money(s.gross)} above what it keeps; no tax`;
    case 'isa':
      return yieldPart ? `${cap(yieldPart)}; tax-free` : `${money(s.gross)} withdrawn; tax-free`;
    case 'gia': {
      if (s.gross <= NOTHING) return `${cap(yieldPart)}; already taxed as dividends`;
      const gain = s.gain ?? 0;
      const sold = gain > NOTHING
        ? `${money(s.gross)} sold: ${percent(gain / s.gross)} of it is gain, so a ${money(gain)} gain`
        : `${money(s.gross)} sold, with no gain`;
      const taxed = gain <= NOTHING ? '' : tax <= NOTHING ? ', all exempt' : `, CGT ${money(tax)}`;
      return `${sold}${taxed}${yieldPart ? `; and ${yieldPart}` : ''}`;
    }
    case 'bond': {
      const gain = s.gain ?? 0;
      if (gain <= NOTHING) return `${money(s.gross)} within the allowance: no tax now`;
      return `${money(s.gross)} withdrawn: a ${money(gain)} gain, taxed as ${who === 'the owners' ? 'their' : `${who}’s`} income${tax > NOTHING ? `, ${money(tax)}` : ', no tax'}`;
    }
    case 'pension': {
      const taxable = s.taxable ?? s.gross;
      const free = Math.max(0, s.gross - taxable);
      const parts = [
        free > NOTHING ? `${money(free)} tax-free` : '',
        taxable > NOTHING ? (tax <= NOTHING ? `${money(taxable)} taxable, with no tax` : `${money(taxable)} taxable, taxed at ${percent(tax / taxable)}`) : '',
      ].filter(Boolean);
      return cap(parts.join(', '));
    }
  }
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export interface WorkingRow {
  n: number;
  step: string;
  plan: string;
  how: string;
  taken: number;
  tax: number;
  net: number;
  /** The gap still to fund after this step. */
  left: number;
}

export interface ShortfallWorking {
  strategy: string;
  /** The gap the plans were asked to fund, after tax: what they raised and what's still unpaid. */
  gap: number;
  rows: WorkingRow[];
  drawn: number;
  drawTax: number;
  raised: number;
  unpaid: number;
  unpaidDiscretionary: number;
  unpaidEssential: number;
  essential: number;
  discretionary: number;
  /** The rest of the year's outgoings: debt repayments, premiums, Gift Aid and adviser fees. */
  otherOutgoings: number;
  /** Gross income less what the pension draws paid out; and the tax on it, less the income tax on the draws. */
  regularGross: number;
  regularTax: number;
}

/** The year's shortfall working, or null when nothing was drawn from savings and nothing is unpaid. */
export function shortfallWorking(year: ProjectionYear, money: Money, name: Name, settings: Record<string, unknown>): ShortfallWorking | null {
  const f = year.household.funding;
  if (!f) return null;
  const steps = yearSteps(year);
  // under 50p unpaid is the projection settling, not a shortfall
  const settled = f.unpaidDiscretionary + f.unpaidEssential < UNPAID_NIL;
  const unpaidDiscretionary = settled ? 0 : f.unpaidDiscretionary;
  const unpaidEssential = settled ? 0 : f.unpaidEssential;
  const unpaid = unpaidDiscretionary + unpaidEssential;
  const drawn = steps.reduce((t, s) => t + takenBy(s), 0);
  if (drawn <= NOTHING && unpaid <= NOTHING) return null;
  const raised = steps.reduce((t, s) => t + s.net, 0);
  const gap = raised + unpaid;
  let left = gap;
  const seen = new Set<string>();
  const rows = steps.map((s, i): WorkingRow => {
    const earlier = seen.has(s.kind);
    seen.add(s.kind);
    left -= s.net;
    return { n: i + 1, step: stepLabel(s, earlier, settings), plan: planName(s, name), how: stepHow(s, money, name), taken: takenBy(s), tax: taxOn(s), net: s.net, left: Math.max(0, left) };
  });
  const items = year.household.spendingItems ?? [];
  const essential = items.filter((it) => it.isEssential).reduce((t, it) => t + it.amount, 0);
  const discretionary = items.filter((it) => !it.isEssential).reduce((t, it) => t + it.amount, 0);
  const pensionDraws = steps.filter((s) => s.kind === 'pension').reduce((t, s) => t + (s.taxable ?? s.gross), 0);
  const incomeTaxOnDraws = steps.filter((s) => s.kind === 'pension' || s.kind === 'bond').reduce((t, s) => t + taxOn(s), 0);
  const gross = year.people.reduce((t, p) => t + p.grossIncome, 0);
  return {
    strategy: FUNDING_STRATEGY_LABELS[f.strategy], gap, rows, drawn, drawTax: steps.reduce((t, s) => t + taxOn(s), 0), raised, unpaid,
    unpaidDiscretionary, unpaidEssential, essential, discretionary, otherOutgoings: Math.max(0, year.household.outgoings - essential - discretionary),
    regularGross: Math.max(0, gross - pensionDraws), regularTax: Math.max(0, year.household.tax - incomeTaxOnDraws),
  };
}

/** One plan's draws this year, all its lines together: the Outflow tab's system-made transactions and each plan's panel. */
export interface PlanDrawn {
  planId: string;
  /** What it is on the Outflow tab: "Pension withdrawal", "Sale of holdings". */
  what: string;
  plan: string;
  amount: number;
  why: string;
  /** Its place in this year's order, from 1, and the plans drawn before it. */
  place: number;
  after: string[];
}

const WHAT: Record<FundingStepTaken['kind'], string> = { cash: 'Withdrawal', isa: 'Withdrawal', gia: 'Sale of holdings', bond: 'Bond withdrawal', pension: 'Pension withdrawal' };

/** Each plan drawn this year, in the order first drawn. */
export function plansDrawn(year: ProjectionYear, money: Money, name: Name, settings: Record<string, unknown>): PlanDrawn[] {
  const steps = yearSteps(year).filter((s) => takenBy(s) > NOTHING);
  const out: PlanDrawn[] = [];
  const seen = new Set<string>();
  for (const s of steps) {
    if (seen.has(s.planId)) continue;
    seen.add(s.planId);
    const mine = steps.filter((x) => x.planId === s.planId);
    const reasons = mine.map((x) => {
      const earlier = steps.slice(0, steps.indexOf(x)).some((y) => y.kind === x.kind);
      return `${stepLabel(x, earlier, settings).toLowerCase()}, ${money(takenBy(x))}`;
    });
    const tax = mine.reduce((t, x) => t + taxOn(x), 0);
    const gain = mine.reduce((t, x) => t + (x.gain ?? 0), 0);
    const yieldOnly = mine.every((x) => x.gross <= NOTHING);
    const extra = s.kind === 'gia' && gain > NOTHING ? `; gain ${money(gain)}, CGT ${money(tax)}` : tax > NOTHING ? `; tax ${money(tax)}` : '';
    out.push({
      planId: s.planId, what: yieldOnly ? 'Income paid out' : WHAT[s.kind], plan: planName(s, name), amount: mine.reduce((t, x) => t + takenBy(x), 0),
      why: `Shortfall funding: ${reasons.join('; ')}${extra}`,
      place: out.length + 1, after: out.map((p) => p.plan),
    });
  }
  return out;
}

/** "1st", "2nd", "3rd", "11th". */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** "3rd this year, after Joint savings and Bob’s general account". */
export function placeText(p: Pick<PlanDrawn, 'place' | 'after'>): string {
  if (p.after.length === 0) return '1st this year';
  const list = p.after.length === 1 ? p.after[0] : `${p.after.slice(0, -1).join(', ')} and ${p.after[p.after.length - 1]}`;
  return `${ordinal(p.place)} this year, after ${list}`;
}

/** Of a DC pension's income line, what the year's draws paid out: the taxable part and the tax-free part (FAT-116). */
export function pensionDrawn(year: ProjectionYear, dcPensionId: string): { taxable: number; taxFree: number } {
  const mine = yearSteps(year).filter((s) => s.kind === 'pension' && s.planId === dcPensionId);
  const taxable = mine.reduce((t, s) => t + (s.taxable ?? s.gross), 0);
  return { taxable, taxFree: mine.reduce((t, s) => t + s.gross, 0) - taxable };
}

/** What the year's draws took from a plan, gross, below its floor included (FAT-116). */
export const drawnFrom = (year: ProjectionYear, planId: string) => yearSteps(year).filter((s) => s.planId === planId).reduce((t, s) => t + takenBy(s), 0);
