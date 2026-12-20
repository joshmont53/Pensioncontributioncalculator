import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createCashFlowRepository } from '../src/app/cashflow/data/repository';
import { RepositoryError } from '../src/app/cashflow/data/errors';
import { camelize, snakeize } from '../src/app/cashflow/data/caseConvert';
import type { Database } from '../src/app/cashflow/data/database.types';

// FAT-41: the repository against a fake Supabase client. The fake records
// every builder call (from/select/eq/insert/...) and answers queued results,
// so these tests check exactly what would be sent, without a network.

type Response = { data: unknown; error: unknown };
type Call = { target: string; chain: [string, unknown[]][] };

function fakeDb(...responses: Response[]) {
  const calls: Call[] = [];
  const builder = (call: Call): unknown => {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            const r = responses.shift() ?? { data: null, error: null };
            return (resolve: (v: Response) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(r).then(resolve, reject);
          }
          return (...args: unknown[]) => {
            call.chain.push([String(prop), args]);
            return proxy;
          };
        },
      },
    );
    return proxy;
  };
  const db = {
    from: (table: string) => {
      const call: Call = { target: `from:${table}`, chain: [] };
      calls.push(call);
      return builder(call);
    },
    rpc: (fn: string, args: unknown) => {
      const call: Call = { target: `rpc:${fn}`, chain: [['args', [args]]] };
      calls.push(call);
      return builder(call);
    },
  };
  const repo = createCashFlowRepository(db as unknown as SupabaseClient<Database>);
  return { repo, calls };
}

const OWNER = '00000000-0000-4000-a000-00000000000a';
const CLIENT = '10000000-0000-4000-a000-000000000001';
const P1 = '20000000-0000-4000-a000-000000000001';
const P2 = '20000000-0000-4000-a000-000000000002';
const CASE = '30000000-0000-4000-a000-000000000001';
const TS = '2026-12-04T16:00:00+00:00';

const clientRow = { id: CLIENT, owner_id: OWNER, name: 'Smith', adviser_reference: null, notes: null, archived_at: null, created_at: TS, updated_at: TS };
const personRow = {
  id: P1, owner_id: OWNER, client_id: CLIENT, first_name: 'Ann', last_name: 'Smith', date_of_birth: '1965-05-01',
  sex: 'female', tax_residency: 'ruk', is_client: true, date_of_death: null, notes: null, archived_at: null, created_at: TS, updated_at: TS,
};
const caseRow = {
  id: CASE, owner_id: OWNER, client_id: CLIENT, name: 'Model 2026', valuation_date: '2026-12-01', start_tax_year: 2026,
  status: 'draft', cloned_from_case_id: null, notes: null, archived_at: null, created_at: TS, updated_at: TS,
};
const ok = (data: unknown): Response => ({ data, error: null });
const pgError = (code: string, message: string): Response => ({ data: null, error: { code, message } });

async function rejection(p: Promise<unknown>): Promise<RepositoryError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(RepositoryError);
    return e as RepositoryError;
  }
  throw new Error('expected the call to fail');
}

describe('field name conversion', () => {
  it('round-trips snake_case and camelCase and drops undefined', () => {
    expect(camelize({ first_name: 'a', date_of_birth: null, id: 1 })).toEqual({ firstName: 'a', dateOfBirth: null, id: 1 });
    expect(snakeize({ firstName: 'a', dateOfBirth: null, lastName: undefined })).toEqual({ first_name: 'a', date_of_birth: null });
  });
});

describe('clients', () => {
  it('lists active clients by name and returns camelCase records', async () => {
    const { repo, calls } = fakeDb(ok([clientRow]));
    const list = await repo.clients.list();
    expect(list).toEqual([{ id: CLIENT, ownerId: OWNER, name: 'Smith', adviserReference: null, notes: null, archivedAt: null, createdAt: TS, updatedAt: TS }]);
    expect(calls).toEqual([{ target: 'from:clients', chain: [['select', ['*']], ['is', ['archived_at', null]], ['order', ['name']]] }]);
  });

  it('can include archived clients', async () => {
    const { repo, calls } = fakeDb(ok([]));
    await repo.clients.list({ includeArchived: true });
    expect(calls[0].chain.map(([m]) => m)).toEqual(['select', 'order']);
  });

  it('validates and converts before inserting (owner is set by the database)', async () => {
    const { repo, calls } = fakeDb(ok(clientRow));
    await repo.clients.create({ name: ' Smith ', adviserReference: 'REF-1' });
    expect(calls[0].chain[0]).toEqual(['insert', [{ name: 'Smith', adviser_reference: 'REF-1', notes: null }]]);
  });

  it('rejects invalid data without calling the database', async () => {
    const { repo, calls } = fakeDb();
    const e = await rejection(repo.clients.create({ name: '' }));
    expect(e.code).toBe('validation');
    expect(e.message).toBe('Name is required');
    expect(e.issues).toEqual([{ path: 'name', message: 'Name is required' }]);
    expect(calls).toEqual([]);
  });

  it('rejects an empty update', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.clients.update(CLIENT, {}))).message).toBe('Nothing to update.');
    expect(calls).toEqual([]);
  });

  it('archives and restores by setting archived_at', async () => {
    const { repo, calls } = fakeDb(ok({ ...clientRow, archived_at: TS }), ok(clientRow));
    expect((await repo.clients.archive(CLIENT)).archivedAt).toBe(TS);
    await repo.clients.restore(CLIENT);
    const archivedAt = (calls[0].chain[0][1][0] as { archived_at: string }).archived_at;
    expect(new Date(archivedAt).toString()).not.toBe('Invalid Date');
    expect(calls[0].chain[1]).toEqual(['eq', ['id', CLIENT]]);
    expect(calls[1].chain[0]).toEqual(['update', [{ archived_at: null }]]);
  });

  it('get returns null when not found', async () => {
    const { repo } = fakeDb(ok(null));
    expect(await repo.clients.get(CLIENT)).toBeNull();
  });
});

describe('people', () => {
  it('lists clients first for a household', async () => {
    const { repo, calls } = fakeDb(ok([personRow]));
    const [ann] = await repo.people.listByClient(CLIENT);
    expect(ann.firstName).toBe('Ann');
    expect(ann.sex).toBe('female');
    expect(calls[0].chain).toEqual([
      ['select', ['*']],
      ['eq', ['client_id', CLIENT]],
      ['is', ['archived_at', null]],
      ['order', ['is_client', { ascending: false }]],
      ['order', ['created_at']],
    ]);
  });

  it('inserts with defaults and snake_case columns', async () => {
    const { repo, calls } = fakeDb(ok(personRow));
    await repo.people.create({ clientId: CLIENT, firstName: 'Ann', isClient: true, dateOfBirth: '1965-05-01', sex: 'female' });
    expect(calls[0].chain[0]).toEqual([
      'insert',
      [{ client_id: CLIENT, first_name: 'Ann', last_name: null, date_of_birth: '1965-05-01', sex: 'female', tax_residency: 'ruk', is_client: true, notes: null }],
    ]);
  });

  it('a client without DOB/sex never reaches the database', async () => {
    const { repo, calls } = fakeDb();
    const e = await rejection(repo.people.create({ clientId: CLIENT, firstName: 'Ann', isClient: true }));
    expect(e.issues.map((i) => i.path)).toEqual(['dateOfBirth', 'sex']);
    expect(calls).toEqual([]);
  });

  it('updates only the fields given', async () => {
    const { repo, calls } = fakeDb(ok(personRow));
    await repo.people.update(P1, { lastName: 'Jones' });
    expect(calls[0].chain[0]).toEqual(['update', [{ last_name: 'Jones' }]]);
  });

  it('rejects a database row that breaks the schema (e.g. an unknown sex)', async () => {
    const { repo } = fakeDb(ok([{ ...personRow, sex: 'x' }]));
    expect((await rejection(repo.people.listByClient(CLIENT))).code).toBe('validation');
  });
});

describe('relationships', () => {
  const relRow = {
    id: '50000000-0000-4000-a000-000000000001', owner_id: OWNER, client_id: CLIENT, person_id: P1, related_person_id: P2,
    relationship_type: 'spouse', start_date: null, end_date: null, notes: null, created_at: TS, updated_at: TS,
  };

  it('creates a relationship', async () => {
    const { repo } = fakeDb(ok(relRow));
    const r = await repo.relationships.create({ clientId: CLIENT, personId: P1, relatedPersonId: P2, relationshipType: 'spouse' });
    expect(r.relatedPersonId).toBe(P2);
  });

  it('explains a duplicate spouse in plain English', async () => {
    const { repo } = fakeDb(pgError('23505', 'duplicate key value violates unique constraint "relationships_symmetric_once"'));
    const e = await rejection(repo.relationships.create({ clientId: CLIENT, personId: P2, relatedPersonId: P1, relationshipType: 'spouse' }));
    expect(e.code).toBe('conflict');
    expect(e.message).toBe('This relationship has already been recorded.');
  });

  it('deletes, and reports not found when nothing was deleted', async () => {
    const { repo, calls } = fakeDb(ok([{ id: relRow.id }]), ok([]));
    await repo.relationships.delete(relRow.id);
    expect(calls[0].chain).toEqual([['delete', []], ['eq', ['id', relRow.id]], ['select', ['id']]]);
    expect((await rejection(repo.relationships.delete(relRow.id))).code).toBe('not_found');
  });
});

describe('cases', () => {
  it('creates the case and its Base scenario through create_case', async () => {
    const { repo, calls } = fakeDb(ok(caseRow));
    const c = await repo.cases.create({ clientId: CLIENT, name: 'Model 2026', valuationDate: '2026-12-01' });
    expect(c.startTaxYear).toBe(2026);
    expect(calls).toEqual([
      {
        target: 'rpc:create_case',
        chain: [['args', [{ p_client_id: CLIENT, p_name: 'Model 2026', p_valuation_date: '2026-12-01', p_start_tax_year: 2026, p_base_scenario_name: 'Base' }]]],
      },
    ]);
  });

  it('passes notes and a custom base scenario name', async () => {
    const { repo, calls } = fakeDb(ok(caseRow));
    await repo.cases.create({ clientId: CLIENT, name: 'M', valuationDate: '2027-01-10', notes: 'n', baseScenarioName: 'Current plan' });
    expect(calls[0].chain[0][1][0]).toMatchObject({ p_start_tax_year: 2026, p_notes: 'n', p_base_scenario_name: 'Current plan' });
  });

  it("explains a client that doesn't exist or isn't yours", async () => {
    const { repo } = fakeDb(pgError('23503', 'insert or update on table "cases" violates foreign key constraint "cases_client_id_owner_id_fkey"'));
    const e = await rejection(repo.cases.create({ clientId: CLIENT, name: 'M', valuationDate: '2026-12-01' }));
    expect(e.code).toBe('invalid_reference');
  });

  it('clones through clone_case, defaulting the tax year from the valuation date', async () => {
    const { repo, calls } = fakeDb(ok({ ...caseRow, id: P2, name: 'Model 2027', cloned_from_case_id: CASE }));
    const c = await repo.cases.clone(CASE, { name: ' Model 2027 ', valuationDate: '2027-04-05' });
    expect(c.clonedFromCaseId).toBe(CASE);
    expect(calls).toEqual([
      {
        target: 'rpc:clone_case',
        chain: [['args', [{ p_source_case_id: CASE, p_name: 'Model 2027', p_valuation_date: '2027-04-05', p_start_tax_year: 2026 }]]],
      },
    ]);
  });

  it('validates a clone before sending it', async () => {
    const { repo, calls } = fakeDb();
    const e = await rejection(repo.cases.clone(CASE, { name: '  ', valuationDate: '2027-13-01' }));
    expect(e.code).toBe('validation');
    expect(e.issues.map((i) => i.path).sort()).toEqual(['name', 'valuationDate']);
    expect(calls).toEqual([]);
  });

  it('reports a case that is missing or not yours as not found', async () => {
    const { repo } = fakeDb(pgError('P0002', 'Case not found.'));
    const e = await rejection(repo.cases.clone(CASE, { name: 'M', valuationDate: '2027-01-01' }));
    expect([e.code, e.message]).toEqual(['not_found', 'Record not found.']);
  });

  it('lists newest valuation first', async () => {
    const { repo, calls } = fakeDb(ok([caseRow]));
    await repo.cases.listByClient(CLIENT);
    expect(calls[0].chain.at(-1)).toEqual(['order', ['valuation_date', { ascending: false }]]);
  });
});

describe('scenarios', () => {
  const scenarioRow = {
    id: P2, owner_id: OWNER, case_id: CASE, name: 'Retire at 60 (copy)', is_base: false, description: null,
    sort_order: 2, cloned_from_scenario_id: P1, archived_at: null, created_at: TS, updated_at: TS,
  };

  it('duplicates through duplicate_scenario', async () => {
    const { repo, calls } = fakeDb(ok(scenarioRow));
    const s = await repo.scenarios.duplicate(P1, { name: ' Retire at 60 (copy) ' });
    expect(s.clonedFromScenarioId).toBe(P1);
    expect(calls).toEqual([{ target: 'rpc:duplicate_scenario', chain: [['args', [{ p_source_scenario_id: P1, p_name: 'Retire at 60 (copy)' }]]] }]);
  });

  it('validates the duplicate name before sending', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.scenarios.duplicate(P1, { name: ' ' }))).message).toBe('Scenario name is required');
    expect(calls).toEqual([]);
  });

  it('moves the base through set_base_scenario', async () => {
    const { repo, calls } = fakeDb(ok({ ...scenarioRow, is_base: true }));
    expect((await repo.scenarios.setBase(P2)).isBase).toBe(true);
    expect(calls).toEqual([{ target: 'rpc:set_base_scenario', chain: [['args', [{ p_scenario_id: P2 }]]] }]);
  });

  it.each([
    ['23505', 'duplicate key value violates unique constraint "scenarios_unique_name_per_case"', 'This case already has a scenario with that name.'],
    ['23514', 'new row violates constraint "scenarios_one_current_base": a case must have exactly one current base scenario',
      'A case must always have one base scenario. Make another scenario the base first.'],
    ['23514', 'new row violates constraint "scenarios_base_not_archived": restore the scenario before making it the base',
      'Restore the scenario before making it the base.'],
    ['23505', 'duplicate key value violates unique constraint "scenarios_one_base_per_case"', 'This case already has a base scenario.'],
  ])('explains %s %s', async (code, message, expected) => {
    const { repo } = fakeDb(pgError(code, message));
    expect((await rejection(repo.scenarios.archive(P1))).message).toBe(expected);
  });

  it('lists the base scenario first, then by sort order', async () => {
    const { repo, calls } = fakeDb(ok([]));
    await repo.scenarios.listByCase(CASE);
    expect(calls[0].chain.slice(-3)).toEqual([
      ['order', ['is_base', { ascending: false }]],
      ['order', ['sort_order']],
      ['order', ['created_at']],
    ]);
  });
});

describe('profiles (FAT-48)', () => {
  const profileRow = {
    id: P2, owner_id: OWNER, case_id: CASE, client_id: CLIENT, person_id: P1, age_at_death: 92,
    lsa_used: 0, lsdba_used: 0, pension_protection: 'none', protected_amount: null, protected_lsa: null, protected_lsdba: null, mpaa_triggered_on: null, small_pots_taken: 0, section24_finance_costs_bf: 0, capital_losses_bf: 0, created_at: TS, updated_at: TS,
  };

  it('sets an age at death by upserting on case and person', async () => {
    const { repo, calls } = fakeDb(ok(profileRow));
    expect((await repo.profiles.setAgeAtDeath({ caseId: CASE, clientId: CLIENT, personId: P1, ageAtDeath: 92 })).ageAtDeath).toBe(92);
    expect(calls[0].chain[0]).toEqual(['upsert', [{ case_id: CASE, client_id: CLIENT, person_id: P1, age_at_death: 92 }, { onConflict: 'case_id,person_id' }]]);
  });

  it('refuses an age out of range without calling the database', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.profiles.setAgeAtDeath({ caseId: CASE, clientId: CLIENT, personId: P1, ageAtDeath: 126 }))).code).toBe('validation');
    expect(calls).toEqual([]);
  });

  it('sets the lump sum allowances by upserting only their columns (FAT-69)', async () => {
    const row = { ...profileRow, lsa_used: 25_000, lsdba_used: 100_000, pension_protection: 'ip2014', protected_amount: 1_400_000 };
    const { repo, calls } = fakeDb(ok(row));
    const input = { caseId: CASE, clientId: CLIENT, personId: P1, lsaUsed: 25_000, lsdbaUsed: 100_000, pensionProtection: 'ip2014' as const, protectedAmount: 1_400_000, protectedLsa: null, protectedLsdba: null, mpaaTriggeredOn: '2022-05-01', smallPotsTaken: 1 };
    const saved = await repo.profiles.setPensionAllowances(input);
    expect(saved).toMatchObject({ ageAtDeath: 92, pensionProtection: 'ip2014', protectedAmount: 1_400_000 });
    expect(calls[0].chain[0]).toEqual(['upsert', [{
      case_id: CASE, client_id: CLIENT, person_id: P1, lsa_used: 25_000, lsdba_used: 100_000, pension_protection: 'ip2014', protected_amount: 1_400_000, protected_lsa: null, protected_lsdba: null, mpaa_triggered_on: '2022-05-01', small_pots_taken: 1,
    }, { onConflict: 'case_id,person_id' }]]);
  });

  it('sets the Section 24 finance costs brought forward by upserting only its column (FAT-80)', async () => {
    const { repo, calls } = fakeDb(ok({ ...profileRow, section24_finance_costs_bf: 2_500 }));
    const saved = await repo.profiles.setSection24BroughtForward({ caseId: CASE, clientId: CLIENT, personId: P1, section24FinanceCostsBf: 2_500 });
    expect(saved).toMatchObject({ ageAtDeath: 92, section24FinanceCostsBf: 2_500 });
    expect(calls[0].chain[0]).toEqual(['upsert', [{ case_id: CASE, client_id: CLIENT, person_id: P1, section24_finance_costs_bf: 2_500 }, { onConflict: 'case_id,person_id' }]]);
  });

  it('sets the capital losses brought forward by upserting only its column (FAT-91)', async () => {
    const { repo, calls } = fakeDb(ok({ ...profileRow, capital_losses_bf: 12_000 }));
    const saved = await repo.profiles.setCapitalLossesBroughtForward({ caseId: CASE, clientId: CLIENT, personId: P1, capitalLossesBf: 12_000 });
    expect(saved).toMatchObject({ ageAtDeath: 92, capitalLossesBf: 12_000 });
    expect(calls[0].chain[0]).toEqual(['upsert', [{ case_id: CASE, client_id: CLIENT, person_id: P1, capital_losses_bf: 12_000 }, { onConflict: 'case_id,person_id' }]]);
  });

  it('refuses a negative Section 24 figure without calling the database', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.profiles.setSection24BroughtForward({ caseId: CASE, clientId: CLIENT, personId: P1, section24FinanceCostsBf: -1 }))).code).toBe('validation');
    expect(calls).toEqual([]);
  });

  it('refuses a protection without its figures, without calling the database', async () => {
    const { repo, calls } = fakeDb();
    const input = { caseId: CASE, clientId: CLIENT, personId: P1, lsaUsed: 0, lsdbaUsed: 0, pensionProtection: 'enhanced' as const, protectedAmount: null, protectedLsa: 500_000, protectedLsdba: null, mpaaTriggeredOn: null, smallPotsTaken: 0 };
    expect((await rejection(repo.profiles.setPensionAllowances(input))).code).toBe('validation');
    expect(calls).toEqual([]);
  });
});

describe('assumption overrides (FAT-49)', () => {
  const overrideRow = {
    id: P2, owner_id: OWNER, scope: 'case', case_id: CASE, scenario_id: null, key: 'economic.cpi',
    from_tax_year: 2027, to_tax_year: 2027, value: 0.04, uprate_by: null, note: null, created_at: TS, updated_at: TS,
  };

  it('lists the adviser defaults and everything for a case', async () => {
    const { repo, calls } = fakeDb(ok([]), ok([overrideRow]));
    await repo.overrides.listGlobal();
    expect(calls[0].chain).toContainEqual(['eq', ['scope', 'global']]);
    const rows = await repo.overrides.listForCase(CASE);
    expect(rows[0]).toMatchObject({ scope: 'case', caseId: CASE, key: 'economic.cpi', value: 0.04 });
    expect(calls[1].chain).toContainEqual(['or', [`scope.eq.global,case_id.eq.${CASE}`]]);
  });

  it('creates with snake_case columns (owner set by the database)', async () => {
    const { repo, calls } = fakeDb(ok(overrideRow));
    await repo.overrides.create({ scope: 'case', caseId: CASE, key: 'economic.cpi', fromTaxYear: 2027, toTaxYear: 2027, value: 0.04 });
    expect(calls[0].chain[0]).toEqual(['insert', [{
      scope: 'case', case_id: CASE, scenario_id: null, key: 'economic.cpi', from_tax_year: 2027, to_tax_year: 2027, value: 0.04, uprate_by: null, note: null,
    }]]);
  });

  it('refuses unknown keys and out-of-range values before sending', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.overrides.create({ scope: 'global', key: 'economic.gdp', value: 0.02 }))).message).toBe('Unknown setting "economic.gdp"');
    expect((await rejection(repo.overrides.create({ scope: 'global', key: 'economic.cpi', value: 0.3 }))).message).toBe(
      'CPI inflation must be between -20% and 20%',
    );
    expect(calls).toEqual([]);
  });

  it('checks a new value against the stored key before updating', async () => {
    const { repo, calls } = fakeDb(ok({ key: 'economic.cpi', uprate_by: null }));
    expect((await rejection(repo.overrides.update(P2, { value: 0.5 }))).message).toBe('CPI inflation must be between -20% and 20%');
    expect(calls).toHaveLength(1); // only the lookup
    const second = fakeDb(ok({ key: 'economic.cpi', uprate_by: null }), ok({ ...overrideRow, value: 0.05 }));
    expect((await second.repo.overrides.update(P2, { value: 0.05 })).value).toBe(0.05);
    expect(second.calls[1].chain[0]).toEqual(['update', [{ value: 0.05 }]]);
  });

  it('updating only the years needs no lookup', async () => {
    const { repo, calls } = fakeDb(ok({ ...overrideRow, to_tax_year: null }));
    await repo.overrides.update(P2, { toTaxYear: null });
    expect(calls).toHaveLength(1);
  });

  it('explains overlapping years', async () => {
    const { repo } = fakeDb(pgError('23P01', 'conflicting key value violates exclusion constraint "assumption_overrides_no_overlap"'));
    const e = await rejection(repo.overrides.create({ scope: 'global', key: 'economic.cpi', value: 0.02 }));
    expect([e.code, e.message]).toEqual(['conflict', 'This setting already has an override at this level covering some of those years. Change or remove that one first.']);
  });

  it('sets a range of years through set_assumption_override (FAT-52)', async () => {
    const { repo, calls } = fakeDb(ok(null));
    await repo.overrides.set({ scope: 'case', caseId: CASE, key: 'economic.cpi', fromTaxYear: 2030, value: 0.03, note: ' Sticky ' });
    expect(calls).toEqual([{ target: 'rpc:set_assumption_override', chain: [['args', [{
      p_scope: 'case', p_case_id: CASE, p_scenario_id: null, p_key: 'economic.cpi', p_from: 2030, p_to: null, p_value: 0.03, p_note: 'Sticky',
    }]]] }]);
  });

  it('clears a range of years through clear_assumption_override', async () => {
    const { repo, calls } = fakeDb(ok(null));
    await repo.overrides.clear({ scope: 'global', key: 'economic.cpi', fromTaxYear: 2030, toTaxYear: 2030 });
    expect(calls).toEqual([{ target: 'rpc:clear_assumption_override', chain: [['args', [{
      p_scope: 'global', p_case_id: null, p_scenario_id: null, p_key: 'economic.cpi', p_from: 2030, p_to: 2030, p_rules: false,
    }]]] }]);
  });

  it('set and clear check the value and level before sending', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.overrides.set({ scope: 'global', key: 'economic.cpi', value: 0.5 }))).code).toBe('validation');
    expect((await rejection(repo.overrides.clear({ scope: 'case', key: 'economic.cpi' }))).code).toBe('validation');
    expect(calls).toEqual([]);
  });

  it('sends uprating rules (FAT-145), and checks a rule’s rate against the stored rule', async () => {
    const { repo, calls } = fakeDb(ok(null), ok(null));
    await repo.overrides.set({ scope: 'case', caseId: CASE, key: 'isa.annualLimit', fromTaxYear: 2028, value: 0.03, uprateBy: 'fixed' });
    await repo.overrides.clear({ scope: 'case', caseId: CASE, key: 'isa.annualLimit', fromTaxYear: 2028, rules: true });
    expect(calls.map((c) => c.chain[0][1][0])).toMatchObject([
      { p_key: 'isa.annualLimit', p_from: 2028, p_to: null, p_value: 0.03, p_uprate_by: 'fixed' },
      { p_key: 'isa.annualLimit', p_from: 2028, p_to: null, p_rules: true },
    ]);
    const rule = fakeDb(ok({ key: 'isa.annualLimit', uprate_by: 'fixed' }));
    expect((await rejection(rule.repo.overrides.update(P2, { value: 25000 }))).message).toBe('Rate must be between -20% and 20% a year');
    expect((await rejection(repo.overrides.set({ scope: 'global', key: 'incomeTax.basicRate', value: 0, uprateBy: 'cpi' }))).message).toBe(
      'Only £ figures can have an uprating rule',
    );
  });

  it('deletes, and reports not found when nothing was deleted', async () => {
    const { repo } = fakeDb(ok([{ id: P2 }]), ok([]));
    await repo.overrides.delete(P2);
    expect((await rejection(repo.overrides.delete(P2))).code).toBe('not_found');
  });
});

describe('database errors', () => {
  it.each([
    ['PGRST116', 'JSON object requested, multiple (or no) rows returned', 'not_found', 'Record not found.'],
    ['42501', 'new row violates row-level security policy', 'permission', "You don't have permission to do that."],
    ['23514', 'new row violates check constraint "people_client_needs_dob_and_sex"', 'constraint', 'A client needs a date of birth and sex.'],
    // FAT-45 trigger messages (the exact text the triggers raise)
    ['23514', 'new row violates constraint "people_max_two_clients": a household can have at most two clients', 'constraint',
      'A household can have at most two clients. Untick "Client" on someone else first.'],
    ['23514', 'new row violates constraint "relationships_one_current_partner": a person can have only one current partner', 'constraint',
      'Each person can have only one current partner. Add an end date to the existing partnership first.'],
    ['23514', 'new row violates constraint "relationships_one_parent_child_per_pair": these two people already have a parent/child relationship', 'constraint',
      'These two people already have a parent/child relationship.'],
    ['XX000', 'boom', 'unknown', 'Something went wrong in the database (error XX000). Please try again.'],
    ['PGRST201', 'Could not embed because more than one relationship was found', 'unknown',
      'The database couldn’t handle the app’s request (error PGRST201). This is a problem in the app, not your data; please report it.'],
    ['PGRST303', 'JWT expired', 'permission', 'Your sign-in has expired. Sign out and sign in again.'],
  ])('%s → %s', async (code, message, expectedCode, expectedMessage) => {
    const { repo } = fakeDb(pgError(code, message));
    const e = await rejection(repo.people.update(P1, { firstName: 'Ann' }));
    expect([e.code, e.message]).toEqual([expectedCode, expectedMessage]);
  });

  it('turns a network failure into a RepositoryError', async () => {
    const db = { from: () => { throw new TypeError('Failed to fetch'); } };
    const repo = createCashFlowRepository(db as unknown as SupabaseClient<Database>);
    expect((await rejection(repo.clients.list())).code).toBe('unknown');
  });
});

describe('incomes (FAT-20)', () => {
  const INC = '40000000-0000-4000-a000-000000000001';
  const incomeRow = {
    id: INC, owner_id: OWNER, case_id: CASE, client_id: CLIENT, person_id: P1, income_type: 'employment', description: 'Salary',
    amount: 60000, frequency: 'annual', start_tax_year: null, end_tax_year: null, end_at_retirement: false, escalation_type: 'salary', escalation_rate: null,
    certainty: 'confirmed', created_at: TS, updated_at: TS,
  };
  const employmentRow = {
    income_id: INC, owner_id: OWNER, income_type: 'employment', employment_basis: 'paye', bonus_amount: 5000, is_director: false, created_at: TS, updated_at: TS,
  };
  const input = {
    caseId: CASE, clientId: CLIENT, personId: P1, incomeType: 'employment', description: 'Salary', amount: 60000,
    frequency: 'annual', escalationType: 'salary', employment: { bonusAmount: 5000 },
  } as const;

  it('lists a case’s incomes with their details embedded', async () => {
    const { repo, calls } = fakeDb(ok([{ ...incomeRow, employment_details: employmentRow, self_employment_details: null }]));
    const [income] = await repo.incomes.listByCase(CASE);
    expect(income.amount).toBe(60000);
    expect(income.employment).toMatchObject({ bonusAmount: 5000, isDirector: false });
    expect(income.selfEmployment).toBeNull();
    // each details table has two foreign keys to incomes, so the embed must name one (PGRST201 otherwise)
    expect(calls[0].chain[0]).toEqual(['select', [
      '*, employment_details!employment_details_income_id_owner_id_fkey(*), self_employment_details!self_employment_details_income_id_owner_id_fkey(*), rental_details!rental_details_income_id_owner_id_fkey(*)',
    ]]);
    expect(calls[0].chain[1]).toEqual(['eq', ['case_id', CASE]]);
  });

  it('reads details embedded as arrays, as PostgREST returns them', async () => {
    const { repo } = fakeDb(ok([{ ...incomeRow, employment_details: [employmentRow], self_employment_details: [] }]));
    const [income] = await repo.incomes.listByCase(CASE);
    expect(income.employment?.bonusAmount).toBe(5000);
    expect(income.selfEmployment).toBeNull();
  });

  it('saves the income and its details in one call to save_income', async () => {
    const { repo, calls } = fakeDb(ok(incomeRow), ok({ ...incomeRow, employment_details: employmentRow, self_employment_details: null }));
    const saved = await repo.incomes.save(null, input);
    expect(saved.employment?.bonusAmount).toBe(5000);
    expect(calls[0]).toEqual({
      target: 'rpc:save_income',
      chain: [['args', [{
        p_id: null,
        p_income: {
          case_id: CASE, client_id: CLIENT, person_id: P1, income_type: 'employment', description: 'Salary', amount: 60000,
          frequency: 'annual', start_tax_year: null, end_tax_year: null, end_at_retirement: false, escalation_type: 'salary', escalation_rate: null, certainty: 'confirmed',
        },
        p_details: { bonus_amount: 5000, is_director: false },
      }]]],
    });
  });

  it('sends no details when there are none', async () => {
    const { repo, calls } = fakeDb(ok(incomeRow), ok({ ...incomeRow, employment_details: null, self_employment_details: null }));
    await repo.incomes.save(INC, { ...input, employment: null });
    expect(calls[0].chain[0][1][0]).toMatchObject({ p_id: INC });
    expect(calls[0].chain[0][1][0]).not.toHaveProperty('p_details');
  });

  it('refuses invalid input without calling the database', async () => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.incomes.save(null, { ...input, personId: null }))).code).toBe('validation');
    expect(calls).toEqual([]);
  });

  it('reports a missing income on delete', async () => {
    const { repo } = fakeDb(ok([]));
    expect((await rejection(repo.incomes.delete(INC))).code).toBe('not_found');
  });
});

describe('viewPreferences (FAT-184)', () => {
  const prefRow = { owner_id: OWNER, view_key: 'facts.income', view: 'table', updated_at: TS };

  it('saves through set_view_preference', async () => {
    const { repo, calls } = fakeDb(ok(prefRow));
    expect(await repo.viewPreferences.set('facts.income', 'table')).toEqual({ ownerId: OWNER, viewKey: 'facts.income', view: 'table', updatedAt: TS });
    expect(calls).toEqual([{ target: 'rpc:set_view_preference', chain: [['args', [{ p_view_key: 'facts.income', p_view: 'table' }]]] }]);
  });

  it('lists the adviser\'s saved views', async () => {
    const { repo, calls } = fakeDb(ok([prefRow]));
    expect((await repo.viewPreferences.list()).map((p) => [p.viewKey, p.view])).toEqual([['facts.income', 'table']]);
    expect(calls[0].target).toBe('from:view_preferences');
  });

  it.each([['facts.income', 'diagram'], ['Facts Income', 'table'], ['', 'cards']])('refuses %j / %j before calling the database', async (key, view) => {
    const { repo, calls } = fakeDb();
    expect((await rejection(repo.viewPreferences.set(key, view as 'cards'))).code).toBe('validation');
    expect(calls).toEqual([]);
  });
});
