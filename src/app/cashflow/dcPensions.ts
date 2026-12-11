// Defined contribution pension helpers for the Pensions section (FAT-67). No components here, so Vite can hot-reload.

import { longDate, type DcPension, type DcPensionType } from '@calc/core/cashflow';
import { formatMoney } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export const DC_PENSION_TYPE_LABELS: Record<DcPensionType, string> = {
  sipp: 'SIPP',
  personal: 'Personal pension',
  workplace: 'Workplace pension',
  gpp: 'Group personal pension',
  ssas: 'SSAS',
  other: 'Other',
};

/** One line for the list: "SIPP · £250,000 (1 November 2026), £40,000 crystallised · grows 6% a year · charges 0.75% a year · protected tax-free cash 33% · protected pension age 55 · guaranteed annuity rate". */
export function dcPensionSummary(
  p: Pick<DcPension, 'pensionType' | 'fundValue' | 'valueAsAt' | 'crystallisedValue' | 'growthRate' | 'annualCharge' | 'tfcRate' | 'protectedPensionAge'> & { hasGuaranteedAnnuityRate?: boolean },
): string {
  return [
    DC_PENSION_TYPE_LABELS[p.pensionType],
    `${formatMoney(p.fundValue)} (${longDate(p.valueAsAt)})${p.crystallisedValue > 0 ? `, ${formatMoney(p.crystallisedValue)} crystallised` : ''}`,
    p.growthRate == null ? 'grows at the pension fund return setting' : `grows ${pct(p.growthRate)} a year`,
    p.annualCharge ? `charges ${pct(p.annualCharge)} a year` : null,
    p.tfcRate != null ? `protected tax-free cash ${pct(p.tfcRate)}` : null,
    p.protectedPensionAge != null ? `protected pension age ${p.protectedPensionAge}` : null,
    p.hasGuaranteedAnnuityRate ? 'guaranteed annuity rate' : null,
  ].filter(Boolean).join(' · ');
}
