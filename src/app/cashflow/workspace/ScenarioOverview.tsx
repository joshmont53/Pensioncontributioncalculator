import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge, Button, cardClass, KeyFigure } from '../../kit';
import { formatPounds, formatRate } from '../../format';
import type { Basis, YearSummary } from '../projection';

// The scenario's main screen around the chart (FAT-154): headline figures for the first
// projected year, the engine's warnings tucked into a tray, and the selected year under
// the chart. Every figure comes from `yearSummary`, i.e. straight from the engine.

const basisNote = (basis: Basis) => (basis === 'real' ? 'today’s money' : 'money of each year');

/** Household income, tax and NI, net income and (later) net worth, for the first projected year. */
export function KeyFigures({ first, basis }: { first: YearSummary; basis: Basis }) {
  return (
    <section aria-label="Key figures" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile><KeyFigure label={`Household income, ${first.label}`} value={formatPounds(first.gross)} detail={`Before tax · ${basisNote(basis)}`} /></Tile>
      <Tile>
        <KeyFigure label="Tax and NI" value={formatPounds(first.tax)} detail={first.taxRate != null ? `${percent(first.taxRate)} of income` : 'No income'} />
      </Tile>
      <Tile><KeyFigure label="Net income" value={formatPounds(first.net)} detail="After tax and NI" /></Tile>
      <Tile muted><KeyFigure label="Net worth" value={<span className="text-ink-muted">Not yet</span>} detail="Arrives with assets in Phase 3" /></Tile>
    </section>
  );
}

function Tile({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <div className={`${cardClass} px-4 py-3 ${muted ? 'bg-surface-muted' : ''}`}>{children}</div>;
}

/** 0.2384 → "23.8%" (display only). */
const percent = (r: number) => formatRate(Math.round(r * 1000) / 1000);

/** What the engine left out or assumed, folded away so the chart leads. */
export function WarningsTray({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <section aria-label="Projection warnings" className="mb-5">
      <details className="rounded-xl border border-warn-line bg-warn-soft px-4 py-2.5 text-sm text-warn">
        <summary className="cursor-pointer font-medium">
          {warnings.length === 1 ? '1 thing worth checking' : `${warnings.length} things worth checking`}
          <span className="ml-2 font-normal">left out or assumed in this projection</span>
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      </details>
    </section>
  );
}

interface YearPanelProps {
  year: YearSummary;
  hasPrevious: boolean;
  hasNext: boolean;
  onStep: (by: -1 | 1) => void;
  onOpen: () => void;
}

/** The year picked on the chart: its headline figures, with a way into the full drill-down. */
export function YearPanel({ year: y, hasPrevious, hasNext, onStep, onOpen }: YearPanelProps) {
  const status = y.unfunded > 0
    ? { tone: 'danger' as const, text: `Shortfall of ${formatPounds(y.unfunded)} nothing could fund` }
    : y.drawn > 0
      ? { tone: 'warn' as const, text: `${formatPounds(y.drawn)} drawn from cash reserves` }
      : y.saved > 0
        ? { tone: 'brand' as const, text: 'Surplus saved to cash reserves' }
        : { tone: 'outline' as const, text: 'Income and outgoings balance' };
  return (
    <section aria-label={`Selected year ${y.label}`} className={`${cardClass} mt-5 p-5`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">Selected year</p>
          <h2 className="text-lg font-semibold text-ink tabular-nums">{y.label}</h2>
          {y.ages && <p className="text-xs text-ink-muted">{y.ages}</p>}
        </div>
        <Badge tone={status.tone}>{status.text}</Badge>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="secondary" aria-label="Previous year" disabled={!hasPrevious} onClick={() => onStep(-1)}><ChevronLeft className="size-4" aria-hidden /></Button>
          <Button size="sm" variant="secondary" aria-label="Next year" disabled={!hasNext} onClick={() => onStep(1)}><ChevronRight className="size-4" aria-hidden /></Button>
          <Button size="sm" onClick={onOpen}>Full drill-down</Button>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Money in" value={formatPounds(y.gross)} detail={moneyInText(y)} />
        <Figure label="Tax and NI" value={formatPounds(y.tax)} detail={[y.taxRate != null ? `${percent(y.taxRate)} of income` : 'No income', y.cgt > 0 ? `plus ${formatPounds(y.cgt)} capital gains tax` : '', y.lisaCharge > 0 ? `plus ${formatPounds(y.lisaCharge)} Lifetime ISA withdrawal charge` : ''].filter(Boolean).join('; ')} />
        <Figure label="Money out" value={<span className="text-ink-muted">Not yet</span>} detail="Spending from Phase 4" />
        <Figure label="Cash reserves at year end" value={formatPounds(y.reserves)} detail={y.saved > 0 ? `${formatPounds(y.saved)} saved this year` : y.drawn > 0 ? `${formatPounds(y.drawn)} drawn this year` : undefined} />
      </dl>
    </section>
  );
}

/** What came in besides gross income: asset sales and withdrawals, and gifts, inheritances and payouts (FAT-99). */
function moneyInText(y: YearSummary): string {
  const extra = [
    y.sales > 0 ? `${formatPounds(y.sales)} from asset sales${y.withdrawals > 0 ? ' and withdrawals' : ''}` : '',
    y.inflows > 0 ? `${formatPounds(y.inflows)} of gifts, inheritances and payouts` : '',
  ].filter(Boolean);
  return extra.length > 0 ? `Gross income, plus ${extra.join(' and ')}` : 'Gross income';
}

function Figure({ label, value, detail }: { label: string; value: ReactNode; detail?: string }) {
  return (
    <div className="rounded-lg bg-surface-muted px-3.5 py-2.5">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{value}</dd>
      {detail && <dd className="text-xs text-ink-muted">{detail}</dd>}
    </div>
  );
}
