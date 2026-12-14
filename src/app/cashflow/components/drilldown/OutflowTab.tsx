import type { ProjectionYear } from '@calc/core/cashflow';
import { useViewPreference } from '../../hooks/useViewPreference';
import { debtAndCommitments, madeByModel, outflowByCategory, outflowRows, outflowTotals, type OutflowRow, type OutflowType } from '../../outflow';
import { ViewSwitch } from '../../../kit';
import { Bar, Card, Hint, TX, type DrillContext } from './parts';

// The Outflow detail tab (FAT-105, board DrillOutflow): the year's outflows as a table, cards or blocks; essential
// against discretionary; debt and commitments; what the engine made to fund a shortfall or pay tax; and by category.
// Debt repayments, premiums, Gift Aid and adviser fees are "Auto" rows: made from other tabs, outside the essential and
// discretionary totals.

/** Each type's colours, as on the board; Auto in grey (the board has no Auto rows). */
const TYPE: Record<OutflowType, { ink: string; bg: string; fill: string; fillInk: string }> = {
  Essential: { ink: '#1F4E8C', bg: '#E6F0FB', fill: '#257DE0', fillInk: '#fff' },
  Discretionary: { ink: '#7C2D12', bg: '#FDE8D7', fill: '#F47230', fillInk: '#14171C' },
  Auto: { ink: '#4B5563', bg: '#F3F4F6', fill: '#9CA3AF', fillInk: '#14171C' },
};

const thClass = 'whitespace-nowrap px-2 py-1.5 text-left text-xs font-medium text-[#6B7280]';
const tdClass = 'border-t border-[#F0F1F3] p-2';

export function OutflowTab({ ctx, properties = [], years = [] }: { ctx: DrillContext; properties?: readonly { id: string; name: string }[]; years?: readonly ProjectionYear[] }) {
  const { year, people, money, basis } = ctx;
  const [view, setView] = useViewPreference('drill.outflow', ['table', 'cards', 'visual'], 'table');
  const rows = outflowRows(year, people, properties);
  const totals = outflowTotals(rows);
  const cats = outflowByCategory(year, rows);
  const most = Math.max(0, ...cats.map((c) => c.amount));
  const model = madeByModel(year, people, money, ctx.settings);
  const dc = debtAndCommitments(year, years, people, properties, basis === 'real');

  return (
    <div role="tabpanel" aria-label="Outflow detail" className="grid gap-4 md:grid-cols-3">
      <Card title="Outflows this tax year" className="overflow-x-auto md:col-span-2" action={<ViewSwitch label="View" value={view} onChange={setView} views={['table', 'cards', 'visual']} />}>
        {rows.length === 0
          ? <p className="text-[13px]" style={{ color: TX.hint }}>No outflows this year.</p>
          : (
            <>
              {view === 'table' && <OutflowTable rows={rows} total={totals.all} money={money} />}
              {view === 'cards' && <OutflowCards rows={rows} totals={totals} money={money} />}
              {view === 'visual' && <OutflowBlocks rows={rows} total={totals.all} money={money} />}
            </>
          )}
      </Card>

      <div className="grid content-start gap-4">
        <Card title="Essential against discretionary"><EssentialSplit essential={totals.Essential} discretionary={totals.Discretionary} money={money} /></Card>
        <Card title="Debt and commitments">
          <div className="text-[13px] leading-normal">
            <p className="mb-2"><strong className="font-semibold">{dc.debt.lead}</strong>{dc.debt.rest && ` ${dc.debt.rest}`}</p>
            <p className="mb-2"><strong className="font-semibold">Next big commitments:</strong> {dc.commitments}</p>
            <p>Protection premiums: {dc.premiums}</p>
          </div>
        </Card>
      </div>

      <Card title="Made by the model this year" className="overflow-x-auto md:col-span-2">
        <p className="-mt-1 mb-2.5 text-[13px]" style={{ color: TX.hint }}>Things nobody entered as spending: the engine made them to fund the shortfall and pay tax.</p>
        {model.length === 0
          ? <p className="text-[13px]" style={{ color: TX.hint }}>Nothing this year.</p>
          : (
            <table aria-label="Made by the model this year" className="w-full min-w-[640px] border-collapse text-[13px] tabular-nums">
              <thead><tr><th className={thClass}>What</th><th className={thClass}>From</th><th className={thClass}>To</th><th className={`${thClass} text-right`}>Amount</th><th className={thClass}>Why</th></tr></thead>
              <tbody>
                {model.map((s) => (
                  <tr key={s.key}>
                    <td className={`${tdClass} font-medium`}>{s.what}</td><td className={tdClass}>{s.from}</td><td className={tdClass}>{s.to}</td>
                    <td className={`${tdClass} text-right`}>{money(s.amount)}</td><td className={tdClass} style={{ color: TX.sec }}>{s.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        <Hint className="mt-2.5">A shortfall is funded from the cash reserves above their floors, then from the plans by the scenario’s draw order. What nothing can pay is left unpaid: discretionary spending first.</Hint>
      </Card>

      <Card title="By category">
        {cats.map((c) => (
          <div key={c.label} className="grid grid-cols-[1fr_80px] gap-2.5 py-[5px] text-[13px]">
            <span><span className="block">{c.label}</span><Bar share={most > 0 ? c.amount / most : 0} className="mt-1" /></span>
            <span className="text-right tabular-nums">{money(c.amount)}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

function TypeBadge({ type }: { type: OutflowType }) {
  return <span className="rounded-md px-[7px] py-0.5 text-xs" style={{ color: TYPE[type].ink, background: TYPE[type].bg }}>{type}</span>;
}

function OutflowTable({ rows, total, money }: { rows: OutflowRow[]; total: number; money: (v: number) => string }) {
  const onlySpending = rows.every((r) => r.type !== 'Auto');
  return (
    <table aria-label="Outflows this tax year" className="w-full min-w-[640px] border-collapse text-[13px] tabular-nums">
      <thead><tr><th className={thClass}>Who</th><th className={thClass}>Category</th><th className={thClass}>Description</th><th className={thClass}>Type</th><th className={`${thClass} text-right`}>Amount</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className={tdClass}>{r.who}</td><td className={tdClass}>{r.category}</td><td className={tdClass}>{r.description}</td>
            <td className={tdClass}><TypeBadge type={r.type} /></td><td className={`${tdClass} text-right`}>{money(r.amount)}</td>
          </tr>
        ))}
        <tr className="font-semibold"><td className={tdClass} colSpan={4}>{onlySpending ? 'Total spending' : 'Total outflows'}</td><td className={`${tdClass} text-right`}>{money(total)}</td></tr>
      </tbody>
    </table>
  );
}

function OutflowCards({ rows, totals, money }: { rows: OutflowRow[]; totals: Record<OutflowType, number>; money: (v: number) => string }) {
  const groups = (['Essential', 'Discretionary', 'Auto'] as const).map((t) => ({ t, items: rows.filter((r) => r.type === t) })).filter((g) => g.items.length > 0);
  return (
    <>
      {groups.map(({ t, items }) => (
        <section key={t} aria-label={t} className="mb-3.5">
          <p className="mb-2 text-[13px] font-semibold tabular-nums">{t} <span className="font-normal" style={{ color: TX.hint }}>{money(totals[t])}</span></p>
          <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
            {items.map((r) => (
              <div key={r.key} className="rounded-[10px] border border-line p-3" style={{ borderLeft: `3px solid ${TYPE[r.type].fill}` }}>
                <p className="text-xs" style={{ color: TX.hint }}>{r.category} · {r.who}</p>
                <p className="mt-1 text-[13px] font-medium">{r.description}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{money(r.amount)}</p>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Blocks sized by amount, largest first, as on the board. */
function OutflowBlocks({ rows, total, money }: { rows: OutflowRow[]; total: number; money: (v: number) => string }) {
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  const label = `Outflow blocks sized by amount: ${sorted.slice(0, 2).map((r) => `${r.description} ${money(r.amount)}`).join(' and ')} ${sorted.length > 1 ? 'are' : 'is'} the largest`;
  const anyAuto = rows.some((r) => r.type === 'Auto');
  return (
    <>
      <div role="img" aria-label={label} className="flex h-[330px] flex-wrap content-stretch gap-[3px]">
        {sorted.map((r) => (
          <div
            key={r.key} title={`${r.description}: ${money(r.amount)}`}
            className="box-border min-w-0 overflow-hidden rounded px-2.5 py-2"
            // the board's basis: the share of 1,100px, at least 110px
            style={{ flex: `${r.amount} 1 ${Math.max(110, Math.round((r.amount / total) * 1100))}px`, background: TYPE[r.type].fill, color: TYPE[r.type].fillInk }}
          >
            <p className="truncate text-xs font-medium">{r.description}</p>
            <p className="mt-0.5 text-xs tabular-nums">{money(r.amount)}</p>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-4 text-xs" style={{ color: TX.sec }}>
        {(['Essential', 'Discretionary', ...(anyAuto ? ['Auto' as const] : [])] as OutflowType[]).map((t) => (
          <span key={t} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: TYPE[t].fill }} />{t}</span>
        ))}
        <span>Block size is the amount. Hover for the figure.</span>
      </div>
    </>
  );
}

function EssentialSplit({ essential, discretionary, money }: { essential: number; discretionary: number; money: (v: number) => string }) {
  const all = essential + discretionary;
  if (all <= 0.005) return <p className="text-[13px]" style={{ color: TX.hint }}>No spending this year.</p>; // not-config: under half a penny is nothing
  const pct = Math.round((essential / all) * 100);
  return (
    <>
      <div role="img" aria-label={`Essential ${pct}%, discretionary ${100 - pct}%`} className="flex h-[30px] gap-[2px] overflow-hidden rounded">
        {essential > 0 && <span className="overflow-hidden whitespace-nowrap px-2 py-[7px] text-xs" style={{ flex: `${essential} 1 0`, background: TYPE.Essential.fill, color: '#fff' }}>Essential {pct}%</span>}
        {discretionary > 0 && <span className="overflow-hidden whitespace-nowrap px-2 py-[7px] text-xs" style={{ flex: `${discretionary} 1 0`, background: TYPE.Discretionary.fill, color: '#14171C' }}>{100 - pct}%</span>}
      </div>
      <div className="mt-2 flex justify-between text-[13px] tabular-nums"><span>{money(essential)} essential</span><span>{money(discretionary)} discretionary</span></div>
      <p className="mt-2.5 text-xs" style={{ color: TX.hint }}>
        {discretionary > 0 ? `If money ran short, the discretionary ${money(discretionary)} is what could be cut first.` : 'All of this year’s spending is essential.'}
      </p>
    </>
  );
}
