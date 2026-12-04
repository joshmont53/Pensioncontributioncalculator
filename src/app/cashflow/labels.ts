import type { CaseStatus, HouseholdRole, RelationshipType, Sex, TaxResidency } from '@calc/core/cashflow';

// Display text for stored codes (cash flow screens).

export const SEX_LABELS: Record<Sex, string> = { female: 'Female', male: 'Male' };

export const TAX_RESIDENCY_LABELS: Record<TaxResidency, string> = {
  ruk: 'England or Northern Ireland',
  scotland: 'Scotland',
  wales: 'Wales',
};

export const TAX_RESIDENCY_NOTES: Partial<Record<TaxResidency, string>> = {
  scotland: "Scottish income tax isn't calculated yet. It's planned for a later phase (FAT-36); until then projections will warn.",
  wales: "Welsh income tax rates currently match England's.",
};

/** Dropdown text: "Ann is the ___ of Ben". */
export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  spouse: 'Spouse',
  civil_partner: 'Civil partner',
  cohabiting_partner: 'Cohabiting partner',
  child: 'Child',
  stepchild: 'Stepchild',
  grandchild: 'Grandchild',
  parent: 'Parent',
  sibling: 'Sibling',
  other_relative: 'Other relative',
  financial_dependant: 'Financial dependant',
  executor: 'Executor',
  trustee: 'Trustee',
  attorney: 'Attorney',
  other: 'Other connection',
};

/** "Ann Smith is the parent of Ben Smith". */
export function relationshipSentence(person: string, type: RelationshipType, related: string): string {
  if (type === 'other') return `${person} is connected to ${related}`;
  if (type === 'other_relative') return `${person} is a relative of ${related}`;
  return `${person} is the ${RELATIONSHIP_LABELS[type].toLowerCase()} of ${related}`;
}

export const ROLE_LABELS: Record<HouseholdRole, string> = {
  client: 'Client',
  partner: 'Partner',
  child: 'Child',
  grandchild: 'Grandchild',
  dependant: 'Dependant',
  contact: 'Contact',
  deceased: 'Deceased',
};

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = { draft: 'Draft', active: 'Active', archived: 'Archived' };
