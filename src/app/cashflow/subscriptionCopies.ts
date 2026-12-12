// A VCT, EIS or SEIS subscription in several scenarios (FAT-187): one event in each scenario ticked. The Contributions
// list shows copies that match as one row, and its form saves the changes to each. No components here, so Vite can hot-reload.

import { isInvestmentSubscription, type ScenarioEvent, type ScenarioEventSave } from '@calc/core/cashflow';

export interface CopyGroup {
  /** What the copies share: the holding, first year and terms. */
  key: string;
  events: ScenarioEvent[];
  /** The scenarios the copies are in, in the scenarios' order. */
  scenarioIds: string[];
}

/** What makes two copies the same subscription. */
const keyOf = (e: Pick<ScenarioEvent, 'investmentId' | 'triggerValue' | 'params'>) => {
  const p = (e.params ?? {}) as Record<string, unknown>;
  return JSON.stringify([e.investmentId, e.triggerValue, p.amount ?? null, p.endTaxYear ?? null, p.increase ?? null, p.increaseRate ?? null, Boolean(p.carryBack)]);
};

/** The case's subscriptions, matching copies together: never two from one scenario in a group. */
export function groupCopies(events: readonly ScenarioEvent[], scenarios: readonly { id: string }[]): CopyGroup[] {
  const order = new Map(scenarios.map((s, n) => [s.id, n]));
  const groups: CopyGroup[] = [];
  for (const e of events) {
    if (!isInvestmentSubscription(e.eventType)) continue;
    const key = keyOf(e);
    const g = groups.find((x) => x.key === key && !x.scenarioIds.includes(e.scenarioId));
    if (g) {
      g.events.push(e);
      g.scenarioIds.push(e.scenarioId);
    } else groups.push({ key, events: [e], scenarioIds: [e.scenarioId] });
  }
  for (const g of groups) g.scenarioIds.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  return groups;
}

export type CopyChanges =
  | { ok: true; save: [string | null, ScenarioEventSave][]; remove: string[] }
  | { ok: false; error: string };

/**
 * What saving the form does: each ticked scenario's copy is updated, or added if it has none (unless the scenario
 * already has one the same), and the copies in unticked scenarios are deleted. No ticks is refused.
 */
export function copyChanges(
  group: CopyGroup | null, ticked: readonly string[], values: Omit<ScenarioEventSave, 'scenarioId'>, events: readonly ScenarioEvent[],
): CopyChanges {
  if (ticked.length === 0) return { ok: false, error: 'Tick at least one scenario' };
  const mine = group?.events ?? [];
  const key = keyOf(values as Pick<ScenarioEvent, 'investmentId' | 'triggerValue' | 'params'>);
  const save: [string | null, ScenarioEventSave][] = [];
  for (const scenarioId of ticked) {
    const copy = mine.find((e) => e.scenarioId === scenarioId);
    if (copy) save.push([copy.id, { ...values, scenarioId } as ScenarioEventSave]);
    else if (!events.some((e) => e.scenarioId === scenarioId && !mine.includes(e) && isInvestmentSubscription(e.eventType) && keyOf(e) === key)) {
      save.push([null, { ...values, scenarioId } as ScenarioEventSave]);
    }
  }
  return { ok: true, save, remove: mine.filter((e) => !ticked.includes(e.scenarioId)).map((e) => e.id) };
}
