// Household facts worked out from people and relationships (FAT-45).
//
// The relationship rules here mirror the database triggers in
// supabase/migrations/20261204220517_household_rules.sql, so forms can explain
// a problem (with names) before saving. The database stays the final guard.

import { SYMMETRIC_RELATIONSHIP_TYPES, type RelationshipType } from './schemas/common.js';
import type { Person } from './schemas/people.js';
import type { Relationship } from './schemas/relationships.js';

/** The engine models a single person or a couple. */
export const MAX_CLIENTS_PER_HOUSEHOLD = 2;

export const PARTNER_TYPES: readonly RelationshipType[] = SYMMETRIC_RELATIONSHIP_TYPES;
/** Partners treated as spouses for tax (spouse exemption, transferable NRB, marriage allowance). Cohabiting partners are not. */
export const SPOUSE_FOR_TAX_TYPES: readonly RelationshipType[] = ['spouse', 'civil_partner'];

type Rel = Pick<Relationship, 'personId' | 'relatedPersonId' | 'relationshipType' | 'startDate' | 'endDate'> & { id?: string };
type PersonLike = Pick<Person, 'id' | 'isClient' | 'archivedAt'> & Partial<Pick<Person, 'dateOfDeath'>>;

export const isPartnerType = (t: RelationshipType) => PARTNER_TYPES.includes(t);

/** Whole years of age on a date (both YYYY-MM-DD). Someone born on 29 February turns a year older on 1 March in non-leap years. */
export function ageOn(dateOfBirth: string, onDate: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [y, m, d] = onDate.split('-').map(Number);
  const hadBirthday = m > bm || (m === bm && d >= bd);
  return y - by - (hadBirthday ? 0 : 1);
}

/**
 * Whether a relationship is in force. Without a date: it has no end date.
 * With a date: started on or before it (or no start date) and not ended by it.
 */
export function isCurrent(rel: Pick<Rel, 'startDate' | 'endDate'>, onDate?: string): boolean {
  if (!onDate) return rel.endDate == null;
  return (rel.startDate == null || rel.startDate <= onDate) && (rel.endDate == null || rel.endDate > onDate);
}

const involves = (rel: Rel, personId: string) => rel.personId === personId || rel.relatedPersonId === personId;
const other = (rel: Rel, personId: string) => (rel.personId === personId ? rel.relatedPersonId : rel.personId);
const samePair = (a: Rel, b: Rel) =>
  (a.personId === b.personId && a.relatedPersonId === b.relatedPersonId) ||
  (a.personId === b.relatedPersonId && a.relatedPersonId === b.personId);

export interface PartnerLink {
  partnerId: string;
  relationshipType: RelationshipType;
  /** True for spouse and civil partner (not cohabiting). */
  spouseForTax: boolean;
}

/** The person's current partner (spouse, civil partner or cohabiting), if any. Used later for default beneficiaries. */
export function currentPartner(personId: string, relationships: Rel[], onDate?: string): PartnerLink | null {
  const rel = relationships.find((r) => isPartnerType(r.relationshipType) && involves(r, personId) && isCurrent(r, onDate));
  if (!rel) return null;
  return {
    partnerId: other(rel, personId),
    relationshipType: rel.relationshipType,
    spouseForTax: SPOUSE_FOR_TAX_TYPES.includes(rel.relationshipType),
  };
}

export type RelationshipRule =
  | 'not-self'
  | 'dates'
  | 'duplicate'
  | 'one-current-partner'
  | 'one-parent-child-per-pair';

export interface RelationshipIssue {
  rule: RelationshipRule;
  /** Form field the message belongs to. */
  path: 'relatedPersonId' | 'relationshipType' | 'endDate';
  message: string;
}

/**
 * Problems with saving `candidate` alongside `existing` (the household's other
 * relationships; the candidate's own row, matched by id, is ignored).
 */
export function relationshipIssues(candidate: Rel, existing: Rel[], nameOf: (personId: string) => string = () => 'This person'): RelationshipIssue[] {
  const issues: RelationshipIssue[] = [];
  const others = existing.filter((r) => !(candidate.id && r.id === candidate.id));
  const { personId, relatedPersonId, relationshipType: type } = candidate;

  if (personId === relatedPersonId) {
    issues.push({ rule: 'not-self', path: 'relatedPersonId', message: 'Choose two different people' });
    return issues;
  }
  if (candidate.startDate && candidate.endDate && candidate.endDate < candidate.startDate) {
    issues.push({ rule: 'dates', path: 'endDate', message: 'End date cannot be before start date' });
  }

  const exactDuplicate = others.some(
    (r) =>
      r.relationshipType === type &&
      (isPartnerType(type) ? samePair(r, candidate) : r.personId === personId && r.relatedPersonId === relatedPersonId),
  );
  if (exactDuplicate) {
    issues.push({ rule: 'duplicate', path: 'relationshipType', message: 'This relationship has already been recorded' });
    return issues;
  }

  if (isPartnerType(type) && candidate.endDate == null) {
    for (const id of [personId, relatedPersonId]) {
      const clash = others.find((r) => isPartnerType(r.relationshipType) && r.endDate == null && involves(r, id));
      if (clash) {
        issues.push({
          rule: 'one-current-partner',
          path: 'relationshipType',
          message: `${nameOf(id)} already has a current partner (${nameOf(other(clash, id))}). Add an end date to that relationship first.`,
        });
        break;
      }
    }
  }

  if (type === 'parent' || type === 'child') {
    const clash = others.find((r) => (r.relationshipType === 'parent' || r.relationshipType === 'child') && samePair(r, candidate));
    if (clash) {
      issues.push({
        rule: 'one-parent-child-per-pair',
        path: 'relationshipType',
        message: `${nameOf(personId)} and ${nameOf(relatedPersonId)} already have a parent/child relationship.`,
      });
    }
  }
  return issues;
}

/** Message if saving `candidate` would give the household more than two current clients; null if fine. */
export function clientLimitIssue(candidate: Pick<PersonLike, 'isClient' | 'archivedAt'> & { id?: string }, people: PersonLike[]): string | null {
  if (!candidate.isClient || candidate.archivedAt) return null;
  const otherClients = people.filter((p) => p.id !== candidate.id && p.isClient && !p.archivedAt);
  return otherClients.length >= MAX_CLIENTS_PER_HOUSEHOLD
    ? `A household can have at most ${MAX_CLIENTS_PER_HOUSEHOLD} clients. Untick "Client" on someone else first.`
    : null;
}

export type HouseholdRole = 'client' | 'partner' | 'child' | 'grandchild' | 'dependant' | 'contact' | 'deceased';

/**
 * Roles shown on a person's card, worked out from the data rather than stored,
 * so they can't disagree with it. Relative to the household's clients.
 * (Beneficiary is added in Phase 8, from beneficiary nominations.)
 */
export function householdRoles(person: PersonLike, people: PersonLike[], relationships: Rel[], onDate?: string): HouseholdRole[] {
  const clients = new Set(people.filter((p) => p.isClient && !p.archivedAt).map((p) => p.id));
  const roles: HouseholdRole[] = [];
  const toClient = (types: RelationshipType[], inverse: RelationshipType[] = []) =>
    relationships.some(
      (r) =>
        isCurrent(r, onDate) &&
        ((r.personId === person.id && clients.has(r.relatedPersonId) && types.includes(r.relationshipType)) ||
          (r.relatedPersonId === person.id && clients.has(r.personId) && inverse.includes(r.relationshipType))),
    );

  if (person.isClient) roles.push('client');
  else {
    if (toClient([...PARTNER_TYPES], [...PARTNER_TYPES])) roles.push('partner');
    if (toClient(['child', 'stepchild'], ['parent'])) roles.push('child');
    if (toClient(['grandchild'])) roles.push('grandchild');
    if (toClient(['financial_dependant'])) roles.push('dependant');
    if (roles.length === 0) roles.push('contact');
  }
  if (person.dateOfDeath && (!onDate || person.dateOfDeath <= onDate)) roles.push('deceased');
  return roles;
}
