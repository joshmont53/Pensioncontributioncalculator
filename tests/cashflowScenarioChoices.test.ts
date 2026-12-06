import { describe, expect, it } from 'vitest';
import {
  applyScenarioChoices, checkInvariants, eventParams, formatViolations, project,
  type AnnuityFacts, type CaseFacts, type DbPensionFacts, type ProjectPerson, type Projection, type ScenarioChoice, type StatePensionFacts,
} from '@calc/core/cashflow';

// FAT-159: a scenario's pension choices, in place of each record's default.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
const EARLY = { id: '00000000-0000-4000-8000-0000000000d2', caseId: CASE, isBase: false };

// Ann, born 15 June 1970: 62 on 15 June 2032, 65 on 15 June 2035; State Pension age 67 on 15 June 2037.
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1970-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const sp: StatePensionFacts = {
  id: 'sp1', personId: 'p1', forecastWeekly: 230, basicWeekly: null, additionalWeekly: null, weeklyAsAt: '2026-06-01', qualifyingYears: null,
  qualifyingYearsAsAt: null, continueAccruing: false, deferralYears: 0,
};
const db: DbPensionFacts = {
  id: 'db1', personId: 'p1', schemeName: 'Acme', annualPension: 14_000, pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 65,
  startAgeYears: null, startAgeMonths: 0, revaluationType: 'fixed', revaluationRate: 0.025, revaluationCap: null,
  increaseType: 'fixed', increaseRate: 0.03, increaseCap: null, earlyRetirementFactor: 0.04, lateRetirementFactor: 0.06,
  commutationFactor: 12, taxFreeCash: 'none', taxFreeCashAmount: null,
};
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [],
  statePensions: [sp], dbPensions: [db], ...over,
});
const run = (f: CaseFacts, scenario: typeof BASE & { events?: readonly ScenarioChoice[] }): Projection => {
  const p = project(f, scenario, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const amount = (p: Projection, y: number, id: string) => year(p, y).lines.find((l) => l.id === id)?.amount ?? 0;
const money = (p: Projection) => p.years.map((y) => [y.year, y.people[0].grossIncome, y.people[0].tax, y.people[0].netIncome]);

const defer = (deferralYears: number): ScenarioChoice => ({ id: 'e1', eventType: 'defer_state_pension', statePensionId: 'sp1', dbPensionId: null, params: { deferralYears } });
const takeDb = (params: Record<string, unknown>): ScenarioChoice => ({
  id: 'e2', eventType: 'take_db_pension', statePensionId: null, dbPensionId: 'db1',
  params: { startAgeYears: null, startAgeMonths: 0, taxFreeCash: 'none', taxFreeCashAmount: null, ...params },
});

describe('State Pension deferral', () => {
  it('a scenario deferring 2 years gives the same figures as a record deferred 2 years', () => {
    const chosen = run(facts(), { ...EARLY, events: [defer(2)] });
    const edited = run(facts({ statePensions: [{ ...sp, deferralYears: 2 }] }), EARLY);
    expect(money(chosen)).toEqual(money(edited));
    // and differs from the record's default: nothing in 2037/38, paid from 2039/40
    const byDefault = run(facts(), EARLY);
    expect(amount(byDefault, 2037, '2037:income:state-pension:p1')).toBeGreaterThan(0);
    expect(amount(chosen, 2037, '2037:income:state-pension:p1')).toBe(0);
    expect(amount(chosen, 2040, '2040:income:state-pension:p1')).toBeGreaterThan(amount(byDefault, 2040, '2040:income:state-pension:p1'));
  });

  it('says what the scenario chose, against the default', () => {
    const p = run(facts(), { ...EARLY, events: [defer(2)] });
    expect(year(p, 2026).lines.find((l) => l.label === 'Scenario choice')!.explanation)
      .toBe('In this scenario Ann Smith defers the State Pension 2 years (the record’s default: no deferral).');
  });

  it('a scenario can also undo the record’s deferral', () => {
    const f = facts({ statePensions: [{ ...sp, deferralYears: 3 }] });
    expect(money(run(f, { ...EARLY, events: [defer(0)] }))).toEqual(money(run(facts(), EARLY)));
  });
});

describe('DB start age and tax-free cash', () => {
  it('a scenario taking it at 62 (3 years early, less 12%) gives the same figures as the record taken at 62', () => {
    const chosen = run(facts(), { ...EARLY, events: [takeDb({ startAgeYears: 62 })] });
    const edited = run(facts({ dbPensions: [{ ...db, startAgeYears: 62 }] }), EARLY);
    expect(money(chosen)).toEqual(money(edited));
    // hand-worked: 14,000 revalued 6 years at 2.5%, less 12%, 9 months in 2032/33
    expect(amount(chosen, 2032, '2032:income:db-pension:db1')).toBeCloseTo((14_000 * 1.025 ** 6 * 0.88 * 9) / 12, 9);
    // the default (65) pays nothing until 2035/36
    expect(amount(run(facts(), EARLY), 2032, '2032:income:db-pension:db1')).toBe(0);
  });

  it('with the most tax-free cash, the same as the record with it', () => {
    const chosen = run(facts(), { ...EARLY, events: [takeDb({ startAgeYears: 62, startAgeMonths: 6, taxFreeCash: 'maximum' })] });
    const edited = run(facts({ dbPensions: [{ ...db, startAgeYears: 62, startAgeMonths: 6, taxFreeCash: 'maximum' }] }), EARLY);
    expect(money(chosen)).toEqual(money(edited));
    expect(amount(chosen, 2032, '2032:income:db-tax-free-cash:db1')).toBeGreaterThan(0);
    expect(year(chosen, 2026).lines.find((l) => l.label === 'Scenario choice')!.explanation).toBe(
      'In this scenario Ann Smith takes the Acme pension at 62 and 6 months with the most tax-free cash (the record’s default: at the normal retirement age (65), no tax-free cash).',
    );
  });

  it('a scheme with no commutation factor: the cash isn’t taken, with a warning', () => {
    const f = facts({ dbPensions: [{ ...db, commutationFactor: null }] });
    const p = run(f, { ...EARLY, events: [takeDb({ startAgeYears: 62, taxFreeCash: 'maximum' })] });
    expect(p.warnings).toContain('Ann Smith’s Acme pension has no commutation factor, so this scenario’s tax-free cash isn’t taken; add the factor to the scheme to use it.');
    expect(money(p)).toEqual(money(run(facts({ dbPensions: [{ ...db, commutationFactor: null, startAgeYears: 62 }] }), EARLY)));
  });

  it('a scheme already being paid: the choice isn’t used, with a warning', () => {
    const f = facts({ dbPensions: [{ ...db, inPayment: true }] });
    const p = run(f, { ...EARLY, events: [takeDb({ startAgeYears: 62 })] });
    expect(p.warnings).toContain('Ann Smith’s Acme pension is already being paid, so this scenario’s choice of when to take it isn’t used.');
    expect(money(p)).toEqual(money(run(f, EARLY)));
  });
});

describe('the base scenario', () => {
  it('always uses the records’ defaults, saying the choices aren’t used', () => {
    const p = run(facts(), { ...BASE, events: [defer(2), takeDb({ startAgeYears: 62 })] });
    expect(money(p)).toEqual(money(run(facts(), BASE)));
    expect(p.warnings).toContain('This is the base scenario, so each pension uses its own default; the 2 pension choices made while it wasn’t the base aren’t used.');
  });
});

describe('reading choices', () => {
  it('params that don’t fit the event type are refused, and the default is used', () => {
    expect(eventParams({ eventType: 'defer_state_pension', params: { deferralYears: 2 } })).toEqual({ ok: true, eventType: 'defer_state_pension', params: { deferralYears: 2 } });
    expect(eventParams({ eventType: 'defer_state_pension', params: { deferralYears: 2, extra: 1 } }).ok).toBe(false);
    expect(eventParams({ eventType: 'take_db_pension', params: { startAgeYears: 62, startAgeMonths: 0, taxFreeCash: 'amount', taxFreeCashAmount: null } }).ok).toBe(false);
    const w: string[] = [];
    const out = applyScenarioChoices(facts(), { isBase: false, events: [{ ...defer(2), params: { deferralYears: 99 } }] }, () => 'Ann', w);
    expect(out.facts.statePensions![0].deferralYears).toBe(0);
    expect(w[0]).toMatch(/^A scenario pension choice couldn’t be read \(Deferral must be 20 years or fewer\), so the default is used\.$/);
  });
  it('a choice for a pension that isn’t there is skipped', () => {
    const out = applyScenarioChoices(facts({ dbPensions: [] }), { events: [takeDb({ startAgeYears: 62 })] }, () => 'Ann', []);
    expect(out.used).toEqual([]);
  });
});

describe('on death (paid from Phase 8)', () => {
  it('notes a joint-life annuity and a DB survivor’s pension in the year of death', () => {
    const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1968-01-01', sex: 'male' };
    const annuity: AnnuityFacts = {
      id: 'a1', personId: 'p1', provider: 'Acme Life', annualAmount: 6_000, amountAsAt: '2026-06-01', increaseType: 'none', increaseRate: null, increaseCap: null,
      endDate: null, jointLifePersonId: 'p2', jointLifeRate: 0.5,
    };
    const p = run(facts({
      people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 80 }, { personId: 'p2', ageAtDeath: 90 }],
      dbPensions: [{ ...db, survivorRate: 0.5 }], annuities: [annuity],
    }), EARLY);
    // Ann reaches 80 on 15 June 2050: her final modelled year is 2050/51
    const notes = year(p, 2050).lines.filter((l) => l.category === 'note' && l.personId === 'p1').map((l) => l.explanation);
    expect(notes).toContain('Ann Smith’s Acme Life annuity would pay 50% on to Bob Smith after their death; survivor income is modelled from Phase 8.');
    expect(notes).toContain('Ann Smith’s Acme pension would pay a survivor’s pension of 50% after their death; survivor income is modelled from Phase 8.');
    expect(year(p, 2049).lines.some((l) => l.label === 'Joint-life annuity')).toBe(false);
  });
});
