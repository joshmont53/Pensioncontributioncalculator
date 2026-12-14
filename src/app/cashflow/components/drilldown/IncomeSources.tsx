import { INVESTMENT_WRAPPER_LABELS, taxYearLabel, type CgtResult } from '@calc/core/cashflow';
import { capitalSourceNote, type BondWithdrawalRow, type CapitalSourceRow, type IncomeSourceRow } from '../../drilldown';
import type { Basis } from '../../projection';
import { Avatar, CAPITAL_PILL, capitalPill, PILLS, TX } from './parts';

// The income sources table (moved from YearDrillDown.tsx, FAT-190): each income line, then what came in that isn't
// income: gifts and payouts, asset sales and bond withdrawals.

/** An income the year's draws paid out to cover the shortfall (FAT-116, board ShortfallWorking). */
const AUTO_ROW = '#F4FBF6';
export function AutoMark() {
  return <span className="rounded-[5px] bg-[#DCF2E3] px-[7px] py-px text-[11px] font-semibold text-[#14532D]">Auto</span>;
}

export function IncomeSourcesTable({ rows, inflows, sales, bondRows, cgtByPerson, basis, firstYear, money, name, avatarIndex }: {
  rows: IncomeSourceRow[]; inflows: IncomeSourceRow[]; sales: CapitalSourceRow[]; bondRows: BondWithdrawalRow[]; cgtByPerson: { personId: string; c: CgtResult }[]; basis: Basis; firstYear: number; money: (v: number) => string; name: (id: string) => string; avatarIndex: (id: string) => number;
}) {
  if (rows.length === 0 && inflows.length === 0 && sales.length === 0 && bondRows.length === 0) return <p className="p-4 text-[13px]" style={{ color: TX.hint }}>No active income records for this tax year.</p>;
  const th = 'px-2 py-1.5 text-left text-xs font-medium whitespace-nowrap';
  const td = 'px-2 py-[9px] border-t border-line-soft align-top';
  return (
    <>
      <table className="w-full text-[13px] tabular-nums" aria-label="Income sources">
        <thead style={{ color: TX.sec }}>
          <tr>
            <th className={th}>Person</th><th className={th}>Source</th><th className={th}>Type</th>
            <th className={`${th} text-right`}>Gross ({basis === 'real' ? `today’s money` : 'nominal'})</th>
            <th className={th}>Tax treatment</th><th className={th}>Escalation</th>
          </tr>
        </thead>
        <tbody style={{ color: TX.pri }}>
          {rows.map((r) => (
            <tr key={r.lineId} style={r.auto ? { background: AUTO_ROW } : undefined}>
              <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
              <td className={td}><span className="flex flex-wrap items-baseline gap-2">{r.description}{r.auto && <AutoMark />}</span></td>
              <td className={td}>{r.category}</td>
              <td className={`${td} text-right tabular-nums`}>{money(r.amount)}</td>
              <td className={td}><span className={`inline-block whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[10px] ${PILLS[r.treatment.tone]}`}>{r.treatment.label}</span></td>
              <td className={`${td} text-[11px]`} style={{ color: TX.hint }}>{r.escalation}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="px-2 pt-2" colSpan={3}>Total gross income</td>
            <td className="px-2 pt-2 text-right tabular-nums">{money(rows.reduce((t, r) => t + r.amount, 0))}</td>
            <td /><td />
          </tr>
          {inflows.length > 0 && (
            <>
              <tr>
                <td className="px-2 pt-4 pb-1 text-[11px] font-medium uppercase tracking-[.05em]" style={{ color: TX.hint }} colSpan={6}>Inflows · not income</td>
              </tr>
              {inflows.map((r) => (
                <tr key={r.lineId}>
                  <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
                  <td className={td}>{r.description}</td>
                  <td className={td}>{r.category}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.amount)}</td>
                  <td className={td}><span className={`inline-block whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[10px] ${PILLS[r.treatment.tone]}`}>{r.treatment.label}</span></td>
                  <td className={`${td} text-[11px]`} style={{ color: TX.hint }}>Into the cash reserve</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-2 pt-2" colSpan={3}>Total inflows</td>
                <td className="px-2 pt-2 text-right tabular-nums">{money(inflows.reduce((t, r) => t + r.amount, 0))}</td>
                <td /><td />
              </tr>
            </>
          )}
          {(sales.length > 0 || bondRows.length > 0) && (
            <>
              <tr>
                <td className="px-2 pt-4 pb-1 text-[11px] font-medium uppercase tracking-[.05em]" style={{ color: TX.hint }} colSpan={6}>
                  {bondRows.length > 0 ? 'Asset sales and withdrawals' : 'Asset sales'} · capital, not income
                </td>
              </tr>
              {sales.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
                  <td className={td}>{r.description}</td>
                  <td className={td}>{saleType(r)}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.proceeds)}</td>
                  <td className={td}><span className={`inline-block whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[10px] ${capitalPill(r).tone}`}>{capitalPill(r).label}</span></td>
                  <td className={`${td} text-[11px]`} style={{ color: TX.hint }}>{capitalSourceNote(r, money)}</td>
                </tr>
              ))}
              {bondRows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
                  <td className={td}>{r.description}</td>
                  <td className={td}>Bond withdrawal</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.amount)}</td>
                  <td className={td}><span className={`inline-block whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[10px] ${CAPITAL_PILL}`}>Chargeable event</span></td>
                  <td className={`${td} text-[11px]`} style={{ color: TX.hint }}>{r.note}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-2 pt-2" colSpan={3}>{bondRows.length > 0 ? 'Total from asset sales and withdrawals' : 'Total from asset sales'}</td>
                <td className="px-2 pt-2 text-right tabular-nums">{money(sales.reduce((t, r) => t + r.proceeds, 0) + bondRows.reduce((t, r) => t + r.amount, 0))}</td>
                <td /><td />
              </tr>
              {cgtByPerson.map(({ personId, c }) => (
                <tr key={`cgt-${personId}`}>
                  <td className="px-2 pt-1" colSpan={3}>{name(personId)}’s capital gains tax</td>
                  <td className="px-2 pt-1 text-right tabular-nums">{money(c.tax)}</td>
                  <td />
                  <td className="px-2 pt-1 text-[11px]" style={{ color: TX.hint }}>
                    {money(c.exemptUsed)} of the {money(c.annualExemptAmount)} annual exempt amount used, {money(c.exemptLeft)} left{c.lossesCarriedForward > 0 ? `; ${money(c.lossesCarriedForward)} of losses carried forward` : ''}
                  </td>
                </tr>
              ))}
            </>
          )}
        </tbody>
      </table>
      {sales.length > 0 && (
        <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
          Sale proceeds go to the owners’ cash reserves. They aren’t income, so they’re not in gross income or the income tax figures. Capital gains tax is worked out on each person’s gains for the year together (see the tax card) and paid from their cash reserve; each sale’s share is shown beside it.
        </p>
      )}
      {bondRows.length > 0 && (
        <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
          Bond withdrawals go to the owners’ cash reserves on 6 April. Within the allowance they aren’t taxed when taken; a withdrawal over it is a chargeable event gain at the end of the policy year, which is taxed as the owners’ income with top-slicing relief (shown under Total tax liability), not capital gains tax.
        </p>
      )}
      {basis === 'real' && (
        <div className="mt-2 rounded-md bg-brand-soft px-3 py-[7px] text-[11px] text-brand">Today’s money: amounts divided by CPI inflation since {taxYearLabel(firstYear)}, year by year from the settings.</div>
      )}
    </>
  );
}

/** What a sale row is: "Property sale", "ISA sale", "VCT sale". */
export function saleType(r: CapitalSourceRow): string {
  return r.kind === 'property' ? 'Property sale' : r.kind === 'isa' ? 'ISA sale' : r.kind === 'lisa' ? 'LISA withdrawal' : r.kind === 'venture' ? `${INVESTMENT_WRAPPER_LABELS[r.scheme ?? 'vct']} sale` : 'Investment sale';
}

/** Colours for each type of income in the Visual view, in the order they first appear. */
const TYPE_FILLS = ['#257DE0', '#F2A600', '#00B894', '#EE7FAC', '#F47230', '#6A4CE2', '#1D4E3A', '#9CA3AF'];

/** "Not income, so not listed here: £5,000 gift received, £35,000 from the Share portfolio sale." */
export function notIncomeNote(inflows: IncomeSourceRow[], sales: CapitalSourceRow[], bondRows: BondWithdrawalRow[], money: (v: number) => string, name: (id: string) => string): string | null {
  const items = [
    ...inflows.map((r) => `${money(r.amount)} ${r.category.toLowerCase()} (${name(r.personId)})`),
    ...sales.map((r) => `${money(r.proceeds)} from ${saleType(r).toLowerCase()}: ${r.description}`),
    ...bondRows.map((r) => `${money(r.amount)} bond withdrawal: ${r.description}`),
  ];
  return items.length ? `Not income, so not listed here: ${items.join('; ')}. The Table view lists them.` : null;
}

/** Each income source as a card: who, type, the amount, its tax treatment and how it grows. */
export function IncomeSourceCards({ rows, money, name, avatarIndex }: { rows: IncomeSourceRow[]; money: (v: number) => string; name: (id: string) => string; avatarIndex: (id: string) => number }) {
  if (rows.length === 0) return <p className="p-4 text-[13px]" style={{ color: TX.hint }}>No active income records for this tax year.</p>;
  return (
    <ul aria-label="Income sources" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <li key={r.lineId} aria-label={`${name(r.personId)}: ${r.description}`} className="rounded-[10px] border border-line px-4 py-3.5">
          <div className="flex items-center gap-2"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} size="md" /><span className="text-xs" style={{ color: TX.hint }}>{r.category}</span></div>
          <p className="mt-2 flex flex-wrap items-baseline gap-2 text-sm font-medium">{r.description}{r.auto && <AutoMark />}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{money(r.amount)}</p>
          <p className="mt-1"><span className={`inline-block rounded-[10px] px-2 py-0.5 text-[11px] ${PILLS[r.treatment.tone]}`}>{r.treatment.label}</span></p>
          <p className="mt-1.5 text-xs" style={{ color: TX.hint }}>{r.escalation}</p>
        </li>
      ))}
    </ul>
  );
}

/** Each person's income as one bar, split by type, with the total beside it. */
export function IncomeSourceVisual({ rows, people, money, name, avatarIndex }: { rows: IncomeSourceRow[]; people: string[]; money: (v: number) => string; name: (id: string) => string; avatarIndex: (id: string) => number }) {
  if (rows.length === 0) return <p className="p-4 text-[13px]" style={{ color: TX.hint }}>No active income records for this tax year.</p>;
  const types = [...new Set(rows.map((r) => r.category))];
  const fill = (t: string) => TYPE_FILLS[types.indexOf(t) % TYPE_FILLS.length];
  const totals = people.map((id) => ({ id, parts: types.map((t) => ({ t, v: rows.filter((r) => r.personId === id && r.category === t).reduce((s, r) => s + r.amount, 0) })).filter((x) => x.v > 0) }))
    .map((p) => ({ ...p, total: p.parts.reduce((s, x) => s + x.v, 0) })).filter((p) => p.total > 0);
  const most = Math.max(...totals.map((p) => p.total));
  return (
    <div>
      {totals.map((p) => (
        <div key={p.id} role="img" aria-label={`${name(p.id)}: ${p.parts.map((x) => `${x.t} ${money(x.v)}`).join(', ')}; total ${money(p.total)}`} className="mb-3 grid grid-cols-[90px_1fr_100px] items-center gap-3">
          <span className="flex items-center gap-2 text-[13px]"><Avatar name={name(p.id)} index={avatarIndex(p.id)} size="md" />{name(p.id)}</span>
          <span className="flex h-7 gap-[2px]" style={{ width: `${(p.total / most) * 100}%` }}>
            {p.parts.map((x) => (
              <span key={x.t} title={`${x.t}: ${money(x.v)}`} className="overflow-hidden whitespace-nowrap rounded-[3px] px-2 py-1.5 text-[11px] text-white" style={{ flex: `${x.v} 1 0`, background: fill(x.t) }}>
                {x.t} {money(x.v)}
              </span>
            ))}
          </span>
          <span className="text-right text-sm font-semibold tabular-nums">{money(p.total)}</span>
        </div>
      ))}
      <div className="flex flex-wrap gap-4 text-xs" style={{ color: TX.sec }}>
        {types.map((t) => <span key={t} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: fill(t) }} />{t}</span>)}
      </div>
    </div>
  );
}
