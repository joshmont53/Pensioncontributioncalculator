import type {
  CaseStatus, Certainty, EscalationType, Frequency, HouseholdRole, IncomeType, RelationshipType, Sex, TaxResidency,
} from '@calc/core/cashflow';
import type { TypeTile } from '../kit/TypeTiles';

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

/** What a relationship is to the other side's person, when it's recorded the other way round. */
const SEEN_FROM_RELATED: Partial<Record<RelationshipType, string>> = {
  spouse: 'Spouse', civil_partner: 'Civil partner', cohabiting_partner: 'Cohabiting partner', sibling: 'Sibling',
  parent: 'Child', child: 'Parent', stepchild: 'Step-parent', grandchild: 'Grandparent',
};

/**
 * A relationship as seen from one person, for their panel (FAT-186, board FactPeople): "Spouse of Bob Smith",
 * "Child of Ann Smith"; where there's no word for the other way round, "Executor: Eve Smith".
 */
export function relationshipFromSide(r: { personId: string; relatedPersonId: string; relationshipType: RelationshipType }, me: string, nameOf: (id: string) => string): string {
  if (r.personId === me) {
    if (r.relationshipType === 'other') return `Connected to ${nameOf(r.relatedPersonId)}`;
    if (r.relationshipType === 'other_relative') return `Relative of ${nameOf(r.relatedPersonId)}`;
    return `${RELATIONSHIP_LABELS[r.relationshipType]} of ${nameOf(r.relatedPersonId)}`;
  }
  if (r.relationshipType === 'other') return `Connected to ${nameOf(r.personId)}`;
  if (r.relationshipType === 'other_relative') return `Relative of ${nameOf(r.personId)}`;
  const word = SEEN_FROM_RELATED[r.relationshipType];
  return word ? `${word} of ${nameOf(r.personId)}` : `${RELATIONSHIP_LABELS[r.relationshipType]}: ${nameOf(r.personId)}`;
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

export const INCOME_TYPE_LABELS: Record<IncomeType, string> = {
  employment: 'Employment (PAYE)',
  self_employment: 'Self-employment',
  partnership: 'Partnership share',
  company_dividend: 'Company dividends',
  rental: 'Rental income',
  other_taxable: 'Other taxable income',
  other_tax_free: 'Other tax-free income',
  gift_received: 'Gift received',
  inheritance_received: 'Inheritance received',
  protection_payout: 'Protection payout',
};

/** "What are you adding?" on the Income page (FAT-186, board FactIncome), in the board's groups and order. */
export const INCOME_TYPE_TILES: TypeTile<IncomeType>[] = [
  { value: 'employment', label: 'Employment', group: 'Earnings' },
  { value: 'self_employment', label: 'Self-employment', group: 'Earnings' },
  { value: 'partnership', label: 'Partnership', group: 'Earnings' },
  { value: 'company_dividend', label: 'Dividends from my company', group: 'Investment and property' },
  { value: 'rental', label: 'Rental income', group: 'Investment and property' },
  { value: 'other_taxable', label: 'Other taxable income', group: 'Other' },
  { value: 'other_tax_free', label: 'Other tax-free income', group: 'Other' },
  { value: 'gift_received', label: 'Gift received', group: 'Money received' },
  { value: 'inheritance_received', label: 'Inheritance', group: 'Money received' },
  { value: 'protection_payout', label: 'Protection payout', group: 'Money received' },
];

/** Help under the amount, by type. */
export const INCOME_TYPE_NOTES: Partial<Record<IncomeType, string>> = {
  employment: 'Gross salary before tax and NI. Enter any bonus separately below.',
  self_employment: 'Taxable profit, after allowable expenses.',
  partnership: 'Their share of the partnership’s taxable profit.',
  company_dividend: 'Dividends from their own company. Taxed as dividends, after all other income; no National Insurance.',
  rental: 'The rent due, before voids and expenses. Split between the property’s owners by their shares, and the profit taxed as income with no National Insurance.',
  other_taxable: 'Taxed as income, with no National Insurance. Confirm the tax treatment with the client.',
  other_tax_free: 'Not taxed, and not counted towards any allowance. Confirm the tax treatment with the client.',
  gift_received: 'Not taxed for the recipient. Not income: shown apart on the chart and paid into the cash reserve.',
  inheritance_received: 'Received after any inheritance tax; not taxed for the recipient. Not income: shown apart on the chart and paid into the cash reserve.',
  protection_payout: 'Life cover, critical illness or an individual income protection claim: not taxed. Group income protection paid through payroll is taxable: use Other taxable income. Not income: shown apart on the chart and paid into the cash reserve.',
};

/** Dropdown text. */
export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  semi_annual: 'Every six months',
  annual: 'Yearly',
  one_off: 'One-off',
};

/** "£1,000 a month". */
export const PER_FREQUENCY: Record<Frequency, string> = {
  weekly: 'a week',
  monthly: 'a month',
  quarterly: 'a quarter',
  semi_annual: 'every six months',
  annual: 'a year',
  one_off: 'one-off',
};

export const ESCALATION_LABELS: Record<EscalationType, string> = {
  none: 'No increase',
  cpi: 'CPI',
  rpi: 'RPI',
  earnings: 'Average earnings growth',
  salary: 'Salary growth',
  rental: 'Rental growth',
  fixed: 'A fixed % a year',
};

export const CERTAINTY_LABELS: Record<Certainty, string> = { confirmed: 'Confirmed', expected: 'Expected', possible: 'Possible' };

/** Income types, plus pension income the engine works out from its own records (FAT-63, FAT-64, FAT-65), DC withdrawals (FAT-68), interest on cash accounts (FAT-73), Premium Bonds prizes (FAT-107) and dividends from investments (FAT-89). */
export type IncomeKind = IncomeType | 'state_pension' | 'db_pension' | 'db_tax_free_cash' | 'annuity' | 'dc_pension' | 'dc_tax_free_cash' | 'savings_interest' | 'cash_isa_interest' | 'premium_bonds_prizes' | 'investment_dividends' | 'isa_income';

/** How each income type is taxed, for the drill-down's "Tax treatment" pill. */

export const TAX_TREATMENT: Record<IncomeKind, { label: string; tone: 'earned' | 'savings' | 'dividend' | 'free' }> = {
  employment: { label: 'Income tax · earned', tone: 'earned' },
  self_employment: { label: 'Income tax · trading', tone: 'earned' },
  partnership: { label: 'Income tax · trading', tone: 'earned' },
  company_dividend: { label: 'Income tax · dividends, no NI', tone: 'dividend' },
  rental: { label: 'Income tax · property, no NI', tone: 'earned' },
  other_taxable: { label: 'Income tax', tone: 'earned' },
  other_tax_free: { label: 'Tax-free', tone: 'free' },
  gift_received: { label: 'Tax-free', tone: 'free' },
  inheritance_received: { label: 'Tax-free', tone: 'free' },
  protection_payout: { label: 'Tax-free', tone: 'free' },
  state_pension: { label: 'Income tax · pension, no NI', tone: 'earned' },
  db_pension: { label: 'Income tax · pension, no NI', tone: 'earned' },
  db_tax_free_cash: { label: 'Tax-free', tone: 'free' },
  annuity: { label: 'Income tax · pension, no NI', tone: 'earned' },
  dc_pension: { label: 'Income tax · pension, no NI', tone: 'earned' },
  dc_tax_free_cash: { label: 'Tax-free', tone: 'free' },
  savings_interest: { label: 'Income tax · savings, no NI', tone: 'savings' },
  cash_isa_interest: { label: 'Tax-free (cash ISA)', tone: 'free' },
  premium_bonds_prizes: { label: 'Tax-free (Premium Bonds)', tone: 'free' },
  investment_dividends: { label: 'Income tax · dividends, no NI', tone: 'dividend' },
  isa_income: { label: 'Tax-free (ISA)', tone: 'free' },
};
