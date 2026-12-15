// Sharing a year's shortfall between the plans (FAT-113, FAT-114; docs/cashflow/shortfall-rules.md §2 to §6).
//
// Given what's still to pay, net, and what each plan can give, this works through the strategy's steps (or the
// scenario's custom list) in order. Within a step it takes from each plan in the tie-break order, up to the step's
// limit, before the next plan. Each plan's net per £1 drawn is an estimate from the last run's tax; the projection
// runs again with the draws, and the need is corrected by what was still short or too much, until the year settles
// to the penny (see projection/funding.ts). Pure: every figure comes in.

import { equalisesPensions, strategySteps, type FundingLimit, type FundingPlanKind, type FundingStep, type FundingStrategy } from './strategies.js';
import type { FundingStepTaken } from './types.js';

const PENNY = 0.005; // not-config(not a tax figure): half a penny, a rounding tolerance

/** A plan the engine can draw on this year, with what it can give before any automatic draw. */
export interface FundingCandidate {
  /** The plan's id in the facts (cash account, DC pension, investment or bond). */
  planId: string;
  kind: FundingPlanKind;
  name: string;
  /** Owners and their shares; a pension has one. */
  owners: readonly { personId: string; share: number }[];
  /** The most "all of it" can take, gross: what's above its floor, after the scenario's own withdrawals. */
  available: number;
  /** A cash account's money below its floor, for when floors are given up (§8). */
  belowFloor?: number;
  /** Pensions: the crystallised money (all taxable) and then the uncrystallised (a quarter tax-free while the Lump Sum Allowance lasts). */
  pension?: { crystallised: number; uncrystallised: number; taxFreeShare: number };
  /** General accounts: the share of a sale that's gain (0 for a loss or no gain). */
  gainShare?: number;
  /** General accounts and ISAs: this year's yield, which "natural income only" can pay out instead of reinvesting. */
  yieldIncome?: number;
  /** Bonds: the 5% allowance still unused, and the share of a withdrawal above it that's gain. */
  bond?: { allowance: number; gainShare: number };
}

/** What a person's year looks like without the automatic draws: for the limits and the net per £1. */
export interface FundingPerson {
  personId: string;
  /** Taxable income other than the automatic pension draws. */
  otherTaxable: number;
  /** Their personal allowance this year (after any taper). */
  personalAllowance: number;
  /** Where the basic rate band ends, in taxable income (the allowance plus the band). */
  basicRateTop: number;
  /** Income tax on the next £1 of taxable income above `otherTaxable`, at each band edge: [from, rate]. */
  rates: readonly (readonly [number, number])[];
  /** Annual exempt amount left after their other gains. */
  aeaLeft: number;
  /** Capital gains tax on the next £1 of gain above the exempt amount. */
  cgtRate: number;
  /** Their own shortfall this year, which puts their plans first (§3). */
  shortfall: number;
}

/** One line of the order: a plan with how much that line can take. */
export interface FundingLine {
  candidate: FundingCandidate;
  limit: FundingLimit;
}

/** What to take from a plan this year. */
export interface FundingDraw {
  planId: string;
  kind: FundingPlanKind;
  /** Sold, withdrawn or (pensions) paid out, gross. */
  gross: number;
  /** General accounts and ISAs: yield paid out instead of reinvested. */
  yieldTaken: number;
  /** Cash accounts: taken from below the floor. */
  belowFloor: number;
}

/** The plans in the tie-break order (§3): the person with the larger shortfall first, joint plans with their first owner, then by name. */
export function tieBreak(candidates: readonly FundingCandidate[], people: readonly FundingPerson[]): FundingCandidate[] {
  const rank = new Map([...people].sort((a, b) => b.shortfall - a.shortfall || a.personId.localeCompare(b.personId)).map((p, i) => [p.personId, i]));
  const of = (c: FundingCandidate) => Math.min(...c.owners.map((o) => rank.get(o.personId) ?? Number.MAX_SAFE_INTEGER));
  return [...candidates].sort((a, b) => of(a) - of(b) || a.name.localeCompare(b.name) || a.planId.localeCompare(b.planId));
}

/** The order for a strategy: each step's plans in the tie-break order. */
export function orderFor(strategy: Exclude<FundingStrategy, 'custom'>, candidates: readonly FundingCandidate[], people: readonly FundingPerson[]): FundingLine[] {
  const sorted = tieBreak(candidates, people);
  return strategySteps(strategy).flatMap((st: FundingStep) => sorted.filter((c) => c.kind === st.kind).map((candidate) => ({ candidate, limit: st.limit })));
}

/**
 * The order for a custom list: its lines, for the plans that can be drawn; then any plan that can be drawn but isn't on
 * the list (added to the case since, or no longer held back), all of it, in the tie-break order. With no list yet,
 * Custom starts from the Standard order (the tax_efficient steps), so there is always something to reorder.
 */
export function orderForCustom(list: readonly { planId: string; limit: FundingLimit }[], candidates: readonly FundingCandidate[], people: readonly FundingPerson[]): FundingLine[] {
  if (list.length === 0) return orderFor('tax_efficient', candidates, people);
  const byId = new Map(candidates.map((c) => [c.planId, c]));
  const listed = list.flatMap((l) => { const c = byId.get(l.planId); return c ? [{ candidate: c, limit: l.limit }] : []; });
  const onList = new Set(list.map((l) => l.planId));
  return [...listed, ...tieBreak(candidates.filter((c) => !onList.has(c.planId)), people).map((candidate) => ({ candidate, limit: 'all' as const }))];
}

/** Income tax on the next £1 at a taxable income. */
const rateAt = (p: FundingPerson, income: number) => {
  let r = 0;
  for (const [from, rate] of p.rates) if (income >= from - PENNY) r = rate;
  return r;
};

interface PersonDrawn { taxable: number; gains: number }

/**
 * Shares `need` (net) between the lines in order. Returns each plan's draws; `left` is what no line could pay.
 * Equalised shares each pension line's draws between a couple so their taxable incomes are as even as possible.
 */
export function allocate(
  need: number, lines: readonly FundingLine[], people: readonly FundingPerson[], strategy: FundingStrategy,
): { draws: FundingDraw[]; left: number; steps: FundingStepTaken[] } {
  const draws = new Map<string, FundingDraw>();
  /** Each line's step as taken (FAT-116), for the year's working; and the net each pension line raised. */
  const steps: FundingStepTaken[] = [];
  const netOf = new Map<FundingLine, number>();
  const drawOf = (c: FundingCandidate) => {
    let d = draws.get(c.planId);
    if (!d) draws.set(c.planId, (d = { planId: c.planId, kind: c.kind, gross: 0, yieldTaken: 0, belowFloor: 0 }));
    return d;
  };
  const byPerson = new Map(people.map((p) => [p.personId, p]));
  const drawn = new Map<string, PersonDrawn>(people.map((p) => [p.personId, { taxable: 0, gains: 0 }]));
  const drawnBy = (personId: string) => {
    let pd = drawn.get(personId);
    if (!pd) drawn.set(personId, (pd = { taxable: 0, gains: 0 }));
    return pd;
  };
  let left = need;

  /** A pension's taxable and gross for its next £1 of gross: crystallised first. */
  const pensionTake = (c: FundingCandidate, d: FundingDraw, taxableRoom: number, netWanted: number) => {
    const p = byPerson.get(c.owners[0].personId);
    const pd = drawn.get(c.owners[0].personId);
    const pen = c.pension!;
    let gross = 0;
    let net = 0;
    let taxable = 0;
    // crystallised: all taxable; then uncrystallised: a share tax-free
    const parts: [number, number][] = [
      [Math.max(0, pen.crystallised - d.gross), 1],
      [Math.max(0, pen.uncrystallised - Math.max(0, d.gross - pen.crystallised)), 1 - pen.taxFreeShare],
    ];
    for (const [room, taxShare] of parts) {
      let partRoom = Math.min(room, c.available - d.gross - gross);
      while (partRoom > PENNY && netWanted - net > PENNY && (taxShare === 0 || taxableRoom - taxable > PENNY)) {
        const income = (p?.otherTaxable ?? 0) + (pd?.taxable ?? 0) + taxable;
        const rate = p ? rateAt(p, income) : 0;
        // up to the next band edge, so each slice has one rate
        const edge = p ? p.rates.map(([from]) => from).find((from) => from > income + PENNY) : undefined;
        const toEdge = edge != null && taxShare > 0 ? (edge - income) / taxShare : Number.POSITIVE_INFINITY;
        const toLimit = taxShare > 0 ? (taxableRoom - taxable) / taxShare : Number.POSITIVE_INFINITY;
        const perPound = 1 - taxShare * rate;
        const toNeed = perPound > 0 ? (netWanted - net) / perPound : Number.POSITIVE_INFINITY;
        const g = Math.min(partRoom, toEdge, toLimit, toNeed);
        if (!(g > 0)) break;
        gross += g;
        net += g * perPound;
        taxable += g * taxShare;
        partRoom -= g;
      }
    }
    return { gross, net, taxable };
  };

  const pensionLine = (line: FundingLine, wanted: number) => {
    const c = line.candidate;
    const p = byPerson.get(c.owners[0].personId);
    const pd = drawnBy(c.owners[0].personId);
    const d = drawOf(c);
    const top = !p ? Number.POSITIVE_INFINITY : line.limit === 'personalAllowance' ? p.personalAllowance : line.limit === 'basicRate' ? p.basicRateTop : Number.POSITIVE_INFINITY;
    const room = Math.max(0, top - (p?.otherTaxable ?? 0) - pd.taxable);
    const t = pensionTake(c, d, room, wanted);
    d.gross += t.gross;
    pd.taxable += t.taxable;
    netOf.set(line, (netOf.get(line) ?? 0) + t.net);
    return t.net;
  };

  /** What a line has taken so far, to record its step once it's done. */
  const before = (l: FundingLine) => {
    const d = drawOf(l.candidate);
    return { gross: d.gross, yieldTaken: d.yieldTaken, taxable: drawn.get(l.candidate.owners[0]?.personId ?? '')?.taxable ?? 0, left };
  };
  const record = (l: FundingLine, b: ReturnType<typeof before>, net: number) => {
    const c = l.candidate;
    const d = drawOf(c);
    const gross = d.gross - b.gross;
    const yieldTaken = d.yieldTaken - b.yieldTaken;
    steps.push({
      planId: c.planId, kind: c.kind, name: c.name, owners: c.owners.map((o) => o.personId), limit: l.limit, gross, net,
      ...(gross <= PENNY && yieldTaken <= PENNY && (l.limit === 'naturalIncome' ? Math.max(0, (c.yieldIncome ?? 0) - b.yieldTaken) : Math.max(0, c.available - b.gross)) <= PENNY ? { empty: true } : {}),
      ...(yieldTaken > PENNY ? { yieldTaken } : {}),
      ...(c.kind === 'pension' ? { taxable: (drawn.get(c.owners[0].personId)?.taxable ?? 0) - b.taxable } : {}),
      ...(c.kind === 'gia' && gross > PENNY ? { gain: gross * (c.gainShare ?? 0) } : {}),
      ...(c.kind === 'bond' && gross > PENNY ? { gain: Math.max(0, gross - Math.max(0, (c.bond?.allowance ?? 0) - (d.gross - gross))) * (c.bond?.gainShare ?? 0) } : {}),
    });
  };

  for (let i = 0; i < lines.length && left > PENNY; i++) {
    const line = lines[i];
    const c = line.candidate;
    if (c.kind === 'pension' && equalisesPensions(strategy)) {
      // the run of pension lines with this limit: shared so the two incomes are as even as possible
      const run: FundingLine[] = [];
      while (i < lines.length && lines[i].candidate.kind === 'pension' && lines[i].limit === line.limit) run.push(lines[i++]);
      i--;
      const at = run.map(before);
      left -= equalise(run, left);
      run.forEach((l, j) => record(l, at[j], netOf.get(l) ?? 0));
      continue;
    }
    const at = before(line);
    step(line);
    record(line, at, at.left - left);
  }

  /** Takes what one line can, towards what's left. */
  function step(line: FundingLine) {
    const c = line.candidate;
    const d = drawOf(c);
    const roomAll = Math.max(0, c.available - d.gross);
    if (roomAll <= PENNY && line.limit !== 'naturalIncome') return;
    switch (c.kind) {
      case 'cash': {
        const g = Math.min(roomAll, left);
        d.gross += g;
        left -= g;
        break;
      }
      case 'isa': {
        if (line.limit === 'naturalIncome') {
          const g = Math.min(Math.max(0, (c.yieldIncome ?? 0) - d.yieldTaken), left);
          d.yieldTaken += g;
          left -= g;
        } else {
          const g = Math.min(roomAll, left);
          d.gross += g;
          left -= g;
        }
        break;
      }
      case 'gia': {
        if (line.limit === 'naturalIncome') {
          // already taxed as dividends whether paid out or not: paying it out costs no more tax
          const g = Math.min(Math.max(0, (c.yieldIncome ?? 0) - d.yieldTaken), left);
          d.yieldTaken += g;
          left -= g;
          break;
        }
        const gainShare = c.gainShare ?? 0;
        // each owner's share of the gain against their exempt amount; the step's net per £1 from the first owner's rate
        const owners = c.owners.map((o) => ({ o, p: byPerson.get(o.personId), pd: drawn.get(o.personId) }));
        const aeaRoom = (o: (typeof owners)[number]) => Math.max(0, (o.p?.aeaLeft ?? 0) - (o.pd?.gains ?? 0));
        let room = roomAll;
        if (line.limit === 'cgtExempt') {
          room = gainShare <= 0 ? roomAll : Math.min(roomAll, ...owners.map((o) => aeaRoom(o) / (gainShare * o.o.share)));
        }
        // in slices, each with one rate: up to the next owner's exempt amount running out, tax-free for those with some
        // left (FAT-117: a sale that starts within the exempt amount and goes past it is taxed on the part past it)
        for (let slice = 0; slice <= owners.length && room > PENNY && left > PENNY; slice++) {
          const taxPerPound = gainShare <= 0 ? 0 : owners.reduce((t, o) => t + (aeaRoom(o) > PENNY ? 0 : gainShare * o.o.share * (o.p?.cgtRate ?? 0)), 0);
          const perPound = 1 - taxPerPound;
          const edges = gainShare <= 0 ? [] : owners.filter((o) => aeaRoom(o) > PENNY).map((o) => aeaRoom(o) / (gainShare * o.o.share));
          const g = Math.min(room, ...edges, perPound > 0 ? left / perPound : room);
          if (!(g > 0)) break;
          d.gross += g;
          for (const o of owners) if (o.pd) o.pd.gains += g * gainShare * o.o.share;
          left -= g * perPound;
          room -= g;
        }
        break;
      }
      case 'bond': {
        const b = c.bond ?? { allowance: 0, gainShare: 0 };
        const within = Math.max(0, b.allowance - d.gross);
        let g: number;
        let net: number;
        if (line.limit === 'bondAllowance' || within > PENNY) {
          g = Math.min(roomAll, within, left);
          net = g;
        } else {
          // above the allowance: the gain is taxed on the owners as savings income, at their rate on top
          const tax = c.owners.reduce((t, o) => {
            const p = byPerson.get(o.personId);
            const pd = drawn.get(o.personId);
            return t + (p ? b.gainShare * o.share * rateAt(p, p.otherTaxable + (pd?.taxable ?? 0)) : 0);
          }, 0);
          const perPound = 1 - tax;
          g = Math.min(roomAll, perPound > 0 ? left / perPound : roomAll);
          net = g * perPound;
          for (const o of c.owners) { const pd = drawn.get(o.personId); if (pd) pd.taxable += g * b.gainShare * o.share; }
        }
        d.gross += g;
        left -= net;
        break;
      }
      case 'pension':
        left -= pensionLine(line, left);
        break;
    }
  }

  /** Pension lines of one limit for an Equalised couple: the lower income first, then both evenly. Returns the net. */
  function equalise(run: readonly FundingLine[], wanted: number): number {
    const income = (l: FundingLine) => (byPerson.get(l.candidate.owners[0].personId)?.otherTaxable ?? 0) + (drawn.get(l.candidate.owners[0].personId)?.taxable ?? 0);
    const roomFor = (l: FundingLine) => {
      const p = byPerson.get(l.candidate.owners[0].personId);
      const top = !p ? Number.POSITIVE_INFINITY : l.limit === 'personalAllowance' ? p.personalAllowance : l.limit === 'basicRate' ? p.basicRateTop : Number.POSITIVE_INFINITY;
      return top - income(l);
    };
    let got = 0;
    for (let guard = 0; guard < 100 && wanted - got > PENNY; guard++) { // not-config: a limit on the work
      const open = run.filter((l) => roomFor(l) > PENNY && pensionTake(l.candidate, drawOf(l.candidate), roomFor(l), Number.POSITIVE_INFINITY).gross > PENNY);
      if (open.length === 0) break;
      const lowest = Math.min(...open.map(income));
      // level to the penny (FAT-117): each slice closes most of the gap, so a few rounds get there
      const low = open.filter((l) => income(l) <= lowest + PENNY);
      const higher = open.filter((l) => income(l) > lowest + PENNY).map(income);
      const even = (wanted - got) / low.length;
      // the lower income takes until it reaches the next one up (about that much, net); once level, they share evenly
      const slice = higher.length > 0 ? Math.min(Math.min(...higher) - lowest, even) : even;
      let moved = 0;
      for (const l of low) {
        const net = pensionLine(l, Math.min(slice, wanted - got));
        got += net;
        moved += net;
      }
      if (moved <= PENNY) break;
    }
    return got;
  }

  // cash below its floors, when nothing else can pay (§8): the caller decides whether floors are given up
  return { draws: [...draws.values()].filter((d) => d.gross > PENNY || d.yieldTaken > PENNY), left: Math.max(0, left), steps };
}
