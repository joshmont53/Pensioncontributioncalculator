import type { OverrideRow } from '@calc/core/cashflow';

/**
 * The cash interest setting at 0% (FAT-109): the cash reserves earn nothing, so a test of something else (a salary, a
 * pension, a gain) has only that as income. Cash accounts earn nothing too; tests of them leave this out.
 */
export const NO_RESERVE_INTEREST: OverrideRow = {
  id: 'no-reserve-interest', scope: 'global', caseId: null, scenarioId: null, key: 'economic.cashReturn', value: 0,
  fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
};

/** Cash isn't used below what it keeps (FAT-113 §8): with an account's "Keep at least" at its balance, it's never drawn on. */
export const NO_CASH_BELOW_FLOORS: OverrideRow = {
  id: 'no-cash-below-floors', scope: 'global', caseId: null, scenarioId: null, key: 'funding.useCashBelowFloors', value: 0,
  fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
};
