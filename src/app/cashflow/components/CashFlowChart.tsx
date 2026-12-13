import { useEffect, useRef, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis, type LineProps } from 'recharts';
import { taxYearLabel } from '@calc/core/cashflow';
import { Button, cardClass, color, DataTable, SegmentedControl, Td, Th, Tr } from '../../kit';
import { formatPounds, formatPoundsShort } from '../../format';
import type { Basis, ChartRow, LifeEvent } from '../projection';

// Colours checked with the dataviz palette validator (lightness, chroma, colour-blind separation).
// Orange is under 3:1 against white, so every figure is also in the tooltip and the table.
const NET_COLOR = color.seriesNet;
const TAX_COLOR = color.seriesTax;
/** Asset sales (investments and property) and bond withdrawals: capital, stacked on net income but outside gross and net (FAT-89). */
const SALES_COLOR = color.seriesCapital;
/** Gifts, inheritances and protection payouts: capital too, stacked above the sales (FAT-99). */
const INFLOW_COLOR = color.seriesInflow;
const INFLOW_LABEL = 'Gifts, inheritances and payouts';
/** Drawn from the cash reserves to fund a shortfall (FAT-105): grey hatching, as on the CashFlow board. */
const DRAWN_GREY = '#9CA3AF';
const DRAWN_BACK = '#E5E7EB';
const DRAWN_SWATCH = `repeating-linear-gradient(135deg,${DRAWN_GREY} 0 2px,#E5E7EB 2px 5px)`;
/** The shortfall nothing could fund, in red, as on the board. */
const UNFUNDED_COLOR = '#DC2626';
/** The line for spending and tax, in ink, as on the board. */
const SPEND_COLOR = color.ink;
const AXIS_TEXT = color.inkMuted;

/** Simple shows money in as one block and the shortfall in red; Detailed splits money in by where it came from. */
type Detail = 'simple' | 'detailed';
/** Simple's one colour for money in. */
const SIMPLE_COLOR = color.seriesNet;

/**
 * The spending and tax line as a flat step across each column: each point is drawn from the left edge of its column to
 * the right, then straight up or down to the next. A d3 curve: Recharts gives it each column's centre.
 */
const columnSteps = ((context: { moveTo: (x: number, y: number) => void; lineTo: (x: number, y: number) => void }) => {
  let points: [number, number][] = [];
  return {
    areaStart() {},
    areaEnd() {},
    lineStart() { points = []; },
    point(x: number, y: number) { points.push([+x, +y]); },
    lineEnd() {
      // the columns are evenly spaced, so half the gap between centres reaches each column's edges
      const half = points.length > 1 ? (points[1][0] - points[0][0]) / 2 : 0;
      points.forEach(([x, y], i) => {
        if (i === 0) context.moveTo(x - half, y);
        else context.lineTo(x - half, y);
        context.lineTo(x + half, y);
      });
    },
  };
}) as unknown as LineProps['type'];
const SELECTED_TEXT = color.ink;

// The plot area's insets inside the chart (the y-axis on the left, margin on the right),
// so the age rows and life events under it line up with the bars.
const PLOT_LEFT = 56;
const PLOT_RIGHT = 28;

/** Client colours for the age rows, by order (as in the prototype). */
const PERSON_INK = ['#185FA5', '#3B6D11'];

/** One client's age in each projected year (null once they've died), for the rows under the axis. */
export interface AgeRow {
  personId: string;
  name: string;
  ages: (number | null)[];
  /** "to age 95 · final year 2075/76" */
  note: string;
}

interface Props {
  /** Rows for each basis, so the toggle doesn't re-run the engine. */
  rows: Record<Basis, ChartRow[]>;
  firstYear: number;
  selectedYear: number | null;
  onSelectYear: (year: number) => void;
  basis: Basis;
  /** Shown here only if given; the workspace puts the toggle in its header. */
  onBasisChange?: (basis: Basis) => void;
  ageRows?: AgeRow[];
  events?: LifeEvent[];
}

/** Width of an element, kept up to date (a fallback where ResizeObserver never reports, as in tests). */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e.contentRect.width > 0 && setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}


/** The hover card for a bar (exported for its tests). */
export function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartRow }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-medium text-ink">{r.label}</p>
      {r.ages && <p className="mb-1 text-ink-muted">{r.ages}</p>}
      <dl className="grid grid-cols-[auto_auto] gap-x-4 text-ink">
        <dt>Gross income</dt>
        <dd className="text-right tabular-nums">{formatPounds(r.gross)}</dd>
        <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: TAX_COLOR }} />Tax and NI</dt>
        <dd className="text-right tabular-nums">{formatPounds(r.tax)}</dd>
        {r.cgt > 0 && (
          <>
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: TAX_COLOR }} />Capital gains tax</dt>
            <dd className="text-right tabular-nums">{formatPounds(r.cgt)}</dd>
          </>
        )}
        {r.lisaCharge > 0 && (
          <>
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: TAX_COLOR }} />Lifetime ISA charge</dt>
            <dd className="text-right tabular-nums">{formatPounds(r.lisaCharge)}</dd>
          </>
        )}
        <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: NET_COLOR }} />Net income</dt>
        <dd className="text-right tabular-nums">{formatPounds(r.net)}</dd>
        {r.sales > 0 && (
          <>
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: SALES_COLOR }} />{r.withdrawals > 0 ? 'Sales and withdrawals' : 'Asset sales'}</dt>
            <dd className="text-right tabular-nums">{formatPounds(r.sales)}</dd>
          </>
        )}
        {r.inflows > 0 && (
          <>
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: INFLOW_COLOR }} />{INFLOW_LABEL}</dt>
            <dd className="text-right tabular-nums">{formatPounds(r.inflows)}</dd>
          </>
        )}
        <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-2" style={{ background: SPEND_COLOR }} />Spending and tax</dt>
        <dd className="text-right tabular-nums">{formatPounds(r.spendingAndTax)}</dd>
        {r.drawn > 0 && (
          <>
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: DRAWN_SWATCH }} />Drawn from savings</dt>
            <dd className="text-right tabular-nums">{formatPounds(r.drawn)}</dd>
          </>
        )}
        {r.unfunded > 0 && (
          <>
            <dt className="flex items-center gap-1.5 font-semibold"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: UNFUNDED_COLOR }} />Shortfall</dt>
            <dd className="text-right font-semibold tabular-nums">{formatPounds(r.unfunded)}</dd>
          </>
        )}
      </dl>
      {r.sales > 0 && <p className="text-ink-muted">{r.withdrawals > 0 ? 'Sales and withdrawals are' : 'Sales are'} capital, not income{r.net < 0 ? `; ${formatPounds(r.salesAfterCgt)} after the tax on them` : r.cgt + r.lisaCharge > 0 ? `; ${formatPounds(r.salesAfterCgt)} after ${r.cgt > 0 && r.lisaCharge > 0 ? 'CGT and charges' : r.cgt > 0 ? 'CGT' : 'the charge'}` : ''}</p>}
      {r.inflows > 0 && <p className="text-ink-muted">Gifts, inheritances and payouts are not income: they go into the cash reserve</p>}
      <p className="mt-1 text-ink-muted">Click to show this year below</p>
    </div>
  );
}

/**
 * The drawn-from-savings segment: light grey with diagonal grey lines, as the board's hatching. Drawn as lines rather
 * than an SVG pattern, which stopped headless Chrome painting the chart.
 */
function HatchedBar({ x = 0, y = 0, width = 0, height = 0 }: { x?: number; y?: number; width?: number; height?: number }) {
  if (!(height > 0) || !(width > 0)) return <g />;
  const gap = 5; // not-config: the board's 5px hatching
  const lines = [];
  // the lines x + y = c that cross the segment, each cut to its edges
  for (let c = x + y + gap / 2; c < x + width + y + height; c += gap) {
    const x1 = Math.max(x, c - (y + height));
    const x2 = Math.min(x + width, c - y);
    if (x2 > x1) lines.push(<line key={c} x1={x1} y1={c - x1} x2={x2} y2={c - x2} stroke={DRAWN_GREY} strokeWidth={1.5} />);
  }
  return <g><rect x={x} y={y} width={width} height={height} fill={DRAWN_BACK} stroke={color.surface} strokeWidth={1} />{lines}</g>;
}

/** Tax year on the first line, clients' ages under it (unless the age rows below the chart show them). */
function YearTick({ x, y, payload, rows, selectedYear, showAges }: { x?: number; y?: number; payload?: { value: string }; rows: ChartRow[]; selectedYear: number | null; showAges: boolean }) {
  const row = rows.find((r) => r.label === payload?.value);
  const selected = row != null && row.year === selectedYear;
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fontSize={11} fill={selected ? SELECTED_TEXT : AXIS_TEXT} fontWeight={selected ? 600 : 400}>{payload?.value}</text>
      {showAges && row?.agesShort && <text dy={26} textAnchor="middle" fontSize={10} fill={AXIS_TEXT}>{row.agesShort}</text>}
    </g>
  );
}

/**
 * Net income and tax per tax year (FAT-59), with asset sales between them (FAT-89, FAT-90); what was drawn from savings
 * and any shortfall not funded on top, and spending and tax as a line (FAT-105). Clicking a bar selects its year (FAT-154).
 */
export function CashFlowChart({ rows, firstYear, selectedYear, onSelectYear, basis, onBasisChange: setBasis, ageRows = [], events = [] }: Props) {
  const [showTable, setShowTable] = useState(false);
  const [detail, setDetail] = useState<Detail>('detailed');
  const simple = detail === 'simple';
  const [frameRef, frameWidth] = useWidth<HTMLDivElement>(1000);
  const plotWidth = Math.max(1, frameWidth - PLOT_LEFT - PLOT_RIGHT);
  // Simple's one block is every inflow, the Detailed bar's coloured parts added up: net income, tax and NI (with CGT),
  // sales and withdrawals, and gifts, inheritances and payouts. Its red is the shortfall before it's funded: what was
  // drawn from savings and what wasn't funded, so it reaches the spending and tax line as Detailed's bar does.
  const data = rows[basis].map((r) => ({ ...r, moneyIn: r.netBar + r.salesAfterCgt + r.inflows + r.taxWithCgt, shortfallBeforeFunding: r.drawn + r.unfunded }));
  // about a dozen labelled years, however long the projection, and fewer where a label (about 56px) wouldn't fit
  const labels = Math.max(2, Math.min(12, Math.floor(plotWidth / 56)));
  const interval = Math.max(0, Math.ceil(data.length / labels) - 1);
  const select = (row: ChartRow | undefined) => row && onSelectYear(row.year);
  const selectedLabel = data.find((r) => r.year === selectedYear)?.label;
  const anySales = data.some((r) => r.sales > 0);
  const salesLabel = data.some((r) => r.withdrawals > 0) ? 'Asset sales and withdrawals' : 'Asset sales';
  const anyCgt = data.some((r) => r.cgt > 0);
  const anyLisaCharge = data.some((r) => r.lisaCharge > 0);
  const anyInflows = data.some((r) => r.inflows > 0);
  const taxLabel = anyCgt ? 'Tax, NI and CGT' : 'Tax and NI';

  return (
    <section aria-labelledby="cash-flow-title" className={`${cardClass} mb-6 p-6`}>
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="cash-flow-title" className="text-base font-semibold text-ink">Cash flow</h2>
          <p className="text-sm text-ink-muted">
            {basis === 'nominal'
              ? `Each year’s income, tax and National Insurance${anySales ? `, and ${salesLabel.toLowerCase()}${anyCgt ? ' with their capital gains tax' : ''}` : ''}${anyInflows ? ', and gifts, inheritances and payouts received' : ''}, against spending and tax, in the money of that year.`
              : `In today’s money: each year’s figures divided by CPI inflation since ${taxYearLabel(firstYear)}.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SegmentedControl label="Detail" value={detail} onChange={setDetail} options={[{ value: 'simple', label: 'Simple' }, { value: 'detailed', label: 'Detailed' }]} />
          {setBasis && <SegmentedControl label="Money" value={basis} onChange={setBasis} options={[{ value: 'nominal', label: 'Nominal' }, { value: 'real', label: 'Today’s money' }]} />}
        </div>
      </div>

      <ul aria-label="Key" className="mb-2 flex flex-wrap gap-4 text-xs text-ink-2">
        {simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: SIMPLE_COLOR }} />Money in</li>}
        {simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: UNFUNDED_COLOR }} />Shortfall, from savings or not funded</li>}
        {!simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: NET_COLOR }} />Net income</li>}
        {!simple && anySales && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: SALES_COLOR }} />{anyCgt ? `${salesLabel} after CGT (capital)` : `${salesLabel} (capital)`}</li>}
        {!simple && anyInflows && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: INFLOW_COLOR }} />{INFLOW_LABEL} (not income)</li>}
        {!simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: TAX_COLOR }} />{taxLabel}</li>}
        {!simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: DRAWN_SWATCH }} />Drawn from savings</li>}
        {!simple && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: UNFUNDED_COLOR }} />Shortfall, not funded</li>}
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-3" style={{ background: SPEND_COLOR }} />Spending and tax</li>
      </ul>

      <div ref={frameRef} aria-hidden className="h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: PLOT_RIGHT, bottom: ageRows.length ? 0 : 16, left: 0 }} barCategoryGap={1}>
            <CartesianGrid vertical={false} stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="label" interval={interval} tickLine={false} axisLine={{ stroke: 'rgba(0,0,0,0.1)' }} height={ageRows.length ? 22 : 36}
              tick={(props: object) => <YearTick {...props} rows={data} selectedYear={selectedYear} showAges={ageRows.length === 0} />} />
            {/* never below £0: there's only ever a shortfall, not negative income */}
            <YAxis domain={[0, 'auto']} allowDataOverflow tickFormatter={formatPoundsShort} tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={false} tickLine={false} width={PLOT_LEFT} />
            {selectedLabel && <ReferenceArea x1={selectedLabel} x2={selectedLabel} fill="rgba(0,0,0,0.07)" ifOverflow="extendDomain" />}
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            {simple && (
              <Bar dataKey="moneyIn" name="Money in" stackId="cash" fill={SIMPLE_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
                cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />
            )}
            {!simple && <Bar dataKey="netBar" name="Net income" stackId="cash" fill={NET_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            {!simple && <Bar dataKey="salesAfterCgt" name={salesLabel} stackId="cash" fill={SALES_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            {!simple && <Bar dataKey="inflows" name={INFLOW_LABEL} stackId="cash" fill={INFLOW_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            {!simple && <Bar dataKey="taxWithCgt" name={taxLabel} stackId="cash" fill={TAX_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            {!simple && <Bar dataKey="drawn" name="Drawn from savings" stackId="cash" fill={DRAWN_BACK} shape={HatchedBar} maxBarSize={24}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            {simple && (
              <Bar dataKey="shortfallBeforeFunding" name="Shortfall" stackId="cash" fill={UNFUNDED_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
                cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />
            )}
            {!simple && <Bar dataKey="unfunded" name="Shortfall, not funded" stackId="cash" fill={UNFUNDED_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />}
            <Line dataKey="spendingAndTax" name="Spending and tax" type={columnSteps} stroke={SPEND_COLOR} strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {ageRows.length > 0 && <AgeRows rows={ageRows} years={data.map((r) => r.year)} plotWidth={plotWidth} />}
      {events.length > 0 && <EventStrip events={events} firstYear={data[0]?.year ?? firstYear} count={data.length} plotWidth={plotWidth} />}

      <div className="mt-3">
        <Button size="sm" variant="secondary" aria-expanded={showTable} onClick={() => setShowTable(!showTable)}>
          {showTable ? 'Hide figures' : 'Show figures as a table'}
        </Button>
      </div>
      {showTable && (
        <DataTable aria-label="Cash flow figures" frameClassName="mt-3 max-h-[28rem] overflow-auto">
          <thead className="sticky top-0">
            <tr>
              <Th scope="col">Tax year</Th>
              <Th scope="col">Ages</Th>
              <Th scope="col" num>Gross income</Th>
              <Th scope="col" num>Tax and NI</Th>
              <Th scope="col" num>Net income</Th>
              {anySales && <Th scope="col" num>{salesLabel}</Th>}
              {anyCgt && <Th scope="col" num>Capital gains tax</Th>}
              {anyLisaCharge && <Th scope="col" num>Lifetime ISA charges</Th>}
              {anyInflows && <Th scope="col" num>{INFLOW_LABEL}</Th>}
              <Th scope="col" num>Spending and tax</Th>
              <Th scope="col" num>Drawn from savings</Th>
              <Th scope="col" num>Shortfall, not funded</Th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <Tr key={r.year} selected={r.year === selectedYear}>
                <Th scope="row" className="border-line-soft bg-transparent text-sm font-normal text-ink">
                  <button type="button" className="text-brand underline underline-offset-4" onClick={() => onSelectYear(r.year)}>{r.label}</button>
                </Th>
                <Td className="py-1.5 text-ink-muted">{r.ages}</Td>
                <Td num className="py-1.5">{formatPounds(r.gross)}</Td>
                <Td num className="py-1.5">{formatPounds(r.tax)}</Td>
                <Td num className="py-1.5">{formatPounds(r.net)}</Td>
                {anySales && <Td num className="py-1.5">{r.sales > 0 ? formatPounds(r.sales) : '—'}</Td>}
                {anyCgt && <Td num className="py-1.5">{r.cgt > 0 ? formatPounds(r.cgt) : '—'}</Td>}
                {anyLisaCharge && <Td num className="py-1.5">{r.lisaCharge > 0 ? formatPounds(r.lisaCharge) : '—'}</Td>}
                {anyInflows && <Td num className="py-1.5">{r.inflows > 0 ? formatPounds(r.inflows) : '—'}</Td>}
                <Td num className="py-1.5">{formatPounds(r.spendingAndTax)}</Td>
                <Td num className="py-1.5">{r.drawn > 0 ? formatPounds(r.drawn) : '—'}</Td>
                <Td num className="py-1.5">{r.unfunded > 0 ? formatPounds(r.unfunded) : '—'}</Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

/**
 * Each client's age under every bar, one row per client (as in the prototype), with what the
 * projection assumes about them. Labels thin out when the bars are too narrow to fit them all.
 */
function AgeRows({ rows, years, plotWidth }: { rows: AgeRow[]; years: number[]; plotWidth: number }) {
  const cell = plotWidth / Math.max(1, years.length);
  const step = Math.max(1, Math.ceil(22 / cell));
  return (
    <div className="mt-1 space-y-0.5">
      <ul aria-label="Ages" className="space-y-0.5">
        {rows.map((r, n) => (
          <li key={r.personId} className="flex items-center text-[10px] tabular-nums" style={{ color: PERSON_INK[n % PERSON_INK.length] }}>
            <span className="truncate pr-2 text-right font-medium" style={{ width: PLOT_LEFT }}>{r.name.charAt(0)}</span>
            <span className="grid min-w-0 flex-1" style={{ gridTemplateColumns: `repeat(${years.length}, minmax(0, 1fr))`, marginRight: PLOT_RIGHT }}>
              {r.ages.map((a, i) => (
                <span key={years[i]} className="text-center" aria-hidden={i % step !== 0}>{i % step === 0 && a != null ? a : ''}</span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <ul aria-label="People" className="flex flex-wrap gap-x-5 gap-y-1 pt-2 text-xs text-ink-2" style={{ paddingLeft: PLOT_LEFT }}>
        {rows.map((r, n) => (
          <li key={r.personId} className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block size-2 rounded-full" style={{ background: PERSON_INK[n % PERSON_INK.length] }} />
            {r.name} ({r.name.charAt(0)}) · {r.note}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** State Pension ages and final years marked under the years they fall in. Labels that would collide drop to the next row. */
function EventStrip({ events, firstYear, count, plotWidth }: { events: LifeEvent[]; firstYear: number; count: number; plotWidth: number }) {
  const cell = plotWidth / Math.max(1, count);
  const rows: [number, number][][] = [];
  const placed = events.map((e) => {
    const x = (e.year - firstYear + 0.5) * cell;
    const width = 16 + e.text.length * 5.6; // dot, gap and an 11px label; an estimate is enough to avoid overlaps
    // near the right-hand end the label goes to the left of its dot, so it stays inside the card
    const flip = x + width > plotWidth + PLOT_RIGHT;
    const span: [number, number] = flip ? [x - width, x + 5] : [x - 5, x + width];
    let row = rows.findIndex((r) => r.every(([a, b]) => span[1] + 6 < a || span[0] > b + 6));
    if (row === -1) row = rows.push([]) - 1;
    rows[row].push(span);
    return { e, x, row, flip };
  });
  return (
    <div className="mt-3 border-t border-dashed border-line" style={{ marginLeft: PLOT_LEFT, marginRight: PLOT_RIGHT }}>
      <ul aria-label="Life events" className="relative" style={{ height: 8 + rows.length * 18 }}>
        {placed.map(({ e, x, row, flip }) => (
          <li key={`${e.personId}:${e.kind}`}
            className={`absolute flex items-center gap-1.5 whitespace-nowrap text-[11px] text-ink-2 ${flip ? 'flex-row-reverse' : ''}`}
            style={{ top: 6 + row * 18, ...(flip ? { right: plotWidth - x - 5 } : { left: x - 5 }) }}>
            <span aria-hidden className={`inline-block size-[9px] rounded-full border-2 ${e.kind === 'finalYear' ? 'border-ink-muted bg-surface' : 'border-brand bg-surface'}`} />
            {e.text}
            <span className="sr-only">: {taxYearLabel(e.year)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
