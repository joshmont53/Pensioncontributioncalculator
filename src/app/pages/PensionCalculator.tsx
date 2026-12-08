import { useEffect, useMemo, type ReactNode } from 'react';
import { asIfIncomeReduced, calculatePension, solvePensionGoal, compareScenarios, pct, type PensionResult, type TaxConfig } from '@calc/core';
import { useTaxConfig } from '../hooks/useTaxConfig';
import { useCalculatorState } from '../context/CalculatorContext';
import { formatPounds } from '../format';
import { cn } from '../components/ui/utils';
import { TimelineChart } from '../components/TimelineChart';
import { FormattedNumberInput } from '../components/FormattedNumberInput';
import { AIComparison } from '../components/AIComparison';
import {
  CalcPage, Callout, CheckField, Choice, Disclosure, InputHeading, Line, MoneyField, Panel, SubHeading, Tile,
} from '../calculators/CalcLayout';

// The pension contribution calculator on one page (FAT-157), as in the FAT-149
// mockup: inputs on the left, results on the right, updating as you type. All
// the maths is in packages/core/src/pensionEngine.ts; every figure here is one
// the old results page showed, in whole pounds as before.

type CalcState = ReturnType<typeof useCalculatorState>;

const money = formatPounds;

export default function PensionCalculator() {
  const { config } = useTaxConfig();
  const s = useCalculatorState();
  const {
    employedEarnings, selfEmployedEarnings, netContribution, netGiftAid, savingsInterest, rentalProfit, dividendIncome,
    hasStudentLoan, studentLoanPlan, employerContribution, salarySacrifice, carryForward,
    goalMode, setGoalMode, goalTargetMonthly, goalFloorMonthly, goalTaxBandIdx, goalPsaIdx, scenarios,
  } = s;

  const pension = useMemo(() => calculatePension({
    employedEarnings, selfEmployedEarnings, netContribution, netGiftAid, savingsInterest,
    rentalProfit, dividendIncome, hasStudentLoan, studentLoanPlan, employerContribution, salarySacrifice, carryForward,
  }, config), [config, employedEarnings, selfEmployedEarnings, netContribution, netGiftAid, savingsInterest,
    rentalProfit, dividendIncome, hasStudentLoan, studentLoanPlan, employerContribution, salarySacrifice, carryForward]);

  // If the student loan is switched off while the "Offset student loan" goal is
  // chosen, fall back to a goal that still has a button.
  useEffect(() => {
    if (!hasStudentLoan && goalMode === 'student-loan') setGoalMode('take-home');
  }, [hasStudentLoan, goalMode, setGoalMode]);

  const plannerResult = useMemo(
    () => solvePensionGoal(pension, { goalMode, goalTargetMonthly, goalFloorMonthly, goalTaxBandIdx, goalPsaIdx }),
    [pension, goalMode, goalTargetMonthly, goalFloorMonthly, goalTaxBandIdx, goalPsaIdx],
  );
  const scenarioResults = useMemo(() => compareScenarios(pension, scenarios), [pension, scenarios]);

  const p = pension;
  const anyContribution = netContribution > 0 || netGiftAid > 0 || salarySacrifice > 0 || employerContribution > 0;
  const bankChange = p.takeHomePay - p.noContribTakeHome;
  const taxAndNI = p.grossIncomeTax + p.grossDividendTax - p.totalAdditionalRelief + p.totalNI;
  const intoPension = [
    p.grossContribution > 0 && `${money(p.grossContribution)} gross from you`,
    employerContribution > 0 && `${money(employerContribution)} from your employer`,
    salarySacrifice > 0 && `${money(salarySacrifice)} by salary sacrifice`,
  ].filter(Boolean) as string[];

  return (
    <CalcPage title="Pension contribution calculator" subtitle={`Tax year ${config.TAX_YEAR}`} inputs={<Inputs s={s} p={p} />}>
      <div className="mb-[18px] space-y-3.5">
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <Disclosure large label="Contribution planner" description="Find the contribution for a take-home target, a tax band or a student loan" open={s.plannerOpen} onToggle={() => s.setPlannerOpen((v) => !v)} />
          <Disclosure large label="Compare contributions" description="Side by side, up to three amounts" open={s.scenariosOpen} onToggle={() => s.setScenariosOpen((v) => !v)} />
        </div>
        {s.plannerOpen && <Planner s={s} p={p} result={plannerResult} />}
        {s.scenariosOpen && <Compare s={s} results={scenarioResults} />}
      </div>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        <Tile
          tone="brand" label="In your bank" value={money(p.takeHomePay)}
          detail={anyContribution ? `${money(Math.abs(Math.round(bankChange)))} ${bankChange < 0 ? 'less' : 'more'} than with no contributions` : 'With no contributions'}
        />
        <Tile
          tone="info" label="Into the pension" value={money(p.totalPensionInput)}
          detail={intoPension.length ? joinAnd(intoPension) : 'No contributions yet'}
        />
        <Tile
          tone="grey" label="Tax and NI" value={money(taxAndNI)}
          detail={p.totalAdditionalRelief > 0 ? `After ${money(p.totalAdditionalRelief)} of relief claimed back` : 'Income tax, dividend tax and NI'}
        />
      </div>
      {p.insightText && <p className="mt-4 max-w-[900px] text-[15px] leading-relaxed">{p.insightText}</p>}

      <div className="mt-[18px] space-y-3.5">
        <Panel title="Income and tax bands">
          <BandsLegend p={p} dividendIncome={dividendIncome} />
          <TimelineChart
            earnings={p.totalEarnings}
            salarySacrifice={salarySacrifice}
            grossContribution={p.grossContribution}
            grossGiftAid={p.grossGiftAid}
            effectiveEarnings={p.effectiveEarnings}
            studentLoan={p.studentLoan}
            hasStudentLoan={hasStudentLoan}
            slThreshold={p.slThreshold}
            slPlanLabel={p.slPlanLabel}
            additionalRelief={p.totalAdditionalRelief}
            psaExempt={p.psaExempt}
            dividendIncome={dividendIncome}
            divBands={p.taxEngine.divBands}
            config={config}
          />
        </Panel>

        <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-3">
          <TaxLiability p={p} s={s} config={config} />
          <Relief p={p} s={s} config={config} />
          <AllowanceSummary p={p} config={config} />
          {hasStudentLoan && <StudentLoanImpact p={p} s={s} config={config} />}
        </div>

        <TakeHome p={p} s={s} />
        <AllowanceDetail p={p} s={s} config={config} />

        <AIComparison inputs={p.inputs} config={config} />
      </div>
    </CalcPage>
  );
}

/** "a, b and c" */
function joinAnd(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

// ─── Inputs ────────────────────────────────────────────────────────────────

function Inputs({ s, p }: { s: CalcState; p: PensionResult }) {
  return (
    <>
      <InputHeading>Income a year</InputHeading>
      <MoneyField label="Employed earnings" value={s.employedEarnings} onChange={s.setEmployedEarnings} step={1000} />
      <MoneyField label="Self-employed profit" value={s.selfEmployedEarnings} onChange={s.setSelfEmployedEarnings} step={1000} />
      <MoneyField label="Savings interest" hint="Partly covered by the Personal Savings Allowance" value={Math.round(s.savingsInterest)} onChange={s.setSavingsInterest} />
      <MoneyField label="Rental profit (taxable)" hint="After expenses or the property allowance" value={Math.round(s.rentalProfit)} onChange={s.setRentalProfit} />
      <MoneyField label="Dividend income" hint="Taxed last, at the dividend rates" value={Math.round(s.dividendIncome)} onChange={s.setDividendIncome} />

      <InputHeading>Contributions a year</InputHeading>
      <MoneyField label="Net pension" hint={`Paid by you; ${money(p.grossContribution)} gross`} value={Math.round(s.netContribution)} onChange={s.setNetContribution} />
      <MoneyField label="Employer pension" value={Math.round(s.employerContribution)} onChange={s.setEmployerContribution} />
      <MoneyField label="Salary sacrifice" hint="Taken before tax and NI" value={Math.round(s.salarySacrifice)} onChange={s.setSalarySacrifice} />
      <MoneyField label="Net Gift Aid" hint="The charity claims back basic-rate tax" value={Math.round(s.netGiftAid)} onChange={s.setNetGiftAid} />

      <InputHeading>Other</InputHeading>
      <CheckField label="Has a student loan" hint="From income above the threshold; the balance isn’t used" checked={s.hasStudentLoan} onChange={s.setHasStudentLoan} />
      {s.hasStudentLoan && (
        <Choice label="Student loan plan" value={s.studentLoanPlan} onChange={s.setStudentLoanPlan} options={[{ value: 2, label: 'Plan 2' }, { value: 5, label: 'Plan 5' }]} />
      )}
      <Disclosure label="Carry forward (3 previous years)" open={s.carryForwardOpen} onToggle={() => s.setCarryForwardOpen((v) => !v)} />
      {s.carryForwardOpen && (
        <div className="mt-1">
          {p.priorYearLabels.map((label, i) => (
            <div key={label} className="border-b border-line-soft py-1 last:border-0">
              <p className="pt-1.5 text-[13px] font-semibold">{label}</p>
              <MoneyField
                label="Annual allowance" value={s.carryForward[i].allowance} step={1000}
                onChange={(v) => s.setCarryForward((prev) => prev.map((cf, j) => (j === i ? { ...cf, allowance: v } : cf)))}
              />
              <MoneyField
                label="Contributions used" value={s.carryForward[i].used} step={1000}
                onChange={(v) => s.setCarryForward((prev) => prev.map((cf, j) => (j === i ? { ...cf, used: v } : cf)))}
              />
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-ink-muted">Results update as you type.</p>
    </>
  );
}

// ─── Income and tax bands ──────────────────────────────────────────────────

function Swatch({ background, line }: { background: string; line?: 'solid' | 'dashed' }) {
  if (line) return <span className="inline-block w-6 border-t-2" style={{ borderStyle: line, borderColor: background }} />;
  return <span className="inline-block h-3 w-5 rounded-sm" style={{ background }} />;
}

function BandsLegend({ p, dividendIncome }: { p: PensionResult; dividendIncome: number }) {
  const hatch = (a: string, b: string) => `repeating-linear-gradient(45deg,${a} 0,${a} 1.5px,transparent 0,transparent 4px),${b}`;
  const items: [ReactNode, string][] = [
    [<Swatch background="#14171c" line="solid" />, 'Gross earnings (before pension)'],
    [<Swatch background="#1d4e3a" line="dashed" />, 'Effective earnings (after pension and Gift Aid)'],
    [<Swatch background={hatch('#e8a87c', '#f5ddc8')} />, 'Removed by pension'],
  ];
  if (p.grossGiftAid > 0) items.push([<Swatch background={hatch('#4a90a4', '#b8d9e3')} />, 'Removed by Gift Aid']);
  if (p.psaExempt > 0) items.push([<Swatch background={hatch('#9b7fd4', '#e4dcf5')} />, 'Savings allowance (tax-free)']);
  if (dividendIncome > 0 && p.taxEngine.divBands.some((b) => b.allowanceUsed > 0)) items.push([<Swatch background="rgba(232,195,74,.55)" />, 'Dividend allowance (tax-free)']);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-2">
      {items.map(([swatch, text]) => <span key={text} className="flex items-center gap-2">{swatch}{text}</span>)}
    </div>
  );
}

// ─── Total tax liability ───────────────────────────────────────────────────

function TaxLiability({ p, s, config }: { p: PensionResult; s: CalcState; config: TaxConfig }) {
  const { B0, B2, C1_Main, C1_Upper, C4_Main, C4_Upper, DIVIDEND_ALLOWANCE } = config;
  const { salarySacrifice, dividendIncome, hasStudentLoan } = s;
  return (
    <Panel
      title="Total tax liability"
      note={<>
        Based on {salarySacrifice > 0 ? `adjusted earnings (${money(p.adjustedEarnings)}, after salary sacrifice)` : 'total earnings'}
        {p.psaExempt > 0 ? `, less ${money(p.psaExempt)} savings allowance,` : ''} before any pension or Gift Aid relief.
        {dividendIncome > 0 ? ' Dividends are taxed separately, on top of all other income.' : ''}
      </>}
    >
      <SubHeading>Income tax</SubHeading>
      {p.psaExempt > 0 && (
        <p className="mb-1 text-xs leading-relaxed text-brand">
          {money(p.psaExempt)} of savings interest is tax-free under your Personal Savings Allowance ({money(p.psaAmount)} available at your income level).
        </p>
      )}
      {p.taxEngine.taperedPA < B0 && (
        <p className="mb-1 text-xs leading-relaxed text-warn">
          Your personal allowance is reduced from {money(B0)} to {money(p.taxEngine.taperedPA)} because total income{dividendIncome > 0 ? ' (including dividends)' : ''} exceeds {money(B2)}.
        </p>
      )}
      {p.taxEngine.nonDivBands.filter((b) => b.amount > 0).map((band) => (
        <Line key={band.label} label={<>{band.label} ({band.rate}%) <span className="text-ink-muted">on {money(band.amount)}</span></>} value={money(band.tax)} />
      ))}
      <Line total="single" label="Income tax" value={money(p.grossIncomeTax)} />

      {dividendIncome > 0 && (
        <>
          <SubHeading>Dividend tax</SubHeading>
          {p.taxEngine.divBands.some((b) => b.allowanceUsed > 0) && (
            <p className="mb-1 text-xs leading-relaxed text-brand">
              {money(p.taxEngine.divBands.reduce((sum, b) => sum + b.allowanceUsed, 0))} of dividends is tax-free under your dividend allowance ({money(DIVIDEND_ALLOWANCE)}).
            </p>
          )}
          {p.taxEngine.divBands.filter((b) => b.rate > 0 && b.amount > 0).map((band) => (
            <Line key={band.label} label={<>{band.label} ({band.rate}%) <span className="text-ink-muted">on {money(band.taxable)}</span></>} value={money(band.tax)} />
          ))}
          <Line total="single" label="Dividend tax" value={money(p.grossDividendTax)} />
        </>
      )}

      <SubHeading>National Insurance</SubHeading>
      <Line label={<>Class 1 ({C1_Main}% / {C1_Upper}%) <span className="text-ink-muted">PAYE, employed</span></>} value={money(p.class1NI)} />
      <Line label={<>Class 4 ({C4_Main}% / {C4_Upper}%) <span className="text-ink-muted">self-assessment</span></>} value={money(p.class4NI)} />
      <Line total="single" label="National Insurance" value={money(p.totalNI)} />

      {hasStudentLoan && (
        <>
          <SubHeading>Student loan ({p.slPlanLabel})</SubHeading>
          <Line label={`${p.slRate}% above ${money(p.slThreshold)}`} value={money(p.studentLoan)} />
        </>
      )}

      <Line total="double" label="Total tax liability" value={money(p.totalTaxLiability)} />
      <p className="text-right text-xs text-ink-muted">{pct((p.totalTaxLiability / p.totalIncome) * 100)} effective rate on total income</p>
    </Panel>
  );
}

// ─── Tax relief on contributions ───────────────────────────────────────────

function Relief({ p, s, config }: { p: PensionResult; s: CalcState; config: TaxConfig }) {
  const { B0, B1, B2, B3, TR_B, TR_H, TR_60, TR_A } = config;
  const { netContribution, netGiftAid, dividendIncome } = s;
  const { grossContribution, grossGiftAid, adjustedEarnings, effectiveEarnings, psaExempt } = p;
  const atSource = (grossContribution - netContribution) + (grossGiftAid - netGiftAid);
  const totalRelief = atSource + p.totalAdditionalRelief;

  // The bar: the earnings bands, with the slices the pension and Gift Aid take out of the top.
  const bar = (() => {
    if (grossContribution + grossGiftAid <= 0 || adjustedEarnings <= 0) {
      return <div className="mb-4 flex h-10 items-center justify-center rounded-lg bg-surface-sunken text-xs text-ink-muted">Enter a contribution to see the breakdown</div>;
    }
    const bandMax = Math.max(adjustedEarnings, B1 + 5000);
    const toX = (v: number) => Math.min(100, (v / bandMax) * 100);
    const hatch = (a: string, b: string) => `repeating-linear-gradient(45deg,${a} 0,${a} 1.5px,transparent 0,transparent 4px),${b}`;
    return (
      <div className="mb-4">
        <div className="relative h-10 overflow-hidden rounded-lg bg-[#f0efeb]">
          {[
            { lo: B0, hi: B1, bg: '#dde8e2' },
            { lo: B1, hi: B2, bg: '#b8d4c4' },
            { lo: B2, hi: B3, bg: '#9cbfac' },
            { lo: B3, hi: bandMax, bg: '#7daa93' },
          ].filter((b) => b.lo < adjustedEarnings).map((b) => (
            <div key={b.lo} className="absolute top-0 h-full" style={{ left: `${toX(b.lo)}%`, width: `${toX(Math.min(b.hi, adjustedEarnings)) - toX(b.lo)}%`, background: b.bg }} />
          ))}
          {grossContribution > 0 && (
            <div className="absolute top-0 h-full" style={{ left: `${toX(adjustedEarnings - grossContribution)}%`, width: `${toX(adjustedEarnings) - toX(adjustedEarnings - grossContribution)}%`, background: hatch('#e8a87c', '#f5ddc8') }} />
          )}
          {grossGiftAid > 0 && (
            <div className="absolute top-0 h-full" style={{ left: `${toX(effectiveEarnings)}%`, width: `${toX(adjustedEarnings - grossContribution) - toX(effectiveEarnings)}%`, background: hatch('#4a90a4', '#b8d9e3') }} />
          )}
          {psaExempt > 0 && (
            <div className="absolute top-0 h-full" style={{ left: `${toX(Math.max(0, effectiveEarnings - psaExempt))}%`, width: `${toX(effectiveEarnings) - toX(Math.max(0, effectiveEarnings - psaExempt))}%`, background: hatch('#9b7fd4', '#e4dcf5') }} />
          )}
        </div>
        {/* thresholds on one line, the earnings total on the next, so they can't overlap in a narrow card */}
        <div className="relative mt-1 h-4 tabular-nums">
          {[B0, B1, B2].filter((b) => b < adjustedEarnings && toX(adjustedEarnings) - toX(b) > 18).map((b) => (
            <span key={b} className="absolute -translate-x-1/2 text-[10px] text-ink-muted" style={{ left: `${toX(b)}%` }}>{money(b)}</span>
          ))}
        </div>
        <p className="text-right text-[10px] font-medium tabular-nums">{money(adjustedEarnings)}</p>
      </div>
    );
  })();

  // Non-dividend and dividend relief, broken out so it's clear which layer of the
  // income moved bands (see packages/core/src/taxEngine.ts for atTop/atBottom):
  // before is tax at adjusted earnings, after is tax with both pension and Gift Aid extending the bands, drawn as if
  // they'd come off the income (FAT-164).
  const breakdown = (() => {
    if (grossContribution + grossGiftAid <= 0) return null;
    const before = p.pensionAdditionalRelief.atTop;
    const after = asIfIncomeReduced(p.giftAidAdditionalRelief.atBottom, grossContribution + grossGiftAid);
    const beforeTaxable = before.nonDivBands.reduce((sum, b) => sum + b.amount, 0);
    const afterTaxable = after.taxableIncome;
    const divReliefTotal = p.pensionAdditionalRelief.divRelief + p.giftAidAdditionalRelief.divRelief;
    const rows = [
      { label: `Higher rate ${TR_B + TR_H}% (${TR_H}%)`, amount: p.combinedBands.fromHigher, relief: p.combinedBands.fromHigher * (TR_H / 100) },
      { label: `Basic rate ${TR_B}% (0%)`, amount: p.combinedBands.fromBasic, relief: 0 },
      { label: `PA taper ${TR_B + TR_60}% (${TR_60}%)`, amount: p.combinedBands.from60, relief: p.combinedBands.from60 * (TR_60 / 100) },
      { label: `Additional ${TR_B + TR_A}% (${TR_A}%)`, amount: p.combinedBands.fromAdditional, relief: p.combinedBands.fromAdditional * (TR_A / 100) },
    ].filter((r) => r.amount > 0);

    const divColor = (label: string) => label === 'Ordinary dividend rate' ? '#8fbcdb' : label === 'Upper dividend rate' ? '#4a86ad' : label === 'Additional dividend rate' ? '#245a7d' : '#e8e7e0';
    const domain = Math.max(before.totalAllSources, 1);
    const px = (v: number) => Math.min(100, Math.max(0, (v / domain) * 100));
    const miniBar = (r: typeof before, nonDivGross: number) => (
      <div className="relative h-5 overflow-hidden rounded bg-[#f0efeb]">
        <div className="absolute top-0 h-full bg-[#dcdcd6]" style={{ left: 0, width: `${px(nonDivGross)}%` }} />
        {r.divBands.filter((b) => b.rate > 0 && b.amount > 0).map((b) => (
          <div key={b.label} className="absolute top-0 h-full" style={{ left: `${px(b.from)}%`, width: `${px(b.to) - px(b.from)}%`, background: divColor(b.label) }} />
        ))}
      </div>
    );

    return (
      <div className="mb-3">
        <SubHeading>From salary and other non-dividend income</SubHeading>
        {rows.length === 0 ? (
          <p className="text-xs leading-relaxed text-ink-muted">
            Taxable income stays within the same rate band before and after this contribution ({money(beforeTaxable)} → {money(afterTaxable)}): no additional relief from this part,
            only the {TR_B}% already given at source.
          </p>
        ) : (
          <>
            <p className="mb-1 text-xs text-ink-muted">Taxable income: {money(beforeTaxable)} → {money(afterTaxable)}</p>
            {rows.map((r) => (
              <Line key={r.label} label={<>From {r.label} <span className="text-ink-muted">on {money(r.amount)}</span></>} value={r.relief > 0 ? `+${money(r.relief)}` : '—'} valueClass="text-brand" />
            ))}
          </>
        )}
        {dividendIncome > 0 && (
          <>
            <SubHeading>From dividends moving tax bands</SubHeading>
            <p className="mb-2 text-xs leading-relaxed text-ink-muted">
              Your contribution doesn’t reduce your dividends, but as dividends are taxed last, on top of everything else, it lowers where they sit.
            </p>
            <p className="mb-1 text-[11px] text-ink-muted">Before</p>
            {miniBar(before, adjustedEarnings)}
            <p className="mt-2 mb-1 text-[11px] text-ink-muted">After</p>
            {miniBar(after, effectiveEarnings)}
            <div className="mt-2">
              <Line label="Dividend tax before" value={money(before.divTax)} />
              <Line label="Dividend tax after" value={money(after.divTax)} />
              <Line total="single" label="Dividend relief" value={divReliefTotal > 0 ? `+${money(divReliefTotal)}` : '—'} valueClass={divReliefTotal > 0 ? 'text-brand' : 'text-ink-muted'} />
            </div>
            {divReliefTotal <= 0 && <p className="text-xs leading-relaxed text-ink-muted">Your dividends stayed in the same rate band before and after this contribution: no relief from this part.</p>}
          </>
        )}
      </div>
    );
  })();

  return (
    <Panel title="Tax relief on contributions" note="Pension and Gift Aid together. Each rate is the total relief; the extra above basic rate is claimed through self-assessment.">
      {bar}
      {breakdown}
      <Line label="Total gross contribution" value={money(grossContribution + grossGiftAid)} />
      <Line label="Relief at source (20%)" value={`+${money(atSource)}`} valueClass="text-brand" />
      <Line label="Claimed through self-assessment" value={`+${money(p.totalAdditionalRelief)}`} valueClass="text-brand" />
      <Line total="single" label="Total relief" value={money(totalRelief)} valueClass="text-brand" />
      {netContribution + netGiftAid > 0 && (
        <p className="text-right text-xs text-ink-muted">{pct((totalRelief / (netContribution + netGiftAid)) * 100)} effective relief rate on net contributions</p>
      )}
      {psaExempt > 0 && <Line label="Savings allowance (tax-free)" value={money(psaExempt)} />}
    </Panel>
  );
}

// ─── Annual allowance ──────────────────────────────────────────────────────

function AllowanceSummary({ p, config }: { p: PensionResult; config: TaxConfig }) {
  const used = p.totalPensionInput;
  const allowance = p.taperedAA;
  const share = allowance > 0 ? Math.min(100, (used / allowance) * 100) : 100;
  return (
    <Panel title="Annual allowance">
      <div className="mt-1.5 mb-2.5 h-2.5 overflow-hidden rounded-full bg-line-soft">
        <div className={cn('h-full', used > allowance ? 'bg-danger' : 'bg-brand')} style={{ width: `${share}%` }} />
      </div>
      <Line label={allowance < config.STANDARD_AA ? `Allowance (tapered from ${money(config.STANDARD_AA)})` : 'Allowance'} value={money(allowance)} />
      <Line label="Used (you and employer)" value={money(used)} />
      {used > allowance
        ? <Line total="single" label="Over this year’s allowance" value={money(used - allowance)} valueClass="text-danger" />
        : <Line total="single" label="Left this year" value={money(allowance - used)} />}
      {used > allowance && <p className="mt-1 text-xs text-ink-muted">Carry forward from earlier years is below.</p>}
    </Panel>
  );
}

function AllowanceDetail({ p, s, config }: { p: PensionResult; s: CalcState; config: TaxConfig }) {
  const { STANDARD_AA, TAPER_ADJUSTED, TAX_YEAR } = config;
  const { taperedAA, totalCarryForward, totalPool, totalPensionInput, cfAvailable, priorYearLabels } = p;
  const tapered = taperedAA < STANDARD_AA;
  const over = totalPensionInput > totalPool;

  // Current year first, then carry forward from the oldest year.
  let rem = totalPensionInput;
  const currentUsed = Math.min(rem, taperedAA);
  rem = Math.max(0, rem - currentUsed);
  const cfDrawdown = cfAvailable.map((avail) => {
    const u = Math.min(rem, avail);
    rem = Math.max(0, rem - u);
    return u;
  });
  const overrun = rem;
  const bars = [
    { label: TAX_YEAR, note: tapered ? 'Tapered' : 'Current year', total: taperedAA, used: currentUsed, current: true },
    ...priorYearLabels.map((label, i) => ({ label, note: `Carry forward${cfAvailable[i] === 0 ? ' (none)' : ''}`, total: cfAvailable[i], used: cfDrawdown[i], current: false })),
  ];

  return (
    <Panel
      title="Annual allowance and carry forward"
      note={<>
        Unused allowance from the past 3 tax years can be carried forward; enter it under Carry forward on the left. The current year is used first, then the oldest year.
        {p.adjustedIncomeForTaper > TAPER_ADJUSTED && ` Adjusted income of ${money(p.adjustedIncomeForTaper)} exceeds ${money(TAPER_ADJUSTED)} — current year allowance is tapered.`}
      </>}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={cn('rounded-xl border p-4', tapered ? 'border-warn-line bg-warn-soft' : 'border-brand-line bg-brand-soft')}>
          <p className="text-[11px] tracking-[.06em] text-ink-muted uppercase">{TAX_YEAR} allowance</p>
          <p className="text-xl font-semibold tabular-nums">{money(taperedAA)}</p>
          <p className="text-xs text-ink-muted">{tapered ? `Tapered from ${money(STANDARD_AA)}` : 'Standard allowance'}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface-muted p-4">
          <p className="text-[11px] tracking-[.06em] text-ink-muted uppercase">Carry forward available</p>
          <p className="text-xl font-semibold tabular-nums">{money(totalCarryForward)}</p>
          <p className="text-xs text-ink-muted">From the previous 3 years</p>
        </div>
        <div className={cn('rounded-xl border p-4', over ? 'border-danger-line bg-danger-soft' : 'border-line bg-surface-muted')}>
          <p className="text-[11px] tracking-[.06em] text-ink-muted uppercase">Total pool</p>
          <p className={cn('text-xl font-semibold tabular-nums', over && 'text-danger')}>{money(totalPool)}</p>
          <p className={cn('text-xs', over ? 'text-danger' : 'text-ink-muted')}>{over ? `Exceeded by ${money(totalPensionInput - totalPool)}` : `${money(Math.max(0, totalPool - totalPensionInput))} remaining`}</p>
        </div>
      </div>

      {tapered && (
        <Callout tone="warn">
          <p className="font-semibold">Annual allowance tapered: adjusted income exceeds {money(TAPER_ADJUSTED)}</p>
          <p>Threshold income: {money(p.thresholdIncome)} · Adjusted income: {money(p.adjustedIncomeForTaper)}</p>
          <p>Reduction: {money(Math.floor((p.adjustedIncomeForTaper - TAPER_ADJUSTED) / 2))} (£1 for every £2 above {money(TAPER_ADJUSTED)})</p>
        </Callout>
      )}

      <table className="mt-4 w-full border-collapse text-[13px] tabular-nums">
        <thead>
          <tr className="text-xs text-ink-muted">
            <th className="px-3 py-2 text-left font-medium">Tax year</th>
            <th className="px-3 py-2 text-right font-medium">Annual allowance</th>
            <th className="px-3 py-2 text-right font-medium">Contributions used</th>
            <th className="px-3 py-2 text-right font-medium">Carry forward</th>
          </tr>
        </thead>
        <tbody>
          {priorYearLabels.map((label, i) => (
            <tr key={label} className="border-t border-line-soft">
              <td className="px-3 py-2">{label}</td>
              <td className="px-3 py-2 text-right">{money(s.carryForward[i].allowance)}</td>
              <td className="px-3 py-2 text-right">{money(s.carryForward[i].used)}</td>
              <td className={cn('px-3 py-2 text-right', cfAvailable[i] > 0 ? 'font-medium text-brand' : 'text-ink-muted')}>{cfAvailable[i] > 0 ? money(cfAvailable[i]) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <SubHeading>Usage this year</SubHeading>
      <p className="mb-3 text-xs text-ink-muted">Total pension input: <strong className="text-ink">{money(totalPensionInput)}</strong>.</p>
      <div className="space-y-3">
        {bars.map((bar) => (
          <div key={bar.label} className="flex items-center gap-3">
            <div className="w-20 shrink-0 text-right">
              <p className="text-xs font-semibold">{bar.label}</p>
              <p className="text-[11px] text-ink-muted">{bar.note}</p>
            </div>
            <div className="flex-1">
              {bar.total > 0 ? (
                <div className="flex h-8 overflow-hidden rounded-lg bg-line-soft">
                  {bar.used > 0 && <div className={cn('h-full', bar.current ? 'bg-brand' : 'bg-[#4a7a5e]')} style={{ width: `${Math.min(100, (bar.used / bar.total) * 100)}%` }} />}
                </div>
              ) : (
                <div className="flex h-8 items-center rounded-lg bg-surface-muted px-3 text-[11px] text-ink-muted">No carry forward available</div>
              )}
            </div>
            <div className="w-44 shrink-0 text-right tabular-nums">
              {bar.total > 0 ? (
                <>
                  <p className="text-xs font-semibold">{money(bar.used)} / {money(bar.total)}</p>
                  {bar.used < bar.total ? <p className="text-[11px] text-brand">{money(bar.total - bar.used)} remaining</p> : <p className="text-[11px] text-ink-muted">Fully used</p>}
                </>
              ) : <p className="text-xs text-ink-muted">—</p>}
            </div>
          </div>
        ))}
      </div>
      {overrun > 0 && (
        <Callout tone="danger">Total pension input of {money(totalPensionInput)} exceeds the available pool of {money(totalPool)} by {money(overrun)}. A tax charge may apply.</Callout>
      )}
      <div className="mt-3 flex gap-6 border-t border-line pt-3 text-xs text-ink-muted tabular-nums">
        <span><strong className="text-ink">{money(totalPool)}</strong> total pool</span>
        <span><strong className="text-ink">{money(Math.min(totalPensionInput, totalPool))}</strong> used</span>
        <span><strong className="text-brand">{money(Math.max(0, totalPool - totalPensionInput))}</strong> remaining</span>
      </div>
    </Panel>
  );
}

// ─── Student loan impact ───────────────────────────────────────────────────

function StudentLoanImpact({ p, s, config }: { p: PensionResult; s: CalcState; config: TaxConfig }) {
  const { SL_UNEARNED_THRESHOLD } = config;
  const { savingsInterest, rentalProfit, dividendIncome, salarySacrifice } = s;
  const { studentLoan, totalAdditionalRelief, slThreshold, slRate, slPlanLabel, studentLoanIncome, unearnedIncome } = p;
  return (
    <Panel title="Student loan impact" note="How your pension contribution and Gift Aid reduce the cost of your student loan.">
      {unearnedIncome > 0 && (
        <div className="mb-2 text-xs leading-relaxed text-ink-muted">
          <p>
            {unearnedIncome > SL_UNEARNED_THRESHOLD
              ? `Unearned income of ${money(unearnedIncome)} is included in full (exceeds the ${money(SL_UNEARNED_THRESHOLD)} unearned income threshold).`
              : `Unearned income of ${money(unearnedIncome)} is excluded (at or below the ${money(SL_UNEARNED_THRESHOLD)} unearned income threshold).`}
          </p>
          {savingsInterest > 0 && <p className="pl-3">· Savings interest: {money(savingsInterest)}</p>}
          {rentalProfit > 0 && <p className="pl-3">· Rental profit: {money(rentalProfit)}</p>}
          {dividendIncome > 0 && <p className="pl-3">· Dividend income: {money(dividendIncome)}</p>}
        </div>
      )}
      <Line label={`Threshold (${slPlanLabel})`} value={money(slThreshold)} />
      <Line label={salarySacrifice > 0 ? 'Adjusted earnings' : 'Total earnings'} value={money(studentLoanIncome)} />
      <Line label="Earnings above threshold" value={money(Math.max(0, studentLoanIncome - slThreshold))} muted={studentLoanIncome <= slThreshold} />
      <Line label={`Repayment (${slRate}%)`} value={money(studentLoan)} total="single" />
      {studentLoan > 0 && (
        <>
          <Line label="Additional relief generated" value={`+${money(totalAdditionalRelief)}`} valueClass="text-brand" />
          <Line label="Student loan after relief" value={money(Math.max(0, studentLoan - totalAdditionalRelief))} total="single" />
        </>
      )}
      {studentLoan > 0 && totalAdditionalRelief >= studentLoan && (
        <Callout tone="good">Your additional tax relief of {money(totalAdditionalRelief)} fully covers your student loan repayment of {money(studentLoan)}.</Callout>
      )}
      {studentLoan > 0 && totalAdditionalRelief < studentLoan && p.studentLoanFullyOffsettable && (
        <Callout tone="warn">
          Increase net pension to {money(p.recommendedNet)} (gross: {money(p.recommendedGross)}) to generate {money(studentLoan)} in additional relief — fully covering your student loan.
        </Callout>
      )}
      {studentLoan > 0 && !p.studentLoanFullyOffsettable && (
        <Callout tone="warn">
          This can’t be fully offset through pension contributions alone. The maximum additional relief achievable is {money(p.maxRelief)} (at a {money(p.recommendedNet)} net contribution,
          gross: {money(p.recommendedGross)}), leaving {money(studentLoan - p.maxRelief)} of your student loan uncovered.
        </Callout>
      )}
      {studentLoan === 0 && <p className="py-3 text-center text-xs text-ink-muted">No student loan repayment at current earnings.</p>}
    </Panel>
  );
}

// ─── Take-home pay ─────────────────────────────────────────────────────────

function Step({ label, value, sign, indent }: { label: string; value: number; sign: '+' | '−'; indent?: boolean }) {
  if (value === 0) return null;
  return (
    <div className={cn('flex items-baseline justify-between gap-3 border-b border-line-soft py-1.5 text-sm tabular-nums', indent && 'pl-4 text-ink-muted')}>
      <span>{label}</span>
      <span className={sign === '+' ? 'text-brand' : 'text-danger'}>{sign}{money(value)}</span>
    </div>
  );
}

function Bucket({ label, detail, value, share, className }: { label: string; detail?: string; value: number; share: number; className: string }) {
  if (value <= 0) return null;
  return (
    <div className={cn('flex items-center justify-between rounded-xl px-4 py-3', className)}>
      <div>
        <p className="text-sm font-semibold">{label}</p>
        {detail && <p className="mt-0.5 text-[11px] opacity-75">{detail}</p>}
      </div>
      <div className="text-right tabular-nums">
        <p className="text-xl font-semibold">{money(value)}</p>
        <p className="text-[11px] opacity-75">{share.toFixed(1)}% of earnings</p>
      </div>
    </div>
  );
}

function TakeHome({ p, s }: { p: PensionResult; s: CalcState }) {
  const { netContribution, netGiftAid, salarySacrifice, employerContribution, dividendIncome } = s;
  const { totalIncome, takeHomePay, grossContribution, grossGiftAid, totalAdditionalRelief, noContribTakeHome, totalRelief } = p;
  const taxAndNI = p.grossIncomeTax + p.grossDividendTax - totalAdditionalRelief + p.totalNI;
  const anyContribution = netContribution > 0 || netGiftAid > 0 || salarySacrifice > 0 || employerContribution > 0;
  return (
    <Panel title="Take-home pay summary" note="The year’s position after tax, contributions and the self-assessment refund. Income tax is on gross earnings; the refund returns the additional relief.">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          <Step label="Total earnings" value={p.totalEarnings} sign="+" />
          {dividendIncome > 0 && <Step label="Dividend income" value={dividendIncome} sign="+" />}
          {salarySacrifice > 0 && <Step label="Salary sacrifice (pension)" value={salarySacrifice} sign="−" />}
          <Step label="Income tax (PAYE)" value={p.grossIncomeTax} sign="−" />
          {p.grossDividendTax > 0 && <Step label="Dividend tax" value={p.grossDividendTax} sign="−" />}
          {p.class1NI > 0 && <Step label="NI Class 1, employed (PAYE)" value={p.class1NI} sign="−" indent />}
          {p.class4NI > 0 && <Step label="NI Class 4, self-employed (self-assessment)" value={p.class4NI} sign="−" indent />}
          <Step label={`Student loan (${p.slPlanLabel})`} value={p.studentLoan} sign="−" />
          <Step label="Net pension contribution" value={netContribution} sign="−" />
          {netGiftAid > 0 && <Step label="Net Gift Aid donation" value={netGiftAid} sign="−" />}
          {totalAdditionalRelief > 0 && <Step label="Refund through self-assessment" value={totalAdditionalRelief} sign="+" />}
          <div className="mt-2 flex items-baseline justify-between border-t-2 border-line pt-2">
            <span className="text-sm font-semibold">In your bank</span>
            <span className="text-2xl font-semibold tabular-nums">{money(takeHomePay)}</span>
          </div>
        </div>
        <div className="flex flex-col gap-2.5">
          <SubHeading>Where your earnings go</SubHeading>
          <Bucket label="In your bank" value={takeHomePay} share={(takeHomePay / totalIncome) * 100} className="bg-ink text-white" />
          <Bucket
            label="Pension pot (gross)" detail={salarySacrifice > 0 ? 'personal + salary sacrifice' : 'inc. 20% basic rate top-up from HMRC'}
            value={grossContribution + salarySacrifice} share={((grossContribution + salarySacrifice) / Math.max(1, totalIncome)) * 100} className="bg-brand text-white"
          />
          {employerContribution > 0 && (
            <Bucket label="Employer pension" detail="not from your earnings" value={employerContribution} share={(employerContribution / Math.max(1, totalIncome)) * 100} className="bg-[#2a6e50] text-white" />
          )}
          {grossGiftAid > 0 && (
            <Bucket label="Charity (gross)" detail="inc. 20% Gift Aid top-up from HMRC" value={grossGiftAid} share={(grossGiftAid / totalIncome) * 100} className="bg-[#e8eef8] text-ink" />
          )}
          <Bucket label="Tax and NI" detail="income tax + dividend tax (net of relief) + NI" value={taxAndNI} share={(taxAndNI / totalIncome) * 100} className="bg-surface-sunken text-ink" />
          <Bucket label={`Student loan (${p.slPlanLabel})`} value={p.studentLoan} share={(p.studentLoan / totalIncome) * 100} className="bg-surface-sunken text-ink" />
        </div>
      </div>

      {anyContribution && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="text-sm font-semibold">Impact of contributions</h3>
          <p className="mb-4 text-[13px] text-ink-muted">How the overall position compares with making no pension or Gift Aid contributions.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface-muted p-4">
              <p className="mb-2 text-[11px] tracking-[.06em] text-ink-muted uppercase">Without contributions</p>
              <Line label="In bank" value={money(noContribTakeHome)} />
              <Line label="Pension pot" value="£0" muted />
              <Line label="Charity" value="£0" muted />
              <Line total="single" label="Total wealth" value={money(p.noContribTotal)} />
            </div>
            <div className="rounded-xl border border-brand-line bg-brand-soft p-4">
              <p className="mb-2 text-[11px] tracking-[.06em] text-brand uppercase">With contributions</p>
              <Line label="In bank" value={money(takeHomePay)} />
              <Line label="Pension pot (gross)" value={money(grossContribution)} />
              {grossGiftAid > 0 && <Line label="Charity (gross)" value={money(grossGiftAid)} />}
              <Line total="single" label="Total wealth" value={money(p.withContribTotal)} />
            </div>
            <div className="rounded-xl border border-line p-4">
              <p className="mb-2 text-[11px] tracking-[.06em] text-ink-muted uppercase">Difference</p>
              {/* rounded before the sign is dropped, as the old page did: −£1,567.50 shows as −£1,567 */}
              <Line label="Bank impact" value={`${takeHomePay - noContribTakeHome >= 0 ? '+' : '−'}${money(Math.abs(Math.round(takeHomePay - noContribTakeHome)))}`} valueClass={takeHomePay - noContribTakeHome >= 0 ? 'text-brand' : 'text-danger'} />
              <Line label="Pension gained (gross)" value={`+${money(grossContribution)}`} valueClass="text-brand" />
              {grossGiftAid > 0 && <Line label="Charity (gross)" value={`+${money(grossGiftAid)}`} valueClass="text-brand" />}
              <Line total="single" label="Net gain" value={`+${money(totalRelief)}`} valueClass="text-brand" />
              <p className="text-right text-[11px] text-ink-muted">government top-ups on contributions</p>
            </div>
          </div>
          {totalRelief > 0 && (
            <p className="mt-3 rounded-xl bg-surface-muted px-4 py-3 text-[13px] leading-relaxed text-ink-2">
              By contributing {money(netContribution + netGiftAid)} net ({money(grossContribution + grossGiftAid)} gross), your total wealth is{' '}
              <strong className="text-brand">{money(totalRelief)} higher</strong> than with no contributions. The extra {money(totalRelief)} comes entirely from government tax relief:{' '}
              {money((grossContribution - netContribution) + (grossGiftAid - netGiftAid))} added at source
              {totalAdditionalRelief > 0 && <> and {money(totalAdditionalRelief)} returned through self-assessment</>}.
              {' '}Your bank balance is {money(Math.abs(takeHomePay - noContribTakeHome))} {takeHomePay < noContribTakeHome ? 'lower' : 'higher'}, but your pension pot is {money(grossContribution)} larger.
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

// ─── Contribution planner ──────────────────────────────────────────────────

const pill = (on: boolean) => cn('rounded-full border px-3.5 py-1.5 text-xs font-medium', on ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-ink-2 hover:border-brand hover:text-brand');
const amountClass = 'w-24 rounded-lg border border-[#d1d5db] bg-surface px-2.5 py-1.5 text-right text-sm font-semibold tabular-nums outline-none focus-visible:border-brand';

function Planner({ s, p, result }: { s: CalcState; p: PensionResult; result: ReturnType<typeof solvePensionGoal> }) {
  const goals = [
    { id: 'take-home' as const, label: 'Target take-home' },
    ...(s.hasStudentLoan ? [{ id: 'student-loan' as const, label: 'Offset student loan' }] : []),
    { id: 'max-pension' as const, label: 'Maximise pension' },
    { id: 'tax-band' as const, label: 'Hit tax threshold' },
    { id: 'savings-allowance' as const, label: 'Recoup savings allowance' },
  ];
  return (
    <Panel title="Contribution planner" note="Choose a goal and the calculator finds the pension contribution that meets it. Use this contribution puts it into the inputs.">
      <div className="mb-4 flex flex-wrap gap-2">
        {goals.map((g) => <button key={g.id} type="button" aria-pressed={s.goalMode === g.id} onClick={() => s.setGoalMode(g.id)} className={pill(s.goalMode === g.id)}>{g.label}</button>)}
      </div>

      {s.goalMode === 'take-home' && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          <span>I need at least £</span>
          <FormattedNumberInput ariaLabel="Take-home a month" value={s.goalTargetMonthly} onChange={s.setGoalTargetMonthly} step={100} className={amountClass} />
          <span>a month in my bank · maximise pension with the rest</span>
        </div>
      )}
      {s.goalMode === 'student-loan' && (
        <p className="mb-4 rounded-xl bg-surface-muted px-4 py-3 text-[13px] leading-relaxed text-ink-2">
          Find the pension contribution where the self-assessment refund fully offsets the student loan repayment of <strong>{money(p.studentLoan)}</strong> a year.
          The loan is still repaid through PAYE, but the refund covers it.
        </p>
      )}
      {s.goalMode === 'max-pension' && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          <span>Keep at least £</span>
          <FormattedNumberInput ariaLabel="Keep a month" value={s.goalFloorMonthly} onChange={s.setGoalFloorMonthly} step={100} className={amountClass} />
          <span>a month in my bank · contribute everything else to the pension</span>
        </div>
      )}
      {s.goalMode === 'tax-band' && (
        <div className="mb-4">
          {result.taxBandOptions.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {result.taxBandOptions.map((opt, i) => <button key={i} type="button" aria-pressed={s.goalTaxBandIdx === i} onClick={() => s.setGoalTaxBandIdx(i)} className={pill(s.goalTaxBandIdx === i)}>{opt.label}</button>)}
            </div>
          ) : <p className="text-[13px] text-ink-muted">Threshold options appear once earnings are entered.</p>}
        </div>
      )}
      {s.goalMode === 'savings-allowance' && (
        <div className="mb-4">
          {s.savingsInterest <= 0 ? (
            <p className="text-[13px] text-ink-muted">Enter some savings interest to see Personal Savings Allowance options.</p>
          ) : result.psaOptions.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {result.psaOptions.map((opt, i) => <button key={i} type="button" aria-pressed={s.goalPsaIdx === i} onClick={() => s.setGoalPsaIdx(i)} className={pill(s.goalPsaIdx === i)}>{opt.label}</button>)}
            </div>
          ) : <p className="text-[13px] text-ink-muted">You already get the maximum Personal Savings Allowance at your income level.</p>}
        </div>
      )}

      {result.infeasible ? (
        <Callout tone="warn">{result.message}</Callout>
      ) : (
        <div className="rounded-2xl border border-brand-line bg-brand-soft p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-1.5 text-[11px] tracking-[.06em] text-brand uppercase">Recommended contribution</p>
              <p className="flex flex-wrap items-baseline gap-x-3 tabular-nums text-brand">
                <span><span className="text-2xl font-semibold">{money(result.nc)}</span> <span className="text-xs">net a year</span></span>
                <span aria-hidden="true">→</span>
                <span><span className="text-xl font-semibold">{money(result.gc)}</span> <span className="text-xs">gross (with the basic-rate top-up)</span></span>
              </p>
            </div>
            <button type="button" onClick={() => s.setNetContribution(Math.round(result.nc))} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover">
              Use this contribution
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MiniFigure label="Projected take-home" value={money(result.projectedTakeHome)} detail={`${money(result.projectedTakeHome / 12)} a month`} />
            <MiniFigure label="Self-assessment refund" value={money(result.projectedAdditionalRelief)} detail="the additional relief" />
            <MiniFigure label="Total government top-up" value={money((result.gc - result.nc) + result.projectedAdditionalRelief)} detail="basic-rate relief + refund" />
          </div>
          {result.exceedsAllowance && (
            <Callout tone="warn">
              A gross contribution of {money(result.gc)} exceeds the standard annual allowance (£60,000). The client would need enough carry forward, or a higher allowance, to avoid a tax charge.
            </Callout>
          )}
          {result.partialNote && <Callout tone="warn">{result.partialNote}</Callout>}
        </div>
      )}
    </Panel>
  );
}

function MiniFigure({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-white/60 p-3">
      <p className="mb-1 text-[11px] text-brand">{label}</p>
      <p className="text-sm font-semibold tabular-nums text-brand">{value}</p>
      <p className="mt-0.5 text-[11px] tabular-nums text-brand">{detail}</p>
    </div>
  );
}

// ─── Compare contributions ─────────────────────────────────────────────────

function Compare({ s, results }: { s: CalcState; results: ReturnType<typeof compareScenarios> }) {
  const { scenarios, setScenarios } = s;
  const update = (id: number, patch: Partial<(typeof scenarios)[number]>) => setScenarios((prev) => prev.map((sc) => (sc.id === id ? { ...sc, ...patch } : sc)));
  const bestWealth = Math.max(...results.map((r) => r.totalWealth));
  return (
    <Panel title="Compare contributions" note="Up to three amounts side by side. Copy from the inputs fills one in with today’s figures; Use these puts one into the inputs.">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {results.map((r) => {
          const isBest = scenarios.length > 1 && r.totalWealth === bestWealth && r.totalWealth > results.find((o) => o.id !== r.id)!.totalWealth;
          return (
            <div key={r.id} className={cn('flex flex-col gap-2 rounded-2xl border p-4', isBest ? 'border-brand-line bg-brand-soft' : 'border-line bg-surface-muted')}>
              <div className="flex items-center justify-between gap-2">
                <input
                  aria-label="Name" value={r.name} onChange={(e) => update(r.id, { name: e.target.value })}
                  className="min-w-0 flex-1 border-b border-transparent bg-transparent text-sm font-semibold outline-none hover:border-line focus:border-brand"
                />
                {isBest && <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">Best</span>}
                {scenarios.length > 1 && (
                  <button type="button" aria-label={`Remove ${r.name}`} onClick={() => setScenarios((prev) => prev.filter((sc) => sc.id !== r.id))} className="text-base text-ink-muted hover:text-danger">×</button>
                )}
              </div>
              <label className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                Net pension a year
                <FormattedNumberInput value={r.netContribution} onChange={(v) => update(r.id, { netContribution: v })} step={100} className={amountClass} />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                Net Gift Aid a year
                <FormattedNumberInput value={r.netGiftAid} onChange={(v) => update(r.id, { netGiftAid: v })} step={100} className={amountClass} />
              </label>
              <button type="button" onClick={() => update(r.id, { netContribution: s.netContribution, netGiftAid: s.netGiftAid })} className="self-start text-xs text-brand hover:underline">
                Copy from the inputs
              </button>
              <div className="border-t border-line pt-1">
                <Line label="Take-home" value={money(r.takeHome)} />
                <Line label="a month" value={money(r.takeHome / 12)} muted />
                <Line label="Pension pot (gross)" value={money(r.gc)} />
                {r.gga > 0 && <Line label="Charity (gross)" value={money(r.gga)} />}
                <Line label="Self-assessment refund" value={money(r.tar)} />
                <Line label="Government top-up" value={`+${money(r.govTopUp)}`} valueClass="text-brand" />
                <Line total="single" label="Total wealth" value={money(r.totalWealth)} />
              </div>
              <button
                type="button" onClick={() => { s.setNetContribution(r.netContribution); s.setNetGiftAid(r.netGiftAid); }}
                className="mt-auto rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white hover:bg-ink-2"
              >
                Use these
              </button>
            </div>
          );
        })}
        {scenarios.length < 3 && (
          <button
            type="button"
            onClick={() => {
              const letter = String.fromCharCode(64 + s.nextScenarioId);
              setScenarios((prev) => [...prev, { id: s.nextScenarioId, name: `Option ${letter}`, netContribution: 0, netGiftAid: 0 }]);
              s.setNextScenarioId((v) => v + 1);
            }}
            className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-ink-muted hover:border-brand hover:text-brand"
          >
            <span className="text-2xl font-light" aria-hidden="true">+</span>
            <span className="text-xs font-medium">Add an amount</span>
          </button>
        )}
      </div>
    </Panel>
  );
}
