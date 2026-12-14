import { STUDENT_LOAN_PLAN_LABELS, taxYearLabel, taxYearOf, type Person, type PersonTaxDetail, type PersonYear, type ProjectionYear, type CgtResult, type BondGainsTaxResult, VENTURE_SCHEMES } from '@calc/core/cashflow';
import { nonSavingsText, yearCash, type IncomeSourceRow } from '../../drilldown';
import { formatRate } from '../../../format';
import { Avatar, BAD, GOOD, Row, SectionLabel, TX } from './parts';

// The tax working (moved from YearDrillDown.tsx, FAT-190): each person's bands, allowances and reliefs, step by step,
// and the pension contributions and Gift Aid behind the relief.

/** The year's pension contributions, pot by pot (FAT-82); how the relief shows on the tax card comes with FAT-84. */
export function PensionContributionRows({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const lines = year.lines.filter((l) => l.category === 'asset' && l.id.includes(':contribution:'));
  if (lines.length === 0) return <p className="py-2.5 text-[11.5px]" style={{ color: TX.hint }}>No pension contributions this year.</p>;
  return (
    <>
      {lines.map((l) => <Row key={l.id} label={`${name(l.personId!)}: ${l.label.replace('Pension contribution: ', '')}`} value={money(l.amount)} note={l.explanation} />)}
      <Row label="Total into pensions" kind="total" value={money(lines.reduce((t, l) => t + l.amount, 0))} />
      {year.people.filter((p) => p.taxDetail?.relief && (p.taxDetail.relief.salarySacrifice || p.taxDetail.relief.netPay || p.taxDetail.relief.reliefAtSource)).map((p) => {
        const r = p.taxDetail!.relief!;
        const parts = [
          r.salarySacrifice ? `${money(r.salarySacrifice.incomeTax + r.salarySacrifice.ni)} income tax and NI saved by salary sacrifice` : '',
          r.netPay ? `${money(r.netPay.incomeTax)} income tax saved on net pay` : '',
          r.reliefAtSource ? `${money(r.reliefAtSource.basicRateAdded)} added by the provider` : '',
          r.reliefAtSource && r.reliefAtSource.higherRate > 0.005 ? `${money(r.reliefAtSource.higherRate)} through self-assessment` : '',
        ].filter(Boolean);
        const total = (r.salarySacrifice ? r.salarySacrifice.incomeTax + r.salarySacrifice.ni : 0) + (r.netPay?.incomeTax ?? 0) + (r.reliefAtSource ? r.reliefAtSource.basicRateAdded + r.reliefAtSource.higherRate : 0);
        const own = (r.salarySacrifice?.amount ?? 0) + (r.netPay?.amount ?? 0) + (r.reliefAtSource?.gross ?? 0);
        return (
          <Row key={p.personId} label={`${name(p.personId)}’s effective relief`} note={parts.join('; ')} valueColor={GOOD}
            value={`${money(total)}${own > 0 ? ` (${formatRate(Number((total / own).toFixed(3)))})` : ''}`} />
        );
      })}
    </>
  );
}

/** Each person's annual allowance test (FAT-103): the allowance or MPAA, the contributions tested, carry forward and the charge. */
export function AnnualAllowanceRows({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const people = year.people.filter((p) => p.alive && p.annualAllowance);
  if (people.length === 0) return <p className="py-2.5 text-[11.5px]" style={{ color: TX.hint }}>No pension contributions to test this year.</p>;
  return (
    <>
      {people.map((p) => {
        const aa = p.annualAllowance!;
        const mpaa = aa.limitedBy === 'mpaa';
        const who = people.length > 1 || year.people.length > 1 ? `${name(p.personId)}: ` : '';
        return (
          <div key={p.personId} role="group" aria-label={`${name(p.personId)}’s annual allowance test`}>
            {mpaa
              ? <Row label={`${who}Money purchase annual allowance`} value={money(aa.limit)} note={p.mpaa ? (p.mpaa.how === 'before the projection' ? 'triggered before the projection' : `since ${p.mpaa.how.replace(/^the first /, '')} in ${taxYearLabel(taxYearOf(p.mpaa.triggeredOn))}`) : undefined} />
              : <Row label={`${who}Annual allowance`} value={money(aa.allowance)} note={aa.taperReduction > 0 ? `tapered by ${money(aa.taperReduction)}: threshold income ${money(aa.thresholdIncome)}, adjusted income ${money(aa.adjustedIncome)}` : undefined} />}
            <Row label="Contributions tested" value={money(aa.input)} note={aa.dbNote ? 'defined benefit build-up isn’t counted: it isn’t modelled' : undefined} />
            <Row label="Carry forward" value={mpaa ? 'Not available' : money(aa.carryForwardUsed)}
              note={mpaa ? 'not allowed under the MPAA' : `${money(aa.carryForwardAvailable)} available from the 3 years before`} />
            <Row label="Annual allowance charge" kind="total" value={money(aa.charge)}
              note={aa.charge > 0 ? `on ${money(aa.excess)} over, at your rates: in the tax, paid from cash` : undefined} valueColor={aa.charge > 0 ? BAD : undefined} />
          </div>
        );
      })}
    </>
  );
}

/**
 * How much of a person's tax figures is relief on their contributions (FAT-84): salary sacrifice, net pay, relief at
 * source and Gift Aid. Already in the tax above: the tax with and without each, from the engine.
 */
export function ReliefSections({ d, money }: { d: PersonTaxDetail; money: (v: number) => string }) {
  const r = d.relief;
  if (!r) return null;
  const note = (text: string) => <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{text}</div>;
  const saved = (v: number) => (v > 0.005 ? `−${money(v)}` : money(0));
  return (
    <>
      {r.salarySacrifice && (
        <>
          <SectionLabel>Salary sacrifice</SectionLabel>
          {note('Pay given up for an employer pension contribution: no income tax or NI on it. Already in the figures above.')}
          <Row label="Salary given up" value={money(r.salarySacrifice.amount)} />
          <Row label="Income tax saved" value={saved(r.salarySacrifice.incomeTax)} valueColor={GOOD} />
          <Row label="NI saved" value={saved(r.salarySacrifice.ni)} valueColor={GOOD} />
        </>
      )}
      {r.netPay && (
        <>
          <SectionLabel>Net pay pension contributions</SectionLabel>
          {note('Taken from pay before income tax, so relieved at the highest rate paid; NI is still on the full pay. Already in the figures above.')}
          <Row label="Taken from pay" value={money(r.netPay.amount)} />
          <Row label="Income tax saved" value={saved(r.netPay.incomeTax)} valueColor={GOOD} />
        </>
      )}
      {r.reliefAtSource && (
        <>
          <SectionLabel>Pension relief (relief at source)</SectionLabel>
          {note('The provider adds basic rate tax. The gross contribution extends the basic and higher rate bands and comes off adjusted net income; a higher or additional rate taxpayer claims the extra relief through self-assessment. Already in the tax above.')}
          <Row label="Paid by the client (net)" value={money(r.reliefAtSource.paid)} />
          <Row label="Basic rate tax added by the provider" value={`+${money(r.reliefAtSource.basicRateAdded)}`} dim />
          <Row label="Gross contribution" value={money(r.reliefAtSource.gross)} />
          <Row label="Basic rate band extended by" value={money(r.reliefAtSource.gross)} dim />
          <Row label="Extra relief through self-assessment" note={r.reliefAtSource.higherRate > 0.005 ? 'higher and additional rate, and any allowance restored' : 'none: no tax above the basic rate to relieve'} value={saved(r.reliefAtSource.higherRate)} valueColor={GOOD} />
        </>
      )}
      {r.giftAid && (
        <>
          <SectionLabel>Gift Aid donations</SectionLabel>
          {note('The charity claims basic rate tax. The gross donation extends the basic and higher rate bands and comes off adjusted net income; a higher or additional rate taxpayer claims the extra relief through self-assessment. Already in the tax above.')}
          <Row label="Donations paid" value={money(r.giftAid.paid)} />
          <Row label="Basic rate tax claimed by the charity" value={`+${money(r.giftAid.claimedByCharity)}`} dim />
          <Row label="Gross Gift Aid" value={money(r.giftAid.gross)} />
          <Row label="Basic rate band extended by" value={money(r.giftAid.gross)} dim />
          <Row label="Extra relief through self-assessment" note={r.giftAid.higherRate > 0.005 ? 'higher and additional rate, and any allowance restored' : 'none: no tax above the basic rate to relieve'} value={saved(r.giftAid.higherRate)} valueColor={GOOD} />
        </>
      )}
    </>
  );
}

/** Each client's Gift Aid donations (FAT-83): paid, and grossed up. */
export function GiftAidRows({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const given = year.people.filter((p) => p.taxDetail?.giftAid);
  if (given.length === 0) return <p className="py-2.5 text-[11.5px]" style={{ color: TX.hint }}>No Gift Aid donations this year.</p>;
  return (
    <>
      {given.flatMap((p) => p.taxDetail!.giftAid!.donations.map((d) => (
        <Row key={`${p.personId}:${d.contributionId}`} label={`${name(p.personId)}: ${d.charityName ?? 'charity'}`} value={money(d.gross)}
          note={`${money(d.paid)} paid; the charity claims ${money(d.gross - d.paid)}`} />
      )))}
      <Row label="Total grossed up" kind="total" value={money(given.reduce((t, p) => t + p.taxDetail!.giftAid!.gross, 0))} />
    </>
  );
}
const S24_LIMITS = { costs: 'the finance costs', profits: 'the property profits', income: 'adjusted total income' } as const;

export function TaxCard({ p, year, rows, label, index, money, k }: {
  p: PersonYear; year: ProjectionYear; rows: IncomeSourceRow[]; label: string; index: number; money: (v: number) => string; k: number;
}) {
  const d = p.taxDetail!;
  const it = d.incomeTax;
  const st = d.savingsTax;
  const dt = d.dividendTax;
  const pt = d.propertyTax;
  const ps = d.propertyTaxSettings;
  const s24 = d.section24;
  // Gift Aid (FAT-83): any charge where too little tax is paid; the bands extended by relief at source and Gift Aid
  const gaCharge = d.giftAid?.charge ?? 0;
  const bg = d.bondGains;
  const vc = d.ventureCapital;
  const ext = d.bandExtension;
  const ownRates = Boolean(pt && ps && (ps.basicRate !== d.incomeTaxSettings.basicRate || ps.higherRate !== d.incomeTaxSettings.higherRate || ps.additionalRate !== d.incomeTaxSettings.additionalRate));
  const split = d.personalAllowanceSplit;
  const elsewhere = [split.property > 0 ? `${money(split.property)} against property income` : '', split.savings > 0 ? `${money(split.savings)} against savings` : '', split.dividends > 0 ? `${money(split.dividends)} against dividends` : ''].filter(Boolean).join(', ');
  const psa = st?.personalSavingsAllowance ?? { allowance: 0, amount: 0 };
  const ni = d.nationalInsurance;
  const s = d.nationalInsuranceSettings;
  const nonSavings = nonSavingsText(year, rows, p.personId, k);
  const bandNames = { basic: 'Basic rate', higher: 'Higher rate', additional: 'Additional rate' } as const;
  const dividendNames = { basic: 'ordinary', higher: 'upper', additional: 'additional' } as const;
  const jobs = ni.class1.jobs.reduce((t, j) => t + j.chargeableEarnings, 0);
  return (
    <div>
      <div className="mb-2.5 flex items-center gap-1.5">
        <Avatar name={label} index={index} />
        <span className="text-xs font-medium" style={{ color: TX.sec }}>{label} — gross {money(p.grossIncome)}</span>
      </div>
      <SectionLabel>Non-savings income tax</SectionLabel>
      <Row
        label="Personal allowance (0%)" dim value="—"
        note={it.personalAllowanceLost > 0
          ? `${money(it.personalAllowance)} exempt (${money(it.personalAllowanceLost)} lost to the allowance taper)`
          : `${money(it.personalAllowance)} exempt`}
      />
      {nonSavings && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{nonSavings}</div>}
      {ext && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          Basic rate band {money(d.incomeTaxSettings.basicRateLimit)}, extended by {money(ext.total)} for {[ext.reliefAtSource > 0 ? `${money(ext.reliefAtSource)} of relief at source pension contributions` : '', ext.giftAid > 0 ? `${money(ext.giftAid)} of Gift Aid` : ''].filter(Boolean).join(' and ')} (gross); adjusted net income {money(it.adjustedNetIncome)}
        </div>
      )}
      {nonSavings && elsewhere && it.personalAllowanceUsed < it.personalAllowance - 0.005 && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          {money(it.personalAllowanceUsed)} of the allowance used here; {elsewhere}{it.personalAllowanceUsed < Math.min(it.personalAllowance, it.personalAllowanceUsed + it.taxableIncome) - 0.005 ? ', as that gives less tax (ITA 2007 s25)' : ''}
        </div>
      )}
      {it.bands.filter((b) => b.amount > 0).map((b) => (
        <Row key={b.band} label={`${bandNames[b.band]} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
      ))}
      {it.taxableIncome === 0 && nonSavings && <Row label="All within personal allowance" note="no income tax on non-savings income" dim value="—" />}
      {pt || st || dt || s24 || vc || gaCharge > 0 ? <Row label="Tax on non-savings income" kind="total" value={money(it.tax)} /> : <Row label="Total income tax" kind="total" value={money(it.tax)} />}

      {pt && (
        <>
          <SectionLabel>Property income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
            {money(pt.propertyIncome)} property income, taxed after the other income{ownRates ? ', at the property rates (ITA 2007 s11CA)' : ', at the main rates (the property rates start in 2027/28)'}; no National Insurance
          </div>
          {pt.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(pt.personalAllowanceUsed)}`} dim value="—" />}
          {pt.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`${ownRates ? 'Property ' + bandNames[b.band].toLowerCase() : bandNames[b.band]} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          {pt.taxableProperty === 0 && <Row label="All within personal allowance" note="no income tax on property income" dim value="—" />}
          <Row label="Tax on property income" kind="total" value={money(pt.tax)} />
        </>
      )}
      {s24 && (
        <>
          {!pt && <SectionLabel>Property income tax</SectionLabel>}
          <Row
            label={`Finance cost relief (Section 24, ${formatRate(s24.rate)})`}
            note={`on ${money(s24.relieved)}, the lowest of ${S24_LIMITS[s24.limitedBy]}`}
            value={s24.applied > 0 ? `−${money(s24.applied)}` : '—'} dim={s24.applied === 0}
          />
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
            {money(s24.financeCosts)} of mortgage interest{s24.broughtForward > 0 ? ` and ${money(s24.broughtForward)} brought forward` : ''}: not taken off the rent, a tax reduction instead
            {s24.applied < s24.reduction - 0.005 ? `; capped at the tax due` : ''}
            {s24.carriedForward > 0.005 ? `; ${money(s24.carriedForward)} carried forward` : ''}
          </div>
        </>
      )}

      {st && (
        <>
          <SectionLabel>Savings income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(st.savingsIncome)} savings interest, taxed after the other income</div>
          {st.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(st.personalAllowanceUsed)}, the allowance left`} dim value="—" />}
          {st.startingRate.amount > 0 && (
            <Row label={`Starting rate for savings (${formatRate(st.startingRate.rate)})`} note={`on ${money(st.startingRate.amount)}`} dim={st.startingRate.tax === 0} value={st.startingRate.tax > 0 ? money(st.startingRate.tax) : '—'} />
          )}
          {psa.allowance > 0
            ? psa.amount > 0 && <Row label="Personal savings allowance (0%)" note={`on ${money(psa.amount)} of ${money(psa.allowance)}`} dim value="—" />
            : <Row label="No personal savings allowance" note="some income in the additional rate band" dim value="—" />}
          {st.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`Savings ${bandNames[b.band].toLowerCase()} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          <Row label="Tax on savings" kind="total" value={money(st.tax)} />
        </>
      )}

      {dt && (
        <>
          <SectionLabel>Dividend income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(dt.dividendIncome)} dividends, taxed after all other income</div>
          {dt.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(dt.personalAllowanceUsed)}`} dim value="—" />}
          {dt.dividendAllowance.amount > 0 && <Row label="Dividend allowance (0%)" note={`on ${money(dt.dividendAllowance.amount)} of ${money(dt.dividendAllowance.allowance)}`} dim value="—" />}
          {dt.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`Dividend ${dividendNames[b.band]} rate (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          <Row label="Tax on dividends" kind="total" value={money(dt.tax)} />
        </>
      )}
      {bg && <BondGainsSection b={bg} money={money} />}
      {vc && <VentureSection v={vc} year={year.year} money={money} />}
      {gaCharge > 0 && (
        <>
          <SectionLabel>Gift Aid</SectionLabel>
          <Row label="Gift Aid tax charge" note={`the charities claim ${money(d.giftAid!.taxTreatedAsDeducted)}; ITA 2007 ss423, 424`} value={money(gaCharge)} />
        </>
      )}
      {(pt || st || dt || s24 || bg || vc || gaCharge > 0) && <Row label="Total income tax" kind="total" value={money(it.tax + (pt?.tax ?? 0) + (st?.tax ?? 0) + (dt?.tax ?? 0) - (s24?.applied ?? 0) + (bg?.tax ?? 0) - (vc?.applied ?? 0) + (vc?.withdrawn ?? 0) + gaCharge)} />}

      <ReliefSections d={d} money={money} />

      <SectionLabel>National Insurance</SectionLabel>
      {ni.class1.total > 0 && (
        <Row label={`Class 1 (${formatRate(s.employeeMainRate)} / ${formatRate(s.employeeUpperRate)})`} note={`employee, on earnings ${money(jobs)}`} value={money(ni.class1.total)} />
      )}
      {ni.class1.annualMaximumReduction > 0 && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>Includes {money(ni.class1.annualMaximumReduction)} off for the annual maximum (more than one job)</div>}
      {ni.class4.total > 0 && (
        <Row label={`Class 4 (${formatRate(s.class4MainRate)} / ${formatRate(s.class4UpperRate)})`} note={`self-employed, on profits ${money(ni.class4.profits)}`} value={money(ni.class4.total)} />
      )}
      {ni.class4.annualMaximumReduction > 0 && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>Includes {money(ni.class4.annualMaximumReduction)} off for the annual maximum (Class 1 paid too)</div>}
      {ni.total === 0 && <Row label="No National Insurance" note={ni.class4.overStatePensionAge ? 'over State Pension age' : 'no earnings or profits above the thresholds'} dim value="—" />}
      <Row label="Total NI" kind="total" value={money(ni.total)} />

      {d.studentLoan && (
        <>
          <SectionLabel>Student loans</SectionLabel>
          <Row
            label="Income repaid on"
            note={d.studentLoan.basis === 'paye'
              ? 'pay from each job, on its own'
              : `total income${d.studentLoan.unearnedIncome > 0 ? (d.studentLoan.unearnedCounted ? ', all unearned income included (over the threshold)' : ', unearned income left out (not over the threshold)') : ''}${d.studentLoan.reliefAtSourceDeducted > 0 ? `, less ${money(d.studentLoan.reliefAtSourceDeducted)} gross pension contributions` : ''}`}
            value={money(d.studentLoan.income)} dim
          />
          {d.studentLoan.loans.map((l) => (
            <Row key={l.loanId} label={`${STUDENT_LOAN_PLAN_LABELS[l.plan]} (${formatRate(l.rate)})`}
              note={p.studentLoans?.find((b) => b.loanId === l.loanId)?.event === 'repaid' ? `over ${money(l.threshold)}; repaid in full (capped at what was owed)` : `over ${money(l.threshold)}`}
              value={money(l.repayment)} />
          ))}
          <Row label="Student loan repayments" kind="total" note={d.studentLoan.basis === 'paye' ? 'through PAYE, each job on its own' : 'through self-assessment'} value={money(d.studentLoan.total)} />
        </>
      )}

      <Row label={d.studentLoan ? 'Total tax, NI & student loans' : 'Total tax & NI'} kind="grand" value={money(p.tax)} />
      {p.grossIncome > 0 && (
        <div className="text-right text-[10.5px]" style={{ color: TX.hint }}>
          {formatRate(Number((p.tax / p.grossIncome).toFixed(3)))} effective rate on gross income ({formatRate(Number((ni.total / p.grossIncome).toFixed(3)))} is NI)
        </div>
      )}
      {d.capitalGainsTax && <CgtSection c={d.capitalGainsTax} money={money} />}
      {(p.lisaWithdrawalCharge ?? 0) > 0 && (
        <>
          <SectionLabel>Lifetime ISA withdrawals</SectionLabel>
          <Row label="Lifetime ISA withdrawal charge" note="not income tax; paid from the cash reserve" kind="total" value={money(p.lisaWithdrawalCharge!)} />
        </>
      )}
    </div>
  );
}

const VENTURE_NAMES = { vct: 'VCT', eis: 'EIS', seis: 'SEIS' } as const;

/**
 * VCT, EIS and SEIS relief (FAT-98): each scheme's relief claimed this year (carried back from next year's
 * subscriptions too), capped at the tax due, and any relief withdrawn on shares sold inside their holding period.
 */
function VentureSection({ v, year, money }: { v: NonNullable<PersonTaxDetail['ventureCapital']>; year: number; money: (n: number) => string }) {
  const capped = v.byLot.some((l) => l.given < l.due - 0.005); // not-config: half a penny, a rounding tolerance
  const over = v.byLot.reduce((t, l) => t + l.overLimit, 0);
  return (
    <>
      <SectionLabel>Venture capital relief</SectionLabel>
      {VENTURE_SCHEMES.filter((k) => v.byLot.some((l) => l.scheme === k)).map((k) => {
        const lots = v.byLot.filter((l) => l.scheme === k);
        const cost = lots.reduce((t, l) => t + l.cost - l.overLimit, 0);
        const from = [...new Set(lots.map((l) => taxYearOf(l.date)).filter((y) => y > year))];
        return (
          <Row key={k} label={`${VENTURE_NAMES[k]} relief`}
            note={`${money(v.byScheme[k].due)} due on ${money(cost)} subscribed${from.length > 0 ? ` (carried back from ${from.map(taxYearLabel).join(', ')})` : ''}`}
            value={v.byScheme[k].given > 0 ? `−${money(v.byScheme[k].given)}` : '—'} dim={v.byScheme[k].given === 0} />
        );
      })}
      {(capped || over > 0.005 || v.applied < v.reduction - 0.005) && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          {[
            capped ? `capped at the ${money(v.reduction)} of tax due; the rest is lost` : '',
            over > 0.005 ? `${money(over)} over the yearly limit gets no relief` : '',
            v.applied < v.reduction - 0.005 ? `it uses up tax the bond gains’ tax treated as paid would have covered, so it takes ${money(v.applied)} off` : '',
          ].filter(Boolean).join('; ')}
        </div>
      )}
      {v.withdrawn > 0 && <Row label="Relief withdrawn" note="shares sold inside their holding period; charged as income tax" value={money(v.withdrawn)} />}
    </>
  );
}

/**
 * Income tax on bond gains (FAT-95): the gains taxed as the highest part of income, then top-slicing relief, any
 * deficiency relief and the tax treated as paid on onshore gains. The last row is what the gains add to income tax.
 */
function BondGainsSection({ b, money }: { b: BondGainsTaxResult; money: (v: number) => string }) {
  const s = b.slice;
  const t = b.topSlicing;
  const psa = s.personalSavingsAllowance;
  const minus = (v: number) => `-${money(v)}`;
  return (
    <>
      <SectionLabel>Investment bond gains</SectionLabel>
      <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(b.gains)} of chargeable event gains, savings income taxed as the top slice of income</div>
      {b.onshoreGains > 0 && <Row label="Onshore bond gains" note="tax at the savings basic rate treated as paid" value={money(b.onshoreGains)} dim />}
      {b.gains - b.onshoreGains > 0.005 && <Row label="Offshore bond gains" note="no tax treated as paid" value={money(b.gains - b.onshoreGains)} dim />} {/* not-config(not a tax figure): half a penny */}
      {s.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(s.personalAllowanceUsed)}, the allowance left`} dim value="—" />}
      {s.startingRate.amount > 0 && <Row label={`Starting rate for savings (${formatRate(s.startingRate.rate)})`} note={`on ${money(s.startingRate.amount)}`} dim={s.startingRate.tax === 0} value={s.startingRate.tax > 0 ? money(s.startingRate.tax) : '—'} />}
      {psa.amount > 0 && <Row label="Personal savings allowance (0%)" note={`on ${money(psa.amount)}, what the interest left of ${money(psa.allowance)}`} dim value="—" />}
      {s.bands.filter((x) => x.amount > 0).map((x) => (
        <Row key={x.band} label={`Savings ${x.band} rate (${formatRate(x.rate)})`} note={`on ${money(x.amount)}`} value={money(x.tax)} />
      ))}
      <Row label="Tax on the gains" kind="total" value={money(s.tax)} />
      <Row
        label="Top-slicing relief"
        note={t.relief > 0
          ? `annual equivalent ${money(t.annualEquivalent)} (each gain over its complete years)${t.relief < t.worked - 0.005 ? '; capped at the tax on the gains, less any tax treated as paid' : ''}; ITTOIA 2005 ss535-537` /* not-config(not a tax figure): half a penny */
          : t.worked > 0 ? 'none: the tax treated as paid already covers the tax on the gains' : 'none: the slice is taxed no lower than the whole'}
        dim={t.relief === 0} value={t.relief > 0 ? minus(t.relief) : '—'}
      />
      {b.deficiency && b.deficiency.relief > 0 && <Row label="Deficiency relief" note={`${money(b.deficiency.deficiency)} loss on a surrender; s539`} value={minus(b.deficiency.relief)} />}
      {b.taxTreatedAsPaid.amount > 0
        ? <Row label={`Tax treated as paid (${formatRate(b.taxTreatedAsPaid.rate)})`} note={`onshore gains ${money(b.onshoreGains)}${b.taxTreatedAsPaid.used < b.taxTreatedAsPaid.amount - 0.005 ? `; ${money(b.taxTreatedAsPaid.used)} used, the rest isn’t repayable` : ''}; s530`} value={minus(b.taxTreatedAsPaid.used)} /> /* not-config(not a tax figure): half a penny */
        : <Row label="No tax treated as paid" note="offshore bonds only" dim value="—" />}
      <Row label="Income tax from the gains" kind="total" note={b.tax < 0 ? 'the tax treated as paid is more than the tax on the gains; the rest comes off other tax' : undefined} value={b.tax < 0 ? minus(-b.tax) : money(b.tax)} />
    </>
  );
}

/** Capital gains tax (FAT-91): gains, losses, the annual exempt amount and the rates; on gains, so apart from the tax on income. */
function CgtSection({ c, money }: { c: CgtResult; money: (v: number) => string }) {
  const lossesUsed = Math.min(c.losses, c.gains);
  return (
    <>
      <SectionLabel>Capital gains tax</SectionLabel>
      <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>On this year’s gains, apart from the tax on income: paid from the cash reserve, not counted in net income</div>
      <Row label="Gains" value={money(c.gains)} />
      {lossesUsed > 0 && <Row label="Losses this year" note={c.losses > c.gains ? `${money(c.losses)}; the rest is carried forward` : undefined} value={`-${money(lossesUsed)}`} />}
      {c.lossesBroughtForward > 0 && (
        <Row label="Losses brought forward" note={`${money(c.broughtForwardUsed)} of ${money(c.lossesBroughtForward)} used, down to the annual exempt amount`} value={c.broughtForwardUsed > 0 ? `-${money(c.broughtForwardUsed)}` : '—'} dim={c.broughtForwardUsed === 0} />
      )}
      <Row label="Annual exempt amount" note={`${money(c.exemptUsed)} of ${money(c.annualExemptAmount)} used`} value={c.exemptUsed > 0 ? `-${money(c.exemptUsed)}` : '—'} dim={c.exemptUsed === 0} />
      <Row label="Taxable gains" value={money(c.taxableGains)} />
      {c.basic.amount > 0 && <Row label={`Basic rate (${formatRate(c.basic.rate)})`} note={`on ${money(c.basic.amount)}, the basic rate band left after income`} value={money(c.basic.tax)} />}
      {c.higher.amount > 0 && <Row label={`Higher rate (${formatRate(c.higher.rate)})`} note={`on ${money(c.higher.amount)}`} value={money(c.higher.tax)} />}
      <Row label="Capital gains tax" kind="total" value={money(c.tax)} />
      {c.lossesCarriedForward > 0 && <Row label="Losses carried forward" value={money(c.lossesCarriedForward)} dim />}
    </>
  );
}

export function TaxCards({ year, rows, clients, money, k }: { year: ProjectionYear; rows: IncomeSourceRow[]; clients: Person[]; money: (v: number) => string; k: number }) {
  const taxed = clients
    .map((c, i) => ({ c, i, p: year.people.find((x) => x.personId === c.id) }))
    .filter(({ p }) => p?.taxDetail);
  if (taxed.length === 0) return <p className="py-1 text-[13px]" style={{ color: TX.hint }}>No income this year, so no tax.</p>;
  const gross = yearCash(year).gross;
  return (
    <div>
      <div className={`grid gap-x-8 gap-y-5 ${taxed.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {taxed.map(({ c, i, p }) => (
          <TaxCard key={c.id} p={p!} year={year} rows={rows} label={c.firstName} index={i} money={money} k={k} />
        ))}
      </div>
      <div className="mt-2.5 border-t-2 border-ink pt-2.5">
        <Row label="Combined tax liability" kind="grand" value={<span className="text-base">{money(year.household.tax)}</span>} />
        <div className="mt-0.5 text-right text-[10.5px]" style={{ color: TX.hint }}>
          {gross > 0 ? formatRate(Number((year.household.tax / gross).toFixed(3))) : '0%'} effective rate on total gross income
        </div>
        {year.household.capitalGainsTax > 0 && <Row label="Combined capital gains tax" note="on gains, paid from the cash reserves" kind="total" value={money(year.household.capitalGainsTax)} />}
        {year.household.lisaWithdrawalCharge > 0 && <Row label="Combined Lifetime ISA withdrawal charge" note="paid from the cash reserves" kind="total" value={money(year.household.lisaWithdrawalCharge)} />}
      </div>
    </div>
  );
}
