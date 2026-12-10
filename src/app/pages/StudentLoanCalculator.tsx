import { useMemo } from 'react';
import {
  calculateStudentLoanRepayment, buildGapSeries, buildSalaryGrid, yearOneLoanRatePct as loanRateForYearOne,
  GAP_PRESETS, SALARY_GROWTH_PRESETS,
} from '@calc/core';
import { useStudentLoanState } from '../context/StudentLoanContext';
import { formatPounds } from '../format';
import { AdvancedSalaryTable } from '../components/AdvancedSalaryTable';
import { StudentLoanChart } from '../components/StudentLoanChart';
import { RateGapChart } from '../components/RateGapChart';
import { SalaryGrowthSensitivityGrid } from '../components/SalaryGrowthSensitivityGrid';
import { CalcPage, Choice, Disclosure, InputHeading, Line, MoneyField, Panel, PercentField, YearField } from '../calculators/CalcLayout';

// The student loan calculator on one page (FAT-157), as in the FAT-149 mockup:
// inputs on the left, results on the right. Every figure is the engine's
// (packages/core/src/studentLoanEngine.ts), exactly as the old results page showed it.

export default function StudentLoanCalculator() {
  const {
    loanPlan, setLoanPlan,
    startYear, setStartYear,
    graduationYear, setGraduationYear,
    annualSalary, setAnnualSalary,
    salaryGrowthRate, setSalaryGrowthRate,
    inflationRate, setInflationRate,
    savingsGrowthRate, setSavingsGrowthRate,
    debtAmount, setDebtAmount,
    lumpSumAmount, setLumpSumAmount,
    extraMonthlyReal, setExtraMonthlyReal,
    showRealTerms, setShowRealTerms,
    useAdvancedSalary, setUseAdvancedSalary,
    salaryOverrides, setSalaryOverrides,
  } = useStudentLoanState();

  const inputs = useMemo(() => ({
    loanPlan, startYear, graduationYear, annualSalary, salaryGrowthRate,
    inflationRate, savingsGrowthRate, debtAmount, lumpSumAmount, extraMonthlyReal,
    useAdvancedSalary, salaryOverrides,
  }), [loanPlan, startYear, graduationYear, annualSalary, salaryGrowthRate, inflationRate, savingsGrowthRate, debtAmount, lumpSumAmount, extraMonthlyReal, useAdvancedSalary, salaryOverrides]);

  const result = useMemo(() => calculateStudentLoanRepayment(inputs), [inputs]);
  // Sensitivity analysis lives in packages/core/src/studentLoanAnalysis.ts, shared with the mobile app.
  const gapSeries = useMemo(() => buildGapSeries(inputs, result, showRealTerms), [inputs, result, showRealTerms]);
  const salaryGrid = useMemo(() => buildSalaryGrid(inputs, result, showRealTerms), [inputs, result, showRealTerms]);
  const yearOneLoanRatePct = loanRateForYearOne(result);

  const calendarYear = (relativeYear: number) => startYear + relativeYear - 1;
  const clearedLabel = (writtenOff: boolean, clearedYear: number | null, finalDebtRemaining: number) => {
    if (writtenOff) return `Written off in ${result.writeOffYear} (${formatPounds(finalDebtRemaining)} forgiven)`;
    if (clearedYear === 0) return 'Cleared immediately';
    return `Cleared in ${calendarYear(clearedYear ?? 1)}`;
  };

  const money = showRealTerms ? 'in today’s money' : 'in future (nominal) £';
  const finalWealthInvest = showRealTerms ? result.invest.finalWealthReal : result.invest.finalWealthNominal;
  const finalWealthOverpay = showRealTerms ? result.overpay.finalWealthReal : result.overpay.finalWealthNominal;
  const finalDiff = Math.abs(finalWealthOverpay - finalWealthInvest);
  const finalLeaderLabel = result.finalLeader === 'overpay' ? 'Overpaying the loan' : result.finalLeader === 'invest' ? 'Investing the spare money' : 'Both options';
  const years = result.totalMonths / 12;

  const inputsColumn = (
    <>
      <InputHeading>Loan</InputHeading>
      <Choice label="Plan" value={loanPlan} onChange={setLoanPlan} options={[{ value: 2, label: 'Plan 2' }, { value: 5, label: 'Plan 5' }]} />
      <YearField label="Start year" hint="The tax year to start modelling from" value={startYear} onChange={setStartYear} />
      <YearField label="Graduation year" hint="Repayments start the following April" value={graduationYear} onChange={setGraduationYear} />
      <MoneyField label="Balance now" value={debtAmount} onChange={setDebtAmount} step={1000} />

      <InputHeading>Earnings and rates</InputHeading>
      <MoneyField label="Annual salary" hint="Gross salary in year 1" value={annualSalary} onChange={setAnnualSalary} step={1000} />
      <PercentField label="Salary growth" value={salaryGrowthRate} onChange={setSalaryGrowthRate} step={0.5} />
      <PercentField label="Inflation (RPI)" hint="Sets the loan interest, threshold and today’s money" value={inflationRate} onChange={setInflationRate} step={0.1} />
      <PercentField label="Savings growth" hint="If the money is invested instead" value={savingsGrowthRate} onChange={setSavingsGrowthRate} step={0.5} />

      <InputHeading>Overpaying</InputHeading>
      <MoneyField label="One-off lump sum" hint="Invested, or paid off the loan" value={lumpSumAmount} onChange={setLumpSumAmount} step={500} />
      <MoneyField label="Extra each month" hint="In today’s money; rises with inflation" value={extraMonthlyReal} onChange={setExtraMonthlyReal} step={50} />
      <Disclosure label="Salary year by year (advanced)" open={useAdvancedSalary} onToggle={() => setUseAdvancedSalary(!useAdvancedSalary)} />

      <InputHeading>Show amounts</InputHeading>
      <Choice
        label="Show amounts" value={showRealTerms ? 'real' : 'nominal'} onChange={(v) => setShowRealTerms(v === 'real')}
        options={[{ value: 'real', label: 'Today’s money' }, { value: 'nominal', label: 'Future (nominal) £' }]}
      />
      <p className="mt-4 text-xs leading-relaxed text-ink-muted">
        Plan 2 and Plan 5 only. Uses the published thresholds and interest rates (with the 6% Plan 2 cap to August 2027); the Plan 2 threshold is held to 2029/30. Later years assume your RPI figure. Interest changes each September.
      </p>
    </>
  );

  return (
    <CalcPage title="Student loan calculator" subtitle="Overpay the loan, or invest the money instead?" inputs={inputsColumn}>
      {!result.isValid ? (
        <section aria-label="Result" className="rounded-2xl bg-warn-soft px-6 py-5 text-[15px] text-warn">{result.validationMessage}</section>
      ) : (
        <div className="space-y-3.5">
          <section aria-label="Result" className="rounded-2xl bg-[#e8eef8] px-6 py-5">
            <p className="text-xs font-semibold tracking-[.06em] text-info uppercase">Result</p>
            <h2 className="my-1.5 text-2xl font-semibold">
              {result.finalLeader === 'tie'
                ? `Both options finish about level after ${years} years — the choice comes down to your appetite for risk and flexibility.`
                : <>{finalLeaderLabel} leaves you {formatPounds(finalDiff)} better off after {years} years{showRealTerms ? ' (in today’s money)' : ''}.</>}
            </h2>
            <p className="text-[15px] leading-normal text-ink-2">
              If you invest the spare money: {clearedLabel(result.invest.writtenOff, result.invest.clearedYear, result.invest.finalDebtRemaining).toLowerCase()}.
              {' '}If you overpay: {clearedLabel(result.overpay.writtenOff, result.overpay.clearedYear, result.overpay.finalDebtRemaining).toLowerCase()}.
            </p>
          </section>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            <FigureCard label="Wealth at the end if you invest" value={formatPounds(finalWealthInvest)} detail={money} />
            <FigureCard label="Wealth at the end if you overpay" value={formatPounds(finalWealthOverpay)} detail={money} />
            {result.interestSavedMeaningful ? (
              <FigureCard label="Interest saved by overpaying" value={formatPounds(result.interestSaved)} detail="Both options repay the loan in full, so this is a real saving" />
            ) : (
              <div className="rounded-[14px] border border-line px-5 py-[18px]">
                <p className="text-xs text-ink-muted">Interest saved by overpaying</p>
                <p className="mt-2 text-sm leading-snug text-ink-2">
                  Not shown: one or both options end in the loan being written off, so some of the interest charged would never be paid.
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <Panel title="Loan payoff status">
              <Line label="If you invest the spare money" value={clearedLabel(result.invest.writtenOff, result.invest.clearedYear, result.invest.finalDebtRemaining)} valueClass={result.invest.writtenOff ? 'text-warn' : 'text-brand'} />
              <Line label="Balance left at the end" value={formatPounds(result.invest.finalDebtRemaining)} />
              <Line label="If you overpay the loan" value={clearedLabel(result.overpay.writtenOff, result.overpay.clearedYear, result.overpay.finalDebtRemaining)} valueClass={result.overpay.writtenOff ? 'text-warn' : 'text-brand'} />
              <Line label="Balance left at the end" value={formatPounds(result.overpay.finalDebtRemaining)} />
              {(result.invest.writtenOff || result.overpay.writtenOff) && (
                <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
                  A written-off balance is forgiven, not repaid: overpaying a loan that would be written off anyway reduces the amount forgiven rather than saving you money.
                </p>
              )}
            </Panel>
            <Panel title="Break-even point">
              <p className="text-sm leading-relaxed text-ink-2">
                {result.crossover ? (
                  <>
                    <strong>{result.crossover.leader === 'overpay' ? 'Investing' : 'Overpaying'}</strong> leads until{' '}
                    <strong>{calendarYear(result.crossover.year)}</strong>, then{' '}
                    <strong>{result.crossover.leader === 'overpay' ? 'overpaying' : 'investing'}</strong> takes over and stays ahead for the rest of the term.
                  </>
                ) : result.finalLeader === 'tie'
                  ? 'Neither option takes a lasting lead over the modelled term.'
                  : `${finalLeaderLabel} leads for the entire modelled term — no crossover point.`}
              </p>
            </Panel>
          </div>

          {useAdvancedSalary && (
            <Panel
              title="Salary year by year"
              note={<>
                Edit any year to pin it to an exact salary. Later years without their own figure grow at the salary growth rate from that point on.
                Use “Reset” to let a year go back to the calculated figure. Figures here are {showRealTerms ? 'in today’s money' : 'nominal (future) £'}.
              </>}
            >
              <AdvancedSalaryTable
                startYear={startYear}
                salaryByYear={result.salaryByYear}
                annualSalary={annualSalary}
                setAnnualSalary={setAnnualSalary}
                salaryOverrides={salaryOverrides}
                setSalaryOverrides={setSalaryOverrides}
                showRealTerms={showRealTerms}
                inflationRate={inflationRate}
              />
            </Panel>
          )}

          <Panel title="Wealth over time" note={`What each option leaves you with, ${money}.`}>
            <StudentLoanChart
              monthly={result.monthly} showRealTerms={showRealTerms} crossover={result.crossover}
              investClearedMonth={result.invest.writtenOff ? null : result.invest.clearedMonth}
              overpayClearedMonth={result.overpay.writtenOff ? null : result.overpay.clearedMonth}
            />
          </Panel>

          <Panel title="Year by year" note={`Wealth is ${money}.`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-[13px] tabular-nums">
                <thead>
                  <tr className="text-xs text-ink-muted">
                    <th className="px-3 py-2 text-left font-medium">Year</th>
                    <th className="px-3 py-2 text-right font-medium">Salary</th>
                    <th className="px-3 py-2 text-right font-medium">Interest from September</th>
                    <th className="px-3 py-2 text-right font-medium">Repayment a month</th>
                    <th className="px-3 py-2 text-right font-medium">Extra a month</th>
                    <th className="px-3 py-2 text-right font-medium">Owed (invest)</th>
                    <th className="px-3 py-2 text-right font-medium">Owed (overpay)</th>
                    <th className="px-3 py-2 text-right font-medium">Wealth (invest)</th>
                    <th className="px-3 py-2 text-right font-medium">Wealth (overpay)</th>
                  </tr>
                </thead>
                <tbody>
                  {result.yearly.map((row) => (
                    <tr key={row.year} className="border-t border-line-soft">
                      <td className="px-3 py-2 text-left">{calendarYear(row.year)}</td>
                      <td className="px-3 py-2 text-right">{formatPounds(row.annualSalary)}</td>
                      <td className="px-3 py-2 text-right">{row.loanInterestRatePct.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right">{formatPounds(row.baseMonthlyRepayment)}</td>
                      <td className="px-3 py-2 text-right">{formatPounds(row.extraMonthly)}</td>
                      <td className="px-3 py-2 text-right">{formatPounds(row.investDebtRemaining)}</td>
                      <td className="px-3 py-2 text-right">{formatPounds(row.overpayDebtRemaining)}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatPounds(showRealTerms ? row.investWealthReal : row.investWealthNominal)}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatPounds(showRealTerms ? row.overpayWealthReal : row.overpayWealthNominal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            title="How much does the growth-rate gap matter?"
            note={<>
              The growth-rate gap is your assumed investment growth minus the loan’s own interest rate. The loan’s year-1 rate here is{' '}
              <strong>{yearOneLoanRatePct.toFixed(2)}%</strong>, so the “+4%” line assumes investments growing at{' '}
              <strong>{(yearOneLoanRatePct + 4).toFixed(2)}%</strong> a year, and “−2%” assumes <strong>{(yearOneLoanRatePct - 2).toFixed(2)}%</strong>.
              Each line keeps everything else as you entered it; the dashed line is your inputs. Above zero, investing is ahead; below zero, overpaying is.
              Orange lines favour overpaying, green lines investing, grey (0%) is level; the dots mark where a line crosses £0.
            </>}
          >
            <RateGapChart series={gapSeries} totalMonths={result.totalMonths} />
          </Panel>

          <Panel
            title="Does salary growth change the picture?"
            note="Salary growth mainly changes how fast the loan clears, not the race between the rates, so it matters less than the growth-rate gap. Each cell is the final advantage at the end of the term."
          >
            {salaryGrid && (
              <SalaryGrowthSensitivityGrid
                rowPcts={SALARY_GROWTH_PRESETS}
                colPcts={GAP_PRESETS}
                cells={salaryGrid.cells}
                yourSalaryGrowthPct={salaryGrid.yourSalaryGrowthPct}
                yourGapPct={salaryGrid.yourGapPct}
                yourAdvantage={salaryGrid.yourAdvantage}
              />
            )}
          </Panel>
        </div>
      )}
    </CalcPage>
  );
}

function FigureCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-[14px] border border-line px-5 py-[18px]">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-[13px] text-ink-muted">{detail}</p>
    </div>
  );
}
