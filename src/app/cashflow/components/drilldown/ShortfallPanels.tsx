import { useState } from 'react';
import { chartRows } from '../../projection';
import { madeByModel } from '../../outflow';
import { placeText, plansDrawn, shortfallWorking, type ShortfallWorking } from '../../shortfall';
import { color } from '../../../kit';
import { TX, type DrillContext } from './parts';

// How the year's shortfall was funded (FAT-116, board ShortfallWorking), at the top of the Income detail tab in a year
// that drew on savings or left spending unpaid: the shortfall and its working step by step, what wasn't paid, the
// year's bar on the chart and the system-made transactions. The tab's own cards follow unchanged.

const RED = '#A32D2D';
const GREEN = '#14532D';
/** The chart's colours (FAT-195), so this card matches the year's bar. */
const C = { inc: color.seriesNet, sales: color.seriesCapital, inflows: color.seriesInflow, drawn: color.seriesCash, disc: '#F09595', ess: RED, spend: color.ink, tax: color.seriesTax };

const box = 'rounded-[14px] border border-line bg-white';
const th = 'whitespace-nowrap px-3 py-2 text-left text-xs font-medium text-[#6B7280]';
const td = 'border-t border-[#F0F1F3] px-3 py-[9px] align-top';

export function ShortfallPanels({ ctx, onOutflow }: { ctx: DrillContext; onOutflow?: () => void }) {
  const { year, money, name, settings } = ctx;
  const w = shortfallWorking(year, money, name, settings);
  if (!w) return null;
  return (
    <>
      <ShortfallSection w={w} money={money} />
      {w.unpaid > 0 && <NotPaid w={w} money={money} />}
      <div className="flex flex-wrap items-start gap-4">
        <SystemMade ctx={ctx} onOutflow={onOutflow} />
        <OnTheChart ctx={ctx} />
      </div>
    </>
  );
}

function ShortfallSection({ w, money }: { w: ShortfallWorking; money: (v: number) => string }) {
  const [open, setOpen] = useState(true);
  const big = w.drawn + w.unpaid;
  const sub = w.unpaid <= 0
    ? 'Spending and tax not covered by regular income. All of it funded from savings; nothing unpaid.'
    : `Spending and tax not covered by regular income. ${w.drawn > 0.005 ? `${money(w.drawn)} funded from savings` : 'Nothing was left in savings to draw'}; ${money(w.unpaid)} of spending not paid.`;
  const notPaid = w.unpaid <= 0 ? 'fully funded'
    : w.unpaidEssential <= 0 ? 'all discretionary'
      : w.unpaidDiscretionary <= 0 ? 'all essential' : `discretionary ${money(w.unpaidDiscretionary)}, essential ${money(w.unpaidEssential)}`;
  const heads = [
    {
      k: 'Spending', v: money(w.essential + w.discretionary + w.otherOutgoings),
      s: `essential ${money(w.essential)}, discretionary ${money(w.discretionary)}${w.otherOutgoings > 0.5 ? `, debt and premiums ${money(w.otherOutgoings)}` : ''}`,
    },
    { k: 'Regular income after tax', v: money(w.regularGross - w.regularTax), s: `${money(w.regularGross)} less ${money(w.regularTax)} tax` },
    { k: 'Drawn from savings', v: money(w.drawn), s: `tax on the draws ${money(w.drawTax)}` },
    { k: 'Not paid', v: money(w.unpaid), s: notPaid, ink: w.unpaid <= 0 ? GREEN : RED },
  ];
  const tTaken = w.rows.reduce((t, r) => t + r.taken, 0);
  const tTax = w.rows.reduce((t, r) => t + r.tax, 0);
  return (
    <section aria-label="Shortfall" className={`${box} px-5 py-4`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[13px] text-[#6B7280]">Against the spending target</p>
          <p className="mt-0.5 text-[28px] font-semibold tabular-nums" style={{ color: RED }}>−{money(big)}</p>
          <p className="mt-0.5 text-[13.5px] text-[#374151]">{sub}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" aria-expanded={open} aria-controls="shortfall-working" onClick={() => setOpen((o) => !o)} className="h-[34px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] font-medium">
            {open ? 'Hide working ▴' : 'Show working ▾'}
          </button>
          <a href="#shortfall-working" onClick={() => setOpen(true)} className="flex h-[34px] items-center rounded-lg border border-[#D1D5DB] px-3 text-[13px] font-medium text-brand">Open full working ↗</a>
        </div>
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-3 tabular-nums md:grid-cols-4">
        {heads.map((h) => (
          <div key={h.k} className="rounded-[10px] bg-[#F9FAFB] px-3 py-2.5">
            <p className="text-xs text-[#6B7280]">{h.k}</p>
            <p className="mt-0.5 text-base font-semibold" style={{ color: h.ink ?? TX.pri }}>{h.v}</p>
            <p className="mt-0.5 text-xs text-[#6B7280]">{h.s}</p>
          </div>
        ))}
      </div>
      {open && (
        <div id="shortfall-working" className="mt-4 overflow-x-auto rounded-xl border border-line">
          <div className="px-3.5 pt-3 pb-1">
            <h2 className="text-[15px] font-semibold">The working, step by step ({w.strategy})</h2>
            <p className="mt-[3px] text-[12.5px] tabular-nums text-[#6B7280]">Gap to fund: {money(w.gap)}, the spending and tax that regular income and the cash reserves above their floors don’t cover.</p>
          </div>
          <table aria-label="The working, step by step" className="w-full min-w-[900px] border-collapse text-[13px] tabular-nums">
            <thead><tr><th className={th}>Step</th><th className={th}>Plan</th><th className={`${th} text-right`}>Taken</th><th className={`${th} text-right`}>Tax on it</th><th className={`${th} text-right`}>Into cash</th><th className={`${th} text-right`}>Gap left</th></tr></thead>
            <tbody>
              {w.rows.length === 0 && (
                <tr><td className={td} colSpan={6} style={{ color: TX.hint }}>Nothing was left in the savings to draw.</td></tr>
              )}
              {w.rows.map((r) => {
                const took = r.taken > 0.005;
                return (
                  <tr key={r.n} style={{ background: took ? '#fff' : '#FCFCFD' }}>
                    <td className={`${td} w-[230px] font-medium`}>{r.n}. {r.step}</td>
                    <td className={td}><span className="block font-medium" style={{ color: took ? TX.pri : '#6B7280' }}>{r.plan}</span><span className="mt-0.5 block text-xs text-[#6B7280]">{r.how}</span></td>
                    <td className={`${td} text-right`}>{took ? money(r.taken) : '–'}</td>
                    <td className={`${td} text-right`}>{r.tax > 0.005 ? money(r.tax) : '–'}</td>
                    <td className={`${td} text-right`}>{r.net > 0.005 ? money(r.net) : '–'}</td>
                    <td className={`${td} text-right font-medium`}>{money(r.left)}</td>
                  </tr>
                );
              })}
              <tr className="bg-[#F9FAFB] font-semibold">
                <td className={td}>Total</td><td className={td} />
                <td className={`${td} text-right`}>{money(tTaken)}</td><td className={`${td} text-right`}>{money(tTax)}</td><td className={`${td} text-right`}>{money(w.raised)}</td>
                <td className={`${td} text-right`} style={{ color: w.unpaid > 0 ? RED : GREEN }}>{w.unpaid > 0 ? `${money(w.unpaid)} not paid` : money(0)}</td>
              </tr>
            </tbody>
          </table>
          <p className="border-t border-[#F0F1F3] px-3.5 pt-2.5 pb-3 text-[12.5px] leading-normal text-[#4B5563]">
            Each step searches for the amount whose value after tax covers the gap, recalculating the whole household’s tax each try: bands and allowances, the gain part of a sale, the tax-free quarter of a pension. It stops at the step’s limit or when the plan is empty. No fixed rates.
          </p>
        </div>
      )}
    </section>
  );
}

function NotPaid({ w, money }: { w: ShortfallWorking; money: (v: number) => string }) {
  const discPaid = Math.max(0, w.discretionary - w.unpaidDiscretionary);
  const text = w.unpaidEssential <= 0
    ? `All ${money(w.essential)} of essential spending is paid; ${money(discPaid)} of the discretionary spending is paid and ${money(w.unpaidDiscretionary)} isn’t.`
    : `None of the ${money(w.discretionary)} of discretionary spending is paid, and ${money(w.unpaidEssential)} of the ${money(w.essential)} of essential spending isn’t either.`;
  return (
    <section aria-label="Spending not paid" className="rounded-[14px] border border-[#F2C9C9] bg-[#FFFBFB] px-5 py-3.5">
      <h2 className="text-base font-semibold" style={{ color: RED }}>Spending not paid: {money(w.unpaid)}</h2>
      <p className="mt-1 text-[13.5px] leading-normal text-[#374151]">Savings ran out, so discretionary spending is left unpaid first. {text}</p>
      <div className="mt-2.5 grid max-w-[640px] grid-cols-2 gap-3 tabular-nums">
        <div className="rounded-[10px] bg-[#FCEBEB] px-3 py-2.5"><p className="text-xs text-[#7A2222]">Discretionary not paid</p><p className="mt-0.5 text-base font-semibold" style={{ color: RED }}>{money(w.unpaidDiscretionary)} of {money(w.discretionary)}</p></div>
        <div className="rounded-[10px] bg-[#F9FAFB] px-3 py-2.5"><p className="text-xs text-[#6B7280]">Essential not paid</p><p className="mt-0.5 text-base font-semibold">{money(w.unpaidEssential)} of {money(w.essential)}</p></div>
      </div>
    </section>
  );
}

/**
 * The year's bar on the cash flow chart, from the chart's own figures for the year (its tax stacked on it, as in the
 * Detailed view), and the spending and tax line against it.
 */
function OnTheChart({ ctx }: { ctx: DrillContext }) {
  const { year, people, money } = ctx;
  const r = chartRows({ years: [year], warnings: [] } as unknown as Parameters<typeof chartRows>[0], people, 'nominal')[0];
  const moneyIn = [
    { t: r.intoPlans > 0 ? 'Take-home income' : 'Net income', c: C.inc, v: r.netBar },
    { t: r.withdrawals > 0 ? 'Sales and withdrawals, after CGT' : 'Asset sales, after CGT', c: C.sales, v: r.salesAfterCgt },
    { t: 'Gifts, inheritances and payouts', c: C.inflows, v: r.inflowsBar },
    { t: 'Drawn from savings', c: C.drawn, v: r.drawnBar },
    { t: 'Tax', c: C.tax, v: r.taxWithCgt, hide: true },
    { t: 'Discretionary not paid', c: C.disc, v: r.unpaidDiscretionary },
    { t: 'Essential not paid', c: C.ess, v: r.unpaidEssential },
  ];
  const bars = [
    { name: 'Money in', parts: moneyIn.filter((p) => p.v >= 0.5) },
    { name: 'Money out', parts: [{ t: 'Spending', c: C.spend, v: r.outgoings }, { t: r.cgt > 0 ? 'Tax and CGT' : 'Tax', c: C.tax, v: r.taxWithCgt }].filter((p) => p.v > 0.005) },
  ];
  const key = [...moneyIn.filter((p) => !p.hide && (p.v >= 0.5 || (r.unfunded >= 0.5 && (p.c === C.disc || p.c === C.ess)))), ...bars[1].parts];
  return (
    <section aria-label="The year on the chart" className={`${box} min-w-0 flex-[1_1_380px] px-[18px] py-3.5`}>
      <h2 className="text-base font-semibold">On the chart</h2>
      {bars.map((b) => {
        const total = b.parts.reduce((t, p) => t + p.v, 0);
        return (
          <div key={b.name} className="mt-3">
            <p className="flex justify-between text-[13px] tabular-nums"><span className="font-medium">{b.name}</span><span>{money(total)}</span></p>
            <div role="img" aria-label={`${b.name} ${money(total)}: ${b.parts.map((p) => `${p.t} ${money(p.v)}`).join(', ')}`} className="mt-[5px] flex h-[26px] overflow-hidden rounded-md">
              {b.parts.map((p) => <span key={p.t} style={{ flex: `${p.v} 1 0`, background: p.c }} />)}
            </div>
          </div>
        );
      })}
      <ul className="mt-3 grid gap-[5px]">
        {key.map((k) => (
          <li key={k.t} className="flex items-center gap-2 text-[12.5px] tabular-nums text-[#374151]">
            <span aria-hidden className="size-3 rounded-[3px]" style={{ background: k.c }} /><span className="flex-1">{k.t}</span><span>{money(k.v)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs text-[#6B7280]">Red is only ever spending that couldn’t be paid.</p>
    </section>
  );
}

/** What the engine made to fund the shortfall: the plans drawn, from the Outflow tab's "Made by the model this year". */
function SystemMade({ ctx, onOutflow }: { ctx: DrillContext; onOutflow?: () => void }) {
  const { year, people, money, settings } = ctx;
  const rows = madeByModel(year, people, money, settings).filter((r) => r.key.startsWith('plan:'));
  if (rows.length === 0) return null;
  return (
    <section aria-label="System-made transactions" className={`${box} min-w-0 flex-[999_1_560px] overflow-x-auto`}>
      <div className="flex flex-wrap justify-between gap-3 px-[18px] pt-3.5 pb-1.5">
        <h2 className="text-base font-semibold">On the Outflow tab: system-made transactions</h2>
        {onOutflow && <button type="button" onClick={onOutflow} className="text-[13px] font-medium text-brand">Outflow detail →</button>}
      </div>
      <table aria-label="System-made transactions" className="w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
        <thead><tr><th className={th}>What</th><th className={th}>From</th><th className={th}>To</th><th className={`${th} text-right`}>Amount</th><th className={th}>Why</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.key}><td className={td}>{t.what}</td><td className={td}>{t.from}</td><td className={td}>{t.to}</td><td className={`${td} text-right`}>{money(t.amount)}</td><td className={`${td} text-[#4B5563]`}>{t.why}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * On a plan's panel (Assets & liabilities): what the shortfall funding took from it this year and its place in the
 * year's draw order, "3rd this year, after Joint savings and Bob’s general account" (FAT-116).
 */
export function DrawnNote({ ctx, planId }: { ctx: DrillContext; planId: string }) {
  const p = plansDrawn(ctx.year, ctx.money, ctx.name, ctx.settings).find((x) => x.planId === planId);
  if (!p) return null;
  return (
    <p className="mt-2.5 rounded-md bg-[#F1F5F9] px-2.5 py-1.5 text-xs leading-normal text-[#334155]">
      <span className="font-medium">Drawn to cover the shortfall: {ctx.money(p.amount)}</span> · {placeText(p)}
    </p>
  );
}
