import { z } from 'zod';
import { id, timestamp } from './common.js';

// FAT-82: regular pension contributions into a defined contribution pension;
// FAT-83: Gift Aid donations to charity. The lists and rules match the
// database's check constraints (contributions).
//
// Methods:
//   salary_sacrifice  pay given up for an employer contribution: less income tax and NI
//   net_pay           taken from pay before income tax (FA 2004 s193); NI unchanged
//   relief_at_source  paid net of basic rate tax, which the provider claims (FA 2004 s192)
//   employer_only     the employer's contribution alone
//   gift_aid          a donation to charity: what the client pays (net), with no pot;
//                     the charity claims basic rate tax on it (ITA 2007 s414)
//   personal_no_relief  paid by the client from their own net income, with no tax relief:
//                     into a Lifetime ISA, which gets the government bonus (FAT-97); Phase 4
//                     widens it to ISAs and GIAs (FAT-103)
//
// A percentage is of the linked employment's basic salary (not its bonus); a
// relief at source percentage is gross. A contribution linked to an
// employment runs only in the years that employment pays.

export const CONTRIBUTION_METHODS = ['salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only', 'gift_aid', 'personal_no_relief'] as const;
export type ContributionMethod = (typeof CONTRIBUTION_METHODS)[number];

export const CONTRIBUTION_BASES = ['percent', 'amount'] as const;
export type ContributionBasis = (typeof CONTRIBUTION_BASES)[number];

export const CONTRIBUTION_FREQUENCIES = ['monthly', 'annual', 'one_off'] as const;
export type ContributionFrequency = (typeof CONTRIBUTION_FREQUENCIES)[number];

export const CONTRIBUTION_ESCALATION_TYPES = ['none', 'cpi', 'rpi', 'earnings', 'salary', 'fixed'] as const;
export type ContributionEscalationType = (typeof CONTRIBUTION_ESCALATION_TYPES)[number];

/** Methods into a pension pot. */
export const PENSION_METHODS: readonly ContributionMethod[] = ['salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only'];

/** Methods into a Lifetime ISA (FAT-97). */
export const LISA_METHODS: readonly ContributionMethod[] = ['personal_no_relief'];

/** Methods paid through an employer's payroll: they need the employment. */
export const WORKPLACE_METHODS: readonly ContributionMethod[] = ['salary_sacrifice', 'net_pay', 'employer_only'];

export const CONTRIBUTION_METHOD_LABELS: Record<ContributionMethod, string> = {
  salary_sacrifice: 'Salary sacrifice',
  net_pay: 'Net pay',
  relief_at_source: 'Relief at source',
  employer_only: 'Employer only',
  gift_aid: 'Gift Aid',
  personal_no_relief: 'Personal (no tax relief)',
};

const MAX_MONEY = 9_999_999_999.9999; // not-config: numeric(14,4) column
const MAX_ESCALATION = 1; // not-config: input limit (contributions check)
const MIN_TAX_YEAR = 2000; // not-config(not a tax figure): input limit (contributions check)
const MAX_TAX_YEAR = 2100; // not-config: input limit (contributions check)
const MAX_CHARITY_NAME = 200; // not-config: input limit (contributions.charity_name check)

export const ContributionSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  /** The DC pension (or, personal_no_relief, the Lifetime ISA) it's paid into; null for Gift Aid. */
  assetId: id.nullable(),
  /** Gift Aid: the charity. */
  charityName: z.string().nullable(),
  employmentIncomeId: id.nullable(),
  method: z.enum(CONTRIBUTION_METHODS),
  employeeBasis: z.enum(CONTRIBUTION_BASES).nullable(),
  /** A share of basic salary (0.05 = 5%) or £ per frequency. */
  employeeValue: z.number().nullable(),
  /** Relief at source £ amounts: what the client pays, before the provider adds basic rate tax. */
  employeeAmountIsNet: z.boolean(),
  employerBasis: z.enum(CONTRIBUTION_BASES).nullable(),
  employerValue: z.number().nullable(),
  frequency: z.enum(CONTRIBUTION_FREQUENCIES),
  startTaxYear: z.number().int().nullable(),
  endTaxYear: z.number().int().nullable(),
  escalationType: z.enum(CONTRIBUTION_ESCALATION_TYPES),
  escalationRate: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Contribution = z.infer<typeof ContributionSchema>;

const taxYear = (label: string) =>
  z.number({ error: `Enter the ${label}` }).int(`The ${label} must be a year`).min(MIN_TAX_YEAR, `The ${label} must be ${MIN_TAX_YEAR} or later`).max(MAX_TAX_YEAR, `The ${label} must be ${MAX_TAX_YEAR} or earlier`);

/** Create or replace a contribution (every field is saved). */
export const ContributionSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    assetId: id.nullable().default(null),
    charityName: z.string().trim().max(MAX_CHARITY_NAME, 'The charity’s name is too long').nullable().default(null).transform((v) => (v ? v : null)),
    employmentIncomeId: id.nullable().default(null),
    method: z.enum(CONTRIBUTION_METHODS),
    employeeBasis: z.enum(CONTRIBUTION_BASES).nullable().default(null),
    employeeValue: z.number({ error: 'Enter the contribution' }).gt(0, 'The contribution must be more than 0').max(MAX_MONEY, 'The contribution is too large').nullable().default(null),
    employeeAmountIsNet: z.boolean().default(false),
    employerBasis: z.enum(CONTRIBUTION_BASES).nullable().default(null),
    employerValue: z.number({ error: 'Enter the employer’s contribution' }).gt(0, 'The employer’s contribution must be more than 0').max(MAX_MONEY, 'The employer’s contribution is too large').nullable().default(null),
    frequency: z.enum(CONTRIBUTION_FREQUENCIES).default('annual'),
    startTaxYear: taxYear('first year').nullable().default(null),
    endTaxYear: taxYear('last year').nullable().default(null),
    escalationType: z.enum(CONTRIBUTION_ESCALATION_TYPES).default('none'),
    escalationRate: z.number({ error: 'Enter the increase rate' }).min(-MAX_ESCALATION, 'The increase rate is too low').max(MAX_ESCALATION, 'The increase rate must be 100% or less').nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const employerOnly = v.method === 'employer_only';
    if (v.method === 'gift_aid') {
      if (v.assetId != null) issue('assetId', 'A Gift Aid donation isn’t paid into a pension');
      if (v.charityName == null) issue('charityName', 'Enter the charity');
      if (v.employmentIncomeId != null) issue('employmentIncomeId', 'A Gift Aid donation isn’t paid through an employment');
      if (v.employeeBasis !== 'amount') issue('employeeBasis', 'A Gift Aid donation is an amount');
      if (!v.employeeAmountIsNet) issue('employeeAmountIsNet', 'A Gift Aid donation is what the client pays (net)');
      if (v.employerBasis != null || v.employerValue != null) issue('employerValue', 'A Gift Aid donation has no employer part');
    } else if (v.method === 'personal_no_relief') {
      if (v.assetId == null) issue('assetId', 'Choose the Lifetime ISA it’s paid into');
      if (v.charityName != null) issue('charityName', 'Only a Gift Aid donation has a charity');
      if (v.employmentIncomeId != null) issue('employmentIncomeId', 'A Lifetime ISA contribution isn’t paid through an employment');
      if (v.employeeBasis === 'percent') issue('employeeBasis', 'A Lifetime ISA contribution is an amount');
      if (v.employerBasis != null || v.employerValue != null) issue('employerValue', 'A Lifetime ISA contribution has no employer part');
    } else {
      if (v.assetId == null) issue('assetId', 'Choose the pension it’s paid into');
      if (v.charityName != null) issue('charityName', 'Only a Gift Aid donation has a charity');
    }
    if (employerOnly && (v.employeeBasis != null || v.employeeValue != null)) issue('employeeValue', 'An employer-only contribution has no employee part');
    if (!employerOnly && v.employeeBasis == null) issue('employeeBasis', 'Choose a % of salary or an amount');
    if (!employerOnly && v.employeeValue == null) issue('employeeValue', 'Enter the contribution');
    if ((v.employerBasis == null) !== (v.employerValue == null)) issue(v.employerBasis == null ? 'employerBasis' : 'employerValue', v.employerBasis == null ? 'Choose a % of salary or an amount' : 'Enter the employer’s contribution');
    if (employerOnly && v.employerBasis == null) issue('employerValue', 'Enter the employer’s contribution');
    if (v.employmentIncomeId == null && v.method !== 'gift_aid' && v.method !== 'personal_no_relief') {
      if (WORKPLACE_METHODS.includes(v.method)) issue('employmentIncomeId', `Choose the employment it’s paid through`);
      else if (v.employeeBasis === 'percent') issue('employmentIncomeId', 'A % of salary needs the employment');
      else if (v.employerBasis != null) issue('employmentIncomeId', 'An employer contribution needs the employment');
    }
    if (v.employeeBasis === 'percent' && v.employeeValue != null && v.employeeValue > 1) issue('employeeValue', 'The contribution must be 100% of salary or less');
    if (v.employerBasis === 'percent' && v.employerValue != null && v.employerValue > 1) issue('employerValue', 'The employer’s contribution must be 100% of salary or less');
    if (v.employeeAmountIsNet && v.method !== 'gift_aid' && !(v.method === 'relief_at_source' && v.employeeBasis === 'amount')) issue('employeeAmountIsNet', 'Only a relief at source amount can be net');
    if (v.startTaxYear != null && v.endTaxYear != null && v.endTaxYear < v.startTaxYear) issue('endTaxYear', 'The last year can’t be before the first year');
    if (v.frequency === 'one_off') {
      if (v.startTaxYear == null) issue('startTaxYear', 'Enter the year it’s paid');
      if (v.endTaxYear != null && v.endTaxYear !== v.startTaxYear) issue('endTaxYear', 'A one-off is paid in a single year');
    }
    if (v.escalationType === 'fixed' && v.escalationRate == null) issue('escalationRate', 'Enter the increase rate');
    if (v.escalationType !== 'fixed' && v.escalationRate != null) issue('escalationRate', 'A rate is only for fixed increases');
  });
export type ContributionSave = z.input<typeof ContributionSaveSchema>;
