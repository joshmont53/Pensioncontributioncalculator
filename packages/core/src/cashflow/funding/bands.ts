// Each person's income tax bands for the shortfall funding (FAT-114), by taxable income in pounds rather than by
// taxable income after the allowance: so the draws can be planned against them with the personal allowance taper
// (ITA 2007 s35) included. Each £1 of a draw adds £1 to adjusted net income, so in the taper every £1 drawn also takes
// away part of the allowance, and the marginal rate is the band's rate on more than £1.

import { PA_TAPER_DIVISOR } from '../tax/incomeTax.js';

export interface FundingBandsInput {
  /** Taxable income other than the draws. */
  other: number;
  /** Adjusted net income other than the draws. */
  otherAdjustedNet: number;
  /** The allowance before the taper. */
  fullPersonalAllowance: number;
  /** Adjusted net income above which the allowance tapers. */
  incomeLimit: number;
  /** Width of the basic rate band, and the taxable income (after the allowance) the additional rate starts at. */
  basicRateLimit: number;
  additionalRateThreshold: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
}

export interface FundingBands {
  /** The allowance with the income other than the draws, before any draw tapers it. */
  personalAllowance: number;
  /** Income at which tax starts, and the top of the basic rate band, with the draws' own taper. */
  taxFrom: number;
  basicRateTop: number;
  /** Income tax on the next £1 of taxable income from each income: [from, rate]. */
  rates: (readonly [number, number])[];
}

export function fundingBands(b: FundingBandsInput): FundingBands {
  const tapered = Math.max(0, b.otherAdjustedNet - b.incomeLimit) / PA_TAPER_DIVISOR;
  const pa = Math.max(0, b.fullPersonalAllowance - tapered);
  // income at which the draws start to taper the allowance, and where it's all gone
  const taperFrom = b.other + Math.max(0, b.incomeLimit - b.otherAdjustedNet);
  const taperTo = taperFrom + pa * PA_TAPER_DIVISOR;
  const allowanceAt = (x: number) => (x <= taperFrom ? pa : Math.max(0, pa - (x - taperFrom) / PA_TAPER_DIVISOR));
  const taxableAt = (x: number) => x - allowanceAt(x);
  // the income at which taxable income reaches t: taxable income rises with income, so a search finds it
  const incomeFor = (t: number) => {
    let lo = 0;
    let hi = t + pa + 1;
    for (let k = 0; k < SEARCH_STEPS; k++) {
      const mid = (lo + hi) / 2;
      if (taxableAt(mid) < t) lo = mid;
      else hi = mid;
    }
    return hi;
  };
  const taxFrom = incomeFor(0);
  const basicRateTop = incomeFor(b.basicRateLimit);
  const additionalFrom = incomeFor(Math.max(b.basicRateLimit, b.additionalRateThreshold));
  const rateOn = (t: number) => (t < 0 ? 0 : t < b.basicRateLimit ? b.basicRate : t < b.additionalRateThreshold ? b.higherRate : b.additionalRate);
  const edges = [...new Set([0, taxFrom, basicRateTop, additionalFrom, taperFrom, taperTo])].sort((x, y) => x - y);
  const rates: (readonly [number, number])[] = [];
  for (const from of edges) {
    // the rate just above the edge, on the taxable income each £1 adds there
    const x = from + NUDGE;
    const perPound = x > taperFrom && x < taperTo ? 1 + 1 / PA_TAPER_DIVISOR : 1;
    const rate = taxableAt(x) <= 0 ? 0 : rateOn(taxableAt(x)) * perPound;
    if (rates.length === 0 || rates[rates.length - 1][1] !== rate) rates.push([from, rate]);
  }
  return { personalAllowance: pa, taxFrom, basicRateTop, rates };
}

const SEARCH_STEPS = 60; // not-config(not a tax figure): steps of a search, to well under a penny
const NUDGE = 0.001; // not-config(not a tax figure): a tenth of a penny, to read the rate just above an edge
