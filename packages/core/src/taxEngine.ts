import type { TaxConfig } from './taxConfig.js';

export interface DividendBand {
  label: string;
  rate: number;
  from: number;
  to: number;
  amount: number;
  allowanceUsed: number;
  taxable: number;
  tax: number;
}

export interface NonDivBand {
  label: string;
  rate: number;
  amount: number;
  tax: number;
}

export interface TaxResult {
  taperedPA: number;
  nonDivTax: number;
  divTax: number;
  nonDivBands: NonDivBand[];
  divBands: DividendBand[];
  totalAllSources: number;
}

/**
 * Computes income tax on two stacked income streams — non-dividend
 * (non-savings + savings, already net of any PSA-exempt amount) and
 * dividends — per UK stacking order (non-savings/savings first, dividends
 * on top). Personal allowance taper is tested against combined income
 * across BOTH streams, but its cost always lands on the non-dividend
 * stream (whichever sits at the bottom of the stack): dividends are never
 * charged an inflated "taper rate", only the plain nominal band rate for
 * wherever in the total-income stack they land.
 *
 * nonDivGross: non-savings + savings income, already net of psaExempt.
 * divGross: dividend income (gross, before the dividend allowance).
 * bandExtension: gross relief at source pension contributions and grossed-up
 * Gift Aid (FAT-164). They extend the basic and higher rate limits (FA 2004
 * s192(4), ITA 2007 s414(2)(b)) and come off adjusted net income for the
 * personal allowance taper (ITA 2007 s58); the income itself is unchanged.
 */
export function computeTax(config: TaxConfig, nonDivGross: number, divGross: number, bandExtension = 0): TaxResult {
  const { B0, B1, B2, B3, TR_B, TR_H, TR_A, DIVIDEND_ALLOWANCE, DIV_ORDINARY, DIV_UPPER, DIV_ADDITIONAL } = config;
  const trb = TR_B / 100;

  const totalAllSources = nonDivGross + divGross;
  const adjustedNetIncome = totalAllSources - bandExtension;
  const taperedPA = Math.max(0, Math.min(B0, B0 - Math.max(0, adjustedNetIncome - B2) / 2));

  // ─── Non-dividend leg: plain bands, no special 60% case — the taper is
  // modelled explicitly via taperedPA rather than via a flat elevated rate,
  // so it correctly triggers even when nonDivGross alone is under B2 but
  // totalAllSources (inclusive of dividends) is not. ──────────────────────
  const nonDivTaxable = Math.max(0, nonDivGross - taperedPA);
  // both limits move up by the extension: the basic rate band widens, the higher rate band keeps its width
  const basicWidth = B1 - B0 + bandExtension;
  const higherWidth = B3 - B1 + B0; // absorbs the taper "overshoot" — reproduces the old 60%-band trick exactly
  const inBasic = Math.min(nonDivTaxable, basicWidth);
  const inHigher = Math.min(Math.max(0, nonDivTaxable - basicWidth), higherWidth);
  const inAddl = Math.max(0, nonDivTaxable - basicWidth - higherWidth);
  const basicRate = TR_B;
  const higherRate = TR_B + TR_H;
  const addlRate = TR_B + TR_A;
  const nonDivBands: NonDivBand[] = [
    { label: 'Basic rate', rate: basicRate, amount: inBasic, tax: inBasic * trb },
    { label: 'Higher rate', rate: higherRate, amount: inHigher, tax: inHigher * (higherRate / 100) },
    { label: 'Additional rate', rate: addlRate, amount: inAddl, tax: inAddl * (addlRate / 100) },
  ];
  const nonDivTax = nonDivBands.reduce((sum, b) => sum + b.tax, 0);

  // ─── Dividend leg: stacks on top of nonDivGross in total-income terms.
  // The £0 zone below taperedPA reflects any personal allowance left unused
  // by the non-dividend stream (only relevant when nonDivGross < taperedPA,
  // e.g. a low-salary/high-dividend company director). The bands are on
  // taxable income, as in the non-dividend leg: the ordinary rate covers the
  // basic rate band (B1 − B0) above the tapered allowance, and the additional
  // rate starts at basicWidth + higherWidth of taxable income. With the
  // whole allowance these are B1 and B3; when it tapers they move down with
  // it (FAT-161: fixed boundaries at B1 and B3 taxed up to £6,285 too much
  // at the ordinary rate). ───────────────────────────────────────────────
  const divStart = nonDivGross;
  const divEnd = totalAllSources;
  const ordinaryTo = taperedPA + basicWidth;
  const upperTo = taperedPA + basicWidth + higherWidth;
  const zones: Array<{ lo: number; hi: number; rate: number; label: string }> = [
    { lo: 0, hi: taperedPA, rate: 0, label: 'Unused personal allowance' },
    { lo: taperedPA, hi: ordinaryTo, rate: DIV_ORDINARY, label: 'Ordinary dividend rate' },
    { lo: ordinaryTo, hi: upperTo, rate: DIV_UPPER, label: 'Upper dividend rate' },
    { lo: upperTo, hi: Infinity, rate: DIV_ADDITIONAL, label: 'Additional dividend rate' },
  ];

  let remainingAllowance = DIVIDEND_ALLOWANCE;
  let divTax = 0;
  const divBands: DividendBand[] = [];

  for (const zone of zones) {
    const lo = Math.max(divStart, zone.lo);
    const hi = Math.min(divEnd, zone.hi);
    const amount = Math.max(0, hi - lo);
    if (amount <= 0) continue;

    if (zone.rate === 0) {
      divBands.push({ label: zone.label, rate: 0, from: lo, to: hi, amount, allowanceUsed: 0, taxable: 0, tax: 0 });
      continue;
    }

    const allowanceUsed = Math.min(amount, remainingAllowance);
    remainingAllowance -= allowanceUsed;
    const taxable = amount - allowanceUsed;
    const tax = taxable * (zone.rate / 100);
    divTax += tax;
    divBands.push({ label: zone.label, rate: zone.rate, from: lo, to: hi, amount, allowanceUsed, taxable, tax });
  }

  return { taperedPA, nonDivTax, divTax, nonDivBands, divBands, totalAllSources };
}

/**
 * A band-extended result drawn as if the income had fallen by the extension
 * instead (FAT-164), for the results pages' "taxable income before → after"
 * and dividend bars: the same tax, with taxable income and the dividend layer
 * moved down by `extension`. Where the old income-reduction figures were
 * right, this draws the same picture.
 */
export function asIfIncomeReduced(result: TaxResult, extension: number): TaxResult & { taxableIncome: number } {
  const down = (v: number) => Math.max(0, v - extension);
  const taxable = result.nonDivBands.reduce((sum, b) => sum + b.amount, 0);
  return {
    ...result,
    taxableIncome: down(taxable),
    divBands: result.divBands.map((b) => ({ ...b, from: down(b.from), to: down(b.to) })),
    totalAllSources: down(result.totalAllSources),
  };
}

export interface AdditionalReliefResult {
  nonDivRelief: number;
  divRelief: number;
  total: number;
  /** Tax without this gross amount extending the bands (any prior extension included). */
  atTop: TaxResult;
  /** Tax with it. */
  atBottom: TaxResult;
}

/**
 * Additional relief (claimed through self-assessment) on a relief at source
 * pension contribution or a Gift Aid donation of `grossAmount`, by HMRC's
 * method: the tax on the same income with and without the gross amount added
 * to the basic and higher rate limits (and taken off adjusted net income for
 * the personal allowance taper). The basic rate relief is given at source
 * (by the pension provider, or claimed by the charity) and isn't in this.
 *
 * Because the income doesn't change, the restored personal allowance
 * (adjusted net income £100,000 to £125,140) and any dividends that fall
 * into a lower rate are relieved in full, and the relief stops growing once
 * all the income is in the basic rate band.
 *
 * FAT-164: this used to take the tax at income reduced by the contribution
 * and subtract 20% of the fall in taxable income. When the contribution
 * restored the allowance, that fall included the restored allowance, so the
 * relief came out 20% of it too low (£3,000, not £4,000, on £110,000 with
 * £10,000 gross).
 *
 * nonDivIncome: non-dividend income (unchanged by the contribution).
 * grossAmount: the gross contribution or donation.
 * divIncome: dividend income.
 * priorExtension: gross amounts already extending the bands, relieved first
 * (the pension contribution, for a Gift Aid donation).
 */
export function calculateAdditionalRelief(
  config: TaxConfig,
  nonDivIncome: number,
  grossAmount: number,
  divIncome: number,
  priorExtension = 0,
): AdditionalReliefResult {
  const income = Math.max(0, nonDivIncome);
  const before = Math.max(0, priorExtension);
  const atTop = computeTax(config, income, divIncome, before);
  const atBottom = computeTax(config, income, divIncome, before + Math.max(0, grossAmount));
  const nonDivRelief = atTop.nonDivTax - atBottom.nonDivTax;
  const divRelief = atTop.divTax - atBottom.divTax;
  return { nonDivRelief, divRelief, total: nonDivRelief + divRelief, atTop, atBottom };
}
