import { useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { taxYearLabel, type Person, type Projection, type Scenario } from '@calc/core/cashflow';
import { cardClass, color, DataTable, Menu, MenuItem, PageHeader, SegmentedControl, Td, Th, Tr } from '../../kit';
import { formatPounds, formatPoundsShort } from '../../format';
import {
  COMPARE_AGES_OFFERED, COMPARE_COLOURS, COMPARE_MAX, COMPARE_MAX_AGES, COMPARE_MIN, compareSearch, differences, keyRows, moveColumn, readCompare,
  scenarioFigures, type CompareRecords, type CompareState,
} from '../compare';

interface Props {
  /** The case's current scenarios, in their order. */
  scenarios: Scenario[];
  /** The open scenario: first when nothing is chosen yet. */
  openId: string;
  /** The household the engine sees: people not archived, clients first. */
  people: Person[];
  /** A scenario's own projection; null if it can't be run. */
  project: (scenarioId: string) => Projection | null;
  /** Everything in the case, for what's different. */
  records: CompareRecords;
}

const BETTER = { same: color.ink, better: '#14532D', worse: '#A32D2D' } as const;
const tick = (v: number) => (v === 0 ? '£0' : `${v < 0 ? '−' : '+'}${formatPoundsShort(Math.abs(v))}`);

/**
 * Compare scenarios (FAT-121), as the CompareP7 board: two to four scenarios side by side, in today's money. The chips
 * choose and order them (drag, or the arrow keys); the first is the one the others are measured against. The choice
 * stays in the page address. Each column is that scenario's own projection.
 */
export function ComparePage({ scenarios, openId, people, project, records }: Props) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const ids = scenarios.map((s) => s.id);
  const state = readCompare(search, ids, openId);
  // the address as a string, so its commas stay readable
  const set = (next: Partial<CompareState>) => navigate({ search: compareSearch({ ...state, ...next }) }, { replace: true });
  const [dragging, setDragging] = useState<number | null>(null);

  const chosen = state.ids.map((id) => scenarios.find((s) => s.id === id)!).filter(Boolean);
  const first = chosen[0];
  const firstClient = people.find((p) => p.isClient);
  const firstName = firstClient?.firstName ?? 'The first client';
  const baseId = scenarios.find((s) => s.isBase)?.id ?? null;
  const key = `${state.ids.join(',')}|${state.ages.join(',')}`;
  // each scenario's own projection, run once for the choice
  const figs = useMemo(
    () => state.ids.map((id) => { const p = project(id); return p ? scenarioFigures(p, people, state.ages) : null; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, project, people],
  );
  if (!first) return null;
  const failed = chosen.filter((_, i) => figs[i] == null);
  const ok = figs.every((f) => f != null);
  const rows = ok ? keyRows(figs as NonNullable<(typeof figs)[number]>[], state.ages, firstName) : [];
  const addable = scenarios.filter((s) => !state.ids.includes(s.id));
  const agesLeft = COMPARE_AGES_OFFERED.filter((a) => !state.ages.includes(a));

  // the chart: one row a year, a column per scenario
  const years = [...new Set(figs.flatMap((f) => f?.series.map((x) => x.year) ?? []))].sort((a, b) => a - b);
  const data = years.map((y) => ({
    year: y, label: taxYearLabel(y),
    ...Object.fromEntries(chosen.map((s, i) => [s.id, figs[i]?.series.find((x) => x.year === y)?.[state.chart === 'cashflow' ? 'cashflow' : 'net'] ?? null])),
  }));
  const cash = state.chart === 'cashflow';

  const move = (from: number, to: number) => set({ ids: moveColumn(state.ids, from, to) });
  const onKey = (i: number) => (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); move(i, i - 1); }
    if (e.key === 'ArrowRight' && i < state.ids.length - 1) { e.preventDefault(); move(i, i + 1); }
  };
  const onDrop = (i: number) => (e: DragEvent) => { e.preventDefault(); if (dragging != null && dragging !== i) move(dragging, i); setDragging(null); };

  return (
    <section aria-labelledby="compare-title">
      <PageHeader
        id="compare-title" title="Compare scenarios"
        description="Two to four side by side, in today’s money. Drag to reorder; the first is the one the others are measured against."
        actions={(
          <>
            <ul aria-label="Scenarios compared" className="flex flex-wrap items-center gap-2">
              {chosen.map((s, i) => (
                <li
                  key={s.id} draggable tabIndex={0} aria-label={`${s.name}, column ${i + 1} of ${chosen.length}. Arrow keys move it.`}
                  onDragStart={() => setDragging(i)} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(i)} onDragEnd={() => setDragging(null)} onKeyDown={onKey(i)}
                  className={`flex cursor-grab items-center gap-1.5 rounded-full border border-line-strong bg-white py-1 pr-1.5 pl-2 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand ${dragging === i ? 'opacity-50' : ''}`}
                >
                  <span aria-hidden="true" className="text-xs tracking-[-2px] text-ink-muted">⋮⋮</span>
                  <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: COMPARE_COLOURS[i] }} />
                  {s.name}
                  {chosen.length > COMPARE_MIN && (
                    <button type="button" aria-label={`Remove ${s.name}`} onClick={() => set({ ids: state.ids.filter((x) => x !== s.id) })} className="px-0.5 text-sm leading-none text-ink-muted hover:text-ink">×</button>
                  )}
                </li>
              ))}
            </ul>
            {chosen.length < COMPARE_MAX && addable.length > 0 && (
              <Menu label="Add a scenario" width={240} trigger="+ Add" triggerClassName="rounded-full border border-dashed border-line-strong bg-white px-3 py-1 text-[13px] text-ink">
                {addable.map((s) => <MenuItem key={s.id} onSelect={() => set({ ids: [...state.ids, s.id] })}>{s.name}</MenuItem>)}
              </Menu>
            )}
          </>
        )}
      />

      {failed.length > 0 && (
        <p role="alert" className="mb-4 text-sm text-danger">{failed.map((s) => s.name).join(' and ')} couldn’t be projected, so the comparison isn’t shown. Open {failed.length === 1 ? 'it' : 'them'} to see why.</p>
      )}

      {ok && (
        <>
          <section aria-label={cash ? 'Cash flow' : 'Net assets'} className={`${cardClass} bg-white px-5 py-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">{cash ? 'Cash flow' : 'Net assets'}</h2>
                <p className="mt-0.5 text-[13px] text-ink-muted">
                  {cash ? 'Income after tax less spending, each year, in today’s money. Above £0 is saved; below is drawn from savings.' : 'At the end of each year, in today’s money.'}
                </p>
              </div>
              <SegmentedControl label="Chart" options={[{ value: 'assets', label: 'Net assets' }, { value: 'cashflow', label: 'Cash flow' }]} value={state.chart} onChange={(chart) => set({ chart })} />
            </div>
            <div className="mt-3 h-[240px]" role="img" aria-label={`${cash ? 'Cash flow' : 'Net assets'} by scenario`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                  <CartesianGrid vertical={false} stroke="#F0F1F3" />
                  <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: '#D1D5DB' }} tick={{ fontSize: 11, fill: '#6B7280' }} minTickGap={24} />
                  <YAxis tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(v: number) => (cash ? tick(v) : formatPoundsShort(v))} />
                  {cash && <ReferenceLine y={0} stroke="#9CA3AF" strokeDasharray="3 3" />}
                  <Tooltip
                    formatter={(v: number, name: string) => [formatPounds(Math.round(v)), chosen.find((s) => s.id === name)?.name ?? name]}
                    labelFormatter={(y: number) => taxYearLabel(y)}
                  />
                  {chosen.map((s, i) => <Line key={s.id} dataKey={s.id} name={s.id} stroke={COMPARE_COLOURS[i]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="mt-4 flex flex-wrap items-start gap-4">
            <section aria-labelledby="compare-key" className={`${cardClass} min-w-0 flex-[1_1_520px] overflow-x-auto bg-white`}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3.5 pb-1">
                <h2 id="compare-key" className="text-base font-semibold text-ink">Key numbers</h2>
                <div role="group" aria-label={`At ${firstName}’s ages`} className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-muted">
                  <span>At {firstName}’s ages</span>
                  {state.ages.map((a) => (
                    <span key={a} className="inline-flex items-center gap-1 rounded-full border border-line-strong py-0.5 pr-1 pl-2.5 tabular-nums text-ink">
                      {a}
                      <button type="button" aria-label={`Remove age ${a}`} onClick={() => set({ ages: state.ages.filter((x) => x !== a) })} className="px-1 text-ink-muted hover:text-ink">×</button>
                    </span>
                  ))}
                  {state.ages.length < COMPARE_MAX_AGES && agesLeft.length > 0 && (
                    <Menu label="Add an age" width={160} trigger="+ Age" triggerClassName="rounded-full border border-dashed border-line-strong bg-white px-2.5 py-0.5 text-[12.5px] text-ink">
                      {agesLeft.map((a) => <MenuItem key={a} onSelect={() => set({ ages: [...state.ages, a].sort((x, y) => x - y) })}>{a}</MenuItem>)}
                    </Menu>
                  )}
                </div>
              </div>
              <DataTable aria-label="Key numbers by scenario" className="min-w-[520px]">
                <thead>
                  <tr>
                    <Th />
                    {chosen.map((s, i) => (
                      <Th key={s.id} className="text-right">
                        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-sm" style={{ background: COMPARE_COLOURS[i] }} />{s.name}</span>
                      </Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Tr key={r.key}>
                      <Td>{r.label}{r.sub && <span className="block text-[11.5px] text-ink-muted">{r.sub}</span>}</Td>
                      {r.cells.map((c, i) => (
                        <Td key={chosen[i].id} className="text-right tabular-nums" style={{ color: BETTER[c.better] }}>
                          {c.text}{c.better !== 'same' && <span className="sr-only">{c.better === 'better' ? ` (better than ${first.name})` : ` (worse than ${first.name})`}</span>}
                        </Td>
                      ))}
                    </Tr>
                  ))}
                </tbody>
              </DataTable>
              <p className="px-4 pt-2.5 pb-3.5 text-xs text-ink-muted">
                Each column is that scenario’s own projection. Green is better than {first.name}, red worse. Savings are cash, investments and pensions; net assets add property and other assets, less debts.
              </p>
            </section>

            <section aria-labelledby="compare-diff" className={`${cardClass} min-w-0 flex-[1_1_360px] bg-white px-[18px] py-3.5`}>
              <h2 id="compare-diff" className="mb-2 text-base font-semibold text-ink">What’s different from {first.name}</h2>
              {chosen.slice(1).map((s, i) => {
                const lines = differences(s.id, first.id, baseId, first.name, records);
                return (
                  <div key={s.id} className="mt-3">
                    <h3 className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                      <span aria-hidden="true" className="size-2 rounded-sm" style={{ background: COMPARE_COLOURS[i + 1] }} />{s.name}
                    </h3>
                    {lines.length === 0
                      ? <p className="text-[13px] text-ink-muted">Nothing different from {first.name}.</p>
                      : <ul className="list-disc space-y-0.5 pl-[18px] text-[13px] leading-normal text-ink-2">{lines.map((l, n) => <li key={n}>{l}</li>)}</ul>}
                  </div>
                );
              })}
              <p className="mt-3.5 text-xs text-ink-muted">Each scenario’s own decisions, as entered on its pages.</p>
            </section>
          </div>
        </>
      )}
    </section>
  );
}
