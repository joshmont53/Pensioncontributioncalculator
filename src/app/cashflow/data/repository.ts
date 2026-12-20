import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import {
  AssumptionOverrideClearSchema, AssumptionOverrideCreateSchema, AssumptionOverrideSchema, AssumptionOverrideUpdateSchema, checkOverrideValue,
  type AssumptionOverride, type AssumptionOverrideClear, type AssumptionOverrideCreate, type AssumptionOverrideUpdate,
  AgeAtDeathSetSchema, CasePersonProfileSchema, PensionAllowancesSetSchema, Section24BroughtForwardSetSchema, CapitalLossesBroughtForwardSetSchema, UnusedAnnualAllowanceSetSchema, type UnusedAnnualAllowanceSet, AttitudeToRiskSetSchema, type AttitudeToRiskSet, type AgeAtDeathSet, type Section24BroughtForwardSet, type CapitalLossesBroughtForwardSet, type CasePersonProfile, type PensionAllowancesSet,
  EmploymentDetailsSchema, IncomeSaveSchema, IncomeSchema, RentalDetailsSchema, SelfEmploymentDetailsSchema, type IncomeSave, type IncomeWithDetails,
  CaseCloneSchema, CaseCreateSchema, CaseSchema, CaseUpdateSchema,
  ClientCreateSchema, ClientOpenSchema, ClientSchema, ClientUpdateSchema,
  ViewKeySchema, ViewModeSchema, ViewPreferenceSchema, type ViewMode, type ViewPreference,
  PersonCreateSchema, PersonSchema, PersonUpdateSchema,
  RelationshipCreateSchema, RelationshipSchema, RelationshipUpdateSchema,
  ScenarioCreateSchema, ScenarioDuplicateSchema, ScenarioSchema, ScenarioUpdateSchema,
  StatePensionSaveSchema, StatePensionSchema, type StatePension, type StatePensionSave,
  DbPensionSaveSchema, DbPensionSchema, type DbPension, type DbPensionSave,
  AnnuitySaveSchema, AnnuitySchema, type Annuity, type AnnuitySave,
  ContributionSaveSchema, ContributionSchema, type Contribution, type ContributionSave,
  SubscriptionLotSaveSchema,
  ScenarioFundingOrderSchema,
  ScenarioFundingPlanSchema,
  ScenarioFundingSaveSchema,
  type ScenarioFundingRows,
  RetirementAgeSaveSchema, ScenarioRetirementAgeSchema, type RetirementAgeSave, type ScenarioRetirementAge,
  type ScenarioFundingSave, SubscriptionLotSchema, type SubscriptionLot, type SubscriptionLotSave,
  StudentLoanSaveSchema, StudentLoanSchema, type StudentLoan, type StudentLoanSave,
  OutgoingRowSchema, OutgoingShareSchema, GiftDetailsSchema, OutgoingStepRowSchema, OutgoingSaveSchema, outgoingFromRows, type Outgoing, type OutgoingSave,
  LiabilitySchema, LiabilitySaveSchema, type Liability, type LiabilitySave, ProtectionPolicySchema, ProtectionPolicySaveSchema, type ProtectionPolicy, type ProtectionPolicySave,
  AssetOwnershipSchema, AssetSchema, DcPensionDetailsSchema, DcPensionSaveSchema, dcPensionFromRows, type DcPension, type DcPensionSave,
  CashAccountSaveSchema, CashDetailsSchema, cashAccountFromRows, type CashAccount, type CashAccountSave,
  PropertyDetailsSchema, PropertyResidencePeriodRowSchema, PropertySaveSchema, propertyFromRows, type Property, type PropertySave,
  OTHER_ASSET_CATEGORY, OtherAssetDetailsSchema, OtherAssetSaveSchema, otherAssetFromRows, type OtherAsset, type OtherAssetSave,
  InvestmentDetailsSchema, InvestmentSaveSchema, investmentFromRows, type Investment, type InvestmentSave,
  BondDetailsSchema, BondPremiumRowSchema, BondSaveSchema, bondFromRows, type Bond, type BondSave,
  ScenarioEventSaveSchema, ScenarioEventSchema, type ScenarioEvent, type ScenarioEventSave,
  type Case, type CaseClone, type CaseCreate, type CaseUpdate,
  type Client, type ClientCreate, type ClientOpen, type ClientUpdate,
  type Person, type PersonCreate, type PersonUpdate,
  type Relationship, type RelationshipCreate, type RelationshipUpdate,
  type Scenario, type ScenarioCreate, type ScenarioDuplicate, type ScenarioUpdate,
} from '@calc/core/cashflow';
import type { Database } from './database.types';
import { camelize, snakeize } from './caseConvert';
import { fromDatabaseError, RepositoryError, toRepositoryError } from './errors';
import { getSupabase } from './supabaseClient';

type Db = SupabaseClient<Database>;
type Table = keyof Database['public']['Tables'];
type Result = { data: unknown; error: { code?: string; message?: string } | null };

export interface ListOptions {
  /** Include archived records (hidden by default). */
  includeArchived?: boolean;
}

/** Validate input before anything is sent. */
function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw toRepositoryError(result.error);
  return result.data;
}

function ensureChanges(patch: object) {
  if (Object.values(patch).every((v) => v === undefined)) {
    throw new RepositoryError('validation', 'Nothing to update.');
  }
}

/** Check a Supabase result and convert rows to camelCase domain objects. */
function rows<T>(schema: z.ZodType<T>, { data, error }: Result): T[] {
  if (error) throw fromDatabaseError(error);
  return ((data as object[] | null) ?? []).map((r) => schema.parse(camelize(r)));
}

function one<T>(schema: z.ZodType<T>, { data, error }: Result): T {
  if (error) throw fromDatabaseError(error);
  if (!data) throw new RepositoryError('not_found', 'Record not found.');
  return schema.parse(camelize(data as object));
}

function maybeOne<T>(schema: z.ZodType<T>, { data, error }: Result): T | null {
  if (error) throw fromDatabaseError(error);
  return data ? schema.parse(camelize(data as object)) : null;
}

/** Wrap so callers only ever see RepositoryError. */
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw toRepositoryError(e);
  }
}

// Shared create / get / update / archive for the simple tables.
function crud<T>(db: Db, table: Table, schema: z.ZodType<T>) {
  // Casts: the generic table name loses supabase-js's per-table typing; the
  // schemas and the drift check (driftCheck.ts) keep the shapes honest.
  const from = () => db.from(table) as unknown as ReturnType<Db['from']>;
  return {
    async insert(values: Record<string, unknown>): Promise<T> {
      return one(schema, await from().insert(values as never).select().single());
    },
    async get(id: string): Promise<T | null> {
      return maybeOne(schema, await from().select('*').eq('id', id).maybeSingle());
    },
    async update(id: string, values: Record<string, unknown>): Promise<T> {
      return one(schema, await from().update(values as never).eq('id', id).select().single());
    },
  };
}

/**
 * An income with its details. Each details table has two foreign keys to
 * incomes, (id, owner_id) and (id, income_type), so the embed must name one
 * or PostgREST refuses the query (PGRST201). Checked against the live API by
 * tests/live/cashflowLiveQueries.test.ts.
 */
export const INCOME_SELECT =
  '*, employment_details!employment_details_income_id_owner_id_fkey(*), self_employment_details!self_employment_details_income_id_owner_id_fkey(*), rental_details!rental_details_income_id_owner_id_fkey(*)';

/** A row from incomes with its embedded 1:1 details (PostgREST returns an object, or null). */
function toIncomeWithDetails(row: Record<string, unknown>): IncomeWithDetails {
  const { employment_details: e, self_employment_details: se, rental_details: r, ...income } = row;
  const embedded = (v: unknown) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null)) as object | null;
  const emp = embedded(e);
  const self = embedded(se);
  const rental = embedded(r);
  return {
    ...IncomeSchema.parse(camelize(income)),
    employment: emp ? EmploymentDetailsSchema.parse(camelize(emp)) : null,
    selfEmployment: self ? SelfEmploymentDetailsSchema.parse(camelize(self)) : null,
    rental: rental ? RentalDetailsSchema.parse(camelize(rental)) : null,
  };
}

/** An asset with its owners and its DC pension details, embedded (each through the foreign key on (asset_id, owner_id)). */
const DC_PENSION_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), dc_pension_details!dc_pension_details_asset_id_owner_id_fkey(*)';

/** A pension asset row with its embedded owner and details, as the combined record. */
function toDcPension(row: Record<string, unknown>): DcPension {
  const { asset_ownership: owners, dc_pension_details: details, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [owner] = list(owners);
  const [d] = list(details);
  if (!owner || !d) throw new RepositoryError('validation', 'A pension record is incomplete.');
  return dcPensionFromRows(AssetSchema.parse(camelize(asset)), AssetOwnershipSchema.parse(camelize(owner)), DcPensionDetailsSchema.parse(camelize(d)));
}

const CASH_ACCOUNT_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), cash_details!cash_details_asset_id_owner_id_fkey(*)';

/** A cash asset row with its embedded owners and details, as the combined record. */
function toCashAccount(row: Record<string, unknown>): CashAccount {
  const { asset_ownership: owners, cash_details: details, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [d] = list(details);
  const ownerRows = list(owners);
  if (!d || ownerRows.length === 0) throw new RepositoryError('validation', 'A cash account record is incomplete.');
  return cashAccountFromRows(AssetSchema.parse(camelize(asset)), ownerRows.map((o) => AssetOwnershipSchema.parse(camelize(o))), CashDetailsSchema.parse(camelize(d)));
}

const OTHER_ASSET_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), other_asset_details!other_asset_details_asset_id_owner_id_fkey(*)';
const OTHER_CATEGORIES = ['business', 'tangible', 'other'];

/** A business, car, art or other asset row with its embedded owners and details, as the combined record (FAT-107). */
function toOtherAsset(row: Record<string, unknown>): OtherAsset {
  const { asset_ownership: owners, other_asset_details: details, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [d] = list(details);
  const ownerRows = list(owners);
  if (!d || ownerRows.length === 0) throw new RepositoryError('validation', 'An asset record is incomplete.');
  return otherAssetFromRows(AssetSchema.parse(camelize(asset)), ownerRows.map((o) => AssetOwnershipSchema.parse(camelize(o))), OtherAssetDetailsSchema.parse(camelize(d)));
}

const PROPERTY_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), property_details!property_details_asset_id_owner_id_fkey(*), property_residence_periods!property_residence_periods_asset_id_owner_id_fkey(*)';

/** A property asset row with its embedded owners and details, as the combined record (FAT-78). */
function toProperty(row: Record<string, unknown>): Property {
  const { asset_ownership: owners, property_details: details, property_residence_periods: periods, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [d] = list(details);
  const ownerRows = list(owners);
  if (!d || ownerRows.length === 0) throw new RepositoryError('validation', 'A property record is incomplete.');
  return propertyFromRows(
    AssetSchema.parse(camelize(asset)), ownerRows.map((o) => AssetOwnershipSchema.parse(camelize(o))), PropertyDetailsSchema.parse(camelize(d)),
    list(periods).map((r) => PropertyResidencePeriodRowSchema.parse(camelize(r))),
  );
}

const INVESTMENT_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), investment_details!investment_details_asset_id_owner_id_fkey(*)';

/** An investment asset row with its embedded owners and details, as the combined record (FAT-89). */
function toInvestment(row: Record<string, unknown>): Investment {
  const { asset_ownership: owners, investment_details: details, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [d] = list(details);
  const ownerRows = list(owners);
  if (!d || ownerRows.length === 0) throw new RepositoryError('validation', 'An investment record is incomplete.');
  return investmentFromRows(AssetSchema.parse(camelize(asset)), ownerRows.map((o) => AssetOwnershipSchema.parse(camelize(o))), InvestmentDetailsSchema.parse(camelize(d)));
}

/**
 * An item of spending with who pays it, its gift details and its steps (FAT-100). Each part has two foreign keys to
 * outgoings, (outgoing_id) and (outgoing_id, case_id), so the embed names one.
 */
export const OUTGOING_SELECT =
  '*, outgoing_shares!outgoing_shares_outgoing_id_fkey(*), gift_details!gift_details_outgoing_id_fkey(*), outgoing_steps!outgoing_steps_outgoing_id_fkey(*)';

/** An outgoings row with its embedded parts, as the combined record. */
function toOutgoing(row: Record<string, unknown>): Outgoing {
  const { outgoing_shares: shares, gift_details: gift, outgoing_steps: steps, ...outgoing } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [g] = list(gift);
  return outgoingFromRows(
    OutgoingRowSchema.parse(camelize(outgoing)), list(shares).map((r) => OutgoingShareSchema.parse(camelize(r))),
    g ? GiftDetailsSchema.parse(camelize(g)) : null, list(steps).map((r) => OutgoingStepRowSchema.parse(camelize(r))),
  );
}

/** A liability with its borrowers (FAT-101). */
export const LIABILITY_SELECT = '*, liability_ownership!liability_ownership_liability_id_case_id_fkey(*)';

/** A protection policy with its lives (FAT-104). */
export const POLICY_SELECT = '*, policy_lives!policy_lives_policy_id_case_id_fkey(*)';

/** A protection_policies row with its embedded lives, as the combined record (lives in the order they were added). */
function toPolicy(row: Record<string, unknown>): ProtectionPolicy {
  const { policy_lives: lives, ...policy } = row;
  const list = (Array.isArray(lives) ? lives : lives ? [lives] : []) as Record<string, unknown>[];
  return ProtectionPolicySchema.parse({
    ...camelize(policy),
    lives: [...list].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).map((l) => l.person_id),
  });
}

/** A liabilities row with its embedded borrowers, as the combined record. */
function toLiability(row: Record<string, unknown>): Liability {
  const { liability_ownership: owners, ...liability } = row;
  const list = (Array.isArray(owners) ? owners : owners ? [owners] : []) as Record<string, unknown>[];
  return LiabilitySchema.parse({
    ...camelize(liability),
    owners: list.map((o) => ({ personId: o.person_id, share: Number(o.share) })),
  });
}

const BOND_SELECT =
  '*, asset_ownership!asset_ownership_asset_id_owner_id_fkey(*), bond_details!bond_details_asset_id_owner_id_fkey(*), bond_premiums!bond_premiums_asset_id_owner_id_fkey(*)';
/** The investment bond asset types (FAT-93): kept out of the investment lists, which are the GIAs (and later other wrappers). */
const BOND_TYPES = '(onshore_bond,offshore_bond)';

/** A bond asset row with its embedded owners, details and premiums, as the combined record (FAT-93). */
function toBond(row: Record<string, unknown>): Bond {
  const { asset_ownership: owners, bond_details: details, bond_premiums: premiums, ...asset } = row;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []) as object[];
  const [d] = list(details);
  const ownerRows = list(owners);
  const premiumRows = list(premiums);
  if (!d || ownerRows.length === 0 || premiumRows.length === 0) throw new RepositoryError('validation', 'A bond record is incomplete.');
  return bondFromRows(
    AssetSchema.parse(camelize(asset)), ownerRows.map((o) => AssetOwnershipSchema.parse(camelize(o))), BondDetailsSchema.parse(camelize(d)),
    premiumRows.map((r) => BondPremiumRowSchema.parse(camelize(r))),
  );
}

export function createCashFlowRepository(db: Db = getSupabase()) {
  const clientsT = crud(db, 'clients', ClientSchema);
  const peopleT = crud(db, 'people', PersonSchema);
  const relationshipsT = crud(db, 'relationships', RelationshipSchema);
  const casesT = crud(db, 'cases', CaseSchema);
  const scenariosT = crud(db, 'scenarios', ScenarioSchema);
  const overridesT = crud(db, 'assumption_overrides', AssumptionOverrideSchema);
  const now = () => new Date().toISOString();

  return {
    clients: {
      list: ({ includeArchived = false }: ListOptions = {}): Promise<Client[]> =>
        run(async () => {
          let q = db.from('clients').select('*');
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(ClientSchema, await q.order('name'));
        }),
      get: (id: string) => run(() => clientsT.get(id)),
      create: (input: ClientCreate) => run(() => clientsT.insert(snakeize(validate(ClientCreateSchema, input)))),
      update: (id: string, patch: ClientUpdate) =>
        run(() => {
          const v = validate(ClientUpdateSchema, patch);
          ensureChanges(v);
          return clientsT.update(id, snakeize(v));
        }),
      archive: (id: string) => run(() => clientsT.update(id, { archived_at: now() })),
      restore: (id: string) => run(() => clientsT.update(id, { archived_at: null })),
    },

    /** When each client was last opened (FAT-152), for the Clients table and Home. */
    clientOpens: {
      list: (): Promise<ClientOpen[]> =>
        run(async () => rows(ClientOpenSchema, await db.from('client_opens').select('*').order('last_opened_at', { ascending: false }))),
      /** Stamps the client as opened now (the database's clock). */
      markOpened: (clientId: string): Promise<ClientOpen> =>
        run(async () => one(ClientOpenSchema, await db.rpc('mark_client_opened', { p_client_id: clientId }))),
    },

    /** The view (cards, table, visual) the adviser last chose on each tab (FAT-184). */
    viewPreferences: {
      list: (): Promise<ViewPreference[]> =>
        run(async () => rows(ViewPreferenceSchema, await db.from('view_preferences').select('*'))),
      /** Saves the view for one tab, replacing any earlier choice. */
      set: (viewKey: string, view: ViewMode): Promise<ViewPreference> =>
        run(async () => {
          const key = validate(ViewKeySchema, viewKey);
          const v = validate(ViewModeSchema, view);
          return one(ViewPreferenceSchema, await db.rpc('set_view_preference', { p_view_key: key, p_view: v }));
        }),
    },

    people: {
      /** Everyone in every household, for the Clients table (one request, not one per client). */
      listAll: ({ includeArchived = false }: ListOptions = {}): Promise<Person[]> =>
        run(async () => {
          let q = db.from('people').select('*');
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(PersonSchema, await q.order('is_client', { ascending: false }).order('created_at'));
        }),
      listByClient: (clientId: string, { includeArchived = false }: ListOptions = {}): Promise<Person[]> =>
        run(async () => {
          let q = db.from('people').select('*').eq('client_id', clientId);
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(PersonSchema, await q.order('is_client', { ascending: false }).order('created_at'));
        }),
      get: (id: string) => run(() => peopleT.get(id)),
      create: (input: PersonCreate) => run(() => peopleT.insert(snakeize(validate(PersonCreateSchema, input)))),
      update: (id: string, patch: PersonUpdate) =>
        run(() => {
          const v = validate(PersonUpdateSchema, patch);
          ensureChanges(v);
          return peopleT.update(id, snakeize(v));
        }),
      archive: (id: string) => run(() => peopleT.update(id, { archived_at: now() })),
      restore: (id: string) => run(() => peopleT.update(id, { archived_at: null })),
    },

    relationships: {
      listByClient: (clientId: string): Promise<Relationship[]> =>
        run(async () =>
          rows(RelationshipSchema, await db.from('relationships').select('*').eq('client_id', clientId).order('created_at')),
        ),
      create: (input: RelationshipCreate) =>
        run(() => relationshipsT.insert(snakeize(validate(RelationshipCreateSchema, input)))),
      update: (id: string, patch: RelationshipUpdate) =>
        run(() => {
          const v = validate(RelationshipUpdateSchema, patch);
          ensureChanges(v);
          return relationshipsT.update(id, snakeize(v));
        }),
      /** Relationships are deleted outright (no archive). */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('relationships').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    cases: {
      /** Every case for every client, newest valuation first, for the Clients table. */
      listAll: ({ includeArchived = false }: ListOptions = {}): Promise<Case[]> =>
        run(async () => {
          let q = db.from('cases').select('*');
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(CaseSchema, await q.order('valuation_date', { ascending: false }));
        }),
      listByClient: (clientId: string, { includeArchived = false }: ListOptions = {}): Promise<Case[]> =>
        run(async () => {
          let q = db.from('cases').select('*').eq('client_id', clientId);
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(CaseSchema, await q.order('valuation_date', { ascending: false }));
        }),
      get: (id: string) => run(() => casesT.get(id)),
      /** Creates the case and its Base scenario in one transaction. */
      create: (input: CaseCreate): Promise<Case> =>
        run(async () => {
          const v = validate(CaseCreateSchema, input);
          return one(
            CaseSchema,
            await db.rpc('create_case', {
              p_client_id: v.clientId,
              p_name: v.name,
              p_valuation_date: v.valuationDate,
              p_start_tax_year: v.startTaxYear,
              p_base_scenario_name: v.baseScenarioName,
              ...(v.notes ? { p_notes: v.notes } : {}),
            }),
          );
        }),
      update: (id: string, patch: CaseUpdate) =>
        run(() => {
          const v = validate(CaseUpdateSchema, patch);
          ensureChanges(v);
          return casesT.update(id, snakeize(v));
        }),
      /** Deep-copies a case (as a draft) and its current scenarios into a new case, in one transaction. */
      clone: (sourceCaseId: string, input: CaseClone): Promise<Case> =>
        run(async () => {
          const v = validate(CaseCloneSchema, input);
          return one(
            CaseSchema,
            await db.rpc('clone_case', {
              p_source_case_id: sourceCaseId,
              p_name: v.name,
              p_valuation_date: v.valuationDate,
              p_start_tax_year: v.startTaxYear,
            }),
          );
        }),
      archive: (id: string) => run(() => casesT.update(id, { archived_at: now() })),
      restore: (id: string) => run(() => casesT.update(id, { archived_at: null })),
    },

    scenarios: {
      /** Every scenario in every case, base first, for the Clients table. */
      listAll: ({ includeArchived = false }: ListOptions = {}): Promise<Scenario[]> =>
        run(async () => {
          let q = db.from('scenarios').select('*');
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(ScenarioSchema, await q.order('is_base', { ascending: false }).order('sort_order').order('created_at'));
        }),
      listByCase: (caseId: string, { includeArchived = false }: ListOptions = {}): Promise<Scenario[]> =>
        run(async () => {
          let q = db.from('scenarios').select('*').eq('case_id', caseId);
          if (!includeArchived) q = q.is('archived_at', null);
          return rows(ScenarioSchema, await q.order('is_base', { ascending: false }).order('sort_order').order('created_at'));
        }),
      get: (id: string) => run(() => scenariosT.get(id)),
      create: (input: ScenarioCreate) =>
        run(() => scenariosT.insert(snakeize(validate(ScenarioCreateSchema, input)))),
      update: (id: string, patch: ScenarioUpdate) =>
        run(() => {
          const v = validate(ScenarioUpdateSchema, patch);
          ensureChanges(v);
          return scenariosT.update(id, snakeize(v));
        }),
      /** The base scenario can't be archived (make another the base first). */
      archive: (id: string) => run(() => scenariosT.update(id, { archived_at: now() })),
      restore: (id: string) => run(() => scenariosT.update(id, { archived_at: null })),
      /** Copies a scenario and its decisions into the same case, at the end (never as the base). */
      duplicate: (id: string, input: ScenarioDuplicate): Promise<Scenario> =>
        run(async () => {
          const v = validate(ScenarioDuplicateSchema, input);
          return one(ScenarioSchema, await db.rpc('duplicate_scenario', { p_source_scenario_id: id, p_name: v.name }));
        }),
      /** Makes this scenario the case's base; the previous base becomes an ordinary scenario. */
      setBase: (id: string): Promise<Scenario> =>
        run(async () => one(ScenarioSchema, await db.rpc('set_base_scenario', { p_scenario_id: id }))),
    },

    /** Per-case facts about people (FAT-48: age at death). A row exists only once something is overridden. */
    profiles: {
      /** Every case's profiles, for Home's projections (FAT-156); read-only, ordered as listByCase. */
      listAll: (): Promise<CasePersonProfile[]> =>
        run(async () => rows(CasePersonProfileSchema, await db.from('case_person_profiles').select('*').order('created_at'))),
      listByCase: (caseId: string): Promise<CasePersonProfile[]> =>
        run(async () =>
          rows(CasePersonProfileSchema, await db.from('case_person_profiles').select('*').eq('case_id', caseId).order('created_at')),
        ),
      /** Sets the age at death, or clears it (null) to go back to the ONS default. */
      setAgeAtDeath: (input: AgeAtDeathSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(AgeAtDeathSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
      /**
       * Sets the lump sum allowances used before the model and any protection (FAT-69).
       * Only these columns are written, so the age at death is kept.
       */
      setPensionAllowances: (input: PensionAllowancesSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(PensionAllowancesSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
      /** Sets the Section 24 finance costs brought forward from before the case (FAT-80); only that column is written. */
      setSection24BroughtForward: (input: Section24BroughtForwardSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(Section24BroughtForwardSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
      /** Sets the unused pension annual allowance for the 3 tax years before the case (FAT-103); only those columns are written. */
      setUnusedAnnualAllowance: (input: UnusedAnnualAllowanceSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(UnusedAnnualAllowanceSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
      /** Sets a client's attitude to risk (FAT-171); only that column is written. */
      setAttitudeToRisk: (input: AttitudeToRiskSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(AttitudeToRiskSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
      /** Sets the capital losses brought forward from before the case (FAT-91); only that column is written. */
      setCapitalLossesBroughtForward: (input: CapitalLossesBroughtForwardSet): Promise<CasePersonProfile> =>
        run(async () => {
          const v = validate(CapitalLossesBroughtForwardSetSchema, input);
          return one(
            CasePersonProfileSchema,
            await db
              .from('case_person_profiles')
              .upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' })
              .select()
              .single(),
          );
        }),
    },

    /** Income facts (FAT-20). An income and its type's details are saved together, atomically. */
    incomes: {
      /** Every case's incomes with their details, for Home's projections (FAT-156); read-only, ordered as listByCase. */
      listAll: (): Promise<IncomeWithDetails[]> =>
        run(async () => {
          const { data, error } = await db.from('incomes').select(INCOME_SELECT).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return ((data as Record<string, unknown>[] | null) ?? []).map(toIncomeWithDetails);
        }),
      listByCase: (caseId: string): Promise<IncomeWithDetails[]> =>
        run(async () => {
          const { data, error } = await db
            .from('incomes')
            .select(INCOME_SELECT)
            .eq('case_id', caseId)
            .order('created_at')
            .order('id');
          if (error) throw fromDatabaseError(error);
          return ((data as Record<string, unknown>[] | null) ?? []).map(toIncomeWithDetails);
        }),
      /** Creates (id null) or replaces an income and its details. */
      save: (id: string | null, input: IncomeSave): Promise<IncomeWithDetails> =>
        run(async () => {
          const { employment, selfEmployment, rental, ...income } = validate(IncomeSaveSchema, input);
          const details = employment ?? selfEmployment ?? rental;
          const saved = one(
            IncomeSchema,
            await db.rpc('save_income', {
              p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
              p_income: snakeize(income) as never,
              ...(details ? { p_details: snakeize(details) as never } : {}),
            }),
          );
          const { data, error } = await db
            .from('incomes')
            .select(INCOME_SELECT)
            .eq('id', saved.id)
            .single();
          if (error) throw fromDatabaseError(error);
          return toIncomeWithDetails(data as Record<string, unknown>);
        }),
      /** Incomes are deleted outright (a cloned case is the history); details go with them. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('incomes').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** State Pension facts (FAT-63): one per person per case. The engine works out the income. */
    statePensions: {
      /** Every case's State Pensions, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<StatePension[]> =>
        run(async () => rows(StatePensionSchema, await db.from('state_pensions').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<StatePension[]> =>
        run(async () =>
          rows(StatePensionSchema, await db.from('state_pensions').select('*').eq('case_id', caseId).order('created_at').order('id')),
        ),
      /** Creates or replaces the person's State Pension for the case (every field is saved). */
      save: (input: StatePensionSave): Promise<StatePension> =>
        run(async () => {
          const v = validate(StatePensionSaveSchema, input);
          return one(
            StatePensionSchema,
            await db.from('state_pensions').upsert(snakeize(v) as never, { onConflict: 'case_id,person_id' }).select().single(),
          );
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('state_pensions').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Defined benefit pensions (FAT-64): several per person per case. The engine works out the income and tax-free cash. */
    dbPensions: {
      /** Every case's schemes, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<DbPension[]> =>
        run(async () => rows(DbPensionSchema, await db.from('db_pensions').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<DbPension[]> =>
        run(async () => rows(DbPensionSchema, await db.from('db_pensions').select('*').eq('case_id', caseId).order('created_at').order('id'))),
      /** Creates (id null) or replaces a scheme (every field is saved). */
      save: (id: string | null, input: DbPensionSave): Promise<DbPension> =>
        run(async () => {
          const v = snakeize(validate(DbPensionSaveSchema, input));
          return id
            ? one(DbPensionSchema, await db.from('db_pensions').update(v as never).eq('id', id).select().single())
            : one(DbPensionSchema, await db.from('db_pensions').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('db_pensions').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Annuities already being paid (FAT-65): several per person per case. The engine works out the income. */
    annuities: {
      /** Every case's annuities, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Annuity[]> =>
        run(async () => rows(AnnuitySchema, await db.from('annuities').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<Annuity[]> =>
        run(async () => rows(AnnuitySchema, await db.from('annuities').select('*').eq('case_id', caseId).order('created_at').order('id'))),
      /** Creates (id null) or replaces an annuity (every field is saved). */
      save: (id: string | null, input: AnnuitySave): Promise<Annuity> =>
        run(async () => {
          const v = snakeize(validate(AnnuitySaveSchema, input));
          return id
            ? one(AnnuitySchema, await db.from('annuities').update(v as never).eq('id', id).select().single())
            : one(AnnuitySchema, await db.from('annuities').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('annuities').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Pension contributions into DC pensions (FAT-82), several per pot, and Gift Aid donations (FAT-83). The engine works out the tax relief and the pot. */
    contributions: {
      /** Every case's contributions, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Contribution[]> =>
        run(async () => rows(ContributionSchema, await db.from('contributions').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<Contribution[]> =>
        run(async () => rows(ContributionSchema, await db.from('contributions').select('*').eq('case_id', caseId).order('created_at').order('id'))),
      /** Creates (id null) or replaces a contribution (every field is saved). */
      save: (id: string | null, input: ContributionSave): Promise<Contribution> =>
        run(async () => {
          const v = snakeize(validate(ContributionSaveSchema, input));
          return id
            ? one(ContributionSchema, await db.from('contributions').update(v as never).eq('id', id).select().single())
            : one(ContributionSchema, await db.from('contributions').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('contributions').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** A VCT, EIS or SEIS holding's existing subscriptions (FAT-98), each with its date, amount and relief. */
    subscriptionLots: {
      /** Every case's lots, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<SubscriptionLot[]> =>
        run(async () => rows(SubscriptionLotSchema, await db.from('subscription_lots').select('*').order('subscription_date').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<SubscriptionLot[]> =>
        run(async () => rows(SubscriptionLotSchema, await db.from('subscription_lots').select('*').eq('case_id', caseId).order('subscription_date').order('created_at').order('id'))),
      /** Creates (id null) or replaces a lot (every field is saved). */
      save: (id: string | null, input: SubscriptionLotSave): Promise<SubscriptionLot> =>
        run(async () => {
          const v = snakeize(validate(SubscriptionLotSaveSchema, input));
          return id
            ? one(SubscriptionLotSchema, await db.from('subscription_lots').update(v as never).eq('id', id).select().single())
            : one(SubscriptionLotSchema, await db.from('subscription_lots').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('subscription_lots').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Shortfall funding choices (FAT-113): each scenario's plan choices and custom order. Read for a case (or every
     * case, for Home) and saved a scenario at a time, replacing what was there.
     */
    scenarioFunding: {
      /** Every case's choices, for Home's projections; read-only. */
      listAll: (): Promise<ScenarioFundingRows> =>
        run(async () => ({
          plans: rows(ScenarioFundingPlanSchema, await db.from('scenario_funding_plans').select('*').order('created_at').order('asset_id')),
          order: rows(ScenarioFundingOrderSchema, await db.from('scenario_funding_order').select('*').order('scenario_id').order('position')),
        })),
      listByCase: (caseId: string): Promise<ScenarioFundingRows> =>
        run(async () => ({
          plans: rows(ScenarioFundingPlanSchema, await db.from('scenario_funding_plans').select('*').eq('case_id', caseId).order('created_at').order('asset_id')),
          order: rows(ScenarioFundingOrderSchema, await db.from('scenario_funding_order').select('*').eq('case_id', caseId).order('scenario_id').order('position')),
        })),
      /** Replaces a scenario's plan choices and custom order, in one transaction. */
      save: (scenarioId: string, input: ScenarioFundingSave): Promise<void> =>
        run(async () => {
          const v = validate(ScenarioFundingSaveSchema, input);
          const { error } = await db.rpc('save_scenario_funding', {
            p_scenario_id: scenarioId,
            p_plans: v.plans.map((x) => snakeize(x)) as never,
            p_order: v.order.map((x) => snakeize(x)) as never,
          });
          if (error) throw fromDatabaseError(error);
        }),
    },

    /**
     * Retirement ages (FAT-199): a person's planned retirement age in each scenario. The base scenario's is the
     * default; another scenario without its own uses it. Read for a case (or every case, for Home).
     */
    retirementAges: {
      /** Every case's ages, for Home's projections; read-only. */
      listAll: (): Promise<ScenarioRetirementAge[]> =>
        run(async () => rows(ScenarioRetirementAgeSchema, await db.from('scenario_retirement_ages').select('*').order('scenario_id').order('person_id'))),
      listByCase: (caseId: string): Promise<ScenarioRetirementAge[]> =>
        run(async () => rows(ScenarioRetirementAgeSchema, await db.from('scenario_retirement_ages').select('*').eq('case_id', caseId).order('scenario_id').order('person_id'))),
      /** Sets a person's age in a scenario; null removes it, so another scenario uses the base scenario's again. */
      set: (scenarioId: string, input: RetirementAgeSave): Promise<void> =>
        run(async () => {
          const v = validate(RetirementAgeSaveSchema, input);
          const { error } = await db.rpc('set_retirement_age', {
            p_scenario_id: scenarioId, p_person_id: v.personId, p_age: v.retirementAge as number, // null removes it (the generated type can't say so)
          });
          if (error) throw fromDatabaseError(error);
        }),
    },

    /** Student loans (FAT-86): one per plan per person per case. The engine works out the repayments. */
    studentLoans: {
      /** Every case's student loans, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<StudentLoan[]> =>
        run(async () => rows(StudentLoanSchema, await db.from('student_loans').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<StudentLoan[]> =>
        run(async () => rows(StudentLoanSchema, await db.from('student_loans').select('*').eq('case_id', caseId).order('created_at').order('id'))),
      /** Creates (id null) or replaces a student loan (every field is saved). */
      save: (id: string | null, input: StudentLoanSave): Promise<StudentLoan> =>
        run(async () => {
          const v = snakeize(validate(StudentLoanSaveSchema, input));
          return id
            ? one(StudentLoanSchema, await db.from('student_loans').update(v as never).eq('id', id).select().single())
            : one(StudentLoanSchema, await db.from('student_loans').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('student_loans').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Spending (FAT-100): items of spending, each with who pays it, a gift's details and its step changes. */
    /** Mortgages, loans and credit (FAT-101): each with its borrowers. Changes in a scenario are scenario events. */
    liabilities: {
      /** Every case's liabilities, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Liability[]> =>
        run(async () => {
          const { data, error } = await db.from('liabilities').select(LIABILITY_SELECT).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toLiability(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<Liability[]> =>
        run(async () => {
          const { data, error } = await db.from('liabilities').select(LIABILITY_SELECT).eq('case_id', caseId).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toLiability(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a liability and its borrowers (every field is saved), in one transaction. */
      save: (id: string | null, input: LiabilitySave): Promise<Liability> =>
        run(async () => {
          const { owners, ...liability } = validate(LiabilitySaveSchema, input);
          const { data: saved, error: saveError } = await db.rpc('save_liability', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_liability: snakeize(liability) as never,
            p_owners: owners.map((o) => snakeize(o)) as never,
          });
          if (saveError) throw fromDatabaseError(saveError);
          const { data, error } = await db.from('liabilities').select(LIABILITY_SELECT).eq('id', (saved as { id: string }).id).single();
          if (error) throw fromDatabaseError(error);
          return toLiability(data as Record<string, unknown>);
        }),
      /** Deletes the liability; its borrowers and its scenario changes go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('liabilities').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Protection policies (FAT-104): each with its lives. Changes in a scenario are scenario events. */
    protectionPolicies: {
      /** Every case's policies, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<ProtectionPolicy[]> =>
        run(async () => {
          const { data, error } = await db.from('protection_policies').select(POLICY_SELECT).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toPolicy(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<ProtectionPolicy[]> =>
        run(async () => {
          const { data, error } = await db.from('protection_policies').select(POLICY_SELECT).eq('case_id', caseId).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toPolicy(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a policy and its lives (every field is saved), in one transaction. */
      save: (id: string | null, input: ProtectionPolicySave): Promise<ProtectionPolicy> =>
        run(async () => {
          const { lives, ...policy } = validate(ProtectionPolicySaveSchema, input);
          const { data: saved, error: saveError } = await db.rpc('save_protection_policy', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_policy: snakeize(policy) as never,
            p_lives: lives as never,
          });
          if (saveError) throw fromDatabaseError(saveError);
          const { data, error } = await db.from('protection_policies').select(POLICY_SELECT).eq('id', (saved as { id: string }).id).single();
          if (error) throw fromDatabaseError(error);
          return toPolicy(data as Record<string, unknown>);
        }),
      /** Deletes the policy; its lives and its scenario changes go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('protection_policies').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    outgoings: {
      /** Every case's spending, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Outgoing[]> =>
        run(async () => {
          const { data, error } = await db.from('outgoings').select(OUTGOING_SELECT).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toOutgoing(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<Outgoing[]> =>
        run(async () => {
          const { data, error } = await db.from('outgoings').select(OUTGOING_SELECT).eq('case_id', caseId).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toOutgoing(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces an item, who pays it, its gift details and its steps (every field is saved), in one transaction. */
      save: (id: string | null, input: OutgoingSave): Promise<Outgoing> =>
        run(async () => {
          const { personId, gift, steps, ...item } = validate(OutgoingSaveSchema, input);
          const saved = one(OutgoingRowSchema, await db.rpc('save_outgoing', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_outgoing: snakeize(item) as never,
            p_person_id: personId as string,
            p_gift: (gift ? snakeize(gift) : null) as never,
            p_steps: steps.map((st) => snakeize(st)) as never,
          }));
          const { data, error } = await db.from('outgoings').select(OUTGOING_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toOutgoing(data as Record<string, unknown>);
        }),
      /** Deletes the item; its parts and its scenario changes go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('outgoings').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Defined contribution pensions (FAT-67): several per person per case. Each is an asset (category pension) with
     * one owner and its details, read and written together. The engine projects the fund.
     */
    dcPensions: {
      /** Every case's DC pensions, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<DcPension[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(DC_PENSION_SELECT).eq('category', 'pension').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toDcPension(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<DcPension[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(DC_PENSION_SELECT).eq('case_id', caseId).eq('category', 'pension').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toDcPension(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a DC pension, its owner and its details (every field is saved), in one transaction. */
      save: (id: string | null, input: DcPensionSave): Promise<DcPension> =>
        run(async () => {
          const v = validate(DcPensionSaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_dc_pension', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({
              caseId: v.caseId, clientId: v.clientId, name: v.provider, currentValue: v.fundValue, valueAsAt: v.valueAsAt,
              growthRate: v.growthRate, annualCharge: v.annualCharge, riskLevel: v.riskLevel, scenarioId: v.scenarioId,
            }) as never,
            p_person_id: v.personId,
            p_details: snakeize({ pensionType: v.pensionType, crystallisedValue: v.crystallisedValue, tfcRate: v.tfcRate, protectedPensionAge: v.protectedPensionAge, hasGuaranteedAnnuityRate: v.hasGuaranteedAnnuityRate }) as never,
          }));
          const { data, error } = await db.from('assets').select(DC_PENSION_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toDcPension(data as Record<string, unknown>);
        }),
      /** Deletes the pension; its owner and details go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).eq('category', 'pension').select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Cash accounts (FAT-73): several per case, owned by one person or jointly. Each is an asset (category cash)
     * with its owners and details, read and written together. The engine works out the interest.
     */
    cashAccounts: {
      /** Every case's cash accounts, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<CashAccount[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(CASH_ACCOUNT_SELECT).eq('category', 'cash').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toCashAccount(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<CashAccount[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(CASH_ACCOUNT_SELECT).eq('case_id', caseId).eq('category', 'cash').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toCashAccount(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a cash account, its owners and its details (every field is saved), in one transaction. */
      save: (id: string | null, input: CashAccountSave): Promise<CashAccount> =>
        run(async () => {
          const v = validate(CashAccountSaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_cash_account', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({ caseId: v.caseId, clientId: v.clientId, name: v.name, currentValue: v.balance, valueAsAt: v.valueAsAt, scenarioId: v.scenarioId }) as never,
            p_owners: v.owners.map((o) => snakeize(o)) as never,
            p_details: snakeize({ accountType: v.accountType, interestRate: v.interestRate, isCashIsa: v.isCashIsa, isPremiumBonds: v.isPremiumBonds, keepAtLeast: v.keepAtLeast, endDate: v.endDate }) as never,
          }));
          const { data, error } = await db.from('assets').select(CASH_ACCOUNT_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toCashAccount(data as Record<string, unknown>);
        }),
      /** Deletes the account; its owners and details go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).eq('category', 'cash').select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Properties (FAT-78): several per case, owned by one person or jointly. Each is an asset (category property)
     * with its owners and details, read and written together. Rental incomes link to them (incomes).
     */
    properties: {
      /** Every case's properties, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Property[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(PROPERTY_SELECT).eq('category', 'property').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toProperty(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<Property[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(PROPERTY_SELECT).eq('case_id', caseId).eq('category', 'property').order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toProperty(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a property, its owners, its details and its residence periods (every field is saved), in one transaction; its sales are kept. */
      save: (id: string | null, input: PropertySave): Promise<Property> =>
        run(async () => {
          const v = validate(PropertySaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_property', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({ caseId: v.caseId, clientId: v.clientId, name: v.name, currentValue: v.value, valueAsAt: v.valueAsAt, growthRate: v.growthRate, notes: v.notes }) as never,
            p_owners: v.owners.map((o) => snakeize(o)) as never,
            p_details: snakeize({ propertyUse: v.propertyUse, purchasePrice: v.purchasePrice, purchaseDate: v.purchaseDate, purchaseCosts: v.purchaseCosts, capitalImprovements: v.capitalImprovements, jointTenancy: v.jointTenancy }) as never,
            p_periods: v.residencePeriods.map((r) => snakeize(r)) as never,
          }));
          const { data, error } = await db.from('assets').select(PROPERTY_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toProperty(data as Record<string, unknown>);
        }),
      /** Deletes the property; its owners and details go with it. Refused while it has rental income. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).eq('category', 'property').select('id');
          if (error?.code === '23503') throw new RepositoryError('invalid_reference', 'This property has rental income. Delete the rent (under Income) first.', [], error);
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * A business, car, art and collectables or something else (FAT-107): several per case, owned by one person or
     * jointly. Each is an asset (category business, tangible or other) with its owners and details, read and written
     * together. A sale in a scenario is an asset_sale event.
     */
    otherAssets: {
      /** Every case's other assets, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<OtherAsset[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(OTHER_ASSET_SELECT).in('category', OTHER_CATEGORIES).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toOtherAsset(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<OtherAsset[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(OTHER_ASSET_SELECT).eq('case_id', caseId).in('category', OTHER_CATEGORIES).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toOtherAsset(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces the asset, its owners and its details (every field is saved), in one transaction; its sales are kept. */
      save: (id: string | null, input: OtherAssetSave): Promise<OtherAsset> =>
        run(async () => {
          const v = validate(OtherAssetSaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_other_asset', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({
              caseId: v.caseId, clientId: v.clientId, category: OTHER_ASSET_CATEGORY[v.kind], assetType: v.kind, name: v.name, currentValue: v.value,
              valueAsAt: v.valueAsAt, growthRate: v.growthRate, notes: v.notes,
            }) as never,
            p_owners: v.owners.map((o) => snakeize(o)) as never,
            p_details: snakeize({ projectValue: v.projectValue, baseCost: v.baseCost, isWasting: v.isWasting, businessRelief: v.businessRelief }) as never,
          }));
          const { data, error } = await db.from('assets').select(OTHER_ASSET_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toOtherAsset(data as Record<string, unknown>);
        }),
      /** Deletes the asset; its owners, details and sales go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).in('category', OTHER_CATEGORIES).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Investments (FAT-89: general investment accounts): several per case, owned by one person or jointly. Each is an
     * asset (category investment) with its owners and details, read and written together. Sales are scenario events.
     */
    investments: {
      /** Every case's investments, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Investment[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(INVESTMENT_SELECT).eq('category', 'investment').not('asset_type', 'in', BOND_TYPES).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toInvestment(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<Investment[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(INVESTMENT_SELECT).eq('case_id', caseId).eq('category', 'investment').not('asset_type', 'in', BOND_TYPES).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toInvestment(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces an investment, its owners and its details (every field is saved), in one transaction. */
      save: (id: string | null, input: InvestmentSave): Promise<Investment> =>
        run(async () => {
          const v = validate(InvestmentSaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_investment', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({ caseId: v.caseId, clientId: v.clientId, name: v.name, currentValue: v.value, valueAsAt: v.valueAsAt, growthRate: v.growthRate, annualCharge: v.annualCharge, riskLevel: v.riskLevel, notes: v.notes, scenarioId: v.scenarioId }) as never,
            p_owners: v.owners.map((o) => snakeize(o)) as never,
            p_details: snakeize({ wrapper: v.wrapper, baseCost: v.baseCost, yieldRate: v.yieldRate, incomeTreatment: v.incomeTreatment }) as never,
          }));
          const { data, error } = await db.from('assets').select(INVESTMENT_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toInvestment(data as Record<string, unknown>);
        }),
      /** Deletes the investment; its owners, details and sales go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).eq('category', 'investment').not('asset_type', 'in', BOND_TYPES).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Investment bonds (FAT-93): several per case, owned by one person or jointly (the owners are the lives assured).
     * Each is an asset (category investment, type onshore_bond or offshore_bond) with its owners, details and premiums,
     * read and written together. Withdrawals are scenario events.
     */
    bonds: {
      /** Every case's bonds, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<Bond[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(BOND_SELECT).eq('category', 'investment').in('asset_type', ['onshore_bond', 'offshore_bond']).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toBond(r as Record<string, unknown>));
        }),
      listByCase: (caseId: string): Promise<Bond[]> =>
        run(async () => {
          const { data, error } = await db.from('assets').select(BOND_SELECT).eq('case_id', caseId).eq('category', 'investment').in('asset_type', ['onshore_bond', 'offshore_bond']).order('created_at').order('id');
          if (error) throw fromDatabaseError(error);
          return (data ?? []).map((r) => toBond(r as Record<string, unknown>));
        }),
      /** Creates (id null) or replaces a bond, its owners, its details and its premiums (every field is saved), in one transaction. */
      save: (id: string | null, input: BondSave): Promise<Bond> =>
        run(async () => {
          const v = validate(BondSaveSchema, input);
          const saved = one(AssetSchema, await db.rpc('save_bond', {
            p_id: id as string, // null creates (the generated type can't say a uuid argument may be null)
            p_asset: snakeize({ caseId: v.caseId, clientId: v.clientId, name: v.name, currentValue: v.value, valueAsAt: v.valueAsAt, growthRate: v.growthRate, annualCharge: v.annualCharge, notes: v.notes, scenarioId: v.scenarioId }) as never,
            p_owners: v.owners.map((o) => snakeize(o)) as never,
            p_details: snakeize({ wrapper: v.wrapper, withdrawalsToDate: v.withdrawalsToDate, gainsTaxed: v.gainsTaxed, allowanceAvailable: v.allowanceAvailable }) as never,
            p_premiums: v.premiums.map((p) => snakeize({ premiumDate: p.date, amount: p.amount, segments: p.segments })) as never,
          }));
          const { data, error } = await db.from('assets').select(BOND_SELECT).eq('id', saved.id).single();
          if (error) throw fromDatabaseError(error);
          return toBond(data as Record<string, unknown>);
        }),
      /** Deletes the bond; its owners, details, premiums and withdrawals go with it. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assets').delete().eq('id', id).eq('category', 'investment').in('asset_type', ['onshore_bond', 'offshore_bond']).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /** Scenario decisions (FAT-159): for now a scenario's pension choices, one per pension. params are checked per event type. */
    scenarioEvents: {
      /** Every case's events, for Home's projections; read-only, ordered as listByCase. */
      listAll: (): Promise<ScenarioEvent[]> =>
        run(async () => rows(ScenarioEventSchema, await db.from('scenario_events').select('*').order('created_at').order('id'))),
      listByCase: (caseId: string): Promise<ScenarioEvent[]> =>
        run(async () => rows(ScenarioEventSchema, await db.from('scenario_events').select('*').eq('case_id', caseId).order('created_at').order('id'))),
      /** Creates (id null) or replaces an event (every field is saved). */
      save: (id: string | null, input: ScenarioEventSave): Promise<ScenarioEvent> =>
        run(async () => {
          const v = snakeize(validate(ScenarioEventSaveSchema, input));
          return id
            ? one(ScenarioEventSchema, await db.from('scenario_events').update(v as never).eq('id', id).select().single())
            : one(ScenarioEventSchema, await db.from('scenario_events').insert(v as never).select().single());
        }),
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('scenario_events').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },

    /**
     * Assumption overrides (FAT-49): the adviser's defaults (scope global), and
     * case and scenario overrides. Keys and values are checked against the
     * config registry before anything is sent.
     */
    overrides: {
      /** Every override (defaults, and every case's and scenario's), for Home's projections (FAT-156); read-only, ordered as listForCase. */
      listAll: (): Promise<AssumptionOverride[]> =>
        run(async () =>
          rows(AssumptionOverrideSchema, await db.from('assumption_overrides').select('*').order('key').order('from_tax_year', { nullsFirst: true })),
        ),
      listGlobal: (): Promise<AssumptionOverride[]> =>
        run(async () =>
          rows(AssumptionOverrideSchema, await db.from('assumption_overrides').select('*').eq('scope', 'global').order('key').order('from_tax_year', { nullsFirst: true })),
        ),
      /** The adviser's defaults plus every case and scenario override for the case: all the resolver needs. */
      listForCase: (caseId: string): Promise<AssumptionOverride[]> =>
        run(async () =>
          rows(
            AssumptionOverrideSchema,
            await db
              .from('assumption_overrides')
              .select('*')
              .or(`scope.eq.global,case_id.eq.${validate(CaseSchema.shape.id, caseId)}`)
              .order('key')
              .order('from_tax_year', { nullsFirst: true }),
          ),
        ),
      create: (input: AssumptionOverrideCreate) =>
        run(() => overridesT.insert(snakeize(validate(AssumptionOverrideCreateSchema, input)))),
      /**
       * Sets a value for a range of years at one level, replacing (splitting)
       * that level's existing overrides for those years, in one step (FAT-52).
       * With uprateBy, sets an uprating rule instead, replacing that level's
       * rules (values at the level stay, and beat the rule) (FAT-145).
       */
      set: (input: AssumptionOverrideCreate): Promise<void> =>
        run(async () => {
          const v = validate(AssumptionOverrideCreateSchema, input);
          const { error } = await db.rpc('set_assumption_override', {
            p_scope: v.scope,
            p_case_id: v.caseId as string,
            p_scenario_id: v.scenarioId as string,
            p_key: v.key,
            p_from: v.fromTaxYear as number,
            p_to: v.toTaxYear as number,
            p_value: v.value,
            ...(v.note ? { p_note: v.note } : {}),
            ...(v.uprateBy ? { p_uprate_by: v.uprateBy } : {}),
          });
          if (error) throw fromDatabaseError(error);
        }),
      /** Removes one level's values (or, with rules: true, its rules) for a range of years, splitting as needed. */
      clear: (input: AssumptionOverrideClear): Promise<void> =>
        run(async () => {
          const v = validate(AssumptionOverrideClearSchema, input);
          const { error } = await db.rpc('clear_assumption_override', {
            p_scope: v.scope,
            p_case_id: v.caseId as string,
            p_scenario_id: v.scenarioId as string,
            p_key: v.key,
            p_from: v.fromTaxYear as number,
            p_to: v.toTaxYear as number,
            p_rules: v.rules,
          });
          if (error) throw fromDatabaseError(error);
        }),
      update: (id: string, patch: AssumptionOverrideUpdate) =>
        run(async () => {
          const v = validate(AssumptionOverrideUpdateSchema, patch);
          ensureChanges(v);
          if (v.value !== undefined || v.uprateBy !== undefined) {
            // the range depends on the stored key, and whether the row is a rule
            const { data, error } = await db.from('assumption_overrides').select('key, uprate_by, value').eq('id', id).maybeSingle();
            if (error) throw fromDatabaseError(error);
            if (!data) throw new RepositoryError('not_found', 'Record not found.');
            const stored = AssumptionOverrideSchema.shape.uprateBy.parse(data.uprate_by ?? null);
            const problem =
              v.uprateBy !== undefined && stored == null ? 'A value can’t be changed into an uprating rule'
              : checkOverrideValue(data.key, v.uprateBy ?? stored, v.value ?? Number(data.value));
            if (problem) throw new RepositoryError('validation', problem, [{ path: 'value', message: problem }]);
          }
          return overridesT.update(id, snakeize(v));
        }),
      /** Removing an override goes back to the inherited value. */
      delete: (id: string) =>
        run(async () => {
          const { data, error } = await db.from('assumption_overrides').delete().eq('id', id).select('id');
          if (error) throw fromDatabaseError(error);
          if (!data?.length) throw new RepositoryError('not_found', 'Record not found.');
        }),
    },
  };
}

export type CashFlowRepository = ReturnType<typeof createCashFlowRepository>;
