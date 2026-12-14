// The Spending page and the Add spending page (FAT-100; boards Spending, FactSpending and AddSpending): what the
// lists, the figures and the preview say about each item of spending. No components here, so Vite can hot-reload.
//
// Figures are in today's money: the case's first tax year, the money amounts are entered in. "A year" is what an item
// costs in a typical year: a monthly amount × 12, a repeating purchase spread over its years (£25,000 every 6 years is
// about £4,167 a year), a yearly gift; a one-off has none (board Spending: the groups' totals leave them out).
// When an item is paid, its steps, deaths and a scenario's changes are the engine's (spendingSchedule), read through
// the open scenario's projection: its years, who's alive and their ages, and when each client retires.

import {
  GIFT_TREATMENT_LABELS, OUTGOING_CATEGORIES, OUTGOING_CATEGORY_LABELS, SPENDING_CHANGE_LABELS, eventParams, spendingSchedule, taxYearLabel,
  type GiftTreatment, type Outgoing, type OutgoingCategory, type OutgoingKind, type Person, type Projection, type ScenarioEvent,
  type SpendingChangeFacts, type SpendingContext,
} from '@calc/core/cashflow';
import { formatPounds } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: display

/** The board's "Type": the record panel's kicker and the Add page's chip. */
export const SPENDING_KIND_LABELS: Record<OutgoingKind, string> = {
  regular: 'Regular spending', repeating: 'Repeating purchase', one_off: 'One-off cost', gift: 'Gift or support',
};

/** What a year of the item is: monthly × 12, a repeating purchase spread over its years, nothing for a one-off. */
export function yearlyAmount(o: Pick<Outgoing, 'kind' | 'frequency' | 'amount' | 'everyYears'>, amount = o.amount): number {
  if (o.frequency === 'once') return 0;
  if (o.kind === 'repeating') return amount / (o.everyYears ?? 1);
  return o.frequency === 'monthly' ? amount * 12 : amount; // not-config: months in a year
}

/** "Ann", "Bob" or "joint". */
export function payerText(o: Pick<Outgoing, 'personId'>, people: Person[]): string {
  if (!o.personId) return 'joint';
  return people.find((p) => p.id === o.personId)?.firstName ?? 'someone no longer in the household';
}

const firstName = (id: string | null, people: Person[]) => (id ? people.find((p) => p.id === id)?.firstName ?? null : null);

/** "Rises with": CPI, RPI, "CPI + 2%", "3% a year" or None. */
export function risesText(o: Pick<Outgoing, 'escalationType' | 'escalationRate'>): string {
  switch (o.escalationType) {
    case 'cpi': return 'CPI';
    case 'rpi': return 'RPI';
    case 'cpi_plus': return `CPI + ${pct(o.escalationRate ?? 0)}`;
    case 'fixed': return `${pct(o.escalationRate ?? 0)} a year`;
    case 'none': return 'None';
  }
}

function startText(o: Outgoing, people: Person[]): string | null {
  switch (o.startKind) {
    case 'now': return null;
    case 'tax_year': return o.startTaxYear != null ? `from ${taxYearLabel(o.startTaxYear)}` : null;
    case 'age': {
      const who = firstName(o.startAgePersonId ?? o.personId, people);
      return `from age ${o.startAge}${who && !o.personId ? ` (${who})` : ''}`;
    }
    case 'retirement': return 'from retirement';
  }
}

function endText(o: Outgoing, people: Person[]): string | null {
  switch (o.endKind) {
    case 'never': return null;
    case 'tax_year': return o.endTaxYear != null ? `to ${taxYearLabel(o.endTaxYear)}` : null;
    case 'age': {
      const who = firstName(o.endAgePersonId ?? o.personId, people);
      return `until age ${o.endAge}${who && !o.personId ? ` (${who})` : ''}`;
    }
    case 'first_death': return 'until the first death';
    case 'second_death': return 'until the second death';
  }
}

/** The board's "When": "Every year", "Every 6 years until age 75", "Once, 2029/30", "Every year from 2028/29 to 2030/31". */
export function whenText(o: Outgoing, people: Person[]): string {
  if (o.frequency === 'once') return `Once, ${o.startTaxYear != null ? taxYearLabel(o.startTaxYear) : 'year not set'}`;
  const every = o.kind === 'repeating' ? `Every ${o.everyYears} years` : o.frequency === 'monthly' ? 'Every month' : 'Every year';
  return [every, startText(o, people), endText(o, people)].filter(Boolean).join(' ');
}

function stepFromText(s: Outgoing['steps'][number], o: Outgoing, people: Person[]): string {
  if (s.fromKind === 'retirement') return 'at retirement';
  if (s.fromKind === 'tax_year') return `from ${s.fromTaxYear != null ? taxYearLabel(s.fromTaxYear) : 'a year not set'}`;
  const who = !o.personId ? firstName(s.personId, people) : null;
  return `from ${s.fromAge}${who ? ` (${who})` : ''}`;
}

/** The board's "Changes": its steps, what's kept after a death, a gift's treatment, or "No change". */
export function changeText(o: Outgoing, people: Person[]): string {
  if (o.gift) return o.gift.treatment === 'pet' ? 'A gift: starts the seven-year clock' : o.gift.treatment === 'normal_expenditure' ? 'Counts as regular gifts from income for IHT' : 'Within the annual exemption';
  const parts: string[] = [];
  if (o.kind === 'repeating') parts.push(`About ${formatPounds(yearlyAmount(o))} a year on average`);
  if (o.steps.length > 0) {
    const [first, ...rest] = o.steps;
    const verb = first.amount < o.amount ? 'Falls' : first.amount > o.amount ? 'Rises' : 'Stays';
    parts.push([`${verb} to ${formatPounds(first.amount)} ${stepFromText(first, o, people)}`, ...rest.map((s) => `${formatPounds(s.amount)} ${stepFromText(s, o, people)}`)].join(', '));
  }
  if (o.survivorShare != null && o.survivorShare < 1) parts.push(`Falls ${pct(1 - o.survivorShare)} after a death`);
  if (o.kind === 'one_off' && parts.length === 0) return 'One-off';
  return parts.length ? parts.join('; ') : 'No change';
}

/** The card's tags: its steps ("£9,000 from retirement"), what's kept after a death, or a gift's treatment. */
export function spendingTags(o: Outgoing, people: Person[]): string[] {
  if (o.gift) return [GIFT_TREATMENT_LABELS[o.gift.treatment]];
  const tags = o.steps.map((s) => `${formatPounds(s.amount)} ${stepFromText(s, o, people)}`);
  if (o.survivorShare != null && o.survivorShare < 1) tags.push(`Falls ${pct(1 - o.survivorShare)} after a death`);
  return tags;
}

/** The card's line under the name: "Living costs · joint · CPI" or "Asset purchases · every 6 years until age 75". */
export function spendingSub(o: Outgoing, people: Person[]): string {
  const cat = OUTGOING_CATEGORY_LABELS[o.category];
  if (o.frequency === 'once') return `${cat} · ${whenText(o, people).toLowerCase()}`;
  if (o.kind === 'repeating') return `${cat} · ${whenText(o, people).replace(/^Every/, 'every')}`;
  return `${cat} · ${payerText(o, people)} · ${risesText(o)}`;
}

/** The card's figure: "£9,600 a year", "£500 a month", "£25,000" (each time), "£50,000" (once). */
export function spendingValue(o: Outgoing): string {
  if (o.frequency === 'monthly') return `${formatPounds(o.amount)} a month`;
  if (o.frequency === 'annual' && o.kind !== 'repeating') return `${formatPounds(o.amount)} a year`;
  return formatPounds(o.amount);
}

/** The cards' two groups, as the board: essential, then discretionary, each with its total a year. */
export function spendingGroups(items: Outgoing[]): { name: 'Essential' | 'Discretionary'; items: Outgoing[]; total: number }[] {
  return (['Essential', 'Discretionary'] as const)
    .map((name) => {
      const list = items.filter((o) => o.isEssential === (name === 'Essential'));
      return { name, items: list, total: list.reduce((t, o) => t + yearlyAmount(o), 0) };
    })
    .filter((g) => g.items.length > 0);
}

// ------------------------------------------------------------------ the figures, from the projection

/** A scenario's changes to spending, from its events. */
export function spendingChanges(events: ScenarioEvent[], scenarioId: string): SpendingChangeFacts[] {
  const out: SpendingChangeFacts[] = [];
  for (const e of events) {
    if (e.scenarioId !== scenarioId || e.eventType !== 'spending_change' || !e.outgoingId) continue;
    const r = eventParams(e);
    if (r.ok && r.eventType === 'spending_change') out.push({ eventId: e.id, outgoingId: e.outgoingId, change: r.params.change, amount: r.params.amount, taxYear: e.triggerValue ?? null });
  }
  return out;
}

export interface SpendingTimeline {
  years: number[];
  ctx: SpendingContext;
  /** Money of `year` → today's money. */
  real: (year: number, amount: number) => number;
  /** The first year both (or the one) client has retired; null with no clients. */
  retirementYear: number | null;
}

/**
 * The open scenario's years, who's alive, their ages and retirement, and its CPI and RPI, from its projection. Without
 * a projection: the case's first year, everyone alive, ages unknown, nothing rising.
 */
export function spendingTimeline(projection: Projection | null, clients: Person[], firstYear: number): SpendingTimeline {
  const years = projection?.years.map((y) => y.year) ?? [firstYear];
  const at = new Map(projection?.years.map((y) => [y.year, y]) ?? []);
  const person = (id: string, year: number) => at.get(year)?.people.find((p) => p.personId === id);
  const retired = projection?.retirementYears ?? {};
  const base = years[0];
  const ctx: SpendingContext = {
    base,
    rates: (key, y) => {
      const e = at.get(y)?.economic;
      return e ? (key === 'economic.rpi' ? e.rpi : key === 'economic.cpi' ? e.cpi : 0) : 0;
    },
    clientIds: clients.map((p) => p.id),
    ageOf: (id, y) => person(id, y)?.age ?? null,
    finalYear: (id) => {
      if (!projection) return null;
      const alive = projection.years.filter((y) => y.people.some((p) => p.personId === id && p.alive));
      const last = alive.at(-1)?.year ?? null;
      return last != null && last < years[years.length - 1] ? last : null;
    },
    retirementYear: (id) => retired[id] ?? base,
    alive: (id, y) => (projection ? person(id, y)?.alive ?? false : true),
  };
  const ids = clients.map((p) => p.id);
  const retirementYear = ids.length ? Math.max(...ids.map((id) => retired[id] ?? base)) : null;
  const real = (y: number, amount: number) => amount / (at.get(y)?.cpiIndex ?? 1);
  return { years, ctx, real, retirementYear };
}

/** What the item costs in a typical year from `year`, in today's money: its steps, deaths and the scenario's changes applied. */
export function yearlyAt(o: Outgoing, year: number, changes: SpendingChangeFacts[], t: SpendingTimeline): number {
  if (o.frequency === 'once') return 0;
  // a repeating purchase spread over its years: priced as a yearly item of its average
  const typical: Outgoing = o.kind === 'repeating' ? { ...o, kind: 'regular', everyYears: null } : o;
  const scale = o.kind === 'repeating' ? 1 / (o.everyYears ?? 1) : 1;
  const spread = o.kind === 'repeating'
    ? { ...typical, amount: o.amount * scale, steps: o.steps.map((s) => ({ ...s, amount: s.amount * scale })) }
    : typical;
  const mine = changes.filter((c) => c.outgoingId === o.id).map((c) => (c.amount != null && o.kind === 'repeating' ? { ...c, amount: c.amount * scale } : c));
  return t.real(year, spendingSchedule(spread, mine, [year], t.ctx).get(year)?.amount ?? 0);
}

/** Each year's spending in today's money (one-offs included), for the charts: every item's own payments. */
export function scheduleOf(o: Outgoing, changes: SpendingChangeFacts[], t: SpendingTimeline): Map<number, number> {
  const out = new Map<number, number>();
  for (const [y, item] of spendingSchedule(o, changes.filter((c) => c.outgoingId === o.id), t.years, t.ctx)) out.set(y, t.real(y, item.amount));
  return out;
}

export interface SpendingFigures {
  firstYear: number;
  now: number;
  essentialNow: number;
  retirementYear: number | null;
  inRetirement: number | null;
  byCategory: { category: OutgoingCategory; label: string; amount: number }[];
  /** Each projected year, essential and discretionary, in today's money. */
  years: { year: number; essential: number; discretionary: number }[];
}

/** The board's tiles and charts, for the open scenario. */
export function spendingFigures(items: Outgoing[], changes: SpendingChangeFacts[], t: SpendingTimeline): SpendingFigures {
  const firstYear = t.years[0];
  const at = (y: number, f: (o: Outgoing) => boolean = () => true) => items.filter(f).reduce((s, o) => s + yearlyAt(o, y, changes, t), 0);
  const schedules = items.map((o) => ({ o, s: scheduleOf(o, changes, t) }));
  const retirementYear = t.retirementYear != null && t.retirementYear > firstYear ? t.retirementYear : null;
  return {
    firstYear,
    now: at(firstYear),
    essentialNow: at(firstYear, (o) => o.isEssential),
    retirementYear,
    inRetirement: retirementYear != null ? at(retirementYear) : null,
    byCategory: OUTGOING_CATEGORIES.map((category) => ({ category, label: OUTGOING_CATEGORY_LABELS[category], amount: at(firstYear, (o) => o.category === category) }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount),
    years: t.years.map((year) => ({
      year,
      essential: schedules.filter((x) => x.o.isEssential).reduce((s, x) => s + (x.s.get(year) ?? 0), 0),
      discretionary: schedules.filter((x) => !x.o.isEssential).reduce((s, x) => s + (x.s.get(year) ?? 0), 0),
    })),
  };
}

/** A scenario's change, for the "Different in a scenario" list: "Holidays £10,000 a year from 2039/40". */
export function changeLine(o: Outgoing, c: SpendingChangeFacts): string {
  const from = c.taxYear != null ? taxYearLabel(c.taxYear) : '';
  switch (c.change) {
    case 'amount': {
      const per = o.frequency === 'monthly' ? ' a month' : o.frequency === 'annual' && o.kind !== 'repeating' ? ' a year' : ' each time';
      return `${o.description} ${formatPounds(c.amount ?? 0)}${o.frequency === 'once' ? '' : per} from ${from}`;
    }
    case 'later_start': return `${o.description} starts in ${from}`;
    case 'earlier_stop': return `${o.description} stops from ${from}`;
    case 'left_out': return `${o.description} ${SPENDING_CHANGE_LABELS.left_out.toLowerCase()}`;
  }
}

// ------------------------------------------------------------------ the Add spending page

/** A quick start on step 1, as the AddSpending board: its group, its form and the values it starts with. */
export interface QuickStart {
  id: string;
  group: 'Every year' | 'Every few years' | 'Once' | 'Gifts';
  label: string;
  desc: string;
  kind: OutgoingKind;
  preset: SpendingPreset;
}

/** A new item's starting values. Years are offsets from the case's first tax year (the board's are for 2026/27). */
export interface SpendingPreset {
  description?: string;
  category?: OutgoingCategory;
  isEssential?: boolean;
  amount?: number;
  everyYears?: number;
  startIn?: number;
  endIn?: number;
  /** A gift paid each year, not once. */
  yearly?: boolean;
  treatment?: GiftTreatment;
  /** A one-off at retirement (the board's "Often at retirement"). */
  atRetirement?: boolean;
}

export const QUICK_START_GROUPS: QuickStart['group'][] = ['Every year', 'Every few years', 'Once', 'Gifts'];

export const QUICK_STARTS: QuickStart[] = [
  { id: 'bills', group: 'Every year', label: 'Household bills', desc: 'Energy, council tax, insurance', kind: 'regular', preset: { description: 'Household bills', category: 'housing', isEssential: true, amount: 6000 } },
  { id: 'food', group: 'Every year', label: 'Food and groceries', desc: 'Usually falls after a death', kind: 'regular', preset: { description: 'Food and groceries', category: 'living_costs', isEssential: true, amount: 9600 } },
  { id: 'hols', group: 'Every year', label: 'Holidays', desc: 'Often higher early in retirement', kind: 'regular', preset: { description: 'Holidays', category: 'living_costs', isEssential: false, amount: 8000 } },
  { id: 'leis', group: 'Every year', label: 'Hobbies and leisure', desc: 'Clubs, eating out, subscriptions', kind: 'regular', preset: { description: 'Hobbies and leisure', category: 'living_costs', isEssential: false, amount: 3000 } },
  { id: 'school', group: 'Every year', label: 'School or university fees', desc: 'For a set number of years', kind: 'regular', preset: { description: 'University support', category: 'gifts_support', isEssential: true, amount: 6000, startIn: 2, endIn: 4 } },
  { id: 'fees', group: 'Every year', label: 'Adviser and other fees', desc: 'Ongoing advice, accountancy', kind: 'regular', preset: { description: 'Ongoing advice fee', category: 'professional_fees', isEssential: true, amount: 2400 } },
  { id: 'rego', group: 'Every year', label: 'Something else', desc: 'Any regular cost', kind: 'regular', preset: {} },
  { id: 'car', group: 'Every few years', label: 'Replace the car', desc: 'Every 6 years, say', kind: 'repeating', preset: { description: 'Replace the car', category: 'asset_purchases', isEssential: true, amount: 25000, everyYears: 6 } },
  { id: 'maint', group: 'Every few years', label: 'Home maintenance', desc: 'Roof, boiler, decorating', kind: 'repeating', preset: { description: 'Big home repairs', category: 'housing', isEssential: true, amount: 8000, everyYears: 5 } },
  { id: 'repo', group: 'Every few years', label: 'Something else', desc: 'Any cost that repeats', kind: 'repeating', preset: {} },
  { id: 'kit', group: 'Once', label: 'Home improvements', desc: 'Kitchen, extension', kind: 'one_off', preset: { description: 'Kitchen and bathroom', category: 'housing', isEssential: false, amount: 20000, startIn: 1 } },
  { id: 'wed', group: 'Once', label: 'A wedding', desc: 'Their own or a child’s', kind: 'one_off', preset: { description: 'A wedding', category: 'gifts_support', isEssential: false, amount: 15000, startIn: 4 } },
  { id: 'trip', group: 'Once', label: 'A big trip', desc: 'Often at retirement', kind: 'one_off', preset: { description: 'Retirement trip', category: 'living_costs', isEssential: false, amount: 12000, atRetirement: true } },
  { id: 'oneo', group: 'Once', label: 'Something else', desc: 'Any one-off cost', kind: 'one_off', preset: {} },
  { id: 'gift', group: 'Gifts', label: 'A gift', desc: 'Starts a seven-year clock for inheritance tax', kind: 'gift', preset: { description: 'A gift', category: 'gifts_support', isEssential: false, amount: 50000, treatment: 'pet' } },
  { id: 'giftr', group: 'Gifts', label: 'Regular gifts from income', desc: 'Exempt while there’s a surplus', kind: 'gift', preset: { description: 'Regular gifts', category: 'gifts_support', isEssential: false, amount: 3600, yearly: true, treatment: 'normal_expenditure' } },
];

/** What step 1 points elsewhere, as the board. */
export const SPENDING_ELSEWHERE: { label: string; desc: string; section: 'liabilities' | 'stress-tests' }[] = [
  { label: 'Mortgage or loan payments', desc: 'Come from the debt on Liabilities', section: 'liabilities' },
  { label: 'Long-term care', desc: 'Tested as a stress test, or added here as regular spending from an age', section: 'stress-tests' },
];

/** The preview's "Where it will show", for what's true today (gifts' inheritance tax arrives in Phase 8). */
export function whereItShows(o: Pick<Outgoing, 'kind' | 'isEssential' | 'survivorShare' | 'frequency' | 'startTaxYear'> & { gift: Outgoing['gift'] }): string[] {
  if (o.kind === 'gift') {
    return [
      `Cash flow: spending${o.frequency === 'once' && o.startTaxYear != null ? `, in ${taxYearLabel(o.startTaxYear)}` : ', each year'}`,
      'Year drill-down › Outflows',
      o.gift?.treatment === 'pet'
        ? 'Inheritance tax: a seven-year clock, from Phase 8'
        : o.gift?.treatment === 'normal_expenditure' ? 'Inheritance tax: exempt in years with a surplus, from Phase 8' : 'Inheritance tax: the annual exemption, from Phase 8',
    ];
  }
  return [
    `${o.isEssential ? 'Essential' : 'Discretionary'} spending on Cash flow and Spending`,
    'Year drill-down › Outflows',
    ...(o.survivorShare != null ? [`After a death: ${pct(o.survivorShare)} for the survivor`] : []),
  ];
}
