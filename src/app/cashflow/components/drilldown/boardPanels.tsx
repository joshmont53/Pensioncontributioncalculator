import type { ReactNode } from 'react';
import {
  BOND_WRAPPER_LABELS, INVESTMENT_WRAPPER_LABELS, longDate, OTHER_ASSET_KIND_LABELS, STUDENT_LOAN_PLAN_LABELS, taxYearLabel,
  type AssetYear, type InvestmentTransferYear, type Liability, type LiabilityYear, type PersonYear, type ProjectionYear, type StudentLoanBalanceYear,
} from '@calc/core/cashflow';
import { bondEncashmentRows } from '../../bonds';
import { isaUsed } from '../../yearSummary';
import { Avatar, type DrillContext } from './parts';
import { DrawnNote } from './ShortfallPanels';
import { drawnFrom } from '../../shortfall';
import { Badge, Line, subBox, Track } from './PensionsPanel';
import { BondCard, CashAccountCard, investmentTransferNote, InvestmentCard, OtherAssetCard, PropertyCard, StudentLoanCard } from './assetCards';

// The Assets & liabilities Visual's panels below the pensions (FAT-110), as the DrillAssets board: bonds and the 5%
// allowance, ISAs and the ISA allowance, general accounts and VCT/EIS/SEIS lots, cash, property, other assets and debts.
// Every figure is the engine's for the year, or its history and plans in the other projected years.

const GREEN = '#00B894';
const LIGHT_GREEN = '#6EDCC0';
const BLUE = '#257DE0';
const PURPLE = '#7C3AED';
const ORANGE = '#F47230';
const AMBER = '#F2A600';
const GREY = '#9CA3AF';
const DARK_GREEN = '#1D4E3A';
const HATCH = 'repeating-linear-gradient(135deg,#A32D2D 0 2px,#FCEBEB 2px 6px)';
const kText = 'text-xs text-[#6B7280]';
const SEGMENT_GRID_MAX = 200; // not-config: more segments than this aren't drawn one by one
const MONTHS_IN_A_YEAR = 12; // not-config: months in a year

type Money = (v: number) => string;
const pct = (share: number) => `${Math.round(share * 100)}%`; // not-config: as a whole percentage
const rate = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const signed = (v: number, money: Money) => (Math.abs(v) < 0.5 ? money(0) : `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`);
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const yearOf = (iso: string) => iso.slice(0, 4); // not-config(not a tax figure): the year in YYYY-MM-DD
const addYears = (iso: string, n: number) => `${Number(yearOf(iso)) + n}${iso.slice(4)}`; // not-config(not a tax figure): the year in YYYY-MM-DD

/** "Ann’s", "Joint, half each" or "Joint: Ann 60%, Bob 40%". */
function ownersLine(owners: readonly { personId: string; share: number }[], name: (id: string) => string): string {
  if (owners.length === 1) return `${name(owners[0].personId)}’s`;
  if (owners.length === 2 && Math.abs(owners[0].share - owners[1].share) < 1e-6) return 'Joint, half each'; // not-config: equal shares
  return `Joint: ${owners.map((o) => `${name(o.personId)} ${pct(o.share)}`).join(', ')}`;
}

/** An asset in each projected year, in order. */
function history(ctx: DrillContext, assetId: string): { year: number; a: AssetYear }[] {
  return (ctx.years ?? []).flatMap((y) => {
    const a = y.assets.find((x) => x.assetId === assetId);
    return a ? [{ year: y.year, a }] : [];
  });
}

/** A panel: the board's ".sub" box, with a title, a line under it and a badge. */
function Panel({ label, title, sub, badge, tone, children, className = '', drawn }: {
  label: string; title: ReactNode; sub?: ReactNode; badge?: ReactNode; tone?: Parameters<typeof Badge>[0]['tone']; children?: ReactNode; className?: string;
  /** What the shortfall funding took from it this year (FAT-116). */
  drawn?: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className={`${subBox} ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-sm font-semibold">{title}</p>{sub && <p className={`${kText} mt-0.5`}>{sub}</p>}</div>
        {badge && <Badge tone={tone}>{badge}</Badge>}
      </div>
      {children}
      {drawn}
    </div>
  );
}

/** The big figure, with a note after it: "£0 from £30,000". */
function Big({ value, note, size = 'text-xl' }: { value: string; note?: string; size?: string }) {
  return <p className={`mt-2.5 ${size} font-semibold tabular-nums`}>{value}{note && <span className="text-[13px] font-normal text-[#6B7280]"> {note}</span>}</p>;
}

/** A bar of parts side by side, each its share of the whole. */
function Split({ parts, label, height = 'h-3' }: { parts: { value: number; fill: string }[]; label: string; height?: string }) {
  const shown = parts.filter((p) => p.value > 0.5);
  if (shown.length === 0) return null;
  return (
    <div role="img" aria-label={label} className={`mt-2.5 flex ${height} gap-[2px] overflow-hidden rounded-[3px]`}>
      {shown.map((p, i) => <span key={i} style={{ flex: `${p.value} 1 0`, background: p.fill }} />)}
    </div>
  );
}

function Key({ fill, children, round }: { fill: string; children: ReactNode; round?: boolean }) {
  return <span><span className={`mr-1 inline-block size-2 ${round ? 'rounded-full' : 'rounded-[2px]'}`} style={{ background: fill }} />{children}</span>;
}

/** A transfer between plans (FAT-174), as a row: "Transferred out to …", with what it cost under it. */
function transferLines(moves: readonly InvestmentTransferYear[], money: Money): ReactNode[] {
  return moves.map((t) => {
    const note = t.direction === 'out' ? investmentTransferNote(t, money) : t.monthsOutOfMarket > 0 ? `${t.monthsOutOfMarket} month${t.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : undefined;
    const k = t.direction === 'in'
      ? `${t.kind === 'cash_to_isa' ? 'Paid in' : 'Transferred in'} from ${t.otherLabel}`
      : t.kind === 'cash_to_isa' ? `Paid into ${t.otherLabel}` : t.kind === 'bed_and_sipp' ? `Bed and SIPP into ${t.otherLabel}` : t.kind === 'bed_and_isa' ? `Bed and ISA into ${t.otherLabel}` : `Transferred out to ${t.otherLabel}`;
    const rows = [<Line key={`${t.eventId}:${t.direction}`} k={<>{k}{note && <span className="block text-[11px] text-[#6B7280]">{note}</span>}</>} v={t.direction === 'in' ? `+${money(t.arrives)}` : `−${money(t.gross)}`} />];
    if (t.direction === 'out' && (t.soldForTax ?? 0) > 0) rows.push(<Line key={`${t.eventId}:tax`} k="Sold for the capital gains tax" v={`−${money(t.soldForTax!)}`} />);
    return rows;
  }).flat();
}

/**
 * The asset's full working for the year, folded away under the panel: every figure the engine gives for it (the
 * earlier tickets' cards: a bond's chargeable event working, a sale's base cost and relief, a loan's interest rate).
 */
function Working({ children }: { children: ReactNode }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs font-medium text-[#185FA5]">Show the working</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

/** A share passing on at a death this year: what's left of the transfers out once sales and moves are taken off. */
const passesOn = (out: number) => (out > 0.5 ? out : 0);

// ------------------------------------------------------------------ investment bonds

export function BondPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, name, year } = ctx;
  const b = a.bond!;
  const al = b.allowance;
  const held = b.surrendered ? 0 : b.segments;
  const change = a.closing - a.opening;
  const first = rowsOne(a);
  const past = history(ctx, a.assetId).filter((h) => h.year <= year.year);
  const takenYears = past.filter((h) => h.a.bond!.withdrawals.some((w) => w.taken > 0 && w.method === 'across')).map((h) => h.year);
  const used = b.withdrawalsToDate;
  const canTake = b.surrendered ? 0 : al.carriedForward;
  const built = used + canTake;
  const taken = b.withdrawals.filter((w) => w.taken > 0 && !w.withdrawalId.endsWith(':surrender'));
  const out = b.transfers?.filter((m) => m.direction === 'out') ?? [];
  const death = passesOn(a.transfersOut - taken.reduce((t, w) => t + w.taken, 0) - (b.paidOutOnDeath ?? 0) - out.reduce((t, m) => t + m.gross, 0));
  const joint = b.owners.length > 1;
  return (
    <div role="group" aria-label={a.label} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <div className="flex flex-wrap items-start gap-2.5">
          {joint
            ? <span aria-hidden className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[#E9F7F1] text-[10px] font-semibold text-[#14532D]">{b.owners.map((o) => name(o.personId)[0]).join('+')}</span>
            : <Avatar name={name(b.owners[0].personId)} index={ctx.avatarIndex(b.owners[0].personId)} size="md" />}
          <div className="min-w-[200px] flex-1">
            <p className="text-[15px] font-semibold">{a.label}</p>
            <p className={`${kText} mt-0.5`}>{[ownersLine(b.owners, name), `taken out ${monthYear(b.startDate)}`, `${b.segmentsBought} segments`].join(' · ')}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="purple">{BOND_WRAPPER_LABELS[b.wrapper].replace(/ bond$/, '')}</Badge>
            <Badge tone="green">Top-slicing relief applies</Badge>
            {b.surrendered && <Badge tone="amber">Surrendered this year</Badge>}
            {b.endedOnDeath && <Badge tone="amber">Paid out on death</Badge>}
          </div>
        </div>
        <Big value={money(a.closing)} note={`at the end of the year, ${Math.abs(change) < 0.5 ? 'no change' : `${change > 0 ? 'up' : 'down'} ${money(Math.abs(change))}`}`} />
        <div className="mt-3 grid grid-cols-2 gap-2 tabular-nums md:grid-cols-4">
          <Tile k="Premiums paid" v={money(b.premiumsPaid)} />
          <Tile k="Segments left" v={`${held} of ${b.segmentsBought}`} />
          <Tile k="Value of a segment" v={held > 0 ? money(a.closing / held) : '—'} />
          <Tile k="Gain per segment if cashed in" v={first ? money(first.gain) : '—'} />
        </div>
        {!b.surrendered && a.closing > 0.5 && (
          <div className={`${subBox} mt-2.5`}>
            <div className="flex flex-wrap justify-between gap-2.5 text-[13px]"><span className="font-medium">{rate(al.rate)} tax-deferred withdrawals</span><span className="tabular-nums">{money(used)} used of {money(built)} built up · {built > 0 ? pct(used / built) : '0%'}</span></div>
            <Split height="h-3" label={`${rate(al.rate)} allowance: ${money(used)} used, ${money(canTake)} available`} parts={[{ value: used, fill: BLUE }, { value: canTake, fill: GREEN }]} />
            <div className="mt-2.5 grid grid-cols-3 gap-2.5 tabular-nums">
              <div><p className={kText}><span className="mr-[5px] inline-block size-2 rounded-[2px]" style={{ background: BLUE }} />{takenYears.length ? `Used, ${takenYears[0]} to ${takenYears[takenYears.length - 1] + 1}` : 'Used so far'}</p><p className="mt-[3px] text-[15px] font-semibold">{money(used)}</p></div>
              <div><p className={kText}><span className="mr-[5px] inline-block size-2 rounded-[2px]" style={{ background: GREEN }} />Can take now, no tax yet</p><p className="mt-[3px] text-[15px] font-semibold">{money(canTake)}</p></div>
              <div><p className={kText}>Added each policy year</p><p className="mt-[3px] text-[15px] font-semibold">{money(al.policyYear <= al.years ? b.premiumsPaid * al.rate : 0)}</p></div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-[18px] gap-y-1 border-t border-[#F3F4F6] pt-2 text-xs tabular-nums text-[#4B5563]">
              <span>Allowance started {monthYear(b.startDate)}</span>
              <span>Policy years done: {Math.max(0, al.policyYear - 1)}</span>
              {al.policyYear < al.years
                ? <span>Next {rate(al.rate)} added: {monthYear(addYears(b.startDate, al.policyYear))}</span>
                : <span>All {al.years} years’ allowance added</span>}
              {al.policyYear + 1 === al.years && <span>That’s the last: {al.years}-year limit</span>}
            </div>
          </div>
        )}
        <div className="mt-2">
          {(b.transfers ?? []).map((m) => (
            <Line key={`${m.eventId}-${m.direction}`}
              k={m.kind === 'bond_assign' ? (m.direction === 'out' ? `Assigned to ${m.otherLabel}` : `Assigned from ${m.otherLabel}`) : m.direction === 'out' ? `Surrendered to move to ${m.otherLabel}` : `Premium from ${m.otherLabel}`}
              v={m.direction === 'out' ? `−${money(m.gross)}` : `+${money(m.arrives)}`} />
          ))}
          {(b.paidOutOnDeath ?? 0) > 0 && <Line k="Paid out on the last life assured’s death" v={`−${money(b.paidOutOnDeath!)}`} />}
          {death > 0 && <Line k="Passes on at death" v={`−${money(death)}`} />}
        </div>
        <p className={`mt-2.5 text-xs leading-normal text-[#6B7280]`}>{bondNote(a, money)}</p>
        <Working><BondCard asset={a} name={name} money={money} /></Working>
        <DrawnNote ctx={ctx} planId={b.bondId} />
      </div>
      <BondSegments ctx={ctx} asset={a} />
    </div>
  );
}

const rowsOne = (a: AssetYear) => bondEncashmentRows(a).find((r) => r.segments === 1) ?? null;

function Tile({ k, v }: { k: string; v: string }) {
  return <div className={subBox}><p className={kText}>{k}</p><p className="mt-[3px] text-[17px] font-semibold">{v}</p></div>;
}

/** This year's withdrawals and chargeable events, in words. */
function bondNote(a: AssetYear, money: Money): string {
  const b = a.bond!;
  const across = b.withdrawals.filter((w) => w.method === 'across' && w.taken > 0).reduce((t, w) => t + w.taken, 0);
  const parts = [across > 0 ? `${money(across)} taken this year${b.allowance.excess > 0 ? `, ${money(b.allowance.excess)} over the allowance` : ', within the allowance'}.` : 'Nothing taken this year.'];
  for (const e of b.events) {
    if (e.kind === 'excess') parts.push(`The excess is a gain of ${money(e.gain)} at the end of the policy year, taxed with top-slicing relief.`);
    else if (e.kind === 'death') parts.push(`On the last life assured’s death it pays out, a gain of ${money(e.gain)}, taxed with top-slicing relief.`);
    else parts.push(`${e.kind === 'surrender' ? 'Every segment was' : `${e.segments} segment${e.segments === 1 ? ' was' : 's were'}`} cashed in on ${longDate(e.date)} for a gain of ${money(e.gain)}, taxed this year with top-slicing relief.`);
  }
  return parts.join(' ');
}

/** Each segment as a dot: cashed in (and when), planned to be, or still invested. */
function BondSegments({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, year } = ctx;
  const b = a.bond!;
  const bought = b.segmentsBought;
  if (bought <= 0 || bought > SEGMENT_GRID_MAX) return null;
  const all = history(ctx, a.assetId);
  const cashedIn = (h: { a: AssetYear }) => h.a.bond!.withdrawals.reduce((t, w) => t + (w.method !== 'across' ? (w.segments ?? 0) : 0), 0);
  const held = b.surrendered ? 0 : b.segments;
  const pastByYear = all.filter((h) => h.year <= year.year).map((h) => ({ year: h.year, n: cashedIn(h) })).filter((x) => x.n > 0);
  const before = Math.max(0, bought - held - pastByYear.reduce((t, x) => t + x.n, 0));
  let left = held;
  const planned = all.filter((h) => h.year > year.year).map((h) => {
    const n = Math.min(left, cashedIn(h));
    left -= n;
    return { year: h.year, n };
  }).filter((x) => x.n > 0);
  const value = held > 0 ? a.closing / held : 0;
  const dots: { title: string; kind: 'gone' | 'planned' | 'held' }[] = [
    ...Array.from({ length: before }, () => ({ title: 'Cashed in before the projection', kind: 'gone' as const })),
    ...pastByYear.flatMap((x) => Array.from({ length: x.n }, () => ({ title: `Cashed in in ${taxYearLabel(x.year)}`, kind: 'gone' as const }))),
    ...planned.flatMap((x) => Array.from({ length: x.n }, () => ({ title: `Worth ${money(value)} now; planned to cash in in ${taxYearLabel(x.year)}`, kind: 'planned' as const }))),
  ];
  while (dots.length < bought) dots.push({ title: `Worth ${money(value)} at the end of the year`, kind: 'held' });
  const stillIn = held - planned.reduce((t, x) => t + x.n, 0);
  const legend = [
    ...(before > 0 ? [{ kind: 'gone' as const, text: `Cashed in before the projection: ${before}` }] : []),
    ...pastByYear.map((x) => ({ kind: 'gone' as const, text: `Surrendered in ${taxYearLabel(x.year)}: ${x.n}` })),
    ...planned.map((x) => ({ kind: 'planned' as const, text: `Planned to surrender in ${taxYearLabel(x.year)}: ${x.n}` })),
    { kind: 'held' as const, text: `Still invested: ${stillIn}` },
  ];
  const dot = (kind: 'gone' | 'planned' | 'held') => (kind === 'gone' ? { background: PURPLE } : kind === 'planned' ? { border: `2px solid ${BLUE}` } : { background: GREEN });
  return (
    <div>
      <p className="mb-2 text-[13px] font-medium">Segments</p>
      <div role="img" aria-label={`${bought} segments: ${legend.map((l) => l.text.replace(':', '')).join(', ')}`} className="grid grid-cols-10 gap-1.5">
        {dots.map((d, i) => <span key={i} title={`Segment ${i + 1}: ${d.title}`} className="box-border aspect-square rounded-full" style={dot(d.kind)} />)}
      </div>
      <div className="mt-3 flex flex-col gap-1.5 text-xs text-[#4B5563]">
        {legend.map((l) => <span key={l.text} className="flex items-center gap-2"><span className="box-border size-3 rounded-full" style={dot(l.kind)} />{l.text}</span>)}
      </div>
      <p className={`${kText} mt-2.5`}>Hover a segment for its value and history.</p>
    </div>
  );
}

// ------------------------------------------------------------------ ISAs

/** A stocks and shares ISA: start, growth and what was taken out, tax-free. */
export function IsaPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money } = ctx;
  const v = a.investment!;
  const sold = v.sales.reduce((t, x) => t + x.sold, 0);
  const moved = (v.transfers ?? []).filter((t) => t.direction === 'out').reduce((t, x) => t + x.gross + (x.soldForTax ?? 0), 0);
  const movedIn = (v.transfers ?? []).filter((t) => t.direction === 'in').reduce((t, x) => t + x.arrives, 0);
  const takenOut = sold + v.paidOut;
  const death = passesOn(a.transfersOut - sold - moved);
  const net = a.growth - a.charges;
  const paidIn = a.contributions;
  return (
    <Panel drawn={<DrawnNote ctx={ctx} planId={a.investment!.investmentId} />} label={a.label!} title={a.label} sub={`Risk ${v.riskLevel} · tax-free growth and withdrawals`} badge={a.closing < 0.5 && a.opening > 0.5 ? 'Emptied this year' : a.opening < 0.5 && a.closing > 0.5 ? 'New this year' : undefined} tone={a.closing < 0.5 ? 'amber' : 'green'}>
      <Big value={money(a.closing)} note={`from ${money(a.opening)}`} />
      <Split label={`Start ${money(a.opening)}, growth ${money(Math.max(0, net))}, paid in ${money(paidIn + movedIn)}, taken out ${money(takenOut + moved)}`}
        parts={[{ value: a.opening, fill: GREEN }, { value: Math.max(0, net), fill: LIGHT_GREEN }, { value: paidIn + movedIn, fill: BLUE }, { value: takenOut + moved, fill: HATCH }]} />
      <div className="mt-2">
        <Line k="Growth" v={signed(net, money)} />
        {a.contributions > 0.5 && <Line k="Paid in" v={money(a.contributions)} />}
        {transferLines(v.transfers ?? [], money)}
        {death > 0 && <Line k="Passes on at death" v={`−${money(death)}`} />}
        <Line k="Taken out, tax-free" v={takenOut > 0.5 ? `${money(takenOut)}${sold > 0.5 ? (v.paidOut > 0.5 ? `: ${money(sold)} sold, ${money(v.paidOut)} income` : ', sold to the cash reserve') : ' income paid out'}` : money(0)} last />
      </div>
      <Working><InvestmentCard asset={a} name={ctx.name} money={money} /></Working>
    </Panel>
  );
}

/** A Lifetime ISA (FAT-97): what's paid in against its limit, the bonus, and when it can be taken without the charge. */
export function LisaPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, settings, people, name } = ctx;
  const v = a.investment!;
  const owner = v.owners[0]?.personId;
  const dob = people.find((p) => p.id === owner)?.dateOfBirth;
  const limit = Number(settings['isa.lifetimeLimit'] ?? 0);
  const maxAge = Number(settings['isa.lifetimeMaxContributionAge'] ?? 0);
  const freeAge = Number(settings['isa.lifetimeChargeFreeAge'] ?? 0);
  const charge = Number(settings['isa.lifetimeWithdrawalCharge'] ?? 0);
  const sold = v.sales.reduce((t, x) => t + x.sold, 0);
  const charged = v.sales.reduce((t, x) => t + (x.charge ?? 0), 0);
  return (
    <Panel drawn={<DrawnNote ctx={ctx} planId={a.investment!.investmentId} />} label={a.label!} title={a.label} sub={`${owner ? `${name(owner)}’s · ` : ''}Risk ${v.riskLevel}`}>
      <Big value={money(a.closing)} size="text-lg" />
      <div className="mt-1">
        <Line k="Paid in this year" v={`${money(v.paidIn)} of ${money(limit)}`} />
        <Line k="Government bonus" v={signed(v.bonus, money)} />
        <Line k="Growth" v={signed(a.growth - a.charges, money)} />
        {transferLines(v.transfers ?? [], money)}
        {sold > 0.5 && <Line k="Taken out" v={charged > 0.5 ? `${money(sold)}, ${money(charged)} charge` : `${money(sold)}, no charge`} />}
        <Line k="Payments allowed until" v={dob ? `${maxAge}, in ${Number(yearOf(dob)) + maxAge}` : String(maxAge)} />
        <Line k="Free to take from" v={`${freeAge}; ${pct(charge)} charge before`} last />
      </div>
      <Working><InvestmentCard asset={a} name={name} money={money} /></Working>
    </Panel>
  );
}

/** Each client's ISA allowance used this year. */
export function IsaAllowancePanel({ ctx, living }: { ctx: DrillContext; living: { id: string; firstName: string; py: PersonYear }[] }) {
  const { money, settings } = ctx;
  const limit = Number(settings['isa.annualLimit'] ?? 0);
  return (
    <div role="group" aria-label="ISA allowance this year" className={subBox}>
      <p className="text-sm font-semibold">ISA allowance this year</p>
      {living.map(({ id, firstName, py }) => {
        const used = isaUsed(py);
        return (
          <div key={id} className="mt-3">
            <div className="flex justify-between text-[12.5px] tabular-nums"><span>{firstName}</span><span>{money(used)} of {money(limit)}</span></div>
            <div className="mt-[5px]"><Track share={limit ? used / limit : 0} fill={used > limit ? '#DC2626' : GREEN} height="h-2" /></div>
            <p className={`${kText} mt-1`}>{isaParts(py, money)}</p>
          </div>
        );
      })}
      <p className="mt-2.5 text-xs leading-[1.45] text-[#6B7280]">Payments in, Bed and ISA and Lifetime ISA payments all count. Unused allowance is lost at 5 April.</p>
    </div>
  );
}

/** What made up a person's ISA subscriptions this year: payments in, Bed and ISA and Lifetime ISA payments. */
function isaParts(p: PersonYear, money: Money): string {
  const lisa = (p.lisaPayments ?? []).reduce((t, x) => t + x.paid, 0);
  const parts = [
    (p.isaPayments ?? 0) > 0 ? `${money(p.isaPayments!)} paid in` : '',
    (p.isaSubscriptions ?? 0) > 0 ? `${money(p.isaSubscriptions!)} by Bed and ISA` : '',
    lisa > 0 ? `${money(lisa)} into the Lifetime ISA` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing paid in';
}

// ------------------------------------------------------------------ general accounts and VCT/EIS/SEIS

/** The owners' capital gains tax working for a sale: their exempt amount used, the taxed gain and the tax. */
function saleTax(year: ProjectionYear, saleIds: readonly string[]) {
  let exempt = 0, taxable = 0, tax = 0, gain = 0;
  for (const p of year.people) {
    const disposals = p.taxDetail?.capitalGainsTax?.disposals ?? [];
    (p.capitalGains ?? []).forEach((g, i) => {
      if (!saleIds.includes(g.saleId)) return;
      gain += g.gain;
      const d = disposals[i];
      if (d) { exempt += d.exemptUsed; taxable += d.taxable; tax += d.tax; }
    });
  }
  return { exempt, taxable, tax, gain };
}

/** A general investment account: a sale and what it was made of, or the year's growth and dividends. */
export function GeneralPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, year, settings } = ctx;
  const v = a.investment!;
  const sales = v.sales.filter((x) => x.sold > 0);
  const sold = sales.reduce((t, x) => t + x.sold, 0);
  const cost = sales.reduce((t, x) => t + x.cost, 0);
  const gain = sales.reduce((t, x) => t + x.gain, 0);
  const moved = (v.transfers ?? []).filter((t) => t.direction === 'out').reduce((t, x) => t + x.gross + (x.soldForTax ?? 0), 0);
  const death = passesOn(a.transfersOut - sold - moved);
  const tx = saleTax(year, sales.map((x) => x.saleId));
  const other = Math.max(0, gain - tx.exempt - tx.taxable);
  const aea = Number(settings['cgt.annualExemptAmount'] ?? 0);
  const net = a.growth - a.charges;
  const sub = `Risk ${v.riskLevel} · dividends and gains taxed`;
  if (sales.length > 0) {
    return (
      <Panel drawn={<DrawnNote ctx={ctx} planId={a.investment!.investmentId} />} label={a.label!} title={a.label} sub={sub} badge={a.closing < 0.5 ? 'Sold this year' : 'Part sold this year'} tone="amber">
        <Big value={money(a.closing)} note={`sold for ${money(sold)}`} />
        <p className={`${kText} mt-2.5`}>What the sale was made of</p>
        <Split label={`Sale ${money(sold)}: base cost ${money(cost)}, ${gain < 0 ? `loss ${money(-gain)}` : `gain ${money(gain)}`}`}
          parts={[{ value: Math.min(cost, sold), fill: GREY }, { value: tx.exempt, fill: GREEN }, { value: other, fill: BLUE }, { value: tx.taxable, fill: ORANGE }]} />
        <div className="mt-1.5 flex flex-wrap gap-3 text-[11.5px] text-[#4B5563]">
          <Key fill={GREY}>Base cost {money(cost)}</Key>
          {tx.exempt > 0.5 && <Key fill={GREEN}>Gain within the {money(aea)} exempt amount</Key>}
          {other > 0.5 && <Key fill={BLUE}>Gain set against losses {money(other)}</Key>}
          {tx.taxable > 0.5 && <Key fill={ORANGE}>Taxed gain {money(tx.taxable)}</Key>}
          {gain < -0.5 && <span>A loss of {money(-gain)}</span>}
        </div>
        <div className="mt-2">
          {transferLines(v.transfers ?? [], money)}
          {death > 0 && <Line k="Passes on at death" v={`−${money(death)}`} />}
          <Line k="Capital gains tax" v={tx.tax > 0.5 ? `${money(tx.tax)} (${rate(tx.tax / tx.taxable)})` : money(0)} />
          <Line k="Dividends before the sale" v={`${money(v.income)} this year`} last />
        </div>
        <Working><InvestmentCard asset={a} name={ctx.name} money={money} /></Working>
      </Panel>
    );
  }
  return (
    <Panel drawn={<DrawnNote ctx={ctx} planId={a.investment!.investmentId} />} label={a.label!} title={a.label} sub={sub} badge={a.opening < 0.5 && a.closing > 0.5 ? 'New this year' : undefined} tone="green">
      <Big value={money(a.closing)} note={`from ${money(a.opening)}`} />
      <Split label={`Start ${money(a.opening)}, growth ${money(Math.max(0, net))}, taken out ${money(v.paidOut + moved)}`}
        parts={[{ value: a.opening, fill: GREEN }, { value: Math.max(0, net), fill: LIGHT_GREEN }, { value: a.contributions, fill: BLUE }, { value: v.paidOut + moved, fill: HATCH }]} />
      <div className="mt-2">
        <Line k="Growth" v={signed(net, money)} />
        {transferLines(v.transfers ?? [], money)}
        {death > 0 && <Line k="Passes on at death" v={`−${money(death)}`} />}
        <Line k="Dividends" v={v.income > 0.5 ? `${money(v.income)}, ${v.incomeTreatment === 'reinvest' ? 'reinvested' : 'paid out'}` : money(0)} />
        <Line k="Base cost" v={money(v.closingCost)} last />
      </div>
      <Working><InvestmentCard asset={a} name={ctx.name} money={money} /></Working>
    </Panel>
  );
}

/** Every VCT, EIS and SEIS lot still held, with its holding period (FAT-98), and each holding's value. */
export function VenturePanel({ ctx, assets }: { ctx: DrillContext; assets: AssetYear[] }) {
  const { money, year, settings } = ctx;
  const holding = (w: string) => Number(settings[`ventureCapital.${w}HoldingYears`] ?? 0);
  const endOfYear = `${year.year + 1}-04-05`;
  const lots = assets.flatMap((a) => {
    const v = a.investment!;
    const own = (ctx.subscriptionLots ?? []).filter((l) => l.assetId === v.investmentId).map((l) => ({ date: l.subscriptionDate, amount: l.amount }));
    const later = history(ctx, a.assetId).filter((h) => h.year <= year.year && (h.a.investment!.subscribed ?? 0) > 0).map((h) => ({ date: `${h.year}-04-06`, amount: h.a.investment!.subscribed! }));
    // sales take the oldest lots first: drop those whose cost has all been sold
    const costSold = history(ctx, a.assetId).filter((h) => h.year <= year.year).reduce((t, h) => t + h.a.investment!.sales.reduce((s, x) => s + x.cost, 0), 0);
    let gone = costSold;
    return [...own, ...later].sort((x, y) => x.date.localeCompare(y.date)).filter((l) => {
      if (gone >= l.amount - 0.5) { gone -= l.amount; return false; }
      return a.closing > 0.5;
    }).map((l) => {
      const need = holding(v.wrapper);
      const done = Math.max(0, Math.min(need, Number(yearOf(endOfYear)) - Number(yearOf(l.date)) - (endOfYear.slice(5) < l.date.slice(5) ? 1 : 0)));
      return { key: `${a.assetId}:${l.date}`, k: `${INVESTMENT_WRAPPER_LABELS[v.wrapper]}, ${yearOf(l.date)} · ${money(l.amount)}`, done, need };
    });
  });
  return (
    <div role="group" aria-label="VCT, EIS, SEIS and business relief shares" className={`${subBox} md:col-span-2`}>
      <div className="flex justify-between gap-2"><span className="text-[13px] font-semibold">VCT, EIS, SEIS and business relief shares</span><Badge>{lots.length} lot{lots.length === 1 ? '' : 's'}</Badge></div>
      <p className={`${kText} mb-1.5 mt-2`}>Holding period, each lot: income tax relief is kept, and business relief applies for inheritance tax, once the bar is full</p>
      {lots.map((l) => (
        <div key={l.key} className="mb-1.5 text-xs">
          <div className="flex justify-between gap-2"><span>{l.k}</span><span className="tabular-nums text-[#6B7280]">{l.done} of {l.need} years{l.done >= l.need ? ': relief kept' : ''}</span></div>
          <div className="mt-[3px]"><Track share={l.need ? l.done / l.need : 1} fill={l.done >= l.need ? DARK_GREEN : AMBER} height="h-1.5" /></div>
        </div>
      ))}
      <div className="mt-2">
        {assets.map((a) => {
          const v = a.investment!;
          const sold = v.sales.reduce((t, x) => t + x.sold, 0);
          return (
            <Line key={a.assetId} k={a.label} v={[`${money(a.closing)}`, `growth ${signed(a.growth - a.charges, money)}`, (v.subscribed ?? 0) > 0 ? `${money(v.subscribed!)} subscribed` : '', sold > 0.5 ? `${money(sold)} sold` : ''].filter(Boolean).join(' · ')} />
          );
        })}
      </div>
      <p className={`${kText} mt-1.5`}>Nothing can be transferred out of these; a sale before the end of the period claws the relief back.</p>
      <Working><div className="grid gap-3 md:grid-cols-2">{assets.map((a) => <InvestmentCard key={a.assetId} asset={a} name={ctx.name} money={money} />)}</div></Working>
    </div>
  );
}

// ------------------------------------------------------------------ cash

const ACCESS: Record<string, string> = { current: 'current account', easy_access: 'easy access', notice: 'notice account', fixed_term: 'fixed term' };

/** The owners' personal savings allowance used this year: "£350 of £1,000 each". */
function savingsAllowance(year: ProjectionYear, ids: readonly string[], money: Money, name: (id: string) => string): string | null {
  const rows = ids.map((id) => ({ id, psa: year.people.find((p) => p.personId === id)?.taxDetail?.savingsTax?.personalSavingsAllowance })).filter((r) => r.psa);
  if (rows.length === 0) return null;
  if (rows.length > 1 && rows.every((r) => Math.abs(r.psa!.amount - rows[0].psa!.amount) < 0.5 && r.psa!.allowance === rows[0].psa!.allowance)) return `${money(rows[0].psa!.amount)} of ${money(rows[0].psa!.allowance)} each`;
  return rows.map((r) => `${rows.length > 1 ? `${name(r.id)} ` : ''}${money(r.psa!.amount)} of ${money(r.psa!.allowance)}`).join(', ');
}

/** A client's cash reserve: the surplus is saved into it and a shortfall drawn from it. */
export function ReservePanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, name, year } = ctx;
  const id = a.assetId.replace('cash-reserve:', '');
  const change = a.closing - a.opening;
  const top = Math.max(a.opening, a.closing);
  const psa = savingsAllowance(year, [id], money, name);
  return (
    <Panel label={`${name(id)}’s cash reserve`} title={`${name(id)}’s cash reserve`} sub={`${name(id)}’s · easy access`} badge={a.withdrawals > 0.5 ? 'Drawn on this year' : undefined} tone="amber">
      <Big value={money(a.closing)} note={`from ${money(a.opening)}`} />
      {top > 0.5 && (
        <div className="relative mt-2.5" role="img" aria-label={`Balance ${money(a.closing)}, from ${money(a.opening)}`}>
          <Track share={a.closing / top} fill={change < 0 ? AMBER : GREEN} height="h-3" />
          <span className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-[#14171C]" style={{ left: `${(a.opening / top) * 100}%` }} />
        </div>
      )}
      <div className="mt-1 flex justify-between text-[11.5px] tabular-nums text-[#6B7280]"><span>Start of year {money(a.opening)}</span><span>{Math.abs(change) < 0.5 ? 'No change' : change < 0 ? `${money(-change)} used this year` : `${money(change)} saved this year`}</span></div>
      <div className="mt-2">
        {a.contributions > 0.5 && <Line k="Saved" v={`+${money(a.contributions)}`} />}
        {a.transfersIn > 0.5 && <Line k="Moved in" v={`+${money(a.transfersIn)}`} />}
        {a.withdrawals > 0.5 && <Line k="Drawn for a shortfall" v={`−${money(a.withdrawals)}`} />}
        {a.transfersOut > 0.5 && <Line k="Moved out" v={`−${money(a.transfersOut)}`} />}
        <Line k="Interest" v={`${money(a.growth)}, kept in the reserve`} last={!psa} />
        {psa && <Line k="Personal savings allowance" v={psa} last />}
      </div>
    </Panel>
  );
}

/** A current, easy access or notice account. */
export function CashAccountPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, name, year } = ctx;
  const c = a.cashAccount!;
  const ids = c.owners.map((o) => o.personId);
  const psa = savingsAllowance(year, ids, money, name);
  const each = c.owners.length === 2 && Math.abs(c.owners[0].share - c.owners[1].share) < 1e-6 ? `: ${money(a.growth / 2)} each` : ''; // not-config: two equal owners
  // what the shortfall funding took (FAT-116) leaves the account too, but isn't a death
  const death = passesOn(a.transfersOut - (c.transfers ?? []).filter((t) => t.direction === 'out').reduce((t, x) => t + x.gross, 0) - drawnFrom(year, c.cashAccountId));
  return (
    <Panel drawn={<DrawnNote ctx={ctx} planId={a.cashAccount!.cashAccountId} />} label={a.label!} title={a.label} sub={`${ownersLine(c.owners, name)} · ${ACCESS[c.accountType]}`}>
      <Big value={money(a.closing)} note={`from ${money(a.opening)}`} />
      <div className="mt-2">
        {transferLines(c.transfers ?? [], money)}
        {death > 0 && <Line k="Passes on at death" v={`−${money(death)}`} />}
        <Line k="Interest" v={`${money(a.growth)} at ${rate(c.interestRate)}, kept in the account${each}`} last={!psa} />
        {psa && <Line k="Personal savings allowance" v={psa} last />}
      </div>
      <Working><CashAccountCard asset={a} name={name} money={money} /></Working>
    </Panel>
  );
}

/** Premium Bonds (FAT-107): tax-free prizes, or not valued yet. */
export function PremiumBondsPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, name } = ctx;
  const c = a.cashAccount!;
  const valued = a.opening > 0.5 || a.closing > 0.5;
  return (
    <Panel drawn={<DrawnNote ctx={ctx} planId={a.cashAccount!.cashAccountId} />} label={a.label!} title={a.label} sub={`${ownersLine(c.owners, name)} · tax-free prizes`} badge={valued ? undefined : 'Not valued'} tone="red">
      {valued
        ? (
          <>
            <Big value={money(a.closing)} note={`from ${money(a.opening)}`} />
            <div className="mt-2"><Line k="Prizes" v={`${money(a.growth)} at ${rate(c.interestRate)}, tax-free`} last /></div>
          </>
        )
        : <p className="mt-2.5 text-[13px] leading-[1.45] text-[#4B5563]">Left out of every total until it has a value.</p>}
      {valued && <Working><CashAccountCard asset={a} name={name} money={money} /></Working>}
    </Panel>
  );
}

/** Cash ISAs and fixed-term deposits together, a row each. */
export function CashIsaPanel({ ctx, assets }: { ctx: DrillContext; assets: AssetYear[] }) {
  const { money } = ctx;
  const isa = assets.some((a) => a.cashAccount!.isCashIsa);
  const fixed = assets.some((a) => a.cashAccount!.accountType === 'fixed_term');
  const title = isa && fixed ? 'Cash ISA and fixed-term deposit' : isa ? 'Cash ISA' : 'Fixed-term deposit';
  return (
    <Panel label={title} title={title}>
      <div className="mt-2">
        {assets.map((a) => {
          const c = a.cashAccount!;
          return <Line key={a.assetId} k={a.label} v={`${money(a.closing)} · ${rate(c.interestRate)}${c.isCashIsa ? ' tax-free' : ''}${c.accountType === 'fixed_term' ? ' · fixed term' : ''}`} />;
        })}
        {assets.flatMap((a) => transferLines(a.cashAccount!.transfers ?? [], money))}
        <Line k="Drawn in a shortfall" v={fixed ? (isa ? 'The ISA yes; the fixed term only after it ends' : 'Only after it ends') : 'Yes'} last />
      </div>
      <Working><div className="space-y-3">{assets.map((a) => <CashAccountCard key={a.assetId} asset={a} name={ctx.name} money={money} />)}</div></Working>
    </Panel>
  );
}

// ------------------------------------------------------------------ property

const LET = new Set(['buy_to_let', 'holiday_let', 'commercial', 'land']);
export const isLetProperty = (a: AssetYear) => LET.has(a.property?.propertyUse ?? '');

/** A home (main, second or overseas): its value, equity and growth, and whether a sale is taxed. */
export function PropertyPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, year, settings } = ctx;
  const p = a.property!;
  const owed = mortgagesOn(year, a).reduce((t, m) => t + m.closing, 0);
  const equity = a.closing > 0 ? Math.max(0, (a.closing - owed) / a.closing) : 0;
  const let_ = isLetProperty(a);
  const facts = ctx.properties?.find((x) => x.id === p.propertyId);
  const base = facts?.purchasePrice != null ? facts.purchasePrice + (facts.purchaseCosts ?? 0) + (facts.capitalImprovements ?? 0) : null;
  const rent = year.lines.filter((l) => l.category === 'income' && l.propertyId === p.propertyId).reduce((t, l) => t + l.amount, 0);
  const creditRate = section24Rate(year, a);
  const higher = Number(settings['cgt.higherRate'] ?? 0);
  const joint = p.owners.length > 1;
  if (p.sale) return <PropertySold ctx={ctx} asset={a} />;
  const head = let_ ? `${a.label} · ${money(a.closing)}` : `${a.label}${joint ? ', joint' : ''}`;
  return (
    <div role="group" aria-label={a.label} className={subBox}>
      <div className="flex justify-between gap-2 text-[13px] tabular-nums"><span className="font-medium">{head}</span><span className={let_ ? '' : 'font-semibold'}>{let_ ? `Equity ${pct(equity)}` : money(a.closing)}</span></div>
      <div className="mt-2.5"><Track share={equity} fill={BLUE} height={let_ ? 'h-2.5' : 'h-3.5'} label={`Equity ${pct(equity)}`} /></div>
      {!let_ && <div className="mt-[5px] flex justify-between text-xs text-[#6B7280]"><span>Equity {pct(equity)}</span><span>{owed > 0.5 ? `${money(owed)} mortgage` : 'No mortgage'}</span></div>}
      <div className="mt-2.5">
        {let_
          ? (
            <>
              <Line k="Rent this year (on Income)" v={rent > 0.5 ? `${money(rent)} · yield ${a.closing > 0 ? rate(Number((rent / a.closing).toFixed(3))) : '—'}` : money(0)} />
              {(p.mortgageInterest ?? 0) > 0 && <Line k={p.financeCosts === 'section24' ? `Mortgage interest (${creditRate != null ? `${pct(creditRate)} credit` : 'a tax credit'})` : 'Mortgage interest (an expense)'} v={money(p.mortgageInterest!)} />}
              <Line k="Growth this year" v={`${signed(a.growth, money)}, ${rate(p.growthRate)}`} />
              <Line k="Gain if sold now" v={base == null ? 'No purchase price entered' : a.closing - base <= 0 ? 'No gain' : `${money(a.closing - base)} · CGT about ${money((a.closing - base) * higher)}`} last />
            </>
          )
          : (
            <>
              <Line k="Growth this year" v={`${signed(a.growth, money)}, ${rate(p.growthRate)}`} />
              {a.transfersOut > 0.5 && <Line k="Passes on at death" v={`−${money(a.transfersOut)}`} />}
              <Line k="Main residence" v={p.propertyUse === 'main_residence' ? 'Yes: no CGT on a sale' : 'No: CGT on a gain when it’s sold'} last />
            </>
          )}
      </div>
      <Working><PropertyCard asset={a} name={ctx.name} money={money} mortgages={mortgagesOn(year, a)} creditRate={creditRate} /></Working>
    </div>
  );
}

/** A property sold at the start of the year (FAT-90): price, costs, the gain after relief and the tax. */
function PropertySold({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, year } = ctx;
  const s = a.property!.sale!;
  const tx = saleTax(year, [s.saleId]);
  return (
    <Panel label={a.label!} title={a.label} badge="Sold this year" tone="amber">
      <Big value={money(s.price)} note={s.priceEntered ? 'at the price entered' : 'at its projected value'} size="text-lg" />
      <div className="mt-2">
        {s.saleCosts > 0 && <Line k="Sale costs" v={`−${money(s.saleCosts)}`} />}
        <Line k="To the owners’ cash" v={money(s.netProceeds)} />
        {s.cost == null
          ? <Line k="Gain" v="No purchase price, so the gain isn’t known" last />
          : (
            <>
              <Line k="Gain before relief" v={money(s.gainBeforeRelief ?? 0)} />
              {s.relief !== 0 && <Line k="Private residence relief" v={`−${money(Math.abs(s.relief))}`} />}
              <Line k="Capital gains tax" v={money(tx.tax)} last />
            </>
          )}
      </div>
      <Working><PropertyCard asset={a} name={ctx.name} money={money} mortgages={mortgagesOn(year, a)} creditRate={section24Rate(year, a)} /></Working>
    </Panel>
  );
}

function mortgagesOn(year: ProjectionYear, a: AssetYear): LiabilityYear[] {
  return year.liabilities.filter((l) => l.category === 'mortgage' && l.securedOnAssetId === a.property?.propertyId);
}

function section24Rate(year: ProjectionYear, a: AssetYear): number | null {
  for (const o of a.property?.owners ?? []) {
    const r = year.people.find((p) => p.personId === o.personId)?.taxDetail?.section24?.rate;
    if (r != null) return r;
  }
  return null;
}

// ------------------------------------------------------------------ other assets

/** A business, car, art or other asset (FAT-107). */
export function OtherAssetPanel({ ctx, asset: a }: { ctx: DrillContext; asset: AssetYear }) {
  const { money, name, settings, year } = ctx;
  const o = a.otherAsset!;
  const s = o.sale;
  const owner = ownersLine(o.owners, name);
  const held = o.rateSource === 'held';
  const brTo = Number(settings['iht.aprBprAllowance'] ?? 0);
  const brAbove = Number(settings['iht.aprBprReliefAboveAllowance'] ?? 0);
  const title = a.label ?? OTHER_ASSET_KIND_LABELS[o.kind];
  const onSale = o.kind === 'car' ? 'No CGT on a car' : o.isWasting ? 'No CGT: a wasting asset' : o.kind === 'art' ? 'Chattels rules for CGT' : 'CGT on the gain over the base cost';
  if (s) {
    const tx = saleTax(year, [s.saleId]);
    return (
      <Panel label={title} title={title} badge={`Sold ${taxYearLabel(year.year)}`}>
        <p className="mt-1.5 text-[12.5px] text-[#4B5563]">{owner}. Sold for {money(s.price)}{s.saleCosts > 0 ? `, less ${money(s.saleCosts)} costs` : ''}; {s.exempt ? `${onSale.toLowerCase().replace(/^no cgt/, 'no CGT')}.` : `capital gains tax ${money(tx.tax)}.`}</p>
        <Working><OtherAssetCard asset={a} name={name} money={money} /></Working>
      </Panel>
    );
  }
  if (o.kind === 'car') {
    return (
      <Panel label={title} title={title}>
        <p className="mt-1.5 text-[12.5px] text-[#4B5563]">{owner}. {held ? `Held at ${money(a.closing)}` : `Worth ${money(a.closing)}`}; no CGT on a car.</p>
        {a.transfersOut > 0.5 && <Line k="Passes on at death" v={`−${money(a.transfersOut)}`} last />}
        <Working><OtherAssetCard asset={a} name={name} money={money} /></Working>
      </Panel>
    );
  }
  return (
    <Panel label={title} title={title} sub={owner}>
      {o.kind === 'business' && <Big value={money(a.closing)} size="text-lg" />}
      <div className="mt-2">
        {o.kind === 'business'
          ? <Line k="Growth this year" v={held ? 'Held at its value' : `${signed(a.growth, money)}, ${rate(o.growthRate)}`} />
          : <Line k="Value" v={`${money(a.closing)} · ${held ? 'held at value' : `grows ${rate(o.growthRate)}`}`} />}
        {a.transfersOut > 0.5 && <Line k="Passes on at death" v={`−${money(a.transfersOut)}`} />}
        {o.kind === 'business' && <Line k="Business relief" v={o.businessRelief ? `100% to ${money(brTo)}, then ${pct(brAbove)}` : 'Doesn’t apply'} />}
        {o.kind === 'business'
          ? <Line k="Drawn in a shortfall" v="No: only a planned sale" last />
          : <Line k="On a sale" v={onSale} last />}
      </div>
      <Working><OtherAssetCard asset={a} name={name} money={money} /></Working>
    </Panel>
  );
}

// ------------------------------------------------------------------ liabilities

/** A debt across the projection: its balance when it's first projected, and the year it's cleared. */
function debtHistory(ctx: DrillContext, id: string) {
  const rows = (ctx.years ?? []).flatMap((y) => {
    const l = y.liabilities.find((x) => x.liabilityId === id);
    return l ? [{ year: y.year, l }] : [];
  });
  const start = rows[0]?.l.opening ?? 0;
  const cleared = rows.find((r) => r.l.opening > 0.5 && r.l.closing < 0.5)?.year ?? null;
  return { start, cleared };
}

/** A mortgage, loan or credit card at the end of the year, as the board's panels. */
export function DebtPanel({ ctx, debt: l, facts }: { ctx: DrillContext; debt: LiabilityYear; facts?: Liability }) {
  const { money, year } = ctx;
  const d = l.detail;
  const { start, cleared } = debtHistory(ctx, l.liabilityId);
  const title = l.name ?? 'Debt';
  const repaid = start > 0 ? Math.max(0, Math.min(1, 1 - l.closing / start)) : 0;
  const ends = facts?.termEnd ? yearOf(facts.termEnd) : cleared != null ? taxYearLabel(cleared) : null;
  const yearRate = d?.rates.length ? d.rates[d.rates.length - 1] : facts?.interestRate ?? null;
  const fixEnds = facts?.fixedUntil && facts.fixedUntil > `${year.year}-04-06` ? `fix ends ${yearOf(facts.fixedUntil)}` : null;
  const isCleared = l.closing < 0.5 && cleared != null && cleared <= year.year;
  const badge = isCleared ? `Cleared ${taxYearLabel(cleared!)}` : fixEnds ?? undefined;
  const capital = Math.max(0, l.opening - l.closing + l.newBorrowing);
  const interestOnly = l.category === 'mortgage' && facts?.repaymentType === 'interest_only';
  if (l.category === 'mortgage' && !interestOnly) {
    return (
      <Panel label={title} title={title} badge={badge} tone={isCleared ? 'green' : 'amber'}>
        <Big value={l.closing < 0.5 ? money(0) : `${money(l.closing)} owed`} size="text-lg" />
        <div className="mt-2"><Track share={repaid} fill={DARK_GREEN} height="h-2" /></div>
        <p className={`${kText} mt-[5px] tabular-nums`}>{isCleared
          ? `100% of ${money(start)} repaid${d?.payment ? `, at ${money(d.payment * MONTHS_IN_A_YEAR)} a year` : ''}.`
          : `${pct(repaid)} of ${money(start)} repaid${ends ? ` · ends ${ends}` : ''}`}</p>
        {!isCleared && (
          <div className="mt-1.5">
            <Line k="Interest this year" v={money(l.interest)} />
            {d && d.earlyRepaymentCharge > 0 && <Line k="Early repayment charge" v={money(d.earlyRepaymentCharge)} />}
            <Line k="Capital repaid" v={money(capital)} last />
          </div>
        )}
      </Panel>
    );
  }
  if (interestOnly) {
    return (
      <Panel label={title} title={title} badge={badge} tone={isCleared ? 'green' : 'amber'}>
        <Big value={l.closing < 0.5 ? money(0) : `${money(l.closing)} owed`} size="text-lg" />
        <div className="mt-1.5">
          <Line k="Interest" v={`${money(l.interest)}${yearRate != null ? ` at ${rate(yearRate)}` : ''}, paid monthly`} />
          <Line k="Repaid" v={facts?.termEnd ? `At the end of the term, ${longDate(facts.termEnd)}` : 'No end date entered'} last />
        </div>
      </Panel>
    );
  }
  if (facts?.clearedMonthly) {
    return (
      <Panel label={title} title={title} badge="Cleared monthly">
        <Big value={money(0)} size="text-lg" />
        <p className={`${kText} mt-1.5`}>Not projected as a debt: spending covers it.</p>
      </Panel>
    );
  }
  return (
    <Panel label={title} title={title} badge={badge} tone={isCleared ? 'green' : 'grey'}>
      <Big value={l.closing < 0.5 ? money(0) : `${money(l.closing)} owed`} size="text-lg" />
      <div className="mt-2"><Track share={repaid} fill={DARK_GREEN} height="h-2" /></div>
      <p className={`${kText} mt-[5px] tabular-nums`}>{[`${pct(repaid)} repaid`, d?.payment ? `${money(d.payment)} a month` : '', ends ? `ends ${ends}` : ''].filter(Boolean).join(' · ')}</p>
      {l.interest > 0.5 && <div className="mt-1.5"><Line k="Interest this year" v={money(l.interest)} last /></div>}
    </Panel>
  );
}

/** A debt cleared monthly that the engine doesn't project (a credit card). */
export function ClearedMonthlyPanel({ debt }: { debt: Liability }) {
  return (
    <Panel label={debt.name} title={debt.name} badge="Cleared monthly">
      <Big value="£0" size="text-lg" />
      <p className={`${kText} mt-1.5`}>Not projected as a debt: spending covers it.</p>
    </Panel>
  );
}

const PLAN_KEY: Record<string, string> = { plan_1: 'plan1', plan_2: 'plan2', plan_4: 'plan4', plan_5: 'plan5', postgraduate: 'postgraduate' };

/** A student loan (FAT-88): what's owed of the original, when it's written off, this year's repayment and the threshold. */
export function StudentLoanPanel({ ctx, loan: b, owner }: { ctx: DrillContext; loan: StudentLoanBalanceYear; owner: string }) {
  const { money, settings } = ctx;
  const threshold = Number(settings[`studentLoans.${PLAN_KEY[b.plan]}Threshold`] ?? 0);
  const repayRate = Number(settings[b.plan === 'postgraduate' ? 'studentLoans.postgraduateRepaymentRate' : 'studentLoans.repaymentRate'] ?? 0);
  const left = b.entered > 0 ? b.closing / b.entered : 0;
  const end = b.event === 'repaid' ? 'repaid in full this year' : b.event === 'written_off' ? 'written off this year' : b.event === 'cancelled_on_death' ? 'cancelled on death this year'
    : b.writeOffOn ? `written off ${yearOf(b.writeOffOn.date)}` : 'not written off';
  return (
    <Panel label={`${owner}’s student loan`} title="Student loan" sub={owner} badge={STUDENT_LOAN_PLAN_LABELS[b.plan]}>
      <Big value={`${money(b.closing)} owed`} size="text-lg" />
      <div className="mt-2"><Track share={left} fill={AMBER} height="h-2" /></div>
      <p className={`${kText} mt-[5px] tabular-nums`}>{pct(left)} of the original {money(b.entered)} · {end}</p>
      <div className="mt-1.5">
        <Line k="Interest this year" v={money(b.interest)} />
        <Line k="Repaid this year" v={b.repaying ? money(b.repayment) : 'Not yet: studying'} />
        <Line k="Threshold and rate" v={`${money(threshold)} · ${pct(repayRate)}`} last />
      </div>
      <Working><StudentLoanCard loan={b} owner={owner} year={ctx.year.year} money={money} /></Working>
    </Panel>
  );
}

