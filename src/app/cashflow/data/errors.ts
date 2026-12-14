import { ZodError } from 'zod';

export type RepositoryErrorCode =
  | 'validation' // input failed the Zod rules (nothing was sent to the database)
  | 'not_found'
  | 'conflict' // a uniqueness rule, e.g. a second base scenario
  | 'invalid_reference' // a linked record is missing or belongs to someone else
  | 'constraint' // a database check rule
  | 'permission'
  | 'unknown';

export interface FieldIssue {
  path: string;
  message: string;
}

/** The only error type the repository throws. `message` is safe to show in the UI. */
export class RepositoryError extends Error {
  constructor(
    readonly code: RepositoryErrorCode,
    message: string,
    readonly issues: FieldIssue[] = [],
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'RepositoryError';
  }
}

// Friendly messages for the named constraints in supabase/migrations.
const CONSTRAINT_MESSAGES: Record<string, string> = {
  scenarios_one_base_per_case: 'This case already has a base scenario.',
  relationships_symmetric_once: 'This relationship has already been recorded.',
  relationships_person_id_related_person_id_relationship_type_key: 'This relationship has already been recorded.',
  relationships_not_self: 'A person cannot have a relationship with themselves.',
  relationships_dates: 'End date cannot be before start date.',
  people_client_needs_dob_and_sex: 'A client needs a date of birth and sex.',
  people_death_after_birth: 'Date of death cannot be before date of birth.',
  // FAT-45 household rules (triggers in 20261204220517_household_rules.sql)
  people_max_two_clients: 'A household can have at most two clients. Untick "Client" on someone else first.',
  relationships_one_current_partner:
    'Each person can have only one current partner. Add an end date to the existing partnership first.',
  relationships_one_parent_child_per_pair: 'These two people already have a parent/child relationship.',
  // FAT-47 scenario rules (20261204224310_scenario_rules.sql)
  scenarios_unique_name_per_case: 'This case already has a scenario with that name.',
  scenarios_one_current_base: 'A case must always have one base scenario. Make another scenario the base first.',
  scenarios_base_not_archived: 'Restore the scenario before making it the base.',
  // FAT-49 assumption overrides (20261204233000_assumption_overrides.sql)
  assumption_overrides_no_overlap:
    'This setting already has an override at this level covering some of those years. Change or remove that one first.',
  assumption_overrides_years: 'The last year can’t be before the first year.',
  assumption_overrides_scope_target: 'An override must belong to the right adviser default, case or scenario.',
  assumption_overrides_key_format: 'Unknown setting.',
  // FAT-159 scenario choices (20261206040000_scenario_events.sql)
  scenario_events_one_state_pension_choice: 'This scenario already has a State Pension choice for this person.',
  scenario_events_one_db_pension_choice: 'This scenario already has a choice for this scheme.',
  // FAT-68 DC withdrawal plans (20261207020000_dc_withdrawal_plans.sql)
  scenario_events_dc_withdrawal: 'A withdrawal plan needs its pension and a start age from 40 to 100.',
  scenario_events_dc_pension_fkey: 'That pension isn’t in this case, or has been deleted.',
  // FAT-82 pension contributions (20261208130000_contributions.sql)
  contributions_employment_link:
    'This employment has pension contributions paid through it. Remove them, or link them to another employment, first.',
  // FAT-104 protection policies (20261227000000_protection.sql)
  protection_policies_multiple: 'Life cover is worked out as a multiple of this job’s salary. Change the cover first.',
  policy_lives_count: 'A single-life policy covers one person, a joint policy two.',
  protection_policies_life: 'Life cover needs its type, cover, trust and where the payout goes; a term policy needs when it ends.',
  protection_policies_fib: 'Family income benefit needs the benefit, how it increases, when it’s paid until and whether it’s in trust.',
  protection_policies_ci: 'Critical illness needs the cover, level or decreasing, and when it ends.',
  protection_policies_ip: 'Income protection needs the benefit, the waiting period, when it stops and the age.',
  contributions_pot_owner: 'Contributions go into the contributor’s own pension.',
  contributions_employment_owner: 'Choose one of the contributor’s own employments.',
  contributions_needs_employment: 'Choose the employment it’s paid through.',
  contributions_pension_pot: 'Choose the pension it’s paid into (a Gift Aid donation has none).',
  contributions_gift_aid: 'A Gift Aid donation needs the charity and the amount paid, with no employer or employment.',
  student_loans_one_per_plan: 'They already have a loan on this plan. Edit that one instead.',
  student_loans_first_year: 'That plan’s repayments can’t have started that early.',
  student_loans_cutoff_plan: 'Only Plan 1 and Plan 4 loans can be from before the cut-off.',
  // FAT-67 assets (20261207010000_assets.sql)
  dc_pension_details_crystallised: 'The crystallised amount can’t be more than the fund value.',
  asset_ownership_total: 'The owners’ shares must add up to 100%.',
  asset_ownership_pension_one_owner: 'A pension has exactly one owner.',
  dc_pension_details_required: 'A pension needs its details.',
  // FAT-73 cash accounts (20261207060000_cash_accounts.sql)
  cash_details_required: 'A cash account needs its details.',
  cash_details_interest: 'A cash account’s interest rate is set in its details, with no growth rate or charge.',
  asset_ownership_isa_one_owner: 'A cash ISA has one owner.',
  // FAT-78 property and rental income (20261208000000_property_rental.sql)
  property_details_required: 'A property needs its details.',
  property_details_no_charge: 'A property has no annual charge.',
  property_details_purchase_date: 'The purchase date can’t be after the valuation date.',
  property_details_joint_tenancy: 'Joint tenants own a property in equal shares, so it needs two or more owners with the same share.',
  rental_details_required: 'Rental income needs its property.',
  incomes_rental_no_person: 'Rental income goes to the property’s owners, in their shares.',
  rental_details_property_asset_id_case_id_fkey: 'That property isn’t in this case, or has been deleted.',
  rental_details_property_asset_id_property_category_fkey: 'Rental income must come from a property.',
  // FAT-69 lump sum allowances (20261207030000_lump_sum_allowances.sql)
  // FAT-160 small pots (20261207050000_small_pots.sql)
  scenario_events_one_small_pot: 'This pot already has a small pot lump sum in this scenario.',
  scenario_events_one_property_sale: 'This property already has a sale in this scenario.',
  case_person_profiles_small_pots: 'No more than 3 small pots can be taken from personal pensions.',
  case_person_profiles_protection_figures:
    'Individual protection needs the protected amount; primary, enhanced or other protection needs the LSA and LSDBA from the certificate (the LSDBA at least the LSA).',
};

const CODE_DEFAULTS: Record<string, [RepositoryErrorCode, string]> = {
  '23505': ['conflict', 'That record already exists.'],
  '23503': ['invalid_reference', 'A linked record could not be found. It may have been deleted.'],
  '23514': ['constraint', 'Some of the values are not allowed.'],
  '23P01': ['conflict', 'That overlaps an existing record.'], // exclusion constraint
  '23502': ['constraint', 'A required value is missing.'],
  '42501': ['permission', "You don't have permission to do that."],
  PGRST116: ['not_found', 'Record not found.'],
  PGRST301: ['permission', 'Your sign-in is no longer valid. Sign out and sign in again.'], // JWT can't be decoded
  PGRST303: ['permission', 'Your sign-in has expired. Sign out and sign in again.'], // JWT claims (e.g. expiry)
  P0002: ['not_found', 'Record not found.'], // no_data_found, e.g. clone_case on a missing case
};

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

export function fromZodError(error: ZodError): RepositoryError {
  const issues = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  return new RepositoryError('validation', issues[0]?.message ?? 'Invalid data.', issues, error);
}

const GENERIC = 'Something went wrong. Please try again.';

/**
 * The message for an error with no friendly text. Reads and writes both end
 * up here, so it doesn't say which. The code is shown so a report can be
 * traced: a PGRST code is the app's request being refused by the API (a bug
 * in the app, so trying again won't help); anything else came from Postgres.
 */
function unknownMessage(code: string | undefined): string {
  if (code?.startsWith('PGRST')) return `The database couldn’t handle the app’s request (error ${code}). This is a problem in the app, not your data; please report it.`;
  return code ? `Something went wrong in the database (error ${code}). Please try again.` : GENERIC;
}

export function fromDatabaseError(error: PostgrestLikeError): RepositoryError {
  const [code, fallback] = CODE_DEFAULTS[error.code ?? ''] ?? ['unknown', unknownMessage(error.code)];
  const constraint = /constraint "([^"]+)"/.exec(error.message ?? '')?.[1];
  const message = (constraint && CONSTRAINT_MESSAGES[constraint]) || fallback;
  return new RepositoryError(code, message, [], error);
}

/** Wraps anything thrown into a RepositoryError. */
export function toRepositoryError(error: unknown): RepositoryError {
  if (error instanceof RepositoryError) return error;
  if (error instanceof ZodError) return fromZodError(error);
  if (error && typeof error === 'object' && 'code' in error) return fromDatabaseError(error as PostgrestLikeError);
  return new RepositoryError('unknown', GENERIC, [], error);
}
