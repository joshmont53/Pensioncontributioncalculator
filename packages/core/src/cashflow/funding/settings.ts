// The shortfall funding settings (FAT-113; docs/cashflow/shortfall-rules.md §10). Like every setting they can be
// overridden by the adviser, a case or a scenario, for any range of tax years. Defaults signed off 14 December 2026.

import type { EconomicAssumption } from '../config/economic.js';
import { FUNDING_STRATEGIES, FUNDING_STRATEGY_LABELS } from './strategies.js';

export const FUNDING_KEYS = [
  'funding.strategy', 'funding.reserveFloor', 'funding.reserveFloorMonths', 'funding.useCashBelowFloors',
  'funding.holdBackVentureCapital', 'funding.holdBackLisa', 'funding.holdBackFixedTerm', 'funding.holdBackBondSurrender',
] as const;
export type FundingKey = (typeof FUNDING_KEYS)[number];

/** The Settings group (and section) of the shortfall funding settings. */
export const FUNDING_GROUP = 'Shortfall funding';

const SIGNED_OFF = 'Adviser sign-off of the shortfall funding rules (FAT-113, 2026-12-14)';

const flag = (label: string, description: string): EconomicAssumption => ({
  group: FUNDING_GROUP, label, description, defaults: [{ from: 2026, value: 1 }], basis: SIGNED_OFF, unit: 'flag', min: 0, max: 1,
});

export const FUNDING_ASSUMPTIONS: Record<FundingKey, EconomicAssumption> = {
  'funding.strategy': {
    group: FUNDING_GROUP,
    label: 'Shortfall funding strategy',
    description: 'The order plans are drawn on when spending and tax are more than income and the cash reserves above their floors.',
    defaults: [{ from: 2026, value: 0 }],
    basis: `${SIGNED_OFF}: the Standard order`,
    unit: 'choice',
    options: FUNDING_STRATEGIES.map((s) => FUNDING_STRATEGY_LABELS[s]),
    min: 0,
    max: FUNDING_STRATEGIES.length - 1,
  },
  'funding.reserveFloor': {
    group: FUNDING_GROUP,
    label: 'Cash reserve floor',
    description: 'What each client’s cash reserve keeps, at least: the higher of this and the months of essential spending below.',
    defaults: [{ from: 2026, value: 0 }],
    basis: SIGNED_OFF,
    unit: 'gbp',
    min: 0,
    max: 100_000_000, // not-config: input limit
  },
  'funding.reserveFloorMonths': {
    group: FUNDING_GROUP,
    label: 'Cash reserve floor: months of essential spending',
    description: 'What each client’s cash reserve keeps, at least, in months of their share of that year’s essential spending.',
    defaults: [{ from: 2026, value: 6 }],
    basis: SIGNED_OFF,
    unit: 'months',
    min: 0,
    max: 120, // not-config: input limit
  },
  'funding.useCashBelowFloors': flag(
    'Use cash below its floors before leaving spending unpaid',
    'When nothing else can be drawn, cash accounts and then the cash reserves are drawn below what they keep, before any spending is left unpaid.',
  ),
  'funding.holdBackVentureCapital': flag(
    'Hold back VCT, EIS and SEIS in their holding period',
    'Selling early pays back the income tax relief. Afterwards they are drawn with the general accounts.',
  ),
  'funding.holdBackLisa': flag(
    'Hold back Lifetime ISAs before the charge-free age',
    'An earlier withdrawal pays the Lifetime ISA withdrawal charge.',
  ),
  'funding.holdBackFixedTerm': flag(
    'Hold back fixed-term accounts until they end',
    'The money is locked in until the account’s end date.',
  ),
  'funding.holdBackBondSurrender': flag(
    'Hold back a bond with a surrender planned',
    'Kept for the surrender the scenario plans; a scenario can put it back.',
  ),
};
