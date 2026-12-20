import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OUTGOING_KINDS, OUTGOING_CATEGORIES, OUTGOING_FREQUENCIES, OUTGOING_START_KINDS, OUTGOING_END_KINDS, OUTGOING_ESCALATIONS, GIFT_TREATMENTS, OUTGOING_STEP_KINDS,
  ASSUMPTION_SCOPES, CASE_STATUSES, CERTAINTIES, CONTRIBUTION_BASES, CONTRIBUTION_ESCALATION_TYPES, CONTRIBUTION_FREQUENCIES, CONTRIBUTION_METHODS, ESCALATION_TYPES, FREQUENCIES, INCOME_TYPES, IncomeSaveSchema, CaseCreateSchema, CaseUpdateSchema, ClientCreateSchema, ClientUpdateSchema,
  PersonCreateSchema, PersonUpdateSchema, RELATIONSHIP_TYPES, RelationshipCreateSchema,
  RelationshipUpdateSchema, ScenarioCreateSchema, ScenarioUpdateSchema, SEXES, TAX_RESIDENCIES,
  taxYearLabel, taxYearOf,
} from '@calc/core/cashflow';

// FAT-41: the shared Zod rules. They mirror the database constraints so the
// UI can reject bad data before saving.

const A = '10000000-0000-4000-a000-000000000001';
const B = '20000000-0000-4000-a000-000000000002';
const C = '20000000-0000-4000-a000-000000000003';
const D = '30000000-0000-4000-a000-000000000004';

const messages = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`);

describe('tax year helpers', () => {
  it.each([
    ['2026-04-05', 2025],
    ['2026-04-06', 2026],
    ['2026-01-01', 2025],
    ['2026-12-31', 2026],
    ['2027-04-05', 2026],
    ['2024-02-29', 2023],
  ])('%s is in tax year %i', (date, year) => {
    expect(taxYearOf(date)).toBe(year);
  });

  it('rejects anything that is not YYYY-MM-DD', () => {
    expect(() => taxYearOf('06/04/2026')).toThrow();
  });

  it.each([
    [2026, '2026/27'],
    [2009, '2009/10'],
    [2099, '2099/00'],
  ])('labels %i as %s', (y, label) => {
    expect(taxYearLabel(y)).toBe(label);
  });
});

describe('allowed values match the database check constraints', () => {
  const dir = join(__dirname, '..', 'supabase', 'migrations');
  // the incomes lists; contributions (FAT-82) has its own lists, checked below
  const CONTRIBUTIONS = ['20261208130000_contributions.sql', '20261208140000_gift_aid.sql', '20261214000000_lifetime_isa.sql'];
  // spending (FAT-100) has its own lists too, checked below
  const SPENDING = ['20261223000000_spending.sql'];
  const sql = readdirSync(dir).filter((f) => !CONTRIBUTIONS.includes(f) && !SPENDING.includes(f)).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const contributionsSql = CONTRIBUTIONS.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const spendingSql = SPENDING.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  // the latest definition: a later migration can widen a list (e.g. escalation_type, FAT-78)
  const listFor = (column: string, from = sql) => {
    const m = [...from.matchAll(new RegExp(`check\\s*\\(\\s*${column}\\s+in\\s*\\(([^)]*)\\)`, 'g'))].at(-1);
    if (!m) throw new Error(`no check constraint found for ${column}`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };

  it.each([
    ['sex', SEXES],
    ['tax_residency', TAX_RESIDENCIES],
    ['status', CASE_STATUSES],
    ['relationship_type', RELATIONSHIP_TYPES],
    ['scope', ASSUMPTION_SCOPES],
    ['income_type', INCOME_TYPES],
    ['frequency', FREQUENCIES],
    ['escalation_type', ESCALATION_TYPES],
    ['certainty', CERTAINTIES],
  ])('%s', (column, values) => {
    expect(listFor(column)).toEqual([...values]);
  });
  it.each([
    ['method', CONTRIBUTION_METHODS],
    ['employee_basis', CONTRIBUTION_BASES],
    ['employer_basis', CONTRIBUTION_BASES],
    ['frequency', CONTRIBUTION_FREQUENCIES],
    ['escalation_type', CONTRIBUTION_ESCALATION_TYPES],
  ])('contributions %s', (column, values) => {
    expect(listFor(column, contributionsSql)).toEqual([...values]);
  });
  it.each([
    ['kind', OUTGOING_KINDS],
    ['category', OUTGOING_CATEGORIES],
    ['frequency', OUTGOING_FREQUENCIES],
    ['start_kind', OUTGOING_START_KINDS],
    ['end_kind', OUTGOING_END_KINDS],
    ['escalation_type', OUTGOING_ESCALATIONS],
    ['treatment', GIFT_TREATMENTS],
    ['from_kind', OUTGOING_STEP_KINDS],
  ])('spending %s', (column, values) => {
    expect(listFor(column, spendingSql)).toEqual([...values]);
  });
});

describe('clients', () => {
  it('trims the name and turns blank optional text into null', () => {
    expect(ClientCreateSchema.parse({ name: '  Mr & Mrs Smith ', notes: '   ' })).toEqual({
      name: 'Mr & Mrs Smith',
      adviserReference: null,
      notes: null,
    });
  });

  it('requires a name', () => {
    expect(messages(ClientCreateSchema.safeParse({ name: '   ' }))).toEqual(['name: Name is required']);
    expect(messages(ClientCreateSchema.safeParse({}))).toEqual(['name: Name is required']);
  });

  it('update leaves out fields that are not being changed', () => {
    expect(ClientUpdateSchema.parse({ notes: 'x' })).toEqual({ notes: 'x' });
  });
});

describe('people', () => {
  const client = { clientId: A, firstName: 'Ann', isClient: true, dateOfBirth: '1965-05-01', sex: 'female' };

  it('applies defaults for tax residency and client flag', () => {
    const p = PersonCreateSchema.parse({ clientId: A, firstName: 'Ben' });
    expect(p.taxResidency).toBe('ruk');
    expect(p.isClient).toBe(false);
    expect(p.dateOfBirth).toBeUndefined();
  });

  it('accepts a complete client', () => {
    expect(PersonCreateSchema.safeParse(client).success).toBe(true);
  });

  it('a client needs a date of birth and sex', () => {
    expect(messages(PersonCreateSchema.safeParse({ ...client, dateOfBirth: undefined, sex: null }))).toEqual([
      'dateOfBirth: A client needs a date of birth',
      'sex: A client needs a sex (used for life expectancy and State Pension age)',
    ]);
  });

  it('a non-client (e.g. a child or contact) can leave them blank', () => {
    expect(PersonCreateSchema.safeParse({ clientId: A, firstName: 'Kid' }).success).toBe(true);
  });

  it('date of death cannot be before date of birth', () => {
    expect(messages(PersonCreateSchema.safeParse({ ...client, dateOfDeath: '1960-01-01' }))).toEqual([
      'dateOfDeath: Date of death cannot be before date of birth',
    ]);
  });

  it('rejects invalid dates, sexes and residencies', () => {
    expect(PersonCreateSchema.safeParse({ ...client, dateOfBirth: '1965-02-30' }).success).toBe(false);
    expect(PersonCreateSchema.safeParse({ ...client, dateOfBirth: '01/05/1965' }).success).toBe(false);
    expect(PersonCreateSchema.safeParse({ ...client, sex: 'other' }).success).toBe(false);
    expect(PersonCreateSchema.safeParse({ ...client, taxResidency: 'ni' }).success).toBe(false);
  });

  it('update: unchanged fields are not treated as missing, but clearing a client DOB is rejected', () => {
    expect(PersonUpdateSchema.parse({ isClient: true })).toEqual({ isClient: true });
    expect(messages(PersonUpdateSchema.safeParse({ isClient: true, dateOfBirth: null }))).toEqual([
      'dateOfBirth: A client needs a date of birth',
    ]);
  });

  it('update does not re-apply create defaults', () => {
    expect(PersonUpdateSchema.parse({ firstName: 'Ann' })).toEqual({ firstName: 'Ann' });
  });
});

describe('relationships', () => {
  const rel = { clientId: A, personId: B, relatedPersonId: C, relationshipType: 'spouse' };

  it('accepts a valid relationship', () => {
    expect(RelationshipCreateSchema.safeParse(rel).success).toBe(true);
  });

  it('needs two different people', () => {
    expect(messages(RelationshipCreateSchema.safeParse({ ...rel, relatedPersonId: B }))).toEqual([
      'relatedPersonId: Choose two different people',
    ]);
  });

  it('end date cannot be before start date (create and update)', () => {
    const bad = { startDate: '2020-01-01', endDate: '2019-12-31' };
    expect(messages(RelationshipCreateSchema.safeParse({ ...rel, ...bad }))).toEqual(['endDate: End date cannot be before start date']);
    expect(messages(RelationshipUpdateSchema.safeParse(bad))).toEqual(['endDate: End date cannot be before start date']);
  });

  it('rejects unknown types and the people cannot be changed on update', () => {
    expect(RelationshipCreateSchema.safeParse({ ...rel, relationshipType: 'friend' }).success).toBe(false);
    expect(RelationshipUpdateSchema.parse({ personId: C, notes: 'n' })).toEqual({ notes: 'n' });
  });
});

describe('cases', () => {
  const base = { clientId: A, name: 'Model 2026', valuationDate: '2026-12-01' };

  it('defaults the start tax year from the valuation date and names the base scenario', () => {
    expect(CaseCreateSchema.parse(base)).toEqual({ ...base, startTaxYear: 2026, notes: null, baseScenarioName: 'Base' });
    expect(CaseCreateSchema.parse({ ...base, valuationDate: '2027-04-05' }).startTaxYear).toBe(2026);
    expect(CaseCreateSchema.parse({ ...base, valuationDate: '2027-04-06' }).startTaxYear).toBe(2027);
  });

  it('keeps an explicit start tax year', () => {
    expect(CaseCreateSchema.parse({ ...base, startTaxYear: 2027 }).startTaxYear).toBe(2027);
  });

  it('rejects out-of-range or fractional tax years, blank names and bad dates', () => {
    expect(CaseCreateSchema.safeParse({ ...base, startTaxYear: 1999 }).success).toBe(false);
    expect(CaseCreateSchema.safeParse({ ...base, startTaxYear: 2026.5 }).success).toBe(false);
    expect(messages(CaseCreateSchema.safeParse({ ...base, name: ' ' }))).toEqual(['name: Case name is required']);
    expect(CaseCreateSchema.safeParse({ ...base, valuationDate: '' }).success).toBe(false);
  });

  it('update validates status', () => {
    expect(CaseUpdateSchema.parse({ status: 'active' })).toEqual({ status: 'active' });
    expect(CaseUpdateSchema.safeParse({ status: 'closed' }).success).toBe(false);
  });
});

describe('scenarios', () => {
  it('defaults to a non-base scenario at the start of the list', () => {
    expect(ScenarioCreateSchema.parse({ caseId: A, name: 'Retire at 60' })).toEqual({
      caseId: A,
      name: 'Retire at 60',
      description: null,
      sortOrder: 0,
    });
  });

  it('never sets the base flag through create or update (set_base_scenario does)', () => {
    expect(ScenarioCreateSchema.parse({ caseId: A, name: 'X', isBase: true })).not.toHaveProperty('isBase');
    expect(ScenarioUpdateSchema.parse({ isBase: true })).toEqual({});
  });

  it('validates name and sort order', () => {
    expect(ScenarioCreateSchema.safeParse({ caseId: A, name: '' }).success).toBe(false);
    expect(ScenarioUpdateSchema.safeParse({ sortOrder: -1 }).success).toBe(false);
    expect(ScenarioUpdateSchema.safeParse({ sortOrder: 40000 }).success).toBe(false);
  });
});

describe('incomes (FAT-20)', () => {
  const salary = {
    caseId: A, clientId: B, personId: C, incomeType: 'employment', amount: 60000, frequency: 'annual', escalationType: 'salary',
  } as const;

  it('fills the defaults and turns missing optional fields into null', () => {
    expect(IncomeSaveSchema.parse({ ...salary, description: '  ', employment: { isDirector: true } })).toEqual({
      ...salary, description: null, startTaxYear: null, endTaxYear: null, endAtRetirement: false, escalationRate: null, certainty: 'confirmed',
      employment: { bonusAmount: 0, isDirector: true }, selfEmployment: null, rental: null,
    });
  });

  it.each([
    [{ personId: null }, 'personId: Choose who receives this income'],
    [{ amount: -1 }, 'amount: An amount can’t be negative'],
    [{ startTaxYear: 2030, endTaxYear: 2029 }, 'endTaxYear: The last year can’t be before the first year'],
    [{ frequency: 'one_off', startTaxYear: 2027, endTaxYear: 2028 }, 'endTaxYear: A one-off is received in a single tax year'],
    [{ escalationType: 'fixed' }, 'escalationRate: Enter the yearly increase'],
    [{ escalationRate: 0.03 }, 'escalationRate: A rate is only used for a fixed increase'],
    [{ escalationType: 'fixed', escalationRate: 1.5 }, 'escalationRate: Rate must be 100% or less'],
    [{ selfEmployment: { usesTradingAllowance: true } }, 'selfEmployment: Self-employment details are only for self-employment income'],
    [{ incomeType: 'other_taxable', employment: { bonusAmount: 1 } }, 'employment: Employment details are only for employment income'],
    [{ employment: { bonusAmount: -5 } }, 'employment.bonusAmount: A bonus can’t be negative'],
  ])('rejects %o', (change, message) => {
    expect(messages(IncomeSaveSchema.safeParse({ ...salary, ...change }))).toEqual([message]);
  });

  it('accepts rental income without a person (split by the property’s ownership), with its property (FAT-78)', () => {
    const rent = { ...salary, incomeType: 'rental', personId: null, escalationType: 'rental', frequency: 'monthly', amount: 1_200 } as const;
    expect(IncomeSaveSchema.parse({ ...rent, rental: { propertyAssetId: D } }).rental).toEqual({ propertyAssetId: D, voidMonths: null, annualExpenses: 0, rentARoom: false, grossYield: null });
    expect(messages(IncomeSaveSchema.safeParse(rent))).toEqual(['rental.propertyAssetId: Choose the property']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, personId: C, rental: { propertyAssetId: D } }))).toEqual(['personId: Rental income goes to the property’s owners, in their shares']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, frequency: 'one_off', rental: { propertyAssetId: D } }))).toEqual(['frequency: Rent is received regularly: choose how often']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, voidMonths: 12.5 } }))).toEqual(['rental.voidMonths: Void months must be 12 or fewer']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, annualExpenses: -1 } }))).toEqual(['rental.annualExpenses: The expenses can’t be negative']);
    // rent as a gross yield (FAT-163): above 0%, at most 100%, to 2 decimal places of a percent (numeric(6,4))
    expect(IncomeSaveSchema.parse({ ...rent, rental: { propertyAssetId: D, grossYield: 0.0525 } }).rental?.grossYield).toBe(0.0525);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, grossYield: 0 } }))).toEqual(['rental.grossYield: The yield must be more than 0%']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, grossYield: 1.2 } }))).toEqual(['rental.grossYield: The yield must be 100% or less']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, grossYield: 0.05125 } }))).toEqual(['rental.grossYield: Enter the yield to 2 decimal places at most']);
    expect(messages(IncomeSaveSchema.safeParse({ ...rent, rental: { propertyAssetId: D, grossYield: Number.NaN } }))).toEqual(['rental.grossYield: Enter the yield']);
    expect(messages(IncomeSaveSchema.safeParse({ ...salary, rental: { propertyAssetId: D } }))).toEqual(['rental: Rental details are only for rental income']);
  });

  it('accepts a one-off in a single year, and a fixed increase with its rate', () => {
    expect(IncomeSaveSchema.safeParse({ ...salary, frequency: 'one_off', startTaxYear: 2027, endTaxYear: 2027 }).success).toBe(true);
    expect(IncomeSaveSchema.safeParse({ ...salary, escalationType: 'fixed', escalationRate: -0.01 }).success).toBe(true);
  });
});
