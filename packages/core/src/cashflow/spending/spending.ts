// FAT-100: what each item of spending costs in each year of the projection, and who pays it.
//
// Amounts are entered in the case's base-year money, like incomes, and rise each year from the base year at their
// rate (CPI, RPI, CPI plus a margin, a set rate, or not at all), whenever they start. Nothing here is rounded.
//
// When an item is paid (rulings, docs/superpowers/plans/2026-12-12-spending.md):
//   - regular: each tax year from its start to its end (monthly amounts × 12);
//   - repeating: in its start year and every N years after, until its end;
//   - one-off, and a one-off gift: in its tax year; a yearly gift: from its first year to its last.
// Ages are read on 6 April: "starts at 60" is the first tax year they're 60; "ends at 75" stops it at 75 (the last
// year paid is the one before). "At the first death" pays in that year (a full year) and stops after it.
// Retirement is the tax year after a person's last year of earnings; for a joint item, when both have retired.
// Step changes replace the amount from their start; the latest started applies. After a client's death, from the
// next tax year, an item still running is paid at its "keep" share (none: all of it).
// A scenario can change an item: a different amount from a year (replacing the amount and its steps), a later start,
// an earlier stop, or leave it out.

import { formatMoney } from '../money.js';
import { OUTGOING_CATEGORY_LABELS, type Outgoing, type OutgoingCategory, type OutgoingStep } from '../schemas/outgoings.js';
import type { SpendingChangeParams } from '../schemas/scenarioEvents.js';
import { taxYearLabel } from '../taxYear.js';
import type { RateLookup } from '../escalation.js';

/** A scenario's change to an item (from its spending_change events). */
export interface SpendingChangeFacts {
  eventId: string;
  outgoingId: string;
  change: SpendingChangeParams['change'];
  amount: number | null;
  /** The tax year it takes effect (null: left out). */
  taxYear: number | null;
}

export interface SpendingContext {
  /** The case's first projected tax year: the year amounts are entered in. */
  base: number;
  rates: RateLookup;
  /** The clients, in order. */
  clientIds: readonly string[];
  /** A client's age on 6 April of a tax year; null without a date of birth. */
  ageOf: (personId: string, year: number) => number | null;
  /** A client's final tax year (their age at death), if known. */
  finalYear: (personId: string) => number | null;
  /** The tax year a client retires (after their last year of earnings). */
  retirementYear: (personId: string) => number;
  /** Who's alive in a tax year. */
  alive: (personId: string, year: number) => boolean;
}

/** One item's cost in one year, and who pays what. */
export interface SpendingItemYear {
  outgoingId: string;
  description: string;
  category: OutgoingCategory;
  isEssential: boolean;
  kind: Outgoing['kind'];
  /** The year's cost, in the money of the year. */
  amount: number;
  /** Each payer's part, adding up to `amount`. */
  paidBy: { personId: string; amount: number }[];
  /** How it was worked out, for the audit line. */
  explanation: string;
}

const NIL = 0.005; // not-config: under half a penny is nothing
const NO_END = 9999; // not-config: an item with no end runs to the last projected year
const percent = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: display

/** The yearly rate an item rises by into `year`. */
export function spendingRate(o: Pick<Outgoing, 'escalationType' | 'escalationRate'>, year: number, rates: RateLookup): number {
  switch (o.escalationType) {
    case 'none': return 0;
    case 'cpi': return rates('economic.cpi', year);
    case 'rpi': return rates('economic.rpi', year);
    case 'cpi_plus': return rates('economic.cpi', year) + (o.escalationRate ?? 0);
    case 'fixed': return o.escalationRate ?? 0;
  }
}

/** What 1 in base-year money becomes by `year`, at the item's rate. */
export function spendingFactor(o: Pick<Outgoing, 'escalationType' | 'escalationRate'>, base: number, year: number, rates: RateLookup): number {
  let f = 1;
  for (let y = base + 1; y <= year; y++) f *= 1 + spendingRate(o, y, rates);
  return f;
}

/** The first tax year a person is `age` on 6 April (null: no date of birth). */
function yearAtAge(ctx: SpendingContext, personId: string, age: number): number | null {
  const now = ctx.ageOf(personId, ctx.base);
  if (now == null) return null;
  return ctx.base + Math.max(0, age - now);
}

/** Whose age an item's age refers to: the given person, else the payer, else the first client. */
const whose = (o: Outgoing, personId: string | null, ctx: SpendingContext) => personId ?? o.personId ?? ctx.clientIds[0] ?? null;

/** Retirement for an item: the payer's, or for a joint item when every client has retired. */
function retirement(o: Outgoing, personId: string | null, ctx: SpendingContext): number {
  const who = personId ?? o.personId;
  if (who) return ctx.retirementYear(who);
  return Math.max(ctx.base, ...ctx.clientIds.map((c) => ctx.retirementYear(c)));
}

/** The first death among the clients (a final year), if known. */
function firstDeath(ctx: SpendingContext): number | null {
  const years = ctx.clientIds.map((c) => ctx.finalYear(c)).filter((y): y is number => y != null);
  return ctx.clientIds.length > 1 && years.length > 0 ? Math.min(...years) : null;
}

/** When a step starts (null: it can't be placed, e.g. no date of birth). */
function stepYear(o: Outgoing, s: OutgoingStep, ctx: SpendingContext): number | null {
  switch (s.fromKind) {
    case 'tax_year': return s.fromTaxYear;
    case 'retirement': return retirement(o, s.personId, ctx);
    case 'age': {
      const who = whose(o, s.personId, ctx);
      return who && s.fromAge != null ? yearAtAge(ctx, who, s.fromAge) : null;
    }
  }
}

/** The first and last years an item can be paid (before a scenario's changes), and what each was read from. */
export function spendingSpan(o: Outgoing, ctx: SpendingContext): { first: number | null; last: number; startText: string; endText: string } {
  if (o.frequency === 'once') return { first: o.startTaxYear, last: o.startTaxYear ?? -1, startText: `in ${taxYearLabel(o.startTaxYear ?? ctx.base)}`, endText: '' };
  let first: number | null = ctx.base;
  let startText = 'from the start of the plan';
  if (o.startKind === 'tax_year' && o.startTaxYear != null) { first = o.startTaxYear; startText = `from ${taxYearLabel(first)}`; }
  if (o.startKind === 'retirement') { first = retirement(o, null, ctx); startText = `from retirement, ${taxYearLabel(first)}`; }
  if (o.startKind === 'age' && o.startAge != null) {
    const who = whose(o, o.startAgePersonId, ctx);
    first = who ? yearAtAge(ctx, who, o.startAge) : null;
    startText = first != null ? `from age ${o.startAge}, ${taxYearLabel(first)}` : `from age ${o.startAge} (no date of birth, so not included)`;
  }
  let last = NO_END;
  let endText = '';
  if (o.endKind === 'tax_year' && o.endTaxYear != null) { last = o.endTaxYear; endText = ` to ${taxYearLabel(last)}`; }
  if (o.endKind === 'age' && o.endAge != null) {
    const who = whose(o, o.endAgePersonId, ctx);
    const at = who ? yearAtAge(ctx, who, o.endAge) : null;
    if (at != null) { last = at - 1; endText = `, stopping at ${o.endAge}`; }
  }
  if (o.endKind === 'first_death') {
    const d = firstDeath(ctx);
    if (d != null) { last = d; endText = ', until the first death'; }
  }
  return { first, last, startText, endText };
}

/**
 * What an item costs in each year of the projection (`years`), after this scenario's changes, and who pays it. Years
 * it isn't paid are left out. The money is the money of each year.
 */
export function spendingSchedule(o: Outgoing, changes: readonly SpendingChangeFacts[], years: readonly number[], ctx: SpendingContext): Map<number, SpendingItemYear> {
  const out = new Map<number, SpendingItemYear>();
  const mine = changes.filter((c) => c.outgoingId === o.id);
  if (mine.some((c) => c.change === 'left_out')) return out;
  const span = spendingSpan(o, ctx);
  if (span.first == null) return out;
  let first = span.first;
  let last = span.last;
  for (const c of mine) {
    if (c.change === 'later_start' && c.taxYear != null && c.taxYear > first) first = c.taxYear;
    if (c.change === 'earlier_stop' && c.taxYear != null && c.taxYear - 1 < last) last = c.taxYear - 1;
  }
  const steps = o.steps.map((s) => ({ s, from: stepYear(o, s, ctx) })).filter((x): x is { s: OutgoingStep; from: number } => x.from != null).sort((a, b) => a.from - b.from);
  const amounts = mine.filter((c) => c.change === 'amount' && c.taxYear != null && c.amount != null).sort((a, b) => a.taxYear! - b.taxYear!);
  const death = firstDeath(ctx);
  const perYear = o.frequency === 'monthly' ? 12 : 1; // not-config: months in a year
  const word = o.escalationType === 'none' ? 'level' : o.escalationType === 'cpi_plus' ? `rising with CPI + ${percent(o.escalationRate ?? 0)}` : o.escalationType === 'fixed' ? `rising ${percent(o.escalationRate ?? 0)} a year` : `rising with ${o.escalationType.toUpperCase()}`;

  for (const year of years) {
    if (year < first || year > last) continue;
    if (o.kind === 'repeating' && ((year - first) % (o.everyYears ?? 1)) !== 0) continue;
    const living = ctx.clientIds.filter((c) => ctx.alive(c, year));
    if (living.length === 0) continue;
    // the amount in base-year money: the item's, its latest step started, or this scenario's latest different amount
    let baseAmount = o.amount * perYear;
    let from = 'the amount entered';
    for (const st of steps) if (st.from <= year) { baseAmount = st.s.amount * perYear; from = `the step from ${taxYearLabel(st.from)}`; }
    for (const c of amounts) if (c.taxYear! <= year) { baseAmount = c.amount! * perYear; from = `this scenario’s amount from ${taxYearLabel(c.taxYear!)}`; }
    const factor = spendingFactor(o, ctx.base, year, ctx.rates);
    let amount = baseAmount * factor;
    let deathText = '';
    if (death != null && year > death && o.survivorShare != null && o.survivorShare < 1) {
      amount *= o.survivorShare;
      deathText = ` After the first death, ${percent(o.survivorShare)} is kept.`;
    }
    if (amount <= NIL) continue;
    // who pays: their own items, else the living clients equally (a joint item, or the survivor)
    const payers = o.personId && living.includes(o.personId) ? [o.personId] : living;
    const paidBy = payers.map((personId) => ({ personId, amount: amount / payers.length }));
    const when = o.frequency === 'once' ? span.startText : o.kind === 'repeating' ? `every ${o.everyYears} years ${span.startText}${span.endText}` : `${span.startText}${span.endText}`;
    out.set(year, {
      outgoingId: o.id, description: o.description, category: o.category, isEssential: o.isEssential, kind: o.kind, amount, paidBy,
      explanation: `${OUTGOING_CATEGORY_LABELS[o.category]}, ${o.isEssential ? 'essential' : 'discretionary'}, ${when}: ${formatMoney(baseAmount)} a year in ${taxYearLabel(ctx.base)} money (${from}), ${word}`
        + `${factor !== 1 ? ` (× ${factor.toFixed(4)})` : ''}.${deathText}` // not-config: the factor, to 4 places
        + `${payers.length > 1 ? ' Split equally between the clients.' : ''}`,
    });
  }
  return out;
}
