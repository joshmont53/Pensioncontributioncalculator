import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { taxYearLabel } from '@calc/core/cashflow';
import { Button, cardClass, color, DataTable, SegmentedControl, Td, Th, Tr } from '../../kit';
import { formatPounds, formatPoundsShort } from '../../format';
import type { Basis, ChartRow } from '../projection';

// Colours checked with the dataviz palette validator (lightness, chroma, colour-blind separation).
// Orange is under 3:1 against white, so every figure is also in the tooltip and the table.
const NET_COLOR = color.seriesNet;
const TAX_COLOR = color.seriesTax;
const AXIS_TEXT = color.inkMuted;
const SELECTED_TEXT = color.ink;

interface Props {
  /** Rows for each basis, so the toggle doesn't re-run the engine. */
  rows: Record<Basis, ChartRow[]>;
  firstYear: number;
  selectedYear: number | null;
  onSelectYear: (year: number) => void;
  basis: Basis;
  onBasisChange: (basis: Basis) => void;
}


function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartRow }[] }) {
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
        <dt className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: NET_COLOR }} />Net income</dt>
        <dd className="text-right tabular-nums">{formatPounds(r.net)}</dd>
      </dl>
      <p className="mt-1 text-ink-muted">Click to see the year in detail</p>
    </div>
  );
}

/** Tax year on the first line, clients' ages under it. */
function YearTick({ x, y, payload, rows, selectedYear }: { x?: number; y?: number; payload?: { value: string }; rows: ChartRow[]; selectedYear: number | null }) {
  const row = rows.find((r) => r.label === payload?.value);
  const selected = row != null && row.year === selectedYear;
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fontSize={11} fill={selected ? SELECTED_TEXT : AXIS_TEXT} fontWeight={selected ? 600 : 400}>{payload?.value}</text>
      {row?.agesShort && <text dy={26} textAnchor="middle" fontSize={10} fill={AXIS_TEXT}>{row.agesShort}</text>}
    </g>
  );
}

/** Net income and tax per tax year (FAT-59). Bars open the year drill-down. */
export function CashFlowChart({ rows, firstYear, selectedYear, onSelectYear, basis, onBasisChange: setBasis }: Props) {
  const [showTable, setShowTable] = useState(false);
  const data = rows[basis];
  // about a dozen labelled years, however long the projection
  const interval = Math.max(0, Math.ceil(data.length / 12) - 1);
  const select = (row: ChartRow | undefined) => row && onSelectYear(row.year);
  const selectedLabel = data.find((r) => r.year === selectedYear)?.label;

  return (
    <section aria-labelledby="cash-flow-title" className={`${cardClass} mb-6 p-6`}>
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="cash-flow-title" className="text-base font-semibold text-ink">Cash flow</h2>
          <p className="text-sm text-ink-muted">
            {basis === 'nominal'
              ? 'Each year’s income, tax and National Insurance, in the money of that year.'
              : `In today’s money: each year’s figures divided by CPI inflation since ${taxYearLabel(firstYear)}.`}
          </p>
        </div>
        <SegmentedControl label="Money" value={basis} onChange={setBasis} options={[{ value: 'nominal', label: 'Money of each year' }, { value: 'real', label: 'Today’s money' }]} />
      </div>

      <ul aria-label="Key" className="mb-2 flex flex-wrap gap-4 text-xs text-ink-2">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: NET_COLOR }} />Net income</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: TAX_COLOR }} />Tax and NI</li>
        <li className="text-ink-muted">Spending (outgoings) is added in Phase 4</li>
      </ul>

      <div aria-hidden className="h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 28, bottom: 16, left: 0 }} barCategoryGap={1}>
            <CartesianGrid vertical={false} stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="label" interval={interval} tickLine={false} axisLine={{ stroke: 'rgba(0,0,0,0.1)' }} height={36}
              tick={(props: object) => <YearTick {...props} rows={data} selectedYear={selectedYear} />} />
            <YAxis tickFormatter={formatPoundsShort} tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={false} tickLine={false} width={56} />
            {selectedLabel && <ReferenceArea x1={selectedLabel} x2={selectedLabel} fill="rgba(0,0,0,0.07)" ifOverflow="extendDomain" />}
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            <Bar dataKey="net" name="Net income" stackId="cash" fill={NET_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />
            <Bar dataKey="tax" name="Tax and NI" stackId="cash" fill={TAX_COLOR} maxBarSize={24} stroke={color.surface} strokeWidth={1} radius={[4, 4, 0, 0]}
              cursor="pointer" onClick={(d: { payload?: ChartRow }) => select(d.payload)} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-2">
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
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}
