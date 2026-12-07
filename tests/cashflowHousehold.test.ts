import { describe, expect, it } from 'vitest';
import {
  ageOn, clientLimitIssue, currentPartner, householdRoles, isCurrent, relationshipIssues,
  type Person, type Relationship, type RelationshipType,
} from '@calc/core/cashflow';

// FAT-45: household rules. The relationship rules mirror the database
// triggers (supabase/tests/household_rules.sql tests the same cases there).

const ANN = 'ann', BOB = 'bob', CAT = 'cat', DAN = 'dan', EVE = 'eve', GUS = 'gus';
const NAMES: Record<string, string> = { ann: 'Ann', bob: 'Bob', cat: 'Cat', dan: 'Dan', eve: 'Eve', gus: 'Gus' };
const nameOf = (id: string) => NAMES[id];

let n = 0;
function rel(personId: string, relationshipType: RelationshipType, relatedPersonId: string, over: Partial<Relationship> = {}) {
  return { id: `r${++n}`, personId, relatedPersonId, relationshipType, startDate: null, endDate: null, ...over };
}
function person(id: string, over: Partial<Person> = {}) {
  return { id, isClient: false, archivedAt: null, dateOfDeath: null, ...over };
}

describe('ageOn', () => {
  it.each([
    ['1965-04-06', '2026-04-05', 60], // day before birthday
    ['1965-04-06', '2026-04-06', 61], // on birthday
    ['1965-04-06', '2026-04-07', 61],
    ['1965-12-31', '2026-01-01', 60],
    ['2000-02-29', '2027-02-28', 26], // leap-day birthday: not yet in a non-leap year...
    ['2000-02-29', '2027-03-01', 27], // ...turns on 1 March
    ['2000-02-29', '2028-02-29', 28], // and on the day in a leap year
    ['2026-12-04', '2026-12-04', 0],
  ])('born %s, on %s → %i', (dob, on, age) => expect(ageOn(dob, on)).toBe(age));
});

describe('isCurrent', () => {
  it('without a date: current unless it has an end date', () => {
    expect(isCurrent({ startDate: '2001-01-01', endDate: null })).toBe(true);
    expect(isCurrent({ startDate: null, endDate: '2030-01-01' })).toBe(false);
  });
  it('on a date: started on or before it and not yet ended', () => {
    const r = { startDate: '2001-05-05', endDate: '2010-05-05' };
    expect(isCurrent(r, '2001-05-04')).toBe(false);
    expect(isCurrent(r, '2001-05-05')).toBe(true);
    expect(isCurrent(r, '2010-05-04')).toBe(true);
    expect(isCurrent(r, '2010-05-05')).toBe(false);
  });
});

describe('currentPartner', () => {
  const rels = [
    rel(ANN, 'spouse', EVE, { startDate: '1988-06-01', endDate: '1999-03-01' }),
    rel(BOB, 'spouse', ANN, { startDate: '2001-05-05' }),
    rel(CAT, 'cohabiting_partner', DAN),
    rel(ANN, 'parent', CAT),
  ];

  it('finds the current spouse from either side', () => {
    expect(currentPartner(ANN, rels)).toEqual({ partnerId: BOB, relationshipType: 'spouse', spouseForTax: true });
    expect(currentPartner(BOB, rels)?.partnerId).toBe(ANN);
  });
  it('ignores ended partnerships, but finds them on a past date', () => {
    expect(currentPartner(EVE, rels)).toBeNull();
    expect(currentPartner(ANN, rels, '1995-01-01')?.partnerId).toBe(EVE);
    expect(currentPartner(ANN, rels, '2000-01-01')).toBeNull();
  });
  it('a cohabiting partner is a partner but not a spouse for tax', () => {
    expect(currentPartner(CAT, rels)).toEqual({ partnerId: DAN, relationshipType: 'cohabiting_partner', spouseForTax: false });
  });
  it('no partner', () => {
    expect(currentPartner(GUS, rels)).toBeNull();
  });
});

describe('relationshipIssues', () => {
  const existing = [
    rel(ANN, 'spouse', EVE, { endDate: '1999-03-01' }),
    rel(BOB, 'spouse', ANN),
    rel(ANN, 'parent', CAT),
    rel(DAN, 'child', ANN),
  ];
  const rules = (c: ReturnType<typeof rel>) => relationshipIssues(c, existing, nameOf).map((i) => i.rule);

  it('accepts valid relationships', () => {
    expect(rules(rel(BOB, 'parent', CAT))).toEqual([]);
    expect(rules(rel(CAT, 'sibling', DAN))).toEqual([]);
    expect(rules(rel(CAT, 'attorney', ANN))).toEqual([]); // a second type between a parent/child pair
    expect(rules(rel(BOB, 'cohabiting_partner', CAT, { endDate: '1992-01-01' }))).toEqual([]); // ended
  });

  it('blocks a person related to themselves', () => {
    expect(relationshipIssues(rel(ANN, 'sibling', ANN), existing)).toEqual([
      { rule: 'not-self', path: 'relatedPersonId', message: 'Choose two different people' },
    ]);
  });

  it('blocks an end date before the start date', () => {
    expect(rules(rel(CAT, 'sibling', DAN, { startDate: '2000-01-02', endDate: '2000-01-01' }))).toEqual(['dates']);
  });

  it('blocks duplicates, including a partnership entered the other way round', () => {
    expect(rules(rel(ANN, 'spouse', BOB))).toEqual(['duplicate']);
    expect(rules(rel(ANN, 'parent', CAT))).toEqual(['duplicate']);
  });

  it('blocks a second current partner, naming both people', () => {
    const issues = relationshipIssues(rel(CAT, 'cohabiting_partner', ANN), existing, nameOf);
    expect(issues).toEqual([{
      rule: 'one-current-partner', path: 'relationshipType',
      message: 'Ann already has a current partner (Bob). Add an end date to that relationship first.',
    }]);
    expect(rules(rel(BOB, 'civil_partner', CAT))).toEqual(['one-current-partner']);
    expect(rules(rel(ANN, 'cohabiting_partner', BOB))).toEqual(['one-current-partner']); // same couple, second type
  });

  it('blocks re-opening an ended partnership when one of them has a current partner', () => {
    const ended = existing[0];
    expect(relationshipIssues({ ...ended, endDate: null }, existing, nameOf).map((i) => i.rule)).toEqual(['one-current-partner']);
  });

  it('ignores the relationship being edited', () => {
    const marriage = existing[1];
    expect(relationshipIssues({ ...marriage, startDate: '2001-05-05' }, existing)).toEqual([]);
    const parent = existing[2];
    expect(relationshipIssues({ ...parent, relationshipType: 'child' }, existing)).toEqual([]); // flip its own direction
  });

  it('allows one parent/child row per pair', () => {
    expect(rules(rel(CAT, 'child', ANN))).toEqual(['one-parent-child-per-pair']); // same fact
    expect(rules(rel(CAT, 'parent', ANN))).toEqual(['one-parent-child-per-pair']); // contradiction
    expect(rules(rel(ANN, 'child', CAT))).toEqual(['one-parent-child-per-pair']);
    expect(rules(rel(ANN, 'child', DAN))).toEqual(['one-parent-child-per-pair']);
    expect(relationshipIssues(rel(CAT, 'child', ANN), existing, nameOf)[0].message)
      .toBe('Cat and Ann already have a parent/child relationship.');
  });
});

describe('clientLimitIssue', () => {
  const people = [person(ANN, { isClient: true }), person(BOB, { isClient: true }), person(CAT)];

  it('allows up to two current clients', () => {
    expect(clientLimitIssue({ isClient: true, archivedAt: null }, [people[0], people[2]])).toBeNull();
    expect(clientLimitIssue({ id: ANN, isClient: true, archivedAt: null }, people)).toBeNull(); // editing a client
    expect(clientLimitIssue({ id: CAT, isClient: false, archivedAt: null }, people)).toBeNull();
  });
  it('blocks a third', () => {
    expect(clientLimitIssue({ id: CAT, isClient: true, archivedAt: null }, people)).toMatch(/at most 2 clients/);
    expect(clientLimitIssue({ isClient: true, archivedAt: null }, people)).not.toBeNull();
  });
  it('archived clients do not count, but restoring one is checked', () => {
    const withArchived = [...people.slice(0, 1), person(BOB, { isClient: true, archivedAt: '2026-01-01T00:00:00Z' }), person(CAT, { isClient: true })];
    expect(clientLimitIssue({ id: CAT, isClient: true, archivedAt: null }, withArchived)).toBeNull();
    expect(clientLimitIssue({ id: BOB, isClient: true, archivedAt: null }, withArchived)).not.toBeNull();
  });
});

describe('householdRoles', () => {
  const people = [
    person(ANN, { isClient: true }), person(BOB, { isClient: true }),
    person(CAT), person(DAN), person(EVE), person(GUS, { dateOfDeath: '2020-03-03' }),
  ];
  const rels = [
    rel(BOB, 'spouse', ANN),
    rel(ANN, 'parent', CAT),          // Cat: child (via the client's "parent" row)
    rel(DAN, 'stepchild', BOB),       // Dan: child
    rel(DAN, 'financial_dependant', ANN), // ...and dependant
    rel(EVE, 'executor', ANN),        // Eve: contact
    rel(GUS, 'parent', ANN),          // Gus: Ann's late father (contact, deceased)
  ];
  const roles = (id: string) => householdRoles(people.find((p) => p.id === id)!, people, rels);

  it('works roles out from the data', () => {
    expect(roles(ANN)).toEqual(['client']);
    expect(roles(CAT)).toEqual(['child']);
    expect(roles(DAN)).toEqual(['child', 'dependant']);
    expect(roles(EVE)).toEqual(['contact']);
    expect(roles(GUS)).toEqual(['contact', 'deceased']);
  });

  it('a non-client current partner of a client is a partner; an ex is a contact', () => {
    const ps = [person(ANN, { isClient: true }), person(BOB), person(EVE)];
    const rs = [rel(ANN, 'cohabiting_partner', BOB), rel(EVE, 'spouse', ANN, { endDate: '1999-01-01' })];
    expect(householdRoles(ps[1], ps, rs)).toEqual(['partner']);
    expect(householdRoles(ps[2], ps, rs)).toEqual(['contact']);
  });

  it('relationships to non-clients do not make someone a child of the household', () => {
    const ps = [person(ANN, { isClient: true }), person(CAT), person(DAN)];
    expect(householdRoles(ps[2], ps, [rel(CAT, 'parent', DAN)])).toEqual(['contact']);
  });
});
