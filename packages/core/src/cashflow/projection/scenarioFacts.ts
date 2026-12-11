// FAT-172: a scenario can create plans (assets.scenario_id). Only that scenario sees them, so before a projection the
// other scenarios' plans are dropped, with the contributions and VCT, EIS and SEIS subscriptions that point at them.

/** A plan in the case's facts: the case's own (no scenario), or one a scenario created. */
interface Plan {
  id: string;
  scenarioId?: string | null;
}

interface PlanFacts {
  dcPensions?: readonly Plan[];
  cashAccounts?: readonly Plan[];
  investments?: readonly Plan[];
  bonds?: readonly Plan[];
  contributions?: readonly { assetId: string | null }[];
  subscriptionLots?: readonly { assetId: string }[];
}

/** The facts a scenario sees: the case's plans and its own, never another scenario's (nor anything paid into them). */
export function scenarioFacts<F extends PlanFacts>(facts: F, scenarioId: string): F {
  const seen = (p: Plan) => p.scenarioId == null || p.scenarioId === scenarioId;
  const dropped = new Set(
    [...(facts.dcPensions ?? []), ...(facts.cashAccounts ?? []), ...(facts.investments ?? []), ...(facts.bonds ?? [])].filter((p) => !seen(p)).map((p) => p.id),
  );
  if (dropped.size === 0) return facts;
  const keep = <T extends Plan>(xs: readonly T[] | undefined) => xs?.filter(seen);
  return {
    ...facts,
    ...(facts.dcPensions && { dcPensions: keep(facts.dcPensions) }),
    ...(facts.cashAccounts && { cashAccounts: keep(facts.cashAccounts) }),
    ...(facts.investments && { investments: keep(facts.investments) }),
    ...(facts.bonds && { bonds: keep(facts.bonds) }),
    ...(facts.contributions && { contributions: facts.contributions.filter((c) => c.assetId == null || !dropped.has(c.assetId)) }),
    ...(facts.subscriptionLots && { subscriptionLots: facts.subscriptionLots.filter((l) => !dropped.has(l.assetId)) }),
  };
}
