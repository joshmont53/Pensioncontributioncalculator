import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { taxYearLabel } from '@calc/core/cashflow';
import { Button, cardClass, color, DataTable, Td, Th, Tr } from '../../kit';
import { formatPounds, formatPoundsShort } from '../../format';
import type { Basis, ChartRow, LifeEvent } from '../projection';
import {
  AgeRows, AXIS_ALONE, AXIS_WITH_AGES, BOTTOM_ALONE, columnSteps, EventStrip, PLOT_HEIGHT, PLOT_LEFT, PLOT_RIGHT, PLOT_TOP, useWidth, YearTick, type AgeRow,
} from './CashFlowChart';

// The main chart's Net assets view (FAT-111, the CashFlow board's "Net assets"): what they own at the end of each year,
// stacked by type in the board's colours, what they owe below £0, and net assets as a line. Every figure is the year's
// balance sheet (the drill-down's Assets & liabilities tiles). Gifts, inheritances and payouts are marked on the years
// they arrive, so the jump in cash isn't taken for growth (asked for in FAT-99).

/** The CashFlow board's colours for each type; other assets as the Assets board's. */
const SERIES = [
  { key: 'property', label: 'Property', fill: '#257DE0' },
  { key: 'pensions', label: 'Pensions', fill: '#F47230' },
  { key: 'investments', label: 'Investments', fill: '#00B894' },
  { key: 'cash', label: 'Cash', fill: '#F2A600' },
  { key: 'otherAssets', label: 'Other assets', fill: '#6B7280' },
] as const;
/** What they owe: the Assets board's red hatching, below £0. */
const OWED_RED = '#A32D2D';
const OWED_PALE = '#FCEBEB';
const NET_LINE = color.ink;
const INFLOW_MARK = color.seriesInflow;
const AXIS_TEXT = color.inkMuted;
const INFLOW_LABEL = 'Gift, inheritance or payout received';

interface Props {
  rows: Record<Basis, ChartRow[]>;
  firstYear: number;
  selectedYear: number | null;
  onSelectYear: (year: number) => void;
  basis: Basis;
  ageRows?: AgeRow[];
  events?: LifeEvent[];
}

/** A round step for about `n` ticks up to `max`: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(max: number, n: number): number {
  const raw = max / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p); // not-config: round chart steps
}

/**
 * The axis ticks: round steps from £0 up past the tallest bar, and below £0 one round figure just past the most owed,
 * so a small mortgage doesn't take a whole step of the chart.
 */
export function assetTicks(top: number, bottom: number): number[] {
  const step = niceStep(Math.max(top, 1), 4); // not-config: about four steps above £0
  const ticks: number[] = bottom > 0.5 ? [-niceStep(bottom, 1)] : [];
  for (let v = 0; v <= Math.ceil(top / step) * step + 1e-6; v += step) ticks.push(v);
  return ticks;
}

/** "−£250k": a debt's tick with the minus before the pound sign. */
const tickText = (v: number) => (v < 0 ? `−${formatPoundsShort(-v)}` : formatPoundsShort(v));

/** A row for the bars: what's owed as a negative figure, and the marker's height in a year with an inflow. */
function assetBar(r: ChartRow) {
  return { ...r, owedBar: -r.owedEnd, inflowMark: r.inflows > 0 ? r.assetsEnd : null };
}

/** The hover card for a year (exported for its tests). */
export function NetAssetsTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartRow }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-medium text-ink">{r.label}</p>
      {r.ages && <p className="mb-1 text-ink-muted">{r.ages}</p>}
      <dl className="grid grid-cols-[auto_auto] gap-x-4 text-ink">
        {SERIES.filter((s) => r[s.key] > 0.5).map((s) => (
          <div key={s.key} className="contents">
            <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: s.fill }} />{s.label}</dt>
            <dd className="text-right tabular-nums">{formatPounds(r[s.key])}</dd>
          </div>
        ))}
        <dt className="border-t border-line-soft pt-0.5">Assets</dt>
        <dd className="border-t border-line-soft pt-0.5 text-right tabular-nums">{formatPounds(r.assetsEnd)}</dd>
        <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: OWED_RED }} />Owed</dt>
        <dd className="text-right tabular-nums">{r.owedEnd > 0.5 ? `−${formatPounds(r.owedEnd)}` : formatPounds(0)}</dd>
        <dt className="flex items-center gap-1.5 font-semibold"><span aria-hidden className="inline-block h-0.5 w-2" style={{ background: NET_LINE }} />Net assets</dt>
        <dd className="text-right font-semibold tabular-nums">{formatPounds(r.netWorth)}</dd>
      </dl>
      {r.inflows > 0 && <p className="mt-1 text-ink-muted">Includes {formatPounds(r.inflows)} of gifts, inheritances and payouts received this year, paid into the cash reserve: not growth</p>}
      <p className="mt-1 text-ink-muted">Click to show this year below</p>
    </div>
  );
}

/** An inflow's marker: a small diamond on top of the bar. */
function Diamond({ cx, cy }: { cx?: number; cy?: number }) {
  if (cx == null || cy == null) return null;
  return <rect x={cx - 4} y={cy - 12} width={8} height={8} transform={`rotate(45 ${cx} ${cy - 8})`} fill={INFLOW_MARK} />;
}

export function NetAssetsChart({ rows, firstYear, selectedYear, onSelectYear, basis, ageRows = [], events = [] }: Props) {
  const [showTable, setShowTable] = useState(false);
  const [frameRef, frameWidth] = useWidth<HTMLDivElement>(1000);
  const plotWidth = Math.max(1, frameWidth - PLOT_LEFT - PLOT_RIGHT);
  const data = rows[basis].map(assetBar);
  const labels = Math.max(2, Math.min(12, Math.floor(plotWidth / 56)));
  const interval = Math.max(0, Math.ceil(data.length / labels) - 1);
  const select = (row: ChartRow | undefined) => row && onSelectYear(row.year);
  const selectedLabel = data.find((r) => r.year === selectedYear)?.label;
  const shown = SERIES.filter((s) => data.some((r) => r[s.key] > 0.5));
  const anyOwed = data.some((r) => r.owedEnd > 0.5);
  const anyInflows = data.some((r) => r.inflows > 0);
  const anyOther = data.some((r) => r.otherAssets > 0.5);
  const ticks = assetTicks(Math.max(0, ...data.map((r) => r.assetsEnd)), Math.max(0, ...data.map((r) => r.owedEnd)));
  const bar = { stackId: 'assets', maxBarSize: 24, stroke: color.surface, strokeWidth: 1, cursor: 'pointer', isAnimationActive: false, onClick: (d: { payload?: ChartRow }) => select(d.payload) };

  return (
    <section aria-labelledby="net-assets-title" className={`${cardClass} mb-6 rounded-[14px] px-5 pt-4 pb-3.5`}>
      <div className="mb-1">
        <h2 id="net-assets-title" className="text-base font-semibold text-ink">Net assets</h2>
        <p className="text-sm text-ink-muted">
          {basis === 'nominal'
            ? 'What they own at the end of each year, by type, and what they owe, in the money of that year. The line is net assets: the same figure as the year’s balance sheet.'
            : `In today’s money: each year’s figures divided by CPI inflation since ${taxYearLabel(firstYear)}.`}
        </p>
      </div>

      <ul aria-label="Key" className="mb-2 flex flex-wrap gap-4 text-xs text-ink-2">
        {shown.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: s.fill }} />{s.label}</li>)}
        {anyOwed && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: `repeating-linear-gradient(135deg,${OWED_RED} 0 2px,${OWED_PALE} 2px 5px)` }} />Owed: mortgages, loans and student loans</li>}
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-3" style={{ background: NET_LINE }} />Net assets</li>
        {anyInflows && <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rotate-45" style={{ background: INFLOW_MARK }} />{INFLOW_LABEL}</li>}
      </ul>

      <div ref={frameRef} aria-hidden style={{ height: PLOT_HEIGHT + PLOT_TOP + (ageRows.length ? AXIS_WITH_AGES : AXIS_ALONE + BOTTOM_ALONE) }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} stackOffset="sign" margin={{ top: PLOT_TOP, right: PLOT_RIGHT, bottom: ageRows.length ? 0 : BOTTOM_ALONE, left: 0 }} barCategoryGap={1}>
            <defs>
              <pattern id="owed-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={OWED_PALE} />
                <rect width="2" height="6" fill={OWED_RED} />
              </pattern>
            </defs>
            <CartesianGrid vertical={false} stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="label" interval={interval} tickLine={false} axisLine={{ stroke: 'rgba(0,0,0,0.1)' }} height={ageRows.length ? AXIS_WITH_AGES : AXIS_ALONE}
              tick={(props: object) => <YearTick {...props} rows={data} selectedYear={selectedYear} showAges={ageRows.length === 0} />} />
            <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tickFormatter={tickText} tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={false} tickLine={false} width={PLOT_LEFT} />
            {anyOwed && <ReferenceLine y={0} stroke="rgba(0,0,0,0.25)" />}
            {selectedLabel && <ReferenceArea x1={selectedLabel} x2={selectedLabel} fill="rgba(0,0,0,0.07)" ifOverflow="extendDomain" />}
            <Tooltip content={<NetAssetsTooltip />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            <Bar dataKey="property" name="Property" fill={SERIES[0].fill} {...bar} />
            <Bar dataKey="pensions" name="Pensions" fill={SERIES[1].fill} {...bar} />
            <Bar dataKey="investments" name="Investments" fill={SERIES[2].fill} {...bar} />
            <Bar dataKey="cash" name="Cash" fill={SERIES[3].fill} {...bar} />
            {anyOther && <Bar dataKey="otherAssets" name="Other assets" fill={SERIES[4].fill} {...bar} />}
            {anyOwed && <Bar dataKey="owedBar" name="Owed" fill="url(#owed-hatch)" {...bar} />}
            <Line dataKey="netWorth" name="Net assets" type={columnSteps} stroke={NET_LINE} strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />
            {anyInflows && <Scatter dataKey="inflowMark" name={INFLOW_LABEL} shape={<Diamond />} isAnimationActive={false} />}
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
        <DataTable aria-label="Net assets figures" frameClassName="mt-3 max-h-[28rem] overflow-auto">
          <thead className="sticky top-0">
            <tr>
              <Th scope="col">Tax year</Th>
              <Th scope="col">Ages</Th>
              {shown.map((s) => <Th key={s.key} scope="col" num>{s.label}</Th>)}
              <Th scope="col" num>Assets</Th>
              <Th scope="col" num>Owed</Th>
              <Th scope="col" num>Net assets</Th>
              {anyInflows && <Th scope="col" num>Gifts, inheritances and payouts</Th>}
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <Tr key={r.year} selected={r.year === selectedYear}>
                <Th scope="row" className="border-line-soft bg-transparent text-sm font-normal text-ink">
                  <button type="button" className="text-brand underline underline-offset-4" onClick={() => onSelectYear(r.year)}>{r.label}</button>
                </Th>
                <Td className="py-1.5 text-ink-muted">{r.ages}</Td>
                {shown.map((s) => <Td key={s.key} num className="py-1.5">{formatPounds(r[s.key])}</Td>)}
                <Td num className="py-1.5">{formatPounds(r.assetsEnd)}</Td>
                <Td num className="py-1.5">{r.owedEnd > 0.5 ? formatPounds(r.owedEnd) : '—'}</Td>
                <Td num className="py-1.5 font-medium">{formatPounds(r.netWorth)}</Td>
                {anyInflows && <Td num className="py-1.5">{r.inflows > 0 ? formatPounds(r.inflows) : '—'}</Td>}
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}
