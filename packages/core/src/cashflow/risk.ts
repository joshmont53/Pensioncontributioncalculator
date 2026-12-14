// FAT-171: risk levels. Each investment and DC pension has a risk level from 1
// (very cautious) to 7 (very adventurous). Unless it has its own growth rate, it
// grows at its level's rate, a setting (economic.riskReturn1 to 7) with per-year
// overrides like every rate. Each client has an attitude to risk on the same
// scale; a plan above its owner's (a joint plan: the more cautious owner's) is
// flagged. The same levels will drive Monte Carlo and the market shock (FAT-181).

export const RISK_LEVELS = [1, 2, 3, 4, 5, 6, 7] as const; // not-config(not a tax figure): the scale's points
export type RiskLevel = (typeof RISK_LEVELS)[number];

/** A plan saved before FAT-171, or with no level given: Balanced. */
export const DEFAULT_RISK_LEVEL: RiskLevel = 4; // not-config: the scale's middle, agreed with the adviser 2026-12-14

export const RISK_LEVEL_NAMES: Record<RiskLevel, string> = {
  1: 'Very cautious', 2: 'Cautious', 3: 'Moderately cautious', 4: 'Balanced', 5: 'Moderately adventurous', 6: 'Adventurous', 7: 'Very adventurous', // not-config(not a tax figure): the scale's names
};

export const RISK_RETURN_KEYS = [
  'economic.riskReturn1', 'economic.riskReturn2', 'economic.riskReturn3', 'economic.riskReturn4',
  'economic.riskReturn5', 'economic.riskReturn6', 'economic.riskReturn7',
] as const;
export type RiskReturnKey = (typeof RISK_RETURN_KEYS)[number];

export const isRiskLevel = (n: unknown): n is RiskLevel => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 7; // not-config(not a tax figure): the scale

/** The setting a level's growth comes from; a missing or unknown level is Balanced. */
export const riskReturnKey = (level: number | null | undefined): RiskReturnKey =>
  RISK_RETURN_KEYS[(isRiskLevel(level) ? level : DEFAULT_RISK_LEVEL) - 1];

/** "4, Balanced" */
export const riskLevelText = (level: number) => (isRiskLevel(level) ? `${level}, ${RISK_LEVEL_NAMES[level]}` : String(level));

/**
 * The attitude to risk a plan is checked against: its owners' (a joint plan: the more cautious one's). Null if no
 * owner has one recorded.
 */
export function attitudeFor(ownerIds: readonly string[], attitudes: ReadonlyMap<string, number | null | undefined>): number | null {
  const known = ownerIds.map((id) => attitudes.get(id)).filter((a): a is number => a != null);
  return known.length > 0 ? Math.min(...known) : null;
}

/** Whether a plan's level is above the attitude it's checked against. */
export const aboveAttitude = (level: number, attitude: number | null) => attitude != null && level > attitude;
