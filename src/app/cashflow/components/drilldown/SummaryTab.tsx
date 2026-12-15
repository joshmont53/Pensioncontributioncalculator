import { useLayoutEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Link } from 'react-router';
import { FUNDING_STRATEGY_LABELS, type ProjectionYear } from '@calc/core/cashflow';
import { keptLabel, outflowCategories, outflowNote, yearCash } from '../../drilldown';
import { yearLeft } from '../../outflow';
import { plansDrawn } from '../../shortfall';
import { allowanceRings, balanceSheet, isCashReserve, UNPAID_NIL, owedKinds, moneyFlows, type AssetGroupKey, type FlowPart } from '../../yearSummary';
import { color, SegmentedControl } from '../../../kit';
import { AllowanceRing, Avatar, BAD, Bar, Card, GOOD, Hint, NET_BLUE, ringPct, Row, TX, type DrillContext } from './parts';

// The Summary tab (FAT-190, board DrillSummary): money in against money out, the year at a glance, the shortfall or
// surplus and where it came from or went, outflows, the balance sheet and the allowances used.

const HATCH = (c: string) => `repeating-linear-gradient(135deg,${c} 0 2px,#E5E7EB 2px 5px)`;
const FLOW_FILL: Record<string, { bg: string; ink: string }> = {
  income: { bg: color.seriesNet, ink: '#fff' },
  inflows: { bg: color.seriesInflow, ink: '#fff' },
  drawn: { bg: HATCH('#6B7280'), ink: color.ink },
  unfunded: { bg: HATCH('#DC2626'), ink: color.ink },
  spending: { bg: color.ink, ink: '#fff' },
  tax: { bg: color.seriesTax, ink: color.ink },
  saved: { bg: color.seriesCapital, ink: color.ink },
};
/** Each asset group's colour in the balance sheet, as on the board. */
export const GROUP_FILL: Record<AssetGroupKey, string> = { property: '#257DE0', pensions: '#F47230', bonds: '#EE7FAC', isas: '#00B894', general: '#7C3AED', cash: '#F2A600', other: '#6B7280' };

export function SummaryTab({ ctx }: { ctx: DrillContext }) {
  const { year, money } = ctx;
  const cash = yearCash(year);
  const shortfall = cash.drawn > 0 || year.household.unfundedShortfall > 0;
  return (
    <div role="tabpanel" aria-label="Summary" className="grid gap-4 md:grid-cols-3">
      <Card title="Money in against money out" className="md:col-span-2"><MoneyFlows year={year} money={money} /></Card>
      <AtAGlance year={year} name={ctx.name} money={money} />
      <Card title={shortfall ? 'Shortfall and how it was funded' : 'Surplus and where it went'}><ShortfallOrSurplus ctx={ctx} /></Card>
      <Card title="Outflows by category"><Outflows year={year} money={money} /></Card>
      <Card title="Balance sheet"><BalanceSheetRows year={year} money={money} /></Card>
      <Allowances ctx={ctx} />
    </div>
  );
}

function FlowBar({ name, parts, total, money }: { name: string; parts: FlowPart[]; total: number; money: (v: number) => string }) {
  return (
    <div role="img" aria-label={`${name} ${money(total)}: ${parts.map((p) => `${p.label} ${money(p.amount)}`).join(', ')}`} className="mb-3 grid grid-cols-[90px_1fr_100px] items-center gap-3">
      <span className="text-[13px]" style={{ color: TX.sec }}>{name}</span>
      <span className="flex h-7 gap-[2px]">
        {parts.map((p) => (
          <span key={p.key} title={`${p.label}: ${money(p.amount)}`} className="overflow-hidden whitespace-nowrap rounded-[3px] px-2 py-1.5 text-[11px]" style={{ flex: `${p.amount} 1 0`, background: FLOW_FILL[p.key].bg, color: FLOW_FILL[p.key].ink }}>
            {p.label} {money(p.amount)}
          </span>
        ))}
      </span>
      <span className="text-right text-sm font-semibold tabular-nums">{money(total)}</span>
    </div>
  );
}

function MoneyFlows({ year, money }: { year: ProjectionYear; money: (v: number) => string }) {
  const f = moneyFlows(year);
  if (f.inTotal === 0 && f.outTotal === 0) return <Hint>No money in or out this year.</Hint>;
  const legend = [...f.in, ...f.out];
  return (
    <>
      <FlowBar name="Money in" parts={f.in} total={f.inTotal} money={money} />
      <FlowBar name="Money out" parts={f.out} total={f.outTotal} money={money} />
      <div className="flex flex-wrap gap-4 text-xs" style={{ color: TX.sec }}>
        {legend.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: FLOW_FILL[p.key].bg }} />{p.label}</span>
        ))}
      </div>
    </>
  );
}

/**
 * The year's events and notes. Beside "Money in against money out" the card is that card's height, not its own: the
 * list is clipped with a fade and "Show all" opens it to full length. Stacked (below md) it's always full length.
 */
function AtAGlance({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const items = year.lines.filter((l) => l.category === 'event' || l.category === 'note');
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || open) return;
    const check = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, items.length]);
  const fold = items.length > 0 && (open || clipped);
  return (
    <Card title="At a glance" className="flex flex-col">
      {items.length === 0
        ? <p className="py-1 text-[13px]" style={{ color: TX.hint }}>Nothing to note this year.</p>
        : (
          // the box fills what's left of the row; its list is out of flow from md up, so it doesn't make the row taller
          <div className={`relative ${open ? '' : 'md:min-h-[96px] md:flex-1'}`}>
            <div ref={listRef} id="at-a-glance-list" className={open ? '' : 'md:absolute md:inset-0 md:overflow-hidden'}>
              <ul>
                {items.map((l) => (
                  <li key={l.id} className="mb-[9px] flex items-start gap-2 text-[13px] leading-[1.45]" style={{ color: TX.pri }}>
                    <Info className="mt-[3px] size-3.5 shrink-0 text-[#185FA5]" aria-hidden />
                    <span>
                      {l.category === 'note' && l.personId ? `${name(l.personId)}: ` : ''}
                      {l.category === 'note' && l.label !== 'Note' ? `${l.label}${l.amount !== 0 ? ` ${money(l.amount)}` : ''}. ` : ''}
                      {l.explanation ?? l.label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {!open && clipped && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-10 bg-gradient-to-t from-white md:block" />}
          </div>
        )}
      {fold && (
        <button
          type="button" aria-expanded={open} aria-controls="at-a-glance-list" onClick={() => setOpen((o) => !o)}
          className="mt-2 hidden self-start text-[13px] font-medium md:block" style={{ color: NET_BLUE }}
        >
          {open ? 'Show less ▴' : `Show all ${items.length} ▾`}
        </button>
      )}
    </Card>
  );
}

/** The shortfall or surplus: the figure, how it's made up, and the cash reserves it came from or went to. */
function ShortfallOrSurplus({ ctx }: { ctx: DrillContext }) {
  const { year, money, name } = ctx;
  const h = year.household;
  const cash = yearCash(year);
  const net = cash.net;
  const surplus = cash.saved - cash.drawn;
  // capital gains tax (FAT-91) is paid from the cash reserves, so it's an outflow here though it isn't in net income
  const cgtPaid = h.capitalGainsTax;
  // what's left after outflows, contributions, CGT and the Lifetime ISA charges (shared with the Outflow tab, FAT-105)
  const left = yearLeft(year);
  const ok = left >= 0;
  const reserves = year.assets.filter(isCashReserve);
  // under 50p unpaid is the projection settling (FAT-116)
  const unpaid = h.unfundedShortfall >= UNPAID_NIL;
  const explain = `Net income${cash.inflows > 0 ? ', plus gifts, inheritances and payouts' : ''}${cash.kept > 0 ? `, less ${keptLabel(cash).replace(/^./, (c) => c.toLowerCase())}` : ''}${cash.paidIn > 0 ? ', less pension contributions paid' : ''}${cash.accountsPaid > 0 ? ', less payments into accounts' : ''}${cash.topUps > 0 ? ', less bond top-ups' : ''}${cgtPaid > 0 ? ', less capital gains tax' : ''}${cash.lisaPaid > 0 ? ', less Lifetime ISA payments' : ''}${cash.lisaCharge > 0 ? ', less the Lifetime ISA withdrawal charge' : ''}${cash.subscribed > 0 ? ', less VCT, EIS and SEIS subscriptions' : ''}, vs total outflows`;
  return (
    <>
      <p className="text-[22px] font-semibold tabular-nums" style={{ color: ok ? GOOD : BAD }}>{ok ? '+' : '-'}{money(Math.abs(left))}</p>
      <p className="mt-0.5 mb-3 text-[13px]" style={{ color: TX.hint }}>{explain}</p>
      <Row label="Monthly equivalent" value={`${ok ? '+' : '-'}${money(Math.abs(left) / 12)}`} valueColor={ok ? GOOD : BAD} />
      <div className="h-2" />
      <Row label="Gross income" value={money(cash.gross)} />
      <Row label="Tax & NI" value={`-${money(h.tax)}`} />
      <Row label="Net income" kind="total" value={money(net)} valueColor={NET_BLUE} />
      {cash.inflows > 0 && <Row label="Gifts, inheritances and payouts" note="not income" labelColor={GOOD} value={`+${money(cash.inflows)}`} valueColor={GOOD} />}
      <div className="h-2" />
      <Row label="Total outflows" note={outflowNote(h)} value={`-${money(h.outgoings)}`} />
      {cash.kept > 0 && <Row label={keptLabel(cash)} value={`-${money(cash.kept)}`} />}
      {cash.paidIn > 0 && <Row label="Pension contributions paid" value={`-${money(cash.paidIn)}`} />}
      {cash.accountsPaid > 0 && <Row label="Payments into accounts" note="ISAs, general and cash accounts" value={`-${money(cash.accountsPaid)}`} />}
      {cash.topUps > 0 && <Row label="Bond top-ups" value={`-${money(cash.topUps)}`} />}
      {cgtPaid > 0 && <Row label="Capital gains tax" note="on asset sales" value={`-${money(cgtPaid)}`} />}
      {cash.lisaPaid > 0 && <Row label="Lifetime ISA payments" note="no tax relief" value={`-${money(cash.lisaPaid)}`} />}
      {cash.lisaCharge > 0 && <Row label="Lifetime ISA withdrawal charge" value={`-${money(cash.lisaCharge)}`} />}
      {cash.subscribed > 0 && <Row label="VCT, EIS and SEIS subscriptions" note="relief is in the tax" value={`-${money(cash.subscribed)}`} />}
      {cash.drawn > 0 && <Row label="From cash reserve" labelColor={GOOD} value={`+${money(cash.drawn)}`} valueColor={GOOD} />}
      <Row
        label={unpaid ? 'Unfunded shortfall' : surplus > 0 ? 'Surplus' : '✔ Fully funded'} kind="grand"
        value={unpaid ? `-${money(h.unfundedShortfall)}` : surplus > 0 ? `+${money(surplus)}` : '£0'}
        valueColor={unpaid ? BAD : GOOD}
      />
      {cash.saved > 0 && <Row label="Surplus saved to cash reserve" labelColor={NET_BLUE} value={money(cash.saved)} valueColor={NET_BLUE} />}
      <div className="h-2" />
      <Row label={<span className="font-medium">Cash reserves, end of year</span>} />
      {reserves.map((a) => <Row key={a.assetId} label={`${name(a.assetId.replace('cash-reserve:', ''))}’s cash reserve`} value={money(a.closing)} valueColor={NET_BLUE} />)}
      <Row label="Total" kind="total" value={money(reserves.reduce((t, a) => t + a.closing, 0))} />
      <FundedFrom ctx={ctx} />
    </>
  );
}

/**
 * The plans drawn to cover the shortfall (FAT-116), one line per plan in the order drawn, then the draw order with a
 * link to the scenario's Draw order page. Their money is already in the figures above (a pension draw is income, a
 * sale's proceeds pass through the cash reserves), so these lines say where it came from rather than adding to them.
 */
function FundedFrom({ ctx }: { ctx: DrillContext }) {
  const { year, money, name, settings, drawOrderHref } = ctx;
  const plans = plansDrawn(year, money, name, settings);
  const f = year.household.funding;
  if (!f) return null;
  const order = <>Draw order: {FUNDING_STRATEGY_LABELS[f.strategy]}{drawOrderHref && <> · <Link to={drawOrderHref} className="font-medium" style={{ color: NET_BLUE }}>See the draw order →</Link></>}</>;
  if (plans.length === 0) return <Hint className="mt-2.5">A shortfall is funded from the cash reserves above their floors, then from the plans by the scenario’s draw order. {order}</Hint>;
  return (
    <>
      <div className="h-2" />
      <Row label={<span className="font-medium">Drawn from savings, in order</span>} />
      {plans.map((p) => <Row key={p.planId} label={`${p.place}. ${p.plan}`} note={p.what.toLowerCase()} value={money(p.amount)} />)}
      <Row label="Total drawn" kind="total" value={money(plans.reduce((t, p) => t + p.amount, 0))} />
      <Hint className="mt-2.5">{order}</Hint>
    </>
  );
}

function Outflows({ year, money }: { year: ProjectionYear; money: (v: number) => string }) {
  const h = year.household;
  if (h.outgoings <= 0) return <p className="text-[13px]" style={{ color: TX.hint }}>No outflow records for this year.</p>;
  const cats = outflowCategories(h);
  const most = Math.max(...cats.map((c) => c.amount));
  return (
    <>
      {cats.map((c) => (
        <div key={c.label} className="grid grid-cols-[1fr_90px] gap-2.5 py-[5px] text-[13px]">
          <span><span className="block">{c.label}</span><Bar share={c.amount / most} className="mt-1" /></span>
          <span className="text-right tabular-nums">{money(c.amount)}</span>
        </div>
      ))}
    </>
  );
}

function BalanceSheetRows({ year, money }: { year: ProjectionYear; money: (v: number) => string }) {
  const b = balanceSheet(year);
  const signed = (v: number) => `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`;
  const owedChange = b.owedEnd - b.owedStart;
  return (
    <>
      <Row label="Net worth, start of year" value={money(b.netStart)} />
      <Row label="Growth" note="after charges" value={signed(b.growth)} />
      <Row label="Paid in" note="saved, contributions and moves in" value={signed(b.paidIn)} />
      <Row label="Taken out" note="withdrawals, sales and moves out" value={signed(-b.takenOut)} />
      {Math.abs(b.other) >= 0.5 && <Row label="Other changes" value={signed(b.other)} />}
      {Math.abs(owedChange) >= 0.5 && <Row label={owedChange > 0 ? 'More owed' : 'Less owed'} value={signed(-owedChange)} />}
      <Row label="Net worth, end of year" kind="total" value={money(b.netEnd)} />
      <Row label={b.owedEnd > 0 ? `Owed: ${owedKinds(year)}` : 'Owed: no liabilities'} value={money(b.owedEnd)} />
      <h4 className="mt-4 mb-1 border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-[.08em] text-[#6B6B65]">Assets by category, end of year</h4>
      {b.categories.map((c) => (
        <Row key={c.key} label={<span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: GROUP_FILL[c.key] }} />{c.label}</span>} value={money(c.amount)} />
      ))}
    </>
  );
}

/** Each client's allowances this year, as rings or a table. */
function Allowances({ ctx }: { ctx: DrillContext }) {
  const { year, money, name, clients, settings } = ctx;
  const [view, setView] = useState<'wheels' | 'table'>('wheels');
  const people = clients
    .map((c) => ({ c, p: year.people.find((x) => x.personId === c.id) }))
    .filter((x) => x.p?.alive)
    .map(({ c, p }) => ({ c, rings: allowanceRings(p!, settings, money, year.year) }));
  if (people.length === 0) return null;
  const rowLabel = (labels: string[]) => {
    const unique = [...new Set(labels)];
    if (unique.length === 1) return unique[0].replace(/^Pension \(MPAA\)$/, 'Pension: MPAA');
    return unique.join(' / ');
  };
  const rows = people[0].rings.map((r, i) => ({ key: r.key, label: rowLabel(people.map((x) => x.rings[i].label)), cells: people.map((x) => x.rings[i]) }));
  return (
    <Card
      title="Allowances used this year" className="md:col-span-3"
      action={<SegmentedControl label="View" value={view} onChange={setView} options={[{ value: 'wheels', label: 'Wheels' }, { value: 'table', label: 'Table' }]} />}
    >
      {view === 'wheels'
        ? (
          <>
            {people.map(({ c, rings }) => (
              <div key={c.id} role="group" aria-label={`${c.firstName}’s allowances`} className="grid grid-cols-[80px_repeat(7,minmax(0,1fr))] items-start gap-2.5 border-b border-[#F3F4F6] py-3">
                <span className="flex items-center gap-2 pt-[30px] text-sm font-medium"><Avatar name={c.firstName} index={ctx.avatarIndex(c.id)} size="md" />{c.firstName}</span>
                {rings.map((r) => <AllowanceRing key={r.key} ring={r} money={money} />)}
              </div>
            ))}
            <Hint className="mt-3">ISA, pension and lump sum rings turn amber from 80% used and red when over, with a label. Tax-band rings stay one colour: filling them is normal. The ISA and pension cards with carry-forward are on the Income detail tab.</Hint>
          </>
        )
        : (
          <div className="overflow-x-auto">
            <table aria-label="Allowances used this year" className="w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className="text-left" style={{ color: TX.hint }}>
                  <th className="px-2 py-1.5 font-medium">Allowance</th>
                  {people.map(({ c }) => <th key={c.id} className="px-2 py-1.5 font-medium">{c.firstName}</th>)}
                  <th className="px-2 py-1.5 font-medium">Note</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const notes = [...new Set(r.cells.map((x) => x.note))];
                  return (
                    <tr key={r.key}>
                      <td className="border-t border-line-soft p-2">{r.label}</td>
                      {r.cells.map((x, i) => (
                        <td key={people[i].c.id} className="border-t border-line-soft p-2">
                          <span className="mr-2 inline-block w-[90px] align-middle"><Bar share={x.of ? x.used / x.of : 0} /></span>
                          {x.of == null ? '—' : `${money(x.used)} of ${money(x.of)}`}
                          <span className="sr-only"> ({ringPct(x)})</span>
                        </td>
                      ))}
                      <td className="border-t border-line-soft p-2" style={{ color: TX.hint }}>
                        {notes.length === 1 ? notes[0] : r.cells.map((x, i) => `${name(people[i].c.id)}: ${x.note}`).join('; ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
    </Card>
  );
}
