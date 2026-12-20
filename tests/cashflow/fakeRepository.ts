// In-memory stand-in for createCashFlowRepository(), for screen tests.
// Validates with the same Zod schemas and throws RepositoryError like the real
// one. Every method is a vi.fn, so a test can make one fail with
// mockRejectedValueOnce. Household rules (two clients, one current partner,
// parent/child) are NOT enforced here: the forms check them first, and the
// database triggers are tested in supabase/tests/household_rules.sql.

import { vi } from 'vitest';
import {
  AssumptionOverrideClearSchema, AssumptionOverrideCreateSchema, AssumptionOverrideUpdateSchema, checkOverrideValue,
  type AssumptionOverride, type AssumptionOverrideClear, type AssumptionOverrideCreate, type AssumptionOverrideUpdate,
  AgeAtDeathSetSchema, PensionAllowancesSetSchema, Section24BroughtForwardSetSchema, CapitalLossesBroughtForwardSetSchema, UnusedAnnualAllowanceSetSchema, type UnusedAnnualAllowanceSet, AttitudeToRiskSetSchema, type AttitudeToRiskSet, type AgeAtDeathSet, type Section24BroughtForwardSet, type CapitalLossesBroughtForwardSet, type CasePersonProfile, type PensionAllowancesSet,
  CaseCloneSchema, CaseCreateSchema, CaseUpdateSchema, ClientCreateSchema, ClientUpdateSchema, PersonCreateSchema, PersonUpdateSchema,
  RelationshipCreateSchema, RelationshipUpdateSchema, ScenarioCreateSchema, ScenarioDuplicateSchema, ScenarioUpdateSchema,
  type Case, type CaseClone, type CaseCreate, type CaseUpdate, type Client, type ClientCreate, type ClientOpen, type ViewMode, type ViewPreference, ViewKeySchema, ViewModeSchema, type ClientUpdate, type Person, type PersonCreate, type PersonUpdate,
  type Relationship, type RelationshipCreate, type RelationshipUpdate, type Scenario, type Outgoing, type OutgoingSave, OutgoingSaveSchema, type Liability, type LiabilitySave, LiabilitySaveSchema, type ProtectionPolicy, type ProtectionPolicySave, ProtectionPolicySaveSchema,
  type ScenarioCreate, type ScenarioDuplicate, type ScenarioUpdate,
  IncomeSaveSchema, type IncomeSave, type IncomeWithDetails,
  StatePensionSaveSchema, type StatePension, type StatePensionSave,
  DbPensionSaveSchema, type DbPension, type DbPensionSave,
  AnnuitySaveSchema, type Annuity, type AnnuitySave,
  ContributionSaveSchema, type Contribution, type ContributionSave,
  SubscriptionLotSaveSchema, type SubscriptionLot, type SubscriptionLotSave,
  StudentLoanSaveSchema, type StudentLoan, type StudentLoanSave,
  DcPensionSaveSchema, type DcPension, type DcPensionSave,
  CashAccountSaveSchema, type CashAccount, type CashAccountSave,
  PropertySaveSchema, type Property, type PropertySave,
  InvestmentSaveSchema, type Investment, type InvestmentSave,
  BondSaveSchema, type Bond, type BondSave,
  ScenarioEventSaveSchema, type ScenarioEvent, type ScenarioEventSave,
  OtherAssetSaveSchema, type OtherAsset, type OtherAssetSave,
  ScenarioFundingSaveSchema, type ScenarioFundingOrder, type ScenarioFundingPlan, type ScenarioFundingRows, type ScenarioFundingSave,
  RetirementAgeSaveSchema, type RetirementAgeSave, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { RepositoryError, toRepositoryError } from '../../src/app/cashflow/data/errors';
import type { CashFlowRepository } from '../../src/app/cashflow/data/repository';

export const OWNER = '00000000-0000-4000-8000-000000000001';
let seq = 0;
export const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
let clock = Date.parse('2026-12-01T09:00:00Z');
const tick = () => new Date((clock += 60_000)).toISOString();

export function makeClient(over: Partial<Client> = {}): Client {
  const t = tick();
  return { id: newId(), ownerId: OWNER, name: 'Client', adviserReference: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over };
}

export function makePerson(clientId: string, over: Partial<Person> = {}): Person {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, firstName: 'Person', lastName: null, dateOfBirth: null, sex: null,
    taxResidency: 'ruk', isClient: false, dateOfDeath: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeCase(clientId: string, over: Partial<Case> = {}): Case {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026,
    status: 'draft', clonedFromCaseId: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeRelationship(clientId: string, personId: string, relatedPersonId: string, over: Partial<Relationship> = {}): Relationship {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, personId, relatedPersonId, relationshipType: 'spouse',
    startDate: null, endDate: null, notes: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeScenario(caseId: string, over: Partial<Scenario> = {}): Scenario {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId, name: 'Base', isBase: true, description: null, sortOrder: 0,
    clonedFromScenarioId: null, archivedAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeProfile(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<CasePersonProfile> = {}): CasePersonProfile {
  const t = tick();
  return { id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, ageAtDeath: null,
    lsaUsed: 0, lsdbaUsed: 0, pensionProtection: 'none', protectedAmount: null, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: null, smallPotsTaken: 0, section24FinanceCostsBf: 0, capitalLossesBf: 0,
    unusedAa1: null, unusedAa2: null, unusedAa3: null, attitudeToRisk: null,
    createdAt: t, updatedAt: t, ...over };
}

export function makeStatePension(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<StatePension> = {}): StatePension {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, forecastWeekly: null, basicWeekly: null, additionalWeekly: null,
    weeklyAsAt: null, qualifyingYears: null, qualifyingYearsAsAt: null, continueAccruing: false, deferralYears: 0, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeDbPension(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<DbPension> = {}): DbPension {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, schemeName: 'Acme pension scheme', annualPension: 10_000,
    pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 65, startAgeYears: null, startAgeMonths: 0,
    revaluationType: 'cpi', revaluationRate: null, revaluationCap: null, increaseType: 'cpi', increaseRate: null, increaseCap: null,
    earlyRetirementFactor: 0, lateRetirementFactor: 0, commutationFactor: null, taxFreeCash: 'none', taxFreeCashAmount: null,
    survivorRate: null, cetv: null, cetvAsAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeAnnuity(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<Annuity> = {}): Annuity {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, provider: 'Acme Life', annualAmount: 6_000, amountAsAt: '2026-06-01',
    increaseType: 'none', increaseRate: null, increaseCap: null, endDate: null, guaranteeYears: null, jointLifePersonId: null, jointLifeRate: null,
    createdAt: t, updatedAt: t, ...over,
  };
}

export function makeDcPension(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<DcPension> = {}): DcPension {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, provider: 'Acme SIPP', pensionType: 'personal', fundValue: 200_000, valueAsAt: '2026-06-01',
    crystallisedValue: 0, growthRate: null, annualCharge: null, riskLevel: 4, tfcRate: null, protectedPensionAge: null, hasGuaranteedAnnuityRate: false, scenarioId: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeCashAccount(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<CashAccount> = {}): CashAccount {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, name: 'Easy saver', accountType: 'easy_access', balance: 20_000, valueAsAt: '2026-06-01',
    interestRate: null, isCashIsa: false, isPremiumBonds: false, keepAtLeast: null, endDate: null, owners: [{ personId, share: 1 }], scenarioId: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeScenarioEvent(s: Pick<Scenario, 'id' | 'caseId'>, over: Partial<ScenarioEvent> & Pick<ScenarioEvent, 'eventType' | 'params'>): ScenarioEvent {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: s.caseId, scenarioId: s.id, personId: null, statePensionId: null, dbPensionId: null, dcPensionId: null, investmentId: null, propertyId: null, bondId: null,
    assetId: null, targetAssetId: null, outgoingId: null, liabilityId: null, policyId: null,
    triggerKind: null, triggerValue: null, sortOrder: 0, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeOverride(over: Partial<AssumptionOverride> & Pick<AssumptionOverride, 'key' | 'value'>): AssumptionOverride {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, scope: 'global', caseId: null, scenarioId: null, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
    createdAt: t, updatedAt: t, ...over,
  };
}

/** An income; pass employment / selfEmployment details as partial overrides (null = none saved). */
export function makeIncome(
  c: Pick<Case, 'id' | 'clientId'>,
  personId: string | null,
  over: Partial<Omit<IncomeWithDetails, 'employment' | 'selfEmployment' | 'rental'>> & {
    employment?: Partial<NonNullable<IncomeWithDetails['employment']>> | null;
    selfEmployment?: Partial<NonNullable<IncomeWithDetails['selfEmployment']>> | null;
    rental?: (Partial<NonNullable<IncomeWithDetails['rental']>> & { propertyAssetId: string }) | null;
  } = {},
): IncomeWithDetails {
  const t = tick();
  const { employment, selfEmployment, rental, ...rest } = over;
  const id = rest.id ?? newId();
  return {
    ownerId: OWNER, caseId: c.id, clientId: c.clientId, personId, incomeType: 'employment', description: null, amount: 50_000,
    frequency: 'annual', startTaxYear: null, endTaxYear: null, endAtRetirement: false, escalationType: 'salary', escalationRate: null, certainty: 'confirmed',
    updatedAt: t, ...rest, id, createdAt: rest.createdAt ?? t,
    employment: employment
      ? { incomeId: id, ownerId: OWNER, incomeType: 'employment', employmentBasis: 'paye', bonusAmount: 0, isDirector: false, createdAt: t, updatedAt: t, ...employment }
      : null,
    selfEmployment: selfEmployment
      ? { incomeId: id, ownerId: OWNER, incomeType: 'self_employment', usesTradingAllowance: false, createdAt: t, updatedAt: t, ...selfEmployment }
      : null,
    rental: rental
      ? { incomeId: id, ownerId: OWNER, caseId: c.id, incomeType: 'rental', propertyCategory: 'property', voidMonths: null, annualExpenses: 0, rentARoom: false, grossYield: null, createdAt: t, updatedAt: t, ...rental }
      : null,
  };
}

export function makeProperty(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<Property> = {}): Property {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, name: 'Flat 2', propertyUse: 'buy_to_let', value: 250_000, valueAsAt: '2026-06-01',
    growthRate: null, purchasePrice: null, purchaseDate: null, purchaseCosts: null, capitalImprovements: null, residencePeriods: [], jointTenancy: false, owners: [{ personId, share: 1 }], notes: null,
    createdAt: t, updatedAt: t, ...over,
  };
}

export function makeInvestment(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<Investment> = {}): Investment {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, name: 'Share portfolio', wrapper: 'gia', value: 100_000, valueAsAt: '2026-06-01',
    growthRate: null, annualCharge: null, riskLevel: 4, baseCost: 80_000, yieldRate: 0, incomeTreatment: 'reinvest', owners: [{ personId, share: 1 }], notes: null,
    scenarioId: null, createdAt: t, updatedAt: t, ...over,
  };
}

const copyBond = (x: Bond): Bond => ({ ...x, owners: x.owners.map((o) => ({ ...o })), premiums: x.premiums.map((p) => ({ ...p })) });

export function makeBond(c: Pick<Case, 'id' | 'clientId'>, personId: string, over: Partial<Bond> = {}): Bond {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, name: 'Investment bond', wrapper: 'onshore_bond', value: 100_000, valueAsAt: '2026-06-01',
    growthRate: null, annualCharge: null, premiums: [{ date: '2020-07-01', amount: 100_000, segments: 20 }], withdrawalsToDate: 0, gainsTaxed: 0,
    allowanceAvailable: null, owners: [{ personId, share: 1 }], notes: null, scenarioId: null, createdAt: t, updatedAt: t, ...over,
  };
}

/** Like the database (FAT-172): a plan's scenario can't change. */
function fixedScenario<T extends { scenarioId: string | null }>(list: { id: string; scenarioId: string | null }[], id: string, v: T): T {
  const stored = list.find((x) => x.id === id);
  if (stored && stored.scenarioId !== v.scenarioId) throw new RepositoryError('constraint', 'A plan’s scenario can’t change.');
  return v;
}

type Target = Pick<AssumptionOverride, 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear'>;
const isRule = (o: Pick<AssumptionOverride, 'uprateBy'>) => o.uprateBy != null;

/** Same rule as the database's exclusion constraint: values and rules are kept apart. */
function overlaps(a: AssumptionOverride, b: Target & Pick<AssumptionOverride, 'uprateBy'>) {
  const lo = (x: number | null) => x ?? 2000;
  const hi = (x: number | null) => x ?? 2100;
  return a.scope === b.scope && a.caseId === b.caseId && a.scenarioId === b.scenarioId && a.key === b.key && isRule(a) === isRule(b)
    && lo(a.fromTaxYear) <= hi(b.toTaxYear) && lo(b.fromTaxYear) <= hi(a.toTaxYear);
}
/**
 * Same as the database's set_assumption_override / clear_assumption_override:
 * cut [from, to] out of one level's values (or rules) for a key, optionally
 * insert one, then join touching rows with the same value, rule and note.
 */
function paint(
  rows: AssumptionOverride[],
  t: Target,
  rules: boolean,
  set?: { value: number; note: string | null; uprateBy: AssumptionOverride['uprateBy'] },
) {
  const lo = t.fromTaxYear ?? 2000;
  const hi = t.toTaxYear ?? 2100;
  const same = (o: AssumptionOverride) =>
    o.scope === t.scope && o.caseId === t.caseId && o.scenarioId === t.scenarioId && o.key === t.key && isRule(o) === rules;
  for (const o of rows.filter((x) => same(x) && (x.fromTaxYear ?? 2000) <= hi && (x.toTaxYear ?? 2100) >= lo)) {
    rows.splice(rows.indexOf(o), 1);
    if ((o.fromTaxYear ?? 2000) < lo) rows.push(makeOverride({ ...o, id: newId(), toTaxYear: lo - 1 }));
    if ((o.toTaxYear ?? 2100) > hi) rows.push(makeOverride({ ...o, id: newId(), fromTaxYear: hi + 1 }));
  }
  if (!set) return;
  rows.push(makeOverride({ ...t, id: newId(), value: set.value, note: set.note?.trim() || null, uprateBy: rules ? set.uprateBy : null }));
  const mine = rows.filter(same).sort((a, b) => (a.fromTaxYear ?? 2000) - (b.fromTaxYear ?? 2000));
  for (let i = 1; i < mine.length; i++) {
    const prev = mine[i - 1], cur = mine[i];
    if ((prev.toTaxYear ?? 2100) + 1 === (cur.fromTaxYear ?? 2000) && prev.value === cur.value && prev.note === cur.note && prev.uprateBy === cur.uprateBy) {
      prev.toTaxYear = cur.toTaxYear;
      rows.splice(rows.indexOf(cur), 1);
      mine.splice(i--, 1);
    }
  }
}

const OVERLAP = 'This setting already has an override at this level covering some of those years. Change or remove that one first.';

export interface FakeData {
  clients?: Client[];
  people?: Person[];
  relationships?: Relationship[];
  cases?: Case[];
  scenarios?: Scenario[];
  profiles?: CasePersonProfile[];
  overrides?: AssumptionOverride[];
  incomes?: IncomeWithDetails[];
  statePensions?: StatePension[];
  dbPensions?: DbPension[];
  annuities?: Annuity[];
  contributions?: Contribution[];
  subscriptionLots?: SubscriptionLot[];
  studentLoans?: StudentLoan[];
  outgoings?: Outgoing[];
  liabilities?: Liability[];
  protectionPolicies?: ProtectionPolicy[];
  otherAssets?: OtherAsset[];
  dcPensions?: DcPension[];
  cashAccounts?: CashAccount[];
  properties?: Property[];
  investments?: Investment[];
  bonds?: Bond[];
  scenarioEvents?: ScenarioEvent[];
  scenarioFundingPlans?: ScenarioFundingPlan[];
  scenarioFundingOrder?: ScenarioFundingOrder[];
  retirementAges?: ScenarioRetirementAge[];
  clientOpens?: ClientOpen[];
  viewPreferences?: ViewPreference[];
}

function check<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: unknown } }, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw toRepositoryError(r.error);
  return r.data;
}

export function makeSubscriptionLot(c: { id: string }, over: Partial<SubscriptionLot> & Pick<SubscriptionLot, 'assetId' | 'subscriptionDate' | 'amount'>): SubscriptionLot {
  const t = new Date().toISOString();
  return { id: newId(), ownerId: OWNER, caseId: c.id, reliefRate: null, reliefAmount: null, claimTaxYear: null, createdAt: t, updatedAt: t, ...over };
}

export function makeContribution(c: { id: string; clientId: string }, over: Partial<Contribution> & Pick<Contribution, 'personId' | 'method'>): Contribution {
  const t = new Date().toISOString();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, assetId: null, charityName: null, employmentIncomeId: null, employeeBasis: null, employeeValue: null, employeeAmountIsNet: false,
    employerBasis: null, employerValue: null, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    createdAt: t, updatedAt: t, ...over,
  };
}

export function makeStudentLoan(c: { id: string; clientId: string }, over: Partial<StudentLoan> & Pick<StudentLoan, 'personId' | 'plan'>): StudentLoan {
  const t = new Date().toISOString();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, balance: 30_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2020,
    firstLoanBeforeCutoff: false, createdAt: t, updatedAt: t, ...over,
  };
}

/** An item of spending (FAT-100): joint, £12,000 a year of living costs from now, rising with CPI, unless changed. */
export function makeOutgoing(c: { id: string; clientId: string }, over: Partial<Outgoing> = {}): Outgoing {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, kind: 'regular', description: 'Household bills', category: 'living_costs', isEssential: true,
    personId: null, amount: 12_000, frequency: 'annual', everyYears: null,
    startKind: 'now', startTaxYear: null, startAge: null, startAgePersonId: null,
    endKind: 'never', endTaxYear: null, endAge: null, endAgePersonId: null,
    escalationType: 'cpi', escalationRate: null, survivorShare: null, gift: null, steps: [], createdAt: t, updatedAt: t, ...over,
  };
}

export function makeLiability(c: { id: string; clientId: string }, personId: string, over: Partial<Liability> = {}): Liability {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, category: 'personal_loan', name: 'Loan', balance: 10_000, balanceAsAt: '2026-06-01',
    interestRate: 0.07, securedOnAssetId: null, repaymentType: null, interestOnlyPart: null, termEnd: null, fixedUntil: null, reversion: null,
    reversionMargin: null, reversionRate: null, monthlyPayment: 300, overpayYearly: null, ercRate: null, offsetAssetId: null, clearedMonthly: false,
    owners: [{ personId, share: 1 }], createdAt: t, updatedAt: t, ...over,
  };
}

const copyLiability = (l: Liability): Liability => ({ ...l, owners: l.owners.map((o) => ({ ...o })) });

/** A protection policy (FAT-104): Ann's level term life cover, £30 a month, unless overridden. */
export function makePolicy(c: { id: string; clientId: string }, personId: string, over: Partial<ProtectionPolicy> = {}): ProtectionPolicy {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, policyType: 'life', lifeKind: 'level_term', basis: 'single', coverAmount: 200_000,
    salaryMultiple: null, coverFallsWith: null, fallsWithLiabilityId: null, coverFallRate: null, coverShape: null, startDate: null, endDate: '2046-04-01',
    endAge: null, benefitAmount: null, benefitIncrease: null, benefitIncreaseRate: null, waitingWeeks: null, benefitPeriod: null, ownOccupation: null,
    childrenCover: null, premiumAmount: 30, premiumFrequency: 'monthly', premiumBasis: 'guaranteed', inTrust: true, payoutTo: 'survivor_cash',
    employmentIncomeId: null, premiumPaidBy: 'me', lives: [personId], createdAt: t, updatedAt: t, ...over,
  };
}

/** A business, car, art or other asset (FAT-107): Ann's car, £20,000, held at today's value, unless overridden. */
export function makeOtherAsset(c: { id: string; clientId: string }, personId: string, over: Partial<OtherAsset> = {}): OtherAsset {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, caseId: c.id, clientId: c.clientId, kind: 'car', name: 'Car', value: 20_000, valueAsAt: '2026-06-01', growthRate: null,
    projectValue: false, baseCost: null, isWasting: false, businessRelief: false, owners: [{ personId, share: 1 }], notes: null, createdAt: t, updatedAt: t, ...over,
  };
}

const copyOtherAsset = (a: OtherAsset): OtherAsset => ({ ...a, owners: a.owners.map((o) => ({ ...o })) });

const copyPolicy = (p: ProtectionPolicy): ProtectionPolicy => ({ ...p, lives: [...p.lives] });

const copyOutgoing = (o: Outgoing): Outgoing => ({ ...o, steps: o.steps.map((st) => ({ ...st })), gift: o.gift && { ...o.gift } });

export function fakeRepository(initial: FakeData = {}) {
  const db = {
    clients: [...(initial.clients ?? [])],
    people: [...(initial.people ?? [])],
    relationships: [...(initial.relationships ?? [])],
    cases: [...(initial.cases ?? [])],
    scenarios: [...(initial.scenarios ?? [])],
    profiles: [...(initial.profiles ?? [])],
    overrides: [...(initial.overrides ?? [])],
    incomes: [...(initial.incomes ?? [])],
    statePensions: [...(initial.statePensions ?? [])],
    dbPensions: [...(initial.dbPensions ?? [])],
    annuities: [...(initial.annuities ?? [])],
    contributions: [...(initial.contributions ?? [])],
    subscriptionLots: [...(initial.subscriptionLots ?? [])],
    studentLoans: [...(initial.studentLoans ?? [])],
    outgoings: [...(initial.outgoings ?? [])],
    liabilities: [...(initial.liabilities ?? [])],
    protectionPolicies: [...(initial.protectionPolicies ?? [])],
    otherAssets: [...(initial.otherAssets ?? [])],
    dcPensions: [...(initial.dcPensions ?? [])],
    cashAccounts: [...(initial.cashAccounts ?? [])],
    properties: [...(initial.properties ?? [])],
    investments: [...(initial.investments ?? [])],
    bonds: [...(initial.bonds ?? [])],
    scenarioEvents: [...(initial.scenarioEvents ?? [])],
    scenarioFundingPlans: [...(initial.scenarioFundingPlans ?? [])],
    scenarioFundingOrder: [...(initial.scenarioFundingOrder ?? [])],
    retirementAges: [...(initial.retirementAges ?? [])],
    clientOpens: [...(initial.clientOpens ?? [])],
    viewPreferences: [...(initial.viewPreferences ?? [])],
  };

  const findClient = (id: string) => {
    const c = db.clients.find((x) => x.id === id);
    if (!c) throw new RepositoryError('not_found', 'Record not found.');
    return c;
  };
  const patchClient = (id: string, patch: Partial<Client>) => {
    const c = findClient(id);
    Object.assign(c, patch, { updatedAt: tick() });
    return { ...c };
  };

  const patch = <T extends { id: string; updatedAt: string }>(rows: T[], id: string, values: Partial<T>): T => {
    const row = rows.find((x) => x.id === id);
    if (!row) throw new RepositoryError('not_found', 'Record not found.');
    Object.assign(row, values, { updatedAt: tick() });
    return { ...row };
  };

  const repo = {
    clients: {
      list: vi.fn(async ({ includeArchived = false } = {}) =>
        db.clients
          .filter((c) => includeArchived || !c.archivedAt)
          .map((c) => ({ ...c }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
      get: vi.fn(async (id: string) => {
        const c = db.clients.find((x) => x.id === id);
        return c ? { ...c } : null;
      }),
      create: vi.fn(async (input: ClientCreate) => {
        const v = check(ClientCreateSchema, input);
        const c = makeClient(v);
        db.clients.push(c);
        return { ...c };
      }),
      update: vi.fn(async (id: string, patch: ClientUpdate) => patchClient(id, check(ClientUpdateSchema, patch))),
      archive: vi.fn(async (id: string) => patchClient(id, { archivedAt: tick() })),
      restore: vi.fn(async (id: string) => patchClient(id, { archivedAt: null })),
    },
    clientOpens: {
      list: vi.fn(async () => [...db.clientOpens].sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)).map((o) => ({ ...o }))),
      markOpened: vi.fn(async (clientId: string) => {
        const c = findClient(clientId);
        const at = tick();
        const row = db.clientOpens.find((o) => o.clientId === clientId);
        if (row) row.lastOpenedAt = at;
        else db.clientOpens.push({ clientId, ownerId: c.ownerId, lastOpenedAt: at });
        return { clientId, ownerId: c.ownerId, lastOpenedAt: at };
      }),
    },
    viewPreferences: {
      list: vi.fn(async () => db.viewPreferences.map((p) => ({ ...p }))),
      set: vi.fn(async (viewKey: string, view: ViewMode) => {
        const key = check(ViewKeySchema, viewKey);
        const v = check(ViewModeSchema, view);
        const at = tick();
        const row = db.viewPreferences.find((p) => p.viewKey === key);
        if (row) Object.assign(row, { view: v, updatedAt: at });
        else db.viewPreferences.push({ ownerId: OWNER, viewKey: key, view: v, updatedAt: at });
        return { ownerId: OWNER, viewKey: key, view: v, updatedAt: at };
      }),
    },
    people: {
      listAll: vi.fn(async ({ includeArchived = false } = {}) =>
        db.people
          .filter((p) => includeArchived || !p.archivedAt)
          .sort((a, b) => Number(b.isClient) - Number(a.isClient) || a.createdAt.localeCompare(b.createdAt))
          .map((p) => ({ ...p })),
      ),
      listByClient: vi.fn(async (clientId: string, { includeArchived = false } = {}) =>
        db.people.filter((p) => p.clientId === clientId && (includeArchived || !p.archivedAt)).map((p) => ({ ...p })),
      ),
      create: vi.fn(async (input: PersonCreate) => {
        const v = check(PersonCreateSchema, input);
        const p = makePerson(v.clientId, v as Partial<Person>);
        db.people.push(p);
        return { ...p };
      }),
      update: vi.fn(async (id: string, values: PersonUpdate) => patch(db.people, id, check(PersonUpdateSchema, values) as Partial<Person>)),
      archive: vi.fn(async (id: string) => patch(db.people, id, { archivedAt: tick() })),
      restore: vi.fn(async (id: string) => patch(db.people, id, { archivedAt: null })),
    },
    relationships: {
      listByClient: vi.fn(async (clientId: string) => db.relationships.filter((r) => r.clientId === clientId).map((r) => ({ ...r }))),
      create: vi.fn(async (input: RelationshipCreate) => {
        const v = check(RelationshipCreateSchema, input);
        const r = makeRelationship(v.clientId, v.personId, v.relatedPersonId, v as Partial<Relationship>);
        db.relationships.push(r);
        return { ...r };
      }),
      update: vi.fn(async (id: string, values: RelationshipUpdate) =>
        patch(db.relationships, id, check(RelationshipUpdateSchema, values) as Partial<Relationship>),
      ),
      delete: vi.fn(async (id: string) => {
        const i = db.relationships.findIndex((r) => r.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.relationships.splice(i, 1);
      }),
    },
    cases: {
      listAll: vi.fn(async ({ includeArchived = false } = {}) =>
        db.cases
          .filter((c) => includeArchived || !c.archivedAt)
          .sort((a, b) => b.valuationDate.localeCompare(a.valuationDate))
          .map((c) => ({ ...c })),
      ),
      listByClient: vi.fn(async (clientId: string, { includeArchived = false } = {}) =>
        db.cases
          .filter((c) => c.clientId === clientId && (includeArchived || !c.archivedAt))
          .sort((a, b) => b.valuationDate.localeCompare(a.valuationDate))
          .map((c) => ({ ...c })),
      ),
      get: vi.fn(async (id: string) => {
        const c = db.cases.find((x) => x.id === id);
        return c ? { ...c } : null;
      }),
      /** Like create_case: the case plus its Base scenario. */
      create: vi.fn(async (input: CaseCreate) => {
        const v = check(CaseCreateSchema, input);
        const c = makeCase(v.clientId, { name: v.name, valuationDate: v.valuationDate, startTaxYear: v.startTaxYear, notes: v.notes });
        db.cases.push(c);
        db.scenarios.push(makeScenario(c.id, { name: v.baseScenarioName }));
        return { ...c };
      }),
      update: vi.fn(async (id: string, values: CaseUpdate) => patch(db.cases, id, check(CaseUpdateSchema, values) as Partial<Case>)),
      archive: vi.fn(async (id: string) => patch(db.cases, id, { archivedAt: tick() })),
      restore: vi.fn(async (id: string) => patch(db.cases, id, { archivedAt: null })),
      /** Like clone_case: a draft copy plus copies of the current (and base) scenarios. */
      clone: vi.fn(async (sourceId: string, input: CaseClone) => {
        const v = check(CaseCloneSchema, input);
        const src = db.cases.find((x) => x.id === sourceId);
        if (!src) throw new RepositoryError('not_found', 'Record not found.');
        const c = makeCase(src.clientId, { ...v, status: 'draft', clonedFromCaseId: src.id, notes: src.notes });
        db.cases.push(c);
        const newScenario = new Map<string, string>();
        for (const s of db.scenarios.filter((x) => x.caseId === src.id && (!x.archivedAt || x.isBase))) {
          const copy = makeScenario(c.id, { ...s, id: newId(), caseId: c.id, clonedFromScenarioId: s.id, archivedAt: null });
          db.scenarios.push(copy);
          newScenario.set(s.id, copy.id);
        }
        for (const o of db.overrides.filter((x) => x.caseId === src.id && (x.scope === 'case' || newScenario.has(x.scenarioId!)))) {
          db.overrides.push(makeOverride({ ...o, id: newId(), caseId: c.id, scenarioId: o.scenarioId ? newScenario.get(o.scenarioId)! : null }));
        }
        for (const p of db.profiles.filter((x) => x.caseId === src.id)) {
          db.profiles.push(makeProfile(c, p.personId, { ageAtDeath: p.ageAtDeath }));
        }
        const newPension = new Map<string, string>();
        for (const sp of db.statePensions.filter((x) => x.caseId === src.id)) {
          const copy = makeStatePension(c, sp.personId, { ...sp, id: newId(), caseId: c.id });
          db.statePensions.push(copy);
          newPension.set(sp.id, copy.id);
        }
        for (const d of db.dbPensions.filter((x) => x.caseId === src.id)) {
          const copy = makeDbPension(c, d.personId, { ...d, id: newId(), caseId: c.id });
          db.dbPensions.push(copy);
          newPension.set(d.id, copy.id);
        }
        for (const a of db.annuities.filter((x) => x.caseId === src.id)) {
          db.annuities.push(makeAnnuity(c, a.personId, { ...a, id: newId(), caseId: c.id }));
        }
        for (const p of db.dcPensions.filter((x) => x.caseId === src.id)) {
          const copy = makeDcPension(c, p.personId, { ...p, id: newId(), caseId: c.id });
          db.dcPensions.push(copy);
          newPension.set(p.id, copy.id);
        }
        const newCash = new Map<string, string>();
        for (const a of db.cashAccounts.filter((x) => x.caseId === src.id)) {
          const copy = makeCashAccount(c, a.owners[0].personId, { ...a, id: newId(), caseId: c.id, owners: a.owners.map((o) => ({ ...o })) });
          db.cashAccounts.push(copy);
          newCash.set(a.id, copy.id);
        }
        const newProperty = new Map<string, string>();
        for (const a of db.properties.filter((x) => x.caseId === src.id)) {
          const copy = makeProperty(c, a.owners[0].personId, { ...a, id: newId(), caseId: c.id, owners: a.owners.map((o) => ({ ...o })), residencePeriods: a.residencePeriods.map((r) => ({ ...r })) });
          db.properties.push(copy);
          newProperty.set(a.id, copy.id);
        }
        const newInvestment = new Map<string, string>();
        for (const a of db.investments.filter((x) => x.caseId === src.id)) {
          const copy = makeInvestment(c, a.owners[0].personId, { ...a, id: newId(), caseId: c.id, owners: a.owners.map((o) => ({ ...o })) });
          db.investments.push(copy);
          newInvestment.set(a.id, copy.id);
        }
        const newBond = new Map<string, string>();
        for (const a of db.bonds.filter((x) => x.caseId === src.id)) {
          const copy = makeBond(c, a.owners[0].personId, { ...a, id: newId(), caseId: c.id, owners: a.owners.map((o) => ({ ...o })), premiums: a.premiums.map((p) => ({ ...p })) });
          db.bonds.push(copy);
          newBond.set(a.id, copy.id);
        }
        const newOutgoing = new Map<string, string>();
        for (const o of db.outgoings.filter((x) => x.caseId === src.id)) {
          const copy = makeOutgoing(c, { ...o, id: newId(), caseId: c.id, steps: o.steps.map((st) => ({ ...st })), gift: o.gift && { ...o.gift } });
          db.outgoings.push(copy);
          newOutgoing.set(o.id, copy.id);
        }
        const newLiability = new Map<string, string>();
        for (const l of db.liabilities.filter((x) => x.caseId === src.id)) {
          const copy = makeLiability(c, l.owners[0].personId, {
            ...copyLiability(l), id: newId(), caseId: c.id,
            securedOnAssetId: l.securedOnAssetId && (newProperty.get(l.securedOnAssetId) ?? null),
            offsetAssetId: null, // the fake doesn't map cash accounts; the SQL test covers it
          });
          db.liabilities.push(copy);
          newLiability.set(l.id, copy.id);
        }
        const newPolicy = new Map<string, string>();
        for (const pol of db.protectionPolicies.filter((x) => x.caseId === src.id)) {
          const copy = makePolicy(c, pol.lives[0], {
            ...copyPolicy(pol), id: newId(), caseId: c.id,
            fallsWithLiabilityId: pol.fallsWithLiabilityId && (newLiability.get(pol.fallsWithLiabilityId) ?? null),
            employmentIncomeId: null, // the fake doesn't map incomes here; the SQL test covers it
          });
          db.protectionPolicies.push(copy);
          newPolicy.set(pol.id, copy.id);
        }
        const newOther = new Map<string, string>();
        for (const a of db.otherAssets.filter((x) => x.caseId === src.id)) {
          const copy = makeOtherAsset(c, a.owners[0].personId, { ...copyOtherAsset(a), id: newId(), caseId: c.id });
          db.otherAssets.push(copy);
          newOther.set(a.id, copy.id);
        }
        // scenario choices, withdrawal plans and sales, pointing at the copied scenarios, pensions and investments
        const to = (pensionId: string | null) => pensionId && newPension.get(pensionId)!;
        for (const e of db.scenarioEvents.filter((x) => x.caseId === src.id && newScenario.has(x.scenarioId))) {
          db.scenarioEvents.push(makeScenarioEvent({ id: newScenario.get(e.scenarioId)!, caseId: c.id }, {
            ...e, id: newId(), statePensionId: to(e.statePensionId), dbPensionId: to(e.dbPensionId), dcPensionId: to(e.dcPensionId),
            investmentId: e.investmentId && newInvestment.get(e.investmentId)!,
            propertyId: e.propertyId && newProperty.get(e.propertyId)!,
            bondId: e.bondId && newBond.get(e.bondId)!,
            outgoingId: e.outgoingId && newOutgoing.get(e.outgoingId)!,
            liabilityId: e.liabilityId && newLiability.get(e.liabilityId)!,
            policyId: e.policyId && newPolicy.get(e.policyId)!,
            ...(e.eventType === 'asset_sale' && { assetId: e.assetId && newOther.get(e.assetId)! }),
            caseId: c.id, scenarioId: newScenario.get(e.scenarioId)!,
          }));
        }
        // shortfall funding choices (FAT-113), on the copied scenarios and plans
        const newAsset = (id: string) => newCash.get(id) ?? newPension.get(id) ?? newInvestment.get(id) ?? newBond.get(id);
        for (const f of db.scenarioFundingPlans.filter((x) => x.caseId === src.id && newScenario.has(x.scenarioId) && newAsset(x.assetId))) {
          db.scenarioFundingPlans.push({ ...f, caseId: c.id, scenarioId: newScenario.get(f.scenarioId)!, assetId: newAsset(f.assetId)! });
        }
        for (const f of db.scenarioFundingOrder.filter((x) => x.caseId === src.id && newScenario.has(x.scenarioId) && newAsset(x.assetId))) {
          db.scenarioFundingOrder.push({ ...f, caseId: c.id, scenarioId: newScenario.get(f.scenarioId)!, assetId: newAsset(f.assetId)! });
        }
        // retirement ages (FAT-199), on the copied scenarios; people keep their ids
        for (const r of db.retirementAges.filter((x) => x.caseId === src.id && newScenario.has(x.scenarioId))) {
          db.retirementAges.push({ ...r, caseId: c.id, scenarioId: newScenario.get(r.scenarioId)! });
        }
        return { ...c };
      }),
    },
    scenarios: {
      listAll: vi.fn(async ({ includeArchived = false } = {}) =>
        db.scenarios
          .filter((x) => includeArchived || !x.archivedAt)
          .sort((a, b) => Number(b.isBase) - Number(a.isBase) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
          .map((x) => ({ ...x })),
      ),
      listByCase: vi.fn(async (caseId: string, { includeArchived = false } = {}) =>
        db.scenarios
          .filter((x) => x.caseId === caseId && (includeArchived || !x.archivedAt))
          .sort((a, b) => Number(b.isBase) - Number(a.isBase) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
          .map((x) => ({ ...x })),
      ),
      create: vi.fn(async (input: ScenarioCreate) => {
        const v = check(ScenarioCreateSchema, input);
        const sc = makeScenario(v.caseId, { ...v, isBase: false });
        db.scenarios.push(sc);
        // like the scenarios_copy_base_funding trigger (FAT-113): Base's choices on the case's own plans
        const base = db.scenarios.find((x) => x.caseId === v.caseId && x.isBase);
        const casePlans = new Set([...db.dcPensions, ...db.cashAccounts, ...db.investments, ...db.bonds].filter((x) => x.scenarioId == null).map((x) => x.id));
        if (base) {
          for (const f of db.scenarioFundingPlans.filter((x) => x.scenarioId === base.id && casePlans.has(x.assetId))) db.scenarioFundingPlans.push({ ...f, scenarioId: sc.id });
          db.scenarioFundingOrder.filter((x) => x.scenarioId === base.id && casePlans.has(x.assetId)).sort((a, b) => a.position - b.position)
            .forEach((f, k) => db.scenarioFundingOrder.push({ ...f, scenarioId: sc.id, position: k }));
        }
        return { ...sc };
      }),
      update: vi.fn(async (id: string, values: ScenarioUpdate) => patch(db.scenarios, id, check(ScenarioUpdateSchema, values) as Partial<Scenario>)),
      /** Like the database rule: the base can't be archived. */
      archive: vi.fn(async (id: string) => {
        if (db.scenarios.find((x) => x.id === id)?.isBase) {
          throw new RepositoryError('constraint', 'A case must always have one base scenario. Make another scenario the base first.');
        }
        return patch(db.scenarios, id, { archivedAt: tick() });
      }),
      restore: vi.fn(async (id: string) => patch(db.scenarios, id, { archivedAt: null })),
      duplicate: vi.fn(async (id: string, input: ScenarioDuplicate) => {
        const v = check(ScenarioDuplicateSchema, input);
        const src = db.scenarios.find((x) => x.id === id);
        if (!src) throw new RepositoryError('not_found', 'Record not found.');
        const max = Math.max(0, ...db.scenarios.filter((x) => x.caseId === src.caseId).map((x) => x.sortOrder));
        const sc = makeScenario(src.caseId, {
          name: v.name, isBase: false, description: src.description, sortOrder: max + 1, clonedFromScenarioId: src.id,
        });
        db.scenarios.push(sc);
        for (const o of db.overrides.filter((x) => x.scenarioId === src.id)) db.overrides.push(makeOverride({ ...o, id: newId(), scenarioId: sc.id }));
        // its own plans (FAT-172), the contributions into them, and its events pointed at the copies
        const map = new Map<string, string>();
        const copyPlans = <T extends { id: string; scenarioId: string | null }>(list: T[]) => {
          for (const x of list.filter((y) => y.scenarioId === src.id)) {
            const copy = { ...structuredClone(x), id: newId(), scenarioId: sc.id };
            map.set(x.id, copy.id);
            list.push(copy);
          }
        };
        copyPlans(db.dcPensions); copyPlans(db.cashAccounts); copyPlans(db.investments); copyPlans(db.bonds);
        for (const c of db.contributions.filter((x) => x.assetId != null && map.has(x.assetId))) db.contributions.push({ ...c, id: newId(), assetId: map.get(c.assetId!)! });
        const to = (assetId: string | null) => (assetId && map.get(assetId)) ?? assetId;
        for (const e of db.scenarioEvents.filter((x) => x.scenarioId === src.id)) {
          db.scenarioEvents.push(makeScenarioEvent(sc, { ...e, id: newId(), scenarioId: sc.id, dcPensionId: to(e.dcPensionId), investmentId: to(e.investmentId), bondId: to(e.bondId), assetId: to(e.assetId), targetAssetId: to(e.targetAssetId) }));
        }
        // shortfall funding choices (FAT-113), on its copies of its own plans
        for (const f of db.scenarioFundingPlans.filter((x) => x.scenarioId === src.id)) db.scenarioFundingPlans.push({ ...f, scenarioId: sc.id, assetId: to(f.assetId)! });
        for (const f of db.scenarioFundingOrder.filter((x) => x.scenarioId === src.id)) db.scenarioFundingOrder.push({ ...f, scenarioId: sc.id, assetId: to(f.assetId)! });
        // retirement ages (FAT-199)
        for (const r of db.retirementAges.filter((x) => x.scenarioId === src.id)) db.retirementAges.push({ ...r, scenarioId: sc.id });
        return { ...sc };
      }),
      setBase: vi.fn(async (id: string) => {
        const target = db.scenarios.find((x) => x.id === id);
        if (!target) throw new RepositoryError('not_found', 'Record not found.');
        for (const x of db.scenarios) if (x.caseId === target.caseId && x.isBase && x.id !== id) patch(db.scenarios, x.id, { isBase: false });
        return patch(db.scenarios, id, { isBase: true });
      }),
    },
    profiles: {
      listAll: vi.fn(async () => db.profiles.map((p) => ({ ...p }))),
      listByCase: vi.fn(async (caseId: string) => db.profiles.filter((p) => p.caseId === caseId).map((p) => ({ ...p }))),
      /** Upsert on (case, person), like the real one. */
      setAgeAtDeath: vi.fn(async (input: AgeAtDeathSet) => {
        const v = check(AgeAtDeathSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === v.caseId && p.personId === v.personId);
        if (existing) return patch(db.profiles, existing.id, { ageAtDeath: v.ageAtDeath });
        const p = makeProfile({ id: v.caseId, clientId: v.clientId }, v.personId, { ageAtDeath: v.ageAtDeath });
        db.profiles.push(p);
        return { ...p };
      }),
      /** Upsert of the lump sum allowance columns only (FAT-69); the age at death is kept. */
      setPensionAllowances: vi.fn(async (input: PensionAllowancesSet) => {
        const { caseId, clientId, personId, ...allowances } = check(PensionAllowancesSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === caseId && p.personId === personId);
        if (existing) return patch(db.profiles, existing.id, allowances);
        const p = makeProfile({ id: caseId, clientId }, personId, allowances);
        db.profiles.push(p);
        return { ...p };
      }),
      /** Upsert of the Section 24 brought-forward column only (FAT-80). */
      setSection24BroughtForward: vi.fn(async (input: Section24BroughtForwardSet) => {
        const { caseId, clientId, personId, ...v } = check(Section24BroughtForwardSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === caseId && p.personId === personId);
        if (existing) return patch(db.profiles, existing.id, v);
        const p = makeProfile({ id: caseId, clientId }, personId, v);
        db.profiles.push(p);
        return { ...p };
      }),
      /** Upsert of the capital losses brought-forward column only (FAT-91). */
      setCapitalLossesBroughtForward: vi.fn(async (input: CapitalLossesBroughtForwardSet) => {
        const { caseId, clientId, personId, ...v } = check(CapitalLossesBroughtForwardSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === caseId && p.personId === personId);
        if (existing) return patch(db.profiles, existing.id, v);
        const p = makeProfile({ id: caseId, clientId }, personId, v);
        db.profiles.push(p);
        return { ...p };
      }),
      setAttitudeToRisk: vi.fn(async (input: AttitudeToRiskSet) => {
        const { caseId, clientId, personId, ...v } = check(AttitudeToRiskSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === caseId && p.personId === personId);
        if (existing) return patch(db.profiles, existing.id, v);
        const p = makeProfile({ id: caseId, clientId }, personId, v);
        db.profiles.push(p);
        return { ...p };
      }),
      setUnusedAnnualAllowance: vi.fn(async (input: UnusedAnnualAllowanceSet) => {
        const { caseId, clientId, personId, ...v } = check(UnusedAnnualAllowanceSetSchema, input);
        const existing = db.profiles.find((p) => p.caseId === caseId && p.personId === personId);
        if (existing) return patch(db.profiles, existing.id, v);
        const p = makeProfile({ id: caseId, clientId }, personId, v);
        db.profiles.push(p);
        return { ...p };
      }),
    },
    incomes: {
      listAll: vi.fn(async () => db.incomes.map((i) => structuredClone(i))),
      listByCase: vi.fn(async (caseId: string) => db.incomes.filter((i) => i.caseId === caseId).map((i) => structuredClone(i))),
      /** Like save_income: the whole record and its details are replaced; details of another type are dropped. */
      save: vi.fn(async (id: string | null, input: IncomeSave) => {
        const { employment, selfEmployment, rental, ...v } = check(IncomeSaveSchema, input);
        const old = id ? db.incomes.find((i) => i.id === id) : undefined;
        if (id && !old) throw new RepositoryError('not_found', 'Record not found.');
        if (rental && !db.properties.some((x) => x.id === rental.propertyAssetId && x.caseId === v.caseId)) {
          throw new RepositoryError('invalid_reference', 'That property isn’t in this case, or has been deleted.');
        }
        const row = makeIncome({ id: v.caseId, clientId: v.clientId }, v.personId, {
          ...v, id: old?.id, createdAt: old?.createdAt, employment, selfEmployment, rental,
        });
        if (old) db.incomes.splice(db.incomes.indexOf(old), 1, row);
        else db.incomes.push(row);
        return structuredClone(row);
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.incomes.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        // like the database's contributions_employment_link
        if (db.contributions.some((x) => x.employmentIncomeId === id)) {
          throw new RepositoryError('invalid_reference', 'This employment has pension contributions paid through it. Remove them, or link them to another employment, first.');
        }
        // like the database's protection_policies_multiple: life cover worked out from the job's salary
        if (db.protectionPolicies.some((x) => x.employmentIncomeId === id && x.salaryMultiple != null)) {
          throw new RepositoryError('constraint', 'Life cover is worked out as a multiple of this job’s salary. Change the cover first.');
        }
        db.incomes.splice(i, 1);
        for (const pol of db.protectionPolicies) if (pol.employmentIncomeId === id) pol.employmentIncomeId = null;
      }),
    },
    dbPensions: {
      listAll: vi.fn(async () => db.dbPensions.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.dbPensions.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: DbPensionSave) => {
        const v = check(DbPensionSaveSchema, input);
        if (id) return patch(db.dbPensions, id, v);
        const row = makeDbPension({ id: v.caseId, clientId: v.clientId }, v.personId, v);
        db.dbPensions.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.dbPensions.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.dbPensions.splice(i, 1);
        // the database cascades to the scenario choices about it
        for (let j = db.scenarioEvents.length - 1; j >= 0; j--) if (db.scenarioEvents[j].dbPensionId === id) db.scenarioEvents.splice(j, 1);
      }),
    },
    annuities: {
      listAll: vi.fn(async () => db.annuities.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.annuities.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: AnnuitySave) => {
        const v = check(AnnuitySaveSchema, input);
        if (id) return patch(db.annuities, id, v);
        const row = makeAnnuity({ id: v.caseId, clientId: v.clientId }, v.personId, v);
        db.annuities.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.annuities.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.annuities.splice(i, 1);
      }),
    },
    dcPensions: {
      listAll: vi.fn(async () => db.dcPensions.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.dcPensions.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: DcPensionSave) => {
        const v = check(DcPensionSaveSchema, input);
        if (id) return patch(db.dcPensions, id, fixedScenario(db.dcPensions, id, v));
        const row = makeDcPension({ id: v.caseId, clientId: v.clientId }, v.personId, v);
        db.dcPensions.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.dcPensions.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.dcPensions.splice(i, 1);
        // its withdrawal plans, and the transfers from or into it (FAT-173)
        for (let j = db.scenarioEvents.length - 1; j >= 0; j--) if ([db.scenarioEvents[j].dcPensionId, db.scenarioEvents[j].assetId, db.scenarioEvents[j].targetAssetId].includes(id)) db.scenarioEvents.splice(j, 1);
        // the database cascades to its contributions
        for (let j = db.contributions.length - 1; j >= 0; j--) if (db.contributions[j].assetId === id) db.contributions.splice(j, 1);
      }),
    },
    contributions: {
      listAll: vi.fn(async () => db.contributions.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.contributions.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: ContributionSave) => {
        const v = check(ContributionSaveSchema, input);
        if (id) return patch(db.contributions, id, v);
        const row = makeContribution({ id: v.caseId, clientId: v.clientId }, v);
        db.contributions.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.contributions.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.contributions.splice(i, 1);
      }),
    },
    retirementAges: {
      listAll: vi.fn(async (): Promise<ScenarioRetirementAge[]> => db.retirementAges.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string): Promise<ScenarioRetirementAge[]> => db.retirementAges.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like set_retirement_age: sets the age, or (null) removes it. */
      set: vi.fn(async (scenarioId: string, input: RetirementAgeSave) => {
        const v = check(RetirementAgeSaveSchema, input);
        const sc = db.scenarios.find((x) => x.id === scenarioId);
        if (!sc) throw new RepositoryError('not_found', 'Scenario not found.');
        const kase = db.cases.find((x) => x.id === sc.caseId)!;
        const old = db.retirementAges.find((x) => x.scenarioId === scenarioId && x.personId === v.personId);
        db.retirementAges = db.retirementAges.filter((x) => x !== old);
        if (v.retirementAge == null) return;
        const t = tick();
        db.retirementAges.push({ ownerId: OWNER, caseId: sc.caseId, clientId: kase.clientId, scenarioId, personId: v.personId, retirementAge: v.retirementAge, createdAt: old?.createdAt ?? t, updatedAt: t });
      }),
    },
    scenarioFunding: {
      listAll: vi.fn(async (): Promise<ScenarioFundingRows> => ({ plans: db.scenarioFundingPlans.map((x) => ({ ...x })), order: db.scenarioFundingOrder.map((x) => ({ ...x })) })),
      listByCase: vi.fn(async (caseId: string): Promise<ScenarioFundingRows> => ({
        plans: db.scenarioFundingPlans.filter((x) => x.caseId === caseId).map((x) => ({ ...x })),
        order: db.scenarioFundingOrder.filter((x) => x.caseId === caseId).sort((a, b) => a.position - b.position).map((x) => ({ ...x })),
      })),
      /** Replaces the scenario's choices, like save_scenario_funding: a choice that changes nothing isn't kept. */
      save: vi.fn(async (scenarioId: string, input: ScenarioFundingSave) => {
        const v = check(ScenarioFundingSaveSchema, input);
        const sc = db.scenarios.find((x) => x.id === scenarioId);
        if (!sc) throw new RepositoryError('not_found', 'Scenario not found.');
        const t = tick();
        db.scenarioFundingPlans = db.scenarioFundingPlans.filter((x) => x.scenarioId !== scenarioId);
        db.scenarioFundingOrder = db.scenarioFundingOrder.filter((x) => x.scenarioId !== scenarioId);
        for (const p of v.plans.filter((x) => x.excluded || x.putBack || x.keepAtLeast != null)) {
          db.scenarioFundingPlans.push({ ownerId: OWNER, caseId: sc.caseId, scenarioId, assetId: p.assetId, excluded: p.excluded, putBack: p.putBack, keepAtLeast: p.keepAtLeast, createdAt: t, updatedAt: t });
        }
        v.order.forEach((o, k) => db.scenarioFundingOrder.push({ ownerId: OWNER, caseId: sc.caseId, scenarioId, position: k, assetId: o.assetId, drawLimit: o.drawLimit, createdAt: t, updatedAt: t }));
      }),
    },
    subscriptionLots: {
      listAll: vi.fn(async () => db.subscriptionLots.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.subscriptionLots.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: SubscriptionLotSave) => {
        const v = check(SubscriptionLotSaveSchema, input);
        if (id) return patch(db.subscriptionLots, id, v);
        const row = makeSubscriptionLot({ id: v.caseId }, v);
        db.subscriptionLots.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.subscriptionLots.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.subscriptionLots.splice(i, 1);
      }),
    },
    studentLoans: {
      listAll: vi.fn(async () => db.studentLoans.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.studentLoans.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced; one loan per plan per person (student_loans_one_per_plan). */
      save: vi.fn(async (id: string | null, input: StudentLoanSave) => {
        const v = check(StudentLoanSaveSchema, input);
        if (db.studentLoans.some((x) => x.id !== id && x.caseId === v.caseId && x.personId === v.personId && x.plan === v.plan)) {
          throw new RepositoryError('conflict', 'They already have a loan on this plan. Edit that one instead.');
        }
        if (id) return patch(db.studentLoans, id, v);
        const row = makeStudentLoan({ id: v.caseId, clientId: v.clientId }, v);
        db.studentLoans.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.studentLoans.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.studentLoans.splice(i, 1);
      }),
    },
    liabilities: {
      listAll: vi.fn(async () => db.liabilities.map(copyLiability)),
      listByCase: vi.fn(async (caseId: string) => db.liabilities.filter((x) => x.caseId === caseId).map(copyLiability)),
      /** Like the real one: every field is replaced, with the borrowers. */
      save: vi.fn(async (id: string | null, input: LiabilitySave) => {
        const v = check(LiabilitySaveSchema, input);
        const values = { ...v, owners: v.owners.map((o) => ({ ...o })) };
        if (id) return copyLiability(patch(db.liabilities, id, values));
        const row = makeLiability({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, values);
        db.liabilities.push(row);
        return copyLiability(row);
      }),
      /** Its borrowers and scenario changes go with it (on delete cascade). */
      delete: vi.fn(async (id: string) => {
        const i = db.liabilities.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.liabilities.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.liabilityId !== id);
        for (const pol of db.protectionPolicies) if (pol.fallsWithLiabilityId === id) pol.fallsWithLiabilityId = null;
      }),
    },
    otherAssets: {
      listAll: vi.fn(async () => db.otherAssets.map(copyOtherAsset)),
      listByCase: vi.fn(async (caseId: string) => db.otherAssets.filter((x) => x.caseId === caseId).map(copyOtherAsset)),
      /** Like the real one: every field is replaced, with the owners. */
      save: vi.fn(async (id: string | null, input: OtherAssetSave) => {
        const v = check(OtherAssetSaveSchema, input);
        const values = { ...v, owners: v.owners.map((o) => ({ ...o })) };
        if (id) return copyOtherAsset(patch(db.otherAssets, id, values));
        const row = makeOtherAsset({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, values);
        db.otherAssets.push(row);
        return copyOtherAsset(row);
      }),
      /** Its sales go with it (on delete cascade). */
      delete: vi.fn(async (id: string) => {
        const i = db.otherAssets.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.otherAssets.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => !(x.eventType === 'asset_sale' && x.assetId === id));
      }),
    },
    protectionPolicies: {
      listAll: vi.fn(async () => db.protectionPolicies.map(copyPolicy)),
      listByCase: vi.fn(async (caseId: string) => db.protectionPolicies.filter((x) => x.caseId === caseId).map(copyPolicy)),
      /** Like the real one: every field is replaced, with the lives. */
      save: vi.fn(async (id: string | null, input: ProtectionPolicySave) => {
        const v = check(ProtectionPolicySaveSchema, input);
        const values = { ...v, lives: [...v.lives] };
        if (id) return copyPolicy(patch(db.protectionPolicies, id, values));
        const row = makePolicy({ id: v.caseId, clientId: v.clientId }, v.lives[0], values);
        db.protectionPolicies.push(row);
        return copyPolicy(row);
      }),
      /** Its lives and scenario changes go with it (on delete cascade). */
      delete: vi.fn(async (id: string) => {
        const i = db.protectionPolicies.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.protectionPolicies.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.policyId !== id);
      }),
    },
    outgoings: {
      listAll: vi.fn(async () => db.outgoings.map(copyOutgoing)),
      listByCase: vi.fn(async (caseId: string) => db.outgoings.filter((x) => x.caseId === caseId).map(copyOutgoing)),
      /** Like the real one: every field is replaced, with who pays it, the gift details and the steps. */
      save: vi.fn(async (id: string | null, input: OutgoingSave) => {
        const v = check(OutgoingSaveSchema, input);
        const values = { ...v, steps: v.steps.map((st) => ({ ...st })), gift: v.gift && { ...v.gift } };
        if (id) return copyOutgoing(patch(db.outgoings, id, values));
        const row = makeOutgoing({ id: v.caseId, clientId: v.clientId }, values);
        db.outgoings.push(row);
        return copyOutgoing(row);
      }),
      /** Its scenario changes go with it (on delete cascade). */
      delete: vi.fn(async (id: string) => {
        const i = db.outgoings.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.outgoings.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.outgoingId !== id);
      }),
    },
    cashAccounts: {
      listAll: vi.fn(async () => db.cashAccounts.map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      listByCase: vi.fn(async (caseId: string) => db.cashAccounts.filter((x) => x.caseId === caseId).map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: CashAccountSave) => {
        const v = check(CashAccountSaveSchema, input);
        if (id) return patch(db.cashAccounts, id, fixedScenario(db.cashAccounts, id, v));
        const row = makeCashAccount({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, v);
        db.cashAccounts.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.cashAccounts.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.cashAccounts.splice(i, 1);
        // on delete set null: a mortgage offset against it no longer is (FAT-101)
        for (const l of db.liabilities) if (l.offsetAssetId === id) l.offsetAssetId = null;
      }),
    },
    properties: {
      listAll: vi.fn(async () => db.properties.map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      listByCase: vi.fn(async (caseId: string) => db.properties.filter((x) => x.caseId === caseId).map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: PropertySave) => {
        const v = check(PropertySaveSchema, input);
        if (id) return patch(db.properties, id, v);
        const row = makeProperty({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, v);
        db.properties.push(row);
        return { ...row };
      }),
      /** Like the real one: refused while a rental income points at it; its sales go with it. */
      delete: vi.fn(async (id: string) => {
        const i = db.properties.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        if (db.incomes.some((x) => x.rental?.propertyAssetId === id)) throw new RepositoryError('invalid_reference', 'This property has rental income. Delete the rent (under Income) first.');
        db.properties.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.propertyId !== id);
        // on delete set null: a mortgage on it is left unsecured (FAT-101)
        for (const l of db.liabilities) if (l.securedOnAssetId === id) l.securedOnAssetId = null;
      }),
    },
    investments: {
      listAll: vi.fn(async () => db.investments.map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      listByCase: vi.fn(async (caseId: string) => db.investments.filter((x) => x.caseId === caseId).map((x) => ({ ...x, owners: x.owners.map((o) => ({ ...o })) }))),
      /** Like the real one: every field is replaced. */
      save: vi.fn(async (id: string | null, input: InvestmentSave) => {
        const v = check(InvestmentSaveSchema, input);
        if (id) return patch(db.investments, id, fixedScenario(db.investments, id, v));
        const row = makeInvestment({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, v);
        db.investments.push(row);
        return { ...row };
      }),
      /** Like the real one: its sales go with it. */
      delete: vi.fn(async (id: string) => {
        const i = db.investments.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.investments.splice(i, 1);
        // the database cascades to its subscription lots (FAT-98)
        for (let j = db.subscriptionLots.length - 1; j >= 0; j--) if (db.subscriptionLots[j].assetId === id) db.subscriptionLots.splice(j, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.investmentId !== id);
      }),
    },
    bonds: {
      listAll: vi.fn(async () => db.bonds.map(copyBond)),
      listByCase: vi.fn(async (caseId: string) => db.bonds.filter((x) => x.caseId === caseId).map(copyBond)),
      /** Like the real one: every field is replaced, the premiums too. */
      save: vi.fn(async (id: string | null, input: BondSave) => {
        const v = check(BondSaveSchema, input);
        if (id) return copyBond(patch(db.bonds, id, fixedScenario(db.bonds, id, v)));
        const row = makeBond({ id: v.caseId, clientId: v.clientId }, v.owners[0].personId, v);
        db.bonds.push(row);
        return copyBond(row);
      }),
      /** Like the real one: its withdrawals go with it. */
      delete: vi.fn(async (id: string) => {
        const i = db.bonds.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.bonds.splice(i, 1);
        db.scenarioEvents = db.scenarioEvents.filter((x) => x.bondId !== id);
      }),
    },
    scenarioEvents: {
      listAll: vi.fn(async () => db.scenarioEvents.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.scenarioEvents.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Like the real one: every field is replaced; one choice per pension per scenario; any number of withdrawal plans. */
      save: vi.fn(async (id: string | null, input: ScenarioEventSave) => {
        const v = check(ScenarioEventSaveSchema, input);
        const row = {
          statePensionId: null, dbPensionId: null, dcPensionId: null, investmentId: null, propertyId: null, bondId: null, assetId: null, targetAssetId: null, triggerKind: null, triggerValue: null, ...v, params: { ...v.params } as Record<string, unknown>,
        };
        if ('investmentId' in v && !db.investments.some((x) => x.id === v.investmentId && x.caseId === v.caseId)) throw new RepositoryError('constraint', 'That investment isn’t in this case.');
        if ('bondId' in v && !db.bonds.some((x) => x.id === v.bondId && x.caseId === v.caseId)) throw new RepositoryError('constraint', 'That bond isn’t in this case.');
        if ('propertyId' in v && !db.properties.some((x) => x.id === v.propertyId && x.caseId === v.caseId)) throw new RepositoryError('constraint', 'That property isn’t in this case.');
        if ('dcPensionId' in v && !db.dcPensions.some((x) => x.id === v.dcPensionId && x.caseId === v.caseId)) throw new RepositoryError('constraint', 'That pension isn’t in this case.');
        if (v.eventType === 'asset_sale' && !db.otherAssets.some((x) => x.id === row.assetId && x.caseId === v.caseId)) throw new RepositoryError('constraint', 'Only a business, car, art or other asset can have a sale.');
        if (id) return patch(db.scenarioEvents, id, row);
        if (v.eventType === 'asset_sale' && db.scenarioEvents.some((x) => x.scenarioId === row.scenarioId && x.eventType === 'asset_sale' && x.assetId === row.assetId)) {
          throw new RepositoryError('conflict', 'This asset already has a sale in this scenario.');
        }
        const clash = db.scenarioEvents.some((x) => x.scenarioId === row.scenarioId
          && ((row.statePensionId && x.statePensionId === row.statePensionId) || (row.dbPensionId && x.dbPensionId === row.dbPensionId)));
        if (clash) throw new RepositoryError('conflict', 'This scenario already has a choice for this pension.');
        if (row.propertyId && db.scenarioEvents.some((x) => x.scenarioId === row.scenarioId && x.propertyId === row.propertyId)) {
          throw new RepositoryError('conflict', 'This property already has a sale in this scenario.');
        }
        const made = makeScenarioEvent({ id: row.scenarioId, caseId: row.caseId }, row);
        db.scenarioEvents.push(made);
        return { ...made };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.scenarioEvents.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.scenarioEvents.splice(i, 1);
      }),
    },
    statePensions: {
      listAll: vi.fn(async () => db.statePensions.map((x) => ({ ...x }))),
      listByCase: vi.fn(async (caseId: string) => db.statePensions.filter((x) => x.caseId === caseId).map((x) => ({ ...x }))),
      /** Upsert on (case, person), like the real one: every field is replaced. */
      save: vi.fn(async (input: StatePensionSave) => {
        const v = check(StatePensionSaveSchema, input);
        const existing = db.statePensions.find((x) => x.caseId === v.caseId && x.personId === v.personId);
        if (existing) return patch(db.statePensions, existing.id, v);
        const row = makeStatePension({ id: v.caseId, clientId: v.clientId }, v.personId, v);
        db.statePensions.push(row);
        return { ...row };
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.statePensions.findIndex((x) => x.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.statePensions.splice(i, 1);
        // the database cascades to the scenario choices about it
        for (let j = db.scenarioEvents.length - 1; j >= 0; j--) if (db.scenarioEvents[j].statePensionId === id) db.scenarioEvents.splice(j, 1);
      }),
    },
    overrides: {
      listAll: vi.fn(async () => db.overrides.map((o) => ({ ...o }))),
      listGlobal: vi.fn(async () => db.overrides.filter((o) => o.scope === 'global').map((o) => ({ ...o }))),
      listForCase: vi.fn(async (caseId: string) => db.overrides.filter((o) => o.scope === 'global' || o.caseId === caseId).map((o) => ({ ...o }))),
      create: vi.fn(async (input: AssumptionOverrideCreate) => {
        const v = check(AssumptionOverrideCreateSchema, input);
        if (db.overrides.some((o) => overlaps(o, v))) throw new RepositoryError('conflict', OVERLAP);
        const o = makeOverride(v);
        db.overrides.push(o);
        return { ...o };
      }),
      set: vi.fn(async (input: AssumptionOverrideCreate) => {
        const v = check(AssumptionOverrideCreateSchema, input);
        paint(db.overrides, v, v.uprateBy != null, { value: v.value, note: v.note, uprateBy: v.uprateBy });
      }),
      clear: vi.fn(async (input: AssumptionOverrideClear) => {
        const v = check(AssumptionOverrideClearSchema, input);
        paint(db.overrides, v, v.rules);
      }),
      update: vi.fn(async (id: string, values: AssumptionOverrideUpdate) => {
        const v = check(AssumptionOverrideUpdateSchema, values);
        const row = db.overrides.find((o) => o.id === id);
        if (!row) throw new RepositoryError('not_found', 'Record not found.');
        const problem =
          v.uprateBy !== undefined && row.uprateBy == null ? 'A value can’t be changed into an uprating rule'
          : v.value === undefined && v.uprateBy === undefined ? null
          : checkOverrideValue(row.key, v.uprateBy ?? row.uprateBy, v.value ?? row.value);
        if (problem) throw new RepositoryError('validation', problem);
        const next = { ...row, ...v };
        if (db.overrides.some((o) => o.id !== id && overlaps(o, next))) throw new RepositoryError('conflict', OVERLAP);
        return patch(db.overrides, id, v as Partial<AssumptionOverride>);
      }),
      delete: vi.fn(async (id: string) => {
        const i = db.overrides.findIndex((o) => o.id === id);
        if (i < 0) throw new RepositoryError('not_found', 'Record not found.');
        db.overrides.splice(i, 1);
      }),
    },
  };

  return { repo, db, repository: repo as unknown as CashFlowRepository };
}
