import { isRiskLevel, RISK_LEVELS, RISK_LEVEL_NAMES, aboveAttitude, attitudeFor, resolveYearConfig, riskLevelText, riskReturnKey, type AssumptionOverride, type CasePersonProfile, type Person, type RiskLevel } from '@calc/core/cashflow';

/**
 * FAT-171: what a form needs to show a plan's risk level. Each level's growth rate in the case's first year (the
 * placeholder when a plan has no rate of its own) and each client's attitude to risk (the flag).
 */
export interface RiskTerms {
  rates: Record<RiskLevel, number>;
  attitudes: ReadonlyMap<string, number | null>;
}

export function riskTerms(year: number, overrides: readonly AssumptionOverride[], caseId: string, scenarioId: string | null, profiles: readonly CasePersonProfile[]): RiskTerms {
  const v = resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId: scenarioId ?? undefined }).values;
  const rates = Object.fromEntries(RISK_LEVELS.map((l) => [l, Number(v[riskReturnKey(l)])])) as Record<RiskLevel, number>;
  return { rates, attitudes: attitudeMap(profiles) };
}

export const attitudeMap = (profiles: readonly CasePersonProfile[]): ReadonlyMap<string, number | null> =>
  new Map(profiles.map((p) => [p.personId, p.attitudeToRisk ?? null]));

/** The 1 to 7 pills, as the boards' "Risk level" seg. */
export const RISK_PILLS = RISK_LEVELS.map((l) => ({ value: String(l), label: String(l) }));

/** The attitude pills on People: each level with its name. */
export const ATTITUDE_PILLS = RISK_LEVELS.map((l) => ({ value: String(l), label: `${l}, ${RISK_LEVEL_NAMES[l]}` }));

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** A blank growth's placeholder: "From risk level 4: 5%" (the DC board), or "From risk level 4" with no rates. */
export function riskPlaceholder(level: number, terms: RiskTerms | undefined, withRate: boolean): string {
  const rate = terms && withRate ? terms.rates[level as RiskLevel] : undefined;
  return rate == null || !Number.isFinite(rate) ? `From risk level ${level}` : `From risk level ${level}: ${pct(rate)}`;
}

/**
 * Under the Risk level pills: what the chosen level means for growth, and where its rate is set. "4, Balanced: grows
 * 5% a year before charges (Settings and assumptions › Risk levels). A growth rate below overrides it." With the plan's
 * own rate: "4, Balanced would grow 5% a year; this plan uses its own growth rate below."
 */
export function riskHint(level: number, terms: RiskTerms | undefined, ownRate: boolean): string {
  if (!isRiskLevel(level)) return '';
  const rate = terms?.rates[level];
  const name = `${level}, ${RISK_LEVEL_NAMES[level]}`;
  if (rate == null || !Number.isFinite(rate)) return `${name}: grows at this level’s rate in Settings and assumptions › Risk levels.`;
  return ownRate
    ? `${name} would grow ${pct(rate)} a year; this plan uses its own growth rate below.`
    : `${name}: grows ${pct(rate)} a year before charges (Settings and assumptions › Risk levels). A growth rate below overrides it.`;
}

/**
 * The note when a plan's level is above the attitude it's checked against (its owner's; a joint plan's, the more
 * cautious owner's): "Risk 5 is above Ann’s attitude to risk (4, Balanced): the plan will be flagged on Assets."
 * Null when it isn't, or no owner has an attitude recorded.
 */
export function aboveAttitudeNote(level: number, ownerIds: readonly string[], terms: RiskTerms | undefined, people: readonly Person[]): string | null {
  if (!terms) return null;
  const attitude = attitudeFor(ownerIds, terms.attitudes);
  if (attitude == null || !aboveAttitude(level, attitude)) return null;
  const who = people.find((p) => ownerIds.includes(p.id) && terms.attitudes.get(p.id) === attitude);
  return `Risk ${level} is above ${who ? `${who.firstName}’s` : 'the client’s'} attitude to risk (${riskLevelText(attitude)}): the plan will be flagged on Assets.`;
}

/**
 * Under "Investments and pensions by risk level": "Ann’s attitude to risk: 4, Balanced. Bob’s: 5, Moderately
 * adventurous. Plans above it are flagged." Clients with none recorded are left out; with none at all, where to add it.
 */
export function attitudeLine(clients: readonly Person[], attitudes: ReadonlyMap<string, number | null>): string {
  const known = clients.flatMap((p) => {
    const a = attitudes.get(p.id);
    return a == null ? [] : [{ name: p.firstName, a }];
  });
  if (known.length === 0) return 'No attitude to risk recorded yet: add each client’s on People, and plans above it are flagged.';
  const parts = known.map((k, i) => (i === 0 ? `${k.name}’s attitude to risk: ${riskLevelText(k.a)}.` : `${k.name}’s: ${riskLevelText(k.a)}.`));
  return `${parts.join(' ')} Plans above it are flagged.`;
}
