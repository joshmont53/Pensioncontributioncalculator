// Calculators that golden fixtures can name. Each adapts real engine code to
// "input object in, named £ lines out". Phase 2+ adds the cash flow engine's
// modules here (income tax, NI, savings, ... and full projections).

import { z } from 'zod';
import { computeTax, DEFAULT_CONFIG } from '@calc/core';
import { incomeTax, incomeTaxSettings, resolveYearConfig, TAX_RESIDENCIES } from '@calc/core/cashflow';
import type { GoldenCalculator } from './harness';

function configFor(taxYear: number) {
  // The existing calculators' config holds 2026/27 only. Phase 2's income tax
  // module will read the multi-year tax tables (resolveTaxYear) instead.
  if (taxYear !== 2026) throw new Error(`computeTax fixtures support 2026/27 only (got ${taxYear})`);
  return DEFAULT_CONFIG;
}

const ComputeTaxInput = z.object({
  /** Non-savings and savings income (after any PSA exemption), £ a year. */
  nonDividendIncome: z.number().min(0),
  dividendIncome: z.number().min(0).default(0),
});

const CashFlowIncomeTaxInput = z.object({
  /** Taxable non-savings income, £ a year. */
  nonSavingsIncome: z.number().min(0),
  /** Defaults to the non-savings income. */
  adjustedNetIncome: z.number().optional(),
  taxResidency: z.enum(TAX_RESIDENCIES).default('ruk'),
});

export const CALCULATORS: Record<string, GoldenCalculator> = {
  /** Cash flow income tax (FAT-57), with the year's shipped settings from the multi-year tables. */
  'incomeTax.cashflow': (input, taxYear) => {
    const v = CashFlowIncomeTaxInput.parse(input);
    const r = incomeTax(v, incomeTaxSettings(resolveYearConfig(taxYear, { overrides: [] })));
    const band = (name: string) => r.bands.find((b) => b.band === name)!;
    return {
      personalAllowance: r.personalAllowance,
      taxableIncome: r.taxableIncome,
      basicRateAmount: band('basic').amount,
      basicRateTax: band('basic').tax,
      higherRateAmount: band('higher').amount,
      higherRateTax: band('higher').tax,
      additionalRateAmount: band('additional').amount,
      additionalRateTax: band('additional').tax,
      totalTax: r.tax,
    };
  },

  /** Existing income tax engine (packages/core/src/taxEngine.ts). */
  'incomeTax.computeTax': (input, taxYear) => {
    const { nonDividendIncome, dividendIncome } = ComputeTaxInput.parse(input);
    const r = computeTax(configFor(taxYear), nonDividendIncome, dividendIncome);
    const band = (label: string) => r.nonDivBands.find((b) => b.label === label)!;
    return {
      personalAllowance: r.taperedPA,
      basicRateAmount: band('Basic rate').amount,
      basicRateTax: band('Basic rate').tax,
      higherRateAmount: band('Higher rate').amount,
      higherRateTax: band('Higher rate').tax,
      additionalRateAmount: band('Additional rate').amount,
      additionalRateTax: band('Additional rate').tax,
      dividendTax: r.divTax,
      totalTax: r.nonDivTax + r.divTax,
    };
  },
};
