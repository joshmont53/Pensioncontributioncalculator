// Compile-time check that the Zod schemas in @calc/core/cashflow still match
// the database (src/app/cashflow/data/database.types.ts, from `pnpm db:types`).
// Nothing here runs: if a column is added, renamed or removed without updating
// the schema, `pnpm typecheck:cashflow` fails on the line for that table.

import type {
  AgeAtDeathSet, PensionAllowancesSet, EmploymentDetails, Income, IncomeSave, SelfEmploymentDetails, AssumptionOverride, AssumptionOverrideCreate, Case, CaseCreate, CasePersonProfile, Client, ClientCreate, ClientOpen, ViewPreference, Person, PersonCreate,
  Relationship, RelationshipCreate, Scenario, ScenarioCreate, StatePension, StatePensionSave, DbPension, DbPensionSave, Annuity, AnnuitySave, Asset, AssetOwnership, DcPensionDetails, CashDetails, OtherAssetDetails, PropertyDetails, PropertyResidencePeriodRow, InvestmentDetails, RentalDetails, ScenarioEvent, ScenarioEventSave,
  BondDetails, BondPremiumRow, OutgoingRow, OutgoingShare, GiftDetails, OutgoingStepRow, Liability, LiabilityOwnershipRow, ProtectionPolicy, PolicyLifeRow,
  ScenarioFundingPlan, ScenarioFundingOrder, ScenarioRetirementAge,
} from '@calc/core/cashflow';
import type { Database } from './database.types';
import type { Camelize } from './caseConvert';

type Tables = Database['public']['Tables'];
type RowOf<T extends keyof Tables> = Camelize<Tables[T]['Row']>;
type InsertOf<T extends keyof Tables> = Camelize<Tables[T]['Insert']>;

/** true only if the domain type has exactly the table's columns, with compatible values. */
type MatchesRow<Domain, Row> = [Exclude<keyof Domain, keyof Row>, Exclude<keyof Row, keyof Domain>] extends [never, never]
  ? Domain extends Row
    ? true
    : { error: 'a column has a different type'; domain: Domain; row: Row }
  : { error: 'columns differ'; onlyInSchema: Exclude<keyof Domain, keyof Row>; onlyInDatabase: Exclude<keyof Row, keyof Domain> };

/** true only if every create field is a real column. */
type FitsInsert<Input, Insert> = [Exclude<keyof Input, keyof Insert>] extends [never]
  ? true
  : { error: 'create field is not a column'; field: Exclude<keyof Input, keyof Insert> };

export const driftCheck: {
  clients: [MatchesRow<Client, RowOf<'clients'>>, FitsInsert<ClientCreate, InsertOf<'clients'>>];
  people: [MatchesRow<Person, RowOf<'people'>>, FitsInsert<PersonCreate, InsertOf<'people'>>];
  relationships: [MatchesRow<Relationship, RowOf<'relationships'>>, FitsInsert<RelationshipCreate, InsertOf<'relationships'>>];
  // baseScenarioName goes to create_case, not to a cases column.
  cases: [MatchesRow<Case, RowOf<'cases'>>, FitsInsert<Omit<CaseCreate, 'baseScenarioName'>, InsertOf<'cases'>>];
  scenarios: [MatchesRow<Scenario, RowOf<'scenarios'>>, FitsInsert<ScenarioCreate, InsertOf<'scenarios'>>];
  case_person_profiles: [MatchesRow<CasePersonProfile, RowOf<'case_person_profiles'>>, FitsInsert<AgeAtDeathSet, InsertOf<'case_person_profiles'>>, FitsInsert<PensionAllowancesSet, InsertOf<'case_person_profiles'>>];
  assumption_overrides: [MatchesRow<AssumptionOverride, RowOf<'assumption_overrides'>>, FitsInsert<AssumptionOverrideCreate, InsertOf<'assumption_overrides'>>];
  // incomes are written through save_income; its details go to the detail tables.
  incomes: [MatchesRow<Income, RowOf<'incomes'>>, FitsInsert<Omit<IncomeSave, 'employment' | 'selfEmployment' | 'rental'>, InsertOf<'incomes'>>];
  employment_details: [MatchesRow<EmploymentDetails, RowOf<'employment_details'>>, FitsInsert<NonNullable<IncomeSave['employment']>, InsertOf<'employment_details'>>];
  // written only through mark_client_opened(client_id)
  client_opens: [MatchesRow<ClientOpen, RowOf<'client_opens'>>, FitsInsert<Pick<ClientOpen, 'clientId'>, InsertOf<'client_opens'>>];
  view_preferences: [MatchesRow<ViewPreference, RowOf<'view_preferences'>>, FitsInsert<Pick<ViewPreference, 'viewKey' | 'view'>, InsertOf<'view_preferences'>>];
  db_pensions: [MatchesRow<DbPension, RowOf<'db_pensions'>>, FitsInsert<DbPensionSave, InsertOf<'db_pensions'>>];
  annuities: [MatchesRow<Annuity, RowOf<'annuities'>>, FitsInsert<AnnuitySave, InsertOf<'annuities'>>];
  // assets, asset_ownership and dc_pension_details are written through save_dc_pension
  assets: [MatchesRow<Asset, RowOf<'assets'>>, FitsInsert<Pick<Asset, 'caseId' | 'clientId' | 'name' | 'currentValue' | 'valueAsAt' | 'growthRate' | 'annualCharge'>, InsertOf<'assets'>>];
  asset_ownership: [MatchesRow<AssetOwnership, RowOf<'asset_ownership'>>, FitsInsert<Pick<AssetOwnership, 'assetId' | 'caseId' | 'clientId' | 'personId' | 'share'>, InsertOf<'asset_ownership'>>];
  dc_pension_details: [MatchesRow<DcPensionDetails, RowOf<'dc_pension_details'>>, FitsInsert<Pick<DcPensionDetails, 'assetId' | 'caseId' | 'pensionType' | 'crystallisedValue' | 'tfcRate' | 'protectedPensionAge'>, InsertOf<'dc_pension_details'>>];
  // cash_details is written through save_cash_account (FAT-73)
  cash_details: [MatchesRow<CashDetails, RowOf<'cash_details'>>, FitsInsert<Pick<CashDetails, 'assetId' | 'caseId' | 'accountType' | 'interestRate' | 'isCashIsa' | 'isPremiumBonds' | 'keepAtLeast' | 'endDate'>, InsertOf<'cash_details'>>];
  // other_asset_details is written through save_other_asset (FAT-107)
  other_asset_details: [MatchesRow<OtherAssetDetails, RowOf<'other_asset_details'>>, FitsInsert<Pick<OtherAssetDetails, 'assetId' | 'caseId' | 'category' | 'projectValue' | 'baseCost' | 'isWasting' | 'businessRelief'>, InsertOf<'other_asset_details'>>];
  // property_details is written through save_property, rental_details through save_income (FAT-78)
  property_details: [MatchesRow<PropertyDetails, RowOf<'property_details'>>, FitsInsert<Pick<PropertyDetails, 'assetId' | 'caseId' | 'propertyUse' | 'purchasePrice' | 'purchaseDate' | 'purchaseCosts' | 'capitalImprovements' | 'jointTenancy'>, InsertOf<'property_details'>>];
  // property_residence_periods is written through save_property (FAT-90)
  property_residence_periods: [MatchesRow<PropertyResidencePeriodRow, RowOf<'property_residence_periods'>>, FitsInsert<Pick<PropertyResidencePeriodRow, 'assetId' | 'caseId' | 'fromDate' | 'toDate'>, InsertOf<'property_residence_periods'>>];
  // investment_details is written through save_investment (FAT-89)
  investment_details: [MatchesRow<InvestmentDetails, RowOf<'investment_details'>>, FitsInsert<Pick<InvestmentDetails, 'assetId' | 'caseId' | 'wrapper' | 'baseCost' | 'yieldRate' | 'incomeTreatment'>, InsertOf<'investment_details'>>];
  // bond_details and bond_premiums are written through save_bond (FAT-93)
  bond_details: [MatchesRow<BondDetails, RowOf<'bond_details'>>, FitsInsert<Pick<BondDetails, 'assetId' | 'caseId' | 'wrapper' | 'withdrawalsToDate' | 'gainsTaxed' | 'allowanceAvailable'>, InsertOf<'bond_details'>>];
  bond_premiums: [MatchesRow<BondPremiumRow, RowOf<'bond_premiums'>>, FitsInsert<Pick<BondPremiumRow, 'assetId' | 'caseId' | 'premiumDate' | 'amount' | 'segments'>, InsertOf<'bond_premiums'>>];
  rental_details: [MatchesRow<RentalDetails, RowOf<'rental_details'>>, FitsInsert<NonNullable<IncomeSave['rental']>, InsertOf<'rental_details'>>];
  // params is JSONB (Json in the types), checked by Zod per event type, so it's left out of the column match
  scenario_events: [MatchesRow<Omit<ScenarioEvent, 'params'>, Omit<RowOf<'scenario_events'>, 'params'>>, FitsInsert<ScenarioEventSave, InsertOf<'scenario_events'>>];
  scenario_funding_plans: [MatchesRow<ScenarioFundingPlan, RowOf<'scenario_funding_plans'>>, FitsInsert<Pick<ScenarioFundingPlan, 'caseId' | 'scenarioId' | 'assetId' | 'excluded' | 'putBack' | 'keepAtLeast'>, InsertOf<'scenario_funding_plans'>>];
  scenario_funding_order: [MatchesRow<ScenarioFundingOrder, RowOf<'scenario_funding_order'>>, FitsInsert<Pick<ScenarioFundingOrder, 'caseId' | 'scenarioId' | 'position' | 'assetId' | 'drawLimit'>, InsertOf<'scenario_funding_order'>>];
  // written through set_retirement_age (FAT-199)
  scenario_retirement_ages: [MatchesRow<ScenarioRetirementAge, RowOf<'scenario_retirement_ages'>>, FitsInsert<Pick<ScenarioRetirementAge, 'caseId' | 'clientId' | 'scenarioId' | 'personId' | 'retirementAge'>, InsertOf<'scenario_retirement_ages'>>];
  state_pensions: [MatchesRow<StatePension, RowOf<'state_pensions'>>, FitsInsert<StatePensionSave, InsertOf<'state_pensions'>>];
  // outgoings and their parts are written through save_outgoing (FAT-100)
  outgoings: [MatchesRow<OutgoingRow, RowOf<'outgoings'>>];
  outgoing_shares: [MatchesRow<OutgoingShare, RowOf<'outgoing_shares'>>];
  gift_details: [MatchesRow<GiftDetails, RowOf<'gift_details'>>];
  outgoing_steps: [MatchesRow<OutgoingStepRow, RowOf<'outgoing_steps'>>];
  // liabilities and their borrowers are written through save_liability (FAT-101)
  liabilities: [MatchesRow<Omit<Liability, 'owners'>, RowOf<'liabilities'>>];
  liability_ownership: [MatchesRow<LiabilityOwnershipRow, RowOf<'liability_ownership'>>];
  // protection policies and their lives are written through save_protection_policy (FAT-104)
  protection_policies: [MatchesRow<Omit<ProtectionPolicy, 'lives'>, RowOf<'protection_policies'>>];
  policy_lives: [MatchesRow<PolicyLifeRow, RowOf<'policy_lives'>>];
  self_employment_details: [MatchesRow<SelfEmploymentDetails, RowOf<'self_employment_details'>>, FitsInsert<NonNullable<IncomeSave['selfEmployment']>, InsertOf<'self_employment_details'>>];
} = {
  clients: [true, true],
  people: [true, true],
  relationships: [true, true],
  cases: [true, true],
  scenarios: [true, true],
  case_person_profiles: [true, true, true],
  assumption_overrides: [true, true],
  incomes: [true, true],
  employment_details: [true, true],
  self_employment_details: [true, true],
  client_opens: [true, true],
  view_preferences: [true, true],
  state_pensions: [true, true],
  db_pensions: [true, true],
  annuities: [true, true],
  assets: [true, true],
  asset_ownership: [true, true],
  dc_pension_details: [true, true],
  cash_details: [true, true],
  other_asset_details: [true, true],
  property_details: [true, true],
  property_residence_periods: [true, true],
  investment_details: [true, true],
  bond_details: [true, true],
  bond_premiums: [true, true],
  rental_details: [true, true],
  scenario_events: [true, true],
  scenario_funding_plans: [true, true],
  scenario_funding_order: [true, true],
  scenario_retirement_ages: [true, true],
  outgoings: [true],
  outgoing_shares: [true],
  gift_details: [true],
  outgoing_steps: [true],
  liabilities: [true],
  liability_ownership: [true],
  protection_policies: [true],
  policy_lives: [true],
};
