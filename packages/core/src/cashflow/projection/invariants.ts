// Rules every projection must obey, whatever the inputs (FAT-43).
// The engine's tests run every projection through checkInvariants(); a
// non-empty result is a bug. Each violation says which rule, year and item,
// with the figures, so it can be traced in the drill-down.

import { formatMoney, MONEY_TOLERANCE, moneyEqual } from '../money.js';
import type { AssetYear, LiabilityYear, Projection, ProjectionYear } from './types.js';

export type InvariantName =
  | 'years-continuous'
  | 'finite-numbers'
  | 'non-negative'
  | 'net-equals-gross-minus-tax'
  | 'asset-reconciles'
  | 'asset-continuity'
  | 'dc-pension-parts'
  | 'liability-reconciles'
  | 'liability-continuity'
  | 'transfers-balance'
  | 'household-totals'
  | 'cash-conserved'
  | 'deterministic';

export interface Violation {
  invariant: InvariantName;
  year: number | null;
  /** Person, asset or liability id, if the rule is about one item. */
  subject?: string;
  message: string;
}

const m = formatMoney;
const sumOf = <T>(items: T[], f: (t: T) => number) => items.reduce((s, t) => s + f(t), 0);

function assetClosing(a: Pick<AssetYear, 'opening' | 'growth' | 'charges' | 'contributions' | 'withdrawals' | 'transfersIn' | 'transfersOut'>): number {
  return a.opening + a.growth - a.charges + a.contributions - a.withdrawals + a.transfersIn - a.transfersOut;
}

/** A DC pension's crystallised and uncrystallised parts (FAT-67): each reconciles, never negative, and together they make the pot. */
function checkDcParts(y: ProjectionYear, a: AssetYear, out: Violation[]) {
  const d = a.dcPension;
  if (!d) return;
  const moved = { crystallised: d.crystallisedInYear, uncrystallised: -d.crystallisedInYear };
  nonNegative(out, y.year, a.assetId, { crystallisedInYear: d.crystallisedInYear });
  for (const k of ['crystallised', 'uncrystallised'] as const) {
    const p = d[k];
    nonNegative(out, y.year, `${a.assetId} ${k}`, {
      opening: p.opening, closing: p.closing, charges: p.charges, contributions: p.contributions,
      withdrawals: p.withdrawals, transfersIn: p.transfersIn, transfersOut: p.transfersOut,
    });
    const expected = assetClosing(p) + moved[k];
    if (!moneyEqual(p.closing, expected)) {
      out.push({ invariant: 'dc-pension-parts', year: y.year, subject: a.assetId, message: `${k} part: closing ${m(p.closing)} ≠ ${m(expected)}` });
    }
  }
  for (const f of ['opening', 'growth', 'charges', 'contributions', 'withdrawals', 'transfersIn', 'transfersOut', 'closing'] as const) {
    const sum = d.crystallised[f] + d.uncrystallised[f];
    if (!moneyEqual(sum, a[f])) {
      out.push({ invariant: 'dc-pension-parts', year: y.year, subject: a.assetId, message: `${f}: crystallised ${m(d.crystallised[f])} + uncrystallised ${m(d.uncrystallised[f])} ≠ the pot’s ${m(a[f])}` });
    }
  }
}

function liabilityClosing(l: LiabilityYear): number {
  return l.opening + l.interest + l.newBorrowing - l.repayments;
}

function checkNumbers(y: ProjectionYear, out: Violation[]) {
  const visit = (value: unknown, path: string) => {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      out.push({ invariant: 'finite-numbers', year: y.year, message: `${path} is ${value}` });
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, `${path}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) visit(v, path ? `${path}.${k}` : k);
    }
  };
  visit(y, '');
}

function nonNegative(out: Violation[], year: number, subject: string, fields: Record<string, number>) {
  for (const [field, value] of Object.entries(fields)) {
    if (value < -MONEY_TOLERANCE) {
      out.push({ invariant: 'non-negative', year, subject, message: `${subject} ${field} is negative (${m(value)})` });
    }
  }
}

function checkYear(y: ProjectionYear, out: Violation[]) {
  checkNumbers(y, out);

  for (const p of y.people) {
    nonNegative(out, y.year, p.personId, { grossIncome: p.grossIncome, tax: p.tax });
    if (!moneyEqual(p.netIncome, p.grossIncome - p.tax)) {
      out.push({
        invariant: 'net-equals-gross-minus-tax', year: y.year, subject: p.personId,
        message: `net ${m(p.netIncome)} ≠ gross ${m(p.grossIncome)} − tax ${m(p.tax)} = ${m(p.grossIncome - p.tax)}`,
      });
    }
  }

  for (const a of y.assets) {
    nonNegative(out, y.year, a.assetId, {
      opening: a.opening, closing: a.closing, charges: a.charges, contributions: a.contributions,
      withdrawals: a.withdrawals, transfersIn: a.transfersIn, transfersOut: a.transfersOut,
    });
    const expected = assetClosing(a);
    if (!moneyEqual(a.closing, expected)) {
      out.push({
        invariant: 'asset-reconciles', year: y.year, subject: a.assetId,
        message: `closing ${m(a.closing)} ≠ opening ${m(a.opening)} + growth ${m(a.growth)} − charges ${m(a.charges)} + contributions ${m(a.contributions)} − withdrawals ${m(a.withdrawals)} + transfers in ${m(a.transfersIn)} − transfers out ${m(a.transfersOut)} = ${m(expected)}`,
      });
    }
  }

  for (const a of y.assets) checkDcParts(y, a, out);

  for (const l of y.liabilities) {
    nonNegative(out, y.year, l.liabilityId, {
      opening: l.opening, closing: l.closing, interest: l.interest, repayments: l.repayments, newBorrowing: l.newBorrowing,
    });
    const expected = liabilityClosing(l);
    if (!moneyEqual(l.closing, expected)) {
      out.push({
        invariant: 'liability-reconciles', year: y.year, subject: l.liabilityId,
        message: `closing ${m(l.closing)} ≠ opening ${m(l.opening)} + interest ${m(l.interest)} + new borrowing ${m(l.newBorrowing)} − repayments ${m(l.repayments)} = ${m(expected)}`,
      });
    }
  }

  // what leaves a plan arrives in another, less the exit charge and any adviser fee taken from it (FAT-173)
  const tIn = sumOf(y.assets, (a) => a.transfersIn);
  const tOut = sumOf(y.assets, (a) => a.transfersOut);
  const charges = (y.household.transferCharges ?? 0) + (y.household.adviserFees ?? 0);
  const annuities = y.household.annuityPurchases ?? 0;
  if (!moneyEqual(tIn + charges + annuities, tOut)) {
    out.push({
      invariant: 'transfers-balance', year: y.year,
      message: `transfers in ${m(tIn)} + exit charges and adviser fees taken from them ${m(charges)}${annuities ? ` + annuities bought ${m(annuities)}` : ''} ≠ transfers out ${m(tOut)}`,
    });
  }

  const h = y.household;
  nonNegative(out, y.year, 'household', {
    externalIncome: h.externalIncome, capitalInflows: h.capitalInflows, transferCharges: h.transferCharges ?? 0, adviserFees: h.adviserFees ?? 0, adviserFeesFromCash: h.adviserFeesFromCash ?? 0, tax: h.tax, capitalGainsTax: h.capitalGainsTax, lisaWithdrawalCharge: h.lisaWithdrawalCharge, outgoings: h.outgoings, assetContributions: h.assetContributions,
    assetWithdrawals: h.assetWithdrawals, newBorrowing: h.newBorrowing, unfundedShortfall: h.unfundedShortfall,
  });
  const totals: [string, number, number][] = [
    ['tax', h.tax, sumOf(y.people, (p) => p.tax)],
    ['capitalInflows', h.capitalInflows, sumOf(y.people, (p) => sumOf(p.capitalInflows ?? [], (x) => x.amount))],
    ['capitalGainsTax', h.capitalGainsTax, sumOf(y.people, (p) => p.capitalGainsTax ?? 0)],
    ['lisaWithdrawalCharge', h.lisaWithdrawalCharge, sumOf(y.people, (p) => p.lisaWithdrawalCharge ?? 0)],
    ['assetContributions', h.assetContributions, sumOf(y.assets, (a) => a.contributions)],
    ['assetWithdrawals', h.assetWithdrawals, sumOf(y.assets, (a) => a.withdrawals)],
    ['newBorrowing', h.newBorrowing, sumOf(y.liabilities, (l) => l.newBorrowing)],
  ];
  for (const [name, household, items] of totals) {
    if (!moneyEqual(household, items)) {
      out.push({ invariant: 'household-totals', year: y.year, message: `household ${name} ${m(household)} ≠ sum of items ${m(items)}` });
    }
  }

  // Every pound in equals every pound out.
  // Employers' pension contributions and the provider's relief at source top-up come from outside (FAT-82).
  // gifts, inheritances and protection payouts (FAT-99) are money in, though not income
  const sources = h.externalIncome + h.capitalInflows + h.externalContributions + h.assetWithdrawals + h.newBorrowing + h.unfundedShortfall;
  // capital gains tax (FAT-91) and Lifetime ISA withdrawal charges (FAT-97) are paid from the cash reserves, out of what came in
  const uses = h.tax + h.capitalGainsTax + h.lisaWithdrawalCharge + h.outgoings + h.assetContributions;
  if (!moneyEqual(sources, uses)) {
    out.push({
      invariant: 'cash-conserved', year: y.year,
      message: `money in ${m(sources)} (income ${m(h.externalIncome)} + gifts, inheritances and payouts ${m(h.capitalInflows)} + employer and top-up contributions ${m(h.externalContributions)} + withdrawals ${m(h.assetWithdrawals)} + borrowing ${m(h.newBorrowing)} + unfunded ${m(h.unfundedShortfall)}) ≠ money out ${m(uses)} (tax ${m(h.tax)} + CGT ${m(h.capitalGainsTax)} + LISA charges ${m(h.lisaWithdrawalCharge)} + outgoings ${m(h.outgoings)} + contributions ${m(h.assetContributions)}); difference ${m(sources - uses)}`,
    });
  }
}

/** Items carried between years: opening must equal last year's closing; items only vanish at zero and only appear at zero. */
function checkContinuity<T>(
  prev: ProjectionYear, curr: ProjectionYear, out: Violation[],
  invariant: 'asset-continuity' | 'liability-continuity',
  list: (y: ProjectionYear) => T[], id: (t: T) => string, opening: (t: T) => number, closing: (t: T) => number,
) {
  const before = new Map(list(prev).map((t) => [id(t), t]));
  const now = new Map(list(curr).map((t) => [id(t), t]));
  for (const [key, t] of now) {
    const p = before.get(key);
    const expected = p ? closing(p) : 0;
    if (!moneyEqual(opening(t), expected)) {
      out.push({
        invariant, year: curr.year, subject: key,
        message: p
          ? `opening ${m(opening(t))} ≠ last year's closing ${m(expected)}`
          : `new item opens at ${m(opening(t))}; new items must open at £0 and be funded by contributions, borrowing or transfers`,
      });
    }
  }
  for (const [key, p] of before) {
    if (!now.has(key) && !moneyEqual(closing(p), 0)) {
      out.push({ invariant, year: curr.year, subject: key, message: `disappeared with a closing balance of ${m(closing(p))} last year` });
    }
  }
}

/** All invariant violations in a projection (empty = all good). */
export function checkInvariants(projection: Projection): Violation[] {
  const out: Violation[] = [];
  const { years } = projection;
  if (years.length === 0) {
    out.push({ invariant: 'years-continuous', year: null, message: 'projection has no years' });
    return out;
  }
  years.forEach((y, i) => {
    if (i > 0 && y.year !== years[i - 1].year + 1) {
      out.push({ invariant: 'years-continuous', year: y.year, message: `expected ${years[i - 1].year + 1} after ${years[i - 1].year}, got ${y.year}` });
    }
    checkYear(y, out);
    if (i > 0) {
      const prev = years[i - 1];
      checkContinuity(prev, y, out, 'asset-continuity', (x) => x.assets, (a) => a.assetId, (a) => a.opening, (a) => a.closing);
      checkContinuity(prev, y, out, 'liability-continuity', (x) => x.liabilities, (l) => l.liabilityId, (l) => l.opening, (l) => l.closing);
    }
  });
  return out;
}

/**
 * Runs `run` twice on copies of `input`: the output must be identical and the
 * input must not be modified.
 */
export function checkDeterministic<I, O>(run: (input: I) => O, input: I): Violation[] {
  const before = JSON.stringify(input);
  const first = JSON.stringify(run(structuredClone(input)));
  const inputCopy = structuredClone(input);
  const second = JSON.stringify(run(inputCopy));
  const out: Violation[] = [];
  if (first !== second) out.push({ invariant: 'deterministic', year: null, message: 'two runs on the same input gave different results' });
  if (JSON.stringify(inputCopy) !== before) out.push({ invariant: 'deterministic', year: null, message: 'the engine modified its input' });
  return out;
}

/** Readable multi-line summary for test failures. */
export function formatViolations(violations: Violation[]): string {
  return violations
    .map((v) => `✗ [${v.invariant}]${v.year !== null ? ` ${v.year}` : ''}${v.subject ? ` ${v.subject}` : ''}: ${v.message}`)
    .join('\n');
}
