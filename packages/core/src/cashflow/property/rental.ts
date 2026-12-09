// Property and rental income in the projection (FAT-78).
//
// A property's value grows each year at its own rate, or the property growth
// setting (economic.propertyGrowth). It isn't liquid: it can't fund a
// shortfall (selling it is a scenario event, Phase 7).
//
// A rental income belongs to a property. Each year:
//   rent      the amount at its frequency, annualised and escalated (rental
//             growth by default), for the years it runs; or, for rent given
//             as a gross yield (FAT-163), the yield × the property's value at
//             the start of the year, so it follows the property's growth
//             (the escalation then applies to the expenses only)
//   voids     rent × void months ÷ 12: the rental's own void months, or the
//             rental void months setting (economic.rentalVoidMonths)
//   expenses  the yearly allowable expenses, in base-year money, rising with
//             the rent's escalation
//   profit    rent − voids − expenses, split between the property's owners by
//             their shares (ITTOIA 2005 s272: rental business profits are
//             worked out like trading profits)
//
// A person's rental profits from all their properties make one property
// business (ITTOIA 2005 s264), so they're added together; a loss is carried
// forward against later rental profits (ITA 2007 s118). The profit is
// property income, with no NI: the property allowance, rent-a-room relief and
// the property rates are FAT-79's (property/reliefs.ts, tax/property.ts);
// mortgage interest (Section 24) is FAT-80's.

import { escalationFactor, incomeInYear, type RateLookup } from '../escalation.js';
import type { IncomeWithDetails, RentalDetails } from '../schemas/incomes.js';
import type { Property } from '../schemas/properties.js';

export type PropertyFacts = Pick<Property, 'id' | 'name' | 'propertyUse' | 'value' | 'valueAsAt' | 'growthRate' | 'jointTenancy' | 'owners'>
  & Partial<Pick<Property, 'annualFinanceCosts' | 'purchasePrice' | 'purchaseDate' | 'purchaseCosts' | 'capitalImprovements' | 'residencePeriods'>>;

export type RentalTerms = Pick<IncomeWithDetails, 'amount' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate'> & {
  rental: Pick<RentalDetails, 'propertyAssetId' | 'voidMonths' | 'annualExpenses'> & Partial<Pick<RentalDetails, 'grossYield'>>;
};

/** Months in a year, for void months. */
const MONTHS_IN_YEAR = 12; // not-config: calendar fact

/** A property's growth rate for a year: its own, or the property growth setting. */
export function propertyGrowthRate(facts: Pick<PropertyFacts, 'growthRate'>, year: number, rates: RateLookup): number {
  return facts.growthRate ?? rates('economic.propertyGrowth', year);
}

export interface RentalYear {
  /** Rent due for the year, before voids. */
  rent: number;
  voidMonths: number;
  voidSource: 'own' | 'setting';
  /** Rent not received while the property is empty. */
  voids: number;
  expenses: number;
  /** rent − voids − expenses; negative is a loss. */
  profit: number;
}

/**
 * A rental's rent, voids, expenses and profit for a year (all nil outside the
 * years it runs). `propertyValue` is the property's value at the start of the
 * year, for rent given as a gross yield.
 */
export function rentalInYear(r: RentalTerms, year: number, baseYear: number, rates: RateLookup, propertyValue = 0): RentalYear {
  const own = r.rental.voidMonths;
  const voidMonths = own ?? rates('economic.rentalVoidMonths', year);
  const voidSource = own == null ? 'setting' : 'own';
  const y = r.rental.grossYield;
  const first = r.startTaxYear ?? baseYear;
  const runs = year >= baseYear && year >= first && (r.endTaxYear == null || year <= r.endTaxYear);
  const rent = y != null ? (runs ? y * propertyValue : 0) : incomeInYear(r, year, baseYear, rates).total;
  if (rent <= 0) return { rent: 0, voidMonths, voidSource, voids: 0, expenses: 0, profit: 0 };
  const voids = rent * (voidMonths / MONTHS_IN_YEAR);
  const expenses = r.rental.annualExpenses * escalationFactor(r, baseYear, year, rates);
  return { rent, voidMonths, voidSource, voids, expenses, profit: rent - voids - expenses };
}

export interface PropertyBusinessYear {
  /** Σ shares of each rental's profit (negative = a loss for the year). */
  profit: number;
  /** Losses brought forward and set against this year's profit. */
  lossUsed: number;
  /** Taxable rental profit. */
  taxable: number;
  /** Losses carried forward to later years. */
  lossCarriedForward: number;
}

/** A person's property business for a year: profits and losses together, then losses brought forward (ITA 2007 s118). */
export function propertyBusinessYear(profit: number, lossBroughtForward: number): PropertyBusinessYear {
  if (profit <= 0) return { profit, lossUsed: 0, taxable: 0, lossCarriedForward: lossBroughtForward - profit };
  const lossUsed = Math.min(lossBroughtForward, profit);
  return { profit, lossUsed, taxable: profit - lossUsed, lossCarriedForward: lossBroughtForward - lossUsed };
}
