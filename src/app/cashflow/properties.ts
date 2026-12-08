// Property helpers for the Assets section (FAT-78). No components here, so Vite can hot-reload.

import { longDate, type Person, type Property, type PropertyUse } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { ownersText } from './cashAccounts';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export const PROPERTY_USE_LABELS: Record<PropertyUse, string> = {
  main_residence: 'Main residence',
  second_home: 'Second home',
  buy_to_let: 'Buy-to-let',
  holiday_let: 'Holiday let',
  commercial: 'Commercial',
  land: 'Land',
  overseas: 'Overseas property',
};

/** One line for the list: "Buy-to-let · £250,000 (1 June 2026) · growth at the property growth setting · bought £180,000 (20 March 2015) · Joint: Ann Smith 70%, Bob Smith 30%". */
export function propertySummary(
  p: Pick<Property, 'propertyUse' | 'value' | 'valueAsAt' | 'growthRate' | 'purchasePrice' | 'purchaseDate' | 'jointTenancy' | 'owners'> & Partial<Pick<Property, 'annualFinanceCosts'>>,
  people: Person[],
): string {
  const bought = p.purchasePrice != null ? `bought for ${formatMoney(p.purchasePrice)}${p.purchaseDate ? ` (${longDate(p.purchaseDate)})` : ''}` : p.purchaseDate ? `bought ${longDate(p.purchaseDate)}` : '';
  return [
    PROPERTY_USE_LABELS[p.propertyUse],
    `${formatMoney(p.value)} (${longDate(p.valueAsAt)})`,
    p.growthRate == null ? 'growth at the property growth setting' : `growth ${pct(p.growthRate)} a year`,
    bought,
    (p.annualFinanceCosts ?? 0) > 0 && p.propertyUse !== 'main_residence' ? `${formatMoney(p.annualFinanceCosts!)} mortgage interest a year` : '',
    `${ownersText(p, people)}${p.jointTenancy ? ' (joint tenants)' : ''}`,
  ].filter(Boolean).join(' · ');
}
