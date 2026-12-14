import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { longDate, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, taxYearOf, type StudentLoanBalanceYear, type AssetYear, type LiabilityYear, type BondTransferYear, type DcTransferYear, type InvestmentTransferYear, type BondChargeableEvent, INVESTMENT_WRAPPER_LABELS, OTHER_ASSET_KIND_LABELS, isTaxFreeWrapper, isVentureWrapper } from '@calc/core/cashflow';
import { BOND_WRAPPER_LABELS, bondAllowanceTracker, bondEncashmentRows } from '../../bonds';
import { PROPERTY_USE_LABELS } from '../../properties';
import { formatRate } from '../../../format';
import { color } from '../../../kit';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../components/ui/tooltip';
import { studentLoanRateExplanation } from '../../studentLoans';
import { BAD, Card, GOOD, Row, TX } from './parts';

// Each asset's card for the year (moved from YearDrillDown.tsx, FAT-190): every figure the engine gives for it.

/** A student loan for the year (FAT-88): interest, repayment, what's left and when it's written off. */
export function StudentLoanCard({ loan: b, owner, year, money }: { loan: StudentLoanBalanceYear; owner: string; year: number; money: (v: number) => string }) {
  const plan = STUDENT_LOAN_PLAN_LABELS[b.plan];
  const capital = b.repayment - b.interest;
  const pct = (r: number) => `${Number((r * 100).toFixed(3))}%`;
  const ending = b.event === 'repaid' ? 'Repaid in full this year'
    : b.event === 'written_off' ? `Written off this year, ${b.writeOffReason}`
      : b.event === 'cancelled_on_death' ? 'Cancelled on death this year'
        : b.writeOffOn ? `Written off in ${taxYearLabel(taxYearOf(b.writeOffOn.date))}, ${b.writeOffOn.reason}` : 'Not written off (no date of birth for the age-65 rule)';
  return (
    <Card title={`${owner}’s ${plan}`}>
      <Row label="Start of year" value={money(b.opening)} />
      <Row
        label={(
          <span className="inline-flex items-center gap-1">
            Interest
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label={`How ${owner}’s ${plan} interest rate is worked out`} className="inline-flex" style={{ color: TX.hint }}>
                  <Info className="size-3" aria-hidden />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-[300px] space-y-1 text-[11px] leading-[1.5]">
                {studentLoanRateExplanation(b.interestRate, year).map((l) => <p key={l}>{l}</p>)}
              </TooltipContent>
            </Tooltip>
          </span>
        )}
        note={`${pct(b.interestRate.rate)}${b.share > 0 && b.share < 1 ? ', to the write-off' : ''}`}
        value={`+${money(b.interest)}`} valueColor={BAD}
      />
      {b.repaying
        ? <Row label="Repaid from income" note={b.event === 'repaid' ? `capped at what was owed; ${money(b.beforeCap - b.repayment)} refunded` : 'on the tax card'} value={`-${money(b.repayment)}`} valueColor={GOOD} />
        : <Row label="Repaid from income" note={`repayments start in ${taxYearLabel(year + 1)} or later`} value="—" dim />}
      {b.writtenOff > 0 && <Row label={b.event === 'cancelled_on_death' ? 'Cancelled on death' : 'Written off'} value={`-${money(b.writtenOff)}`} valueColor={GOOD} />}
      <Row label="End of year" kind="total" value={money(b.closing)} />
      <Row label={capital >= 0 ? 'Capital repaid' : 'Balance grew by'} note={capital >= 0 ? 'repaid less interest' : 'interest more than repaid'} value={money(Math.abs(capital))} dim />
      <Row label="Left" note={`of the ${money(b.entered)} entered`} value={b.entered > 0 ? `${Number(((b.closing / b.entered) * 100).toFixed(1))}%` : '—'} dim />
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>{ending}.</p>
    </Card>
  );
}

/** A cash account for the year (FAT-73): the interest, who owns it and how the interest is taxed. */
export function CashAccountCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const c = a.cashAccount!;
  const owners = c.owners.length === 1 ? name(c.owners[0].personId) : `Joint: ${c.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  return (
    <Card title={`${a.label} (${c.isPremiumBonds ? 'Premium Bonds' : c.isCashIsa ? 'cash ISA' : 'cash'})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {investmentTransferRows(c.transfers ?? [], money)}
      <Row label={c.isPremiumBonds ? 'Prizes' : 'Interest'} note={`${formatRate(c.interestRate)}${c.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`+${money(a.growth)}`} valueColor={GOOD} />
      {a.transfersOut - grossOut(c.transfers) > 0.005 && <Row label="Passes on at death" value={`-${money(a.transfersOut - grossOut(c.transfers))}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      <Row label="Owner" value={owners} dim />
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
        {c.isPremiumBonds ? 'The prizes are tax-free; the prize rate is taken as interest.' : c.isCashIsa ? 'The interest is tax-free.' : 'Each owner’s share of the interest is their savings income, taxed after their other income.'}
      </p>
    </Card>
  );
}

/**
 * A general investment account for the year (FAT-89): sales and their gains, income, growth and the base cost. A stocks
 * and shares ISA (FAT-167) has no gains or base cost; a Lifetime ISA (FAT-97) adds what's paid in, the bonus and any
 * withdrawal charge.
 */
export function InvestmentCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const v = a.investment!;
  const owners = v.owners.length === 1 ? name(v.owners[0].personId) : `Joint: ${v.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  const sold = v.sales.filter((x) => x.sold > 0);
  // transfers between plans (FAT-174) are their own rows; what's left of the asset's transfers out is inheritance
  const deathOut = a.transfersOut - sold.reduce((t, x) => t + x.sold, 0) - grossOut(v.transfers);
  const isa = isTaxFreeWrapper(v.wrapper);
  const venture = isVentureWrapper(v.wrapper);
  const saleNote = (x: (typeof sold)[number]) => {
    // a VCT, EIS or SEIS sale (FAT-98): any relief withdrawn, and whether the gain is exempt
    if (venture) {
      const gain = x.exempt ? 'exempt' : x.gain < 0 ? `loss ${money(-x.gain)}` : `chargeable gain ${money(x.gain)}`;
      return `start of year; ${(x.withdrawn ?? 0) > 0 ? `relief withdrawn ${money(x.withdrawn!)}` : 'no relief withdrawn'}; ${gain}`;
    }
    if (!isa) return `start of year; cost ${money(x.cost)}, ${x.gain < 0 ? 'loss' : 'gain'} ${money(Math.abs(x.gain))}`;
    if (x.charge && x.charge > 0) return `start of year; ${formatRate(Number((x.charge / x.sold).toFixed(6)))} charge ${money(x.charge)}`;
    return v.wrapper === 'lisa' ? 'start of year; tax-free, no charge' : 'start of year; tax-free, no capital gain';
  };
  return (
    <Card title={`${a.label} (${v.wrapper === 'lisa' || venture ? INVESTMENT_WRAPPER_LABELS[v.wrapper] : INVESTMENT_WRAPPER_LABELS[v.wrapper].replace(/^./, (c) => c.toLowerCase())})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {sold.map((x, k) => (
        <Row key={x.saleId} label={sold.length > 1 ? `Sold (${k + 1})` : 'Sold'} note={saleNote(x)} value={`-${money(x.sold)}`} valueColor={BAD} />
      ))}
      {investmentTransferRows(v.transfers ?? [], money)}
      {(v.subscribed ?? 0) > 0 && <Row label="Subscribed" note={`start of year${sold.length > 0 ? ', after the sales' : ''}, from ${owners}’s income`} value={`+${money(v.subscribed!)}`} valueColor={GOOD} />}
      <Row label="Growth" note={`${formatRate(v.growthRate)}${v.rateSource === 'own' ? ' (its own rate)' : ` (risk ${v.riskLevel} setting)`}, the ${formatRate(v.yieldRate)} yield included`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />
      {a.charges > 0 && <Row label="Charges" note={`${formatRate(v.chargeRate)} a year`} value={`-${money(a.charges)}`} valueColor={BAD} />}
      {v.paidOut > 0 && <Row label="Income paid out" note={isa ? 'tax-free' : 'dividends'} value={`-${money(v.paidOut)}`} valueColor={BAD} />}
      {deathOut > 0.005 && <Row label="Passes on at death" value={`-${money(deathOut)}`} valueColor={BAD} />}
      {v.paidIn > 0 && <Row label="Paid in" note={`end of year, by ${owners}`} value={`+${money(v.paidIn)}`} valueColor={GOOD} />}
      {v.bonus > 0 && <Row label="Government bonus" note="on what was paid in" value={`+${money(v.bonus)}`} valueColor={GOOD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      {!isa && <Row label={venture ? 'Cost of subscriptions held' : 'Base cost'} note={`start ${money(v.openingCost)}${v.reinvested > 0 ? `, + ${money(v.reinvested)} reinvested` : ''}`} value={money(v.closingCost)} dim />}
      <Row label="Owner" value={owners} dim />
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
        {venture
          ? `${v.income > 0 ? `The ${money(v.income)} yield is ${v.wrapper === 'vct' ? 'tax-free (VCT dividends)' : 'dividend income, taxed'}${v.incomeTreatment === 'reinvest' ? ', reinvested' : ''}. ` : ''}Sold from the oldest subscriptions first; the proceeds go to the owner’s cash reserve.`
          : isa
          ? `${v.income > 0 ? `The ${money(v.income)} yield is tax-free${v.incomeTreatment === 'reinvest' ? ', reinvested' : ''}. ` : ''}Sales are tax-free too, with no capital gain; the proceeds go to the owner’s cash reserve.`
          : `${v.income > 0 ? `The ${money(v.income)} yield is each owner’s dividend income${v.incomeTreatment === 'reinvest' ? ', reinvested' : ''}. ` : ''}Sale proceeds go to the owners’ cash reserves.`}
      </p>
    </Card>
  );
}

/** An investment bond for the year (FAT-93): withdrawals, growth, charges and the 5% allowance. */
export function BondCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const b = a.bond!;
  const al = b.allowance;
  const owners = b.owners.length === 1 ? name(b.owners[0].personId) : `Joint: ${b.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  // a surrender to move to another bond (FAT-175) is shown as the move, not as a withdrawal
  const taken = b.withdrawals.filter((w) => (w.taken > 0 || w.capped) && !w.withdrawalId.endsWith(':surrender'));
  const moves = b.transfers ?? [];
  const out = moves.filter((m) => m.direction === 'out');
  const rate = formatRate(al.rate);
  // withdrawals, a payout and moves to other bonds are transfers out; anything else out is a share passing on at death
  const deathOut = a.transfersOut - taken.reduce((t, w) => t + w.taken, 0) - (b.paidOutOnDeath ?? 0) - out.reduce((t, m) => t + m.gross, 0);
  return (
    <Card title={`${a.label} (${BOND_WRAPPER_LABELS[b.wrapper].toLowerCase()})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {(b.paidOutOnDeath ?? 0) > 0 && <Row label="Paid out" note="to the survivor’s cash reserve, on the last life assured’s death" value={`-${money(b.paidOutOnDeath!)}`} valueColor={BAD} />}
      {moves.map((m) => <BondMoveRow key={`${m.eventId}-${m.direction}`} move={m} money={money} />)}
      {taken.map((w, k) => (
        <Row
          key={w.withdrawalId}
          label={w.method === 'all' ? 'Surrendered' : w.method === 'segments' ? 'Segments cashed in' : taken.length > 1 ? `Withdrawn (${k + 1})` : 'Withdrawn'}
          note={w.method === 'all' ? `6 April; all ${w.segments} segments` : w.method === 'segments' ? `6 April; ${w.segments} whole segment${w.segments === 1 ? '' : 's'}, to cover ${money(w.requested)}` : w.capped ? `6 April; ${money(w.requested)} asked for, all there was` : '6 April'}
          value={`-${money(w.taken)}`} valueColor={BAD}
        />
      ))}
      <Row label="Growth" note={`${formatRate(b.growthRate)}${b.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />
      {a.charges > 0 && <Row label="Charges" note={`${formatRate(b.chargeRate)} a year`} value={`-${money(a.charges)}`} valueColor={BAD} />}
      {deathOut > 0.005 && <Row label="Passes on at death" value={`-${money(deathOut)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      {b.events.map((e, k) => (
        <Row key={`event-${k}`} label="Chargeable event gain" note={bondEventNote(e, money)} value={money(e.gain)} valueColor={e.gain > 0 ? BAD : undefined} />
      ))}
      {!b.surrendered && <>
      <Row label={`${rate} allowance brought forward`} value={money(al.broughtForward)} dim />
      {al.added > 0 && <Row label="Added" note={`${rate} of the premiums for the policy years begun`} value={`+${money(al.added)}`} dim />}
      {al.used > 0 && <Row label="Used" value={`-${money(al.used)}`} dim />}
      {al.excess > 0 && <Row label="Over the allowance" note="a chargeable event gain at the end of the policy year" value={money(al.excess)} valueColor={BAD} />}
      {al.surrendered > 0 && <Row label="Went with the segments cashed in" value={`-${money(al.surrendered)}`} dim />}
      <Row label="Carried forward" note={al.excess > 0 ? 'the count starts again after an excess' : undefined} value={money(al.carriedForward)} dim />
      <Row label="Premiums" note={`from ${longDate(b.startDate)}; ${b.segments === b.segmentsBought ? `${b.segments} segment${b.segments === 1 ? '' : 's'}` : `of the ${b.segments} segments held, of ${b.segmentsBought} bought`}`} value={money(b.premiumsPaid)} dim />
      </>}
      <Row label="Withdrawn to date" value={money(b.withdrawalsToDate)} dim />
      <Row label="Owner" note="the lives assured" value={owners} dim />
      <BondAllowanceTrackerBar asset={a} money={money} />
      <BondEncashmentTable asset={a} money={money} />
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
        Policy year {al.policyYear}: {longDate(al.policyYearFrom)} to {longDate(al.policyYearTo)}. Each premium builds up {rate} a policy year for {al.years} years{al.toCome > 0 ? `; ${money(al.toCome)} still to come` : ''}. {b.endedOnDeath ? 'The last life assured died this year: the bond ends and is paid out to the surviving client’s cash reserve at the end of the year.' : 'Withdrawals go to the owners’ cash reserves.'}
      </p>
    </Card>
  );
}

/** A move between bonds (FAT-175): a surrender into another bond's premium, or an assignment to the other client. */
function BondMoveRow({ move: m, money }: { move: BondTransferYear; money: (v: number) => string }) {
  const fee = m.adviserFee > 0 ? `adviser fee ${money(m.adviserFee)}${m.feeFrom === 'cash' ? ' from cash' : ''}` : null;
  if (m.kind === 'bond_assign') {
    return m.direction === 'out'
      ? <Row label={`Assigned to ${m.otherLabel}`} note={['6 April; with all its history, so not a chargeable event', fee].filter(Boolean).join('; ')} value={`-${money(m.gross)}`} valueColor={BAD} />
      : <Row label={`Assigned from ${m.otherLabel}`} note="6 April; its premiums, allowance and withdrawals to date come with it" value={`+${money(m.gross)}`} valueColor={GOOD} />;
  }
  if (m.direction === 'out') {
    const note = [
      '6 April; a full surrender, so a chargeable event',
      m.exitCharge > 0 ? `exit charge ${money(m.exitCharge)} (it reduces the gain)` : null,
      fee,
      `${money(m.arrives)} paid in`,
    ].filter(Boolean).join('; ');
    return <Row label={`Surrendered to move to ${m.otherLabel}`} note={note} value={`-${money(m.gross)}`} valueColor={BAD} />;
  }
  const note = [
    `a new premium on 6 April, ${m.segments} segment${m.segments === 1 ? '' : 's'}`,
    m.monthsOutOfMarket > 0 ? `${m.monthsOutOfMarket} month${m.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : null,
  ].filter(Boolean).join('; ');
  return <Row label={`Premium from ${m.otherLabel}`} note={note} value={`+${money(m.arrives)}`} valueColor={GOOD} />;
}

/** The withdrawal allowance over the bond's life (FAT-96): withdrawn so far, available now, still to come. */
function BondAllowanceTrackerBar({ asset, money }: { asset: AssetYear; money: (v: number) => string }) {
  const t = bondAllowanceTracker(asset);
  if (!t || t.total <= 0) return null;
  const rate = formatRate(asset.bond!.allowance.rate);
  const parts = [
    { key: 'withdrawn', label: 'Withdrawn so far', value: t.withdrawn, fill: color.seriesCapital },
    { key: 'available', label: 'Available now', value: t.available, fill: color.brand },
    { key: 'toCome', label: 'Still to come', value: t.toCome, fill: color.line },
  ];
  return (
    <div className="mt-3" role="group" aria-label={`${rate} allowance tracker`}>
      <div className="mb-1 text-[11.5px] font-medium" style={{ color: TX.sec }}>{rate} allowance over the bond’s life</div>
      <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
        {parts.filter((p) => p.value > 0).map((p) => <div key={p.key} style={{ width: `${(p.value / t.total) * 100}%`, background: p.fill }} />)}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px]" style={{ color: TX.sec }}>
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ background: p.fill }} />{p.label} <span className="tabular-nums" style={{ color: TX.pri }}>{money(p.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The chargeable event gain if whole segments were cashed in at the end of the year (FAT-96). */
function BondEncashmentTable({ asset, money }: { asset: AssetYear; money: (v: number) => string }) {
  const rows = bondEncashmentRows(asset);
  if (rows.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="mb-1 text-[11.5px] font-medium" style={{ color: TX.sec }}>Gain if cashed in at the end of the year</div>
      <table className="w-full text-[11.5px] tabular-nums" aria-label="Gain if cashed in">
        <thead>
          <tr style={{ color: TX.hint }}>
            <th className="py-0.5 text-left font-normal">Segments</th>
            <th className="py-0.5 text-right font-normal">Value</th>
            <th className="py-0.5 text-right font-normal">Premiums</th>
            <th className="py-0.5 text-right font-normal">Gain</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.segments} className="border-t border-black/5">
              <td className="py-0.5">{r.segments === r.of ? `All ${r.of}` : `${r.segments} of ${r.of}`}</td>
              <td className="py-0.5 text-right">{money(r.value)}</td>
              <td className="py-0.5 text-right">{money(r.premiums)}</td>
              <td className="py-0.5 text-right font-medium">{money(r.gain)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[10.5px]" style={{ color: TX.hint }}>
        Value + withdrawals before − premiums − gains already taxed, for the segments cashed in (ITTOIA 2005 s491). Each segment is an equal share of the bond.
      </p>
    </div>
  );
}

/** "Surrender, 6 April 2028: £150,000 + £20,000 withdrawn before − £100,000 premiums − £0 earlier gains" */
function bondEventNote(e: BondChargeableEvent, money: (v: number) => string): string {
  if (e.kind === 'excess') return `over the allowance in the policy year to ${longDate(e.date)}: ${money(e.proceeds)} withdrawn, ${money(e.allowance ?? 0)} available`;
  const what = e.kind === 'death' ? 'on the last life assured’s death' : e.kind === 'surrender' ? 'surrender' : `${e.segments} of ${e.segmentsOf} segments`;
  return `${what}: ${money(e.proceeds)} + ${money(e.withdrawalsBefore)} withdrawn before − ${money(e.premiums)} premiums − ${money(e.gainsBefore)} earlier gains${e.deficiency > 0 ? `; a deficiency of ${money(e.deficiency)}` : ''}`;
}

/**
 * A property for the year (FAT-78): its growth and who owns it; with the mortgages on it (FAT-102), what's owed, the
 * equity and, when it's let, the interest and how it's relieved (as the DrillAssets board's buy-to-let).
 */
export function PropertyCard({ asset: a, name, money, mortgages = [], creditRate = null }: {
  asset: AssetYear; name: (id: string) => string; money: (v: number) => string;
  /** The mortgages secured on it this year. */
  mortgages?: readonly Pick<LiabilityYear, 'liabilityId' | 'name' | 'closing'>[];
  /** The Section 24 rate its owners' reduction is at this year, if known. */
  creditRate?: number | null;
}) {
  const p = a.property!;
  const owners = p.owners.length === 1 ? name(p.owners[0].personId) : `Joint: ${p.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  const owed = mortgages.reduce((t, m) => t + m.closing, 0);
  const equity = a.closing > 0 ? Math.max(0, Math.round(((a.closing - owed) / a.closing) * 100)) : null; // not-config: a percentage
  return (
    <Card title={`${a.label} (${PROPERTY_USE_LABELS[p.propertyUse].toLowerCase()})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {p.sale ? <PropertySaleRows sale={p.sale} money={money} /> : <Row label="Growth" note={`${formatRate(p.growthRate)}${p.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />}
      {a.transfersOut > 0 && !p.sale && <Row label="Passes on at death" value={`-${money(a.transfersOut)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      {!p.sale && (owed > 0
        ? <Row label="Mortgage" note={mortgages.map((m) => m.name ?? 'Mortgage').join(', ')} value={`-${money(owed)}`} valueColor={BAD} />
        : <Row label="Mortgage" value="No mortgage" dim />)}
      {!p.sale && equity != null && <Row label="Equity" note="its value less the mortgage" value={`${equity}%`} dim />}
      {p.financeCosts && (p.mortgageInterest ?? 0) > 0 && (
        <Row
          label="Mortgage interest"
          note={p.financeCosts === 'section24' ? `${creditRate != null ? `${formatRate(creditRate)} credit` : 'a tax credit'} (Section 24), not off the rent` : 'an expense against the rent'}
          value={money(p.mortgageInterest!)}
        />
      )}
      <Row label="Owner" value={owners} dim />
    </Card>
  );
}

/** A property sold at the start of the year (FAT-90): price, costs, base cost, relief and the gain. */
function PropertySaleRows({ sale: s, money }: { sale: NonNullable<NonNullable<AssetYear['property']>['sale']>; money: (v: number) => string }) {
  const prrNote = s.prr.basis === 'main_residence' ? 'main home throughout'
    : s.prr.basis === 'periods' ? `${s.prr.occupiedDays} days lived in${s.prr.finalPeriodDays > 0 ? ` + ${s.prr.finalPeriodDays} days of the final period` : ''}, of ${s.prr.ownedDays} owned`
      : 'not a main home';
  return (
    <>
      <Row label="Sold" note={s.priceEntered ? 'at the price entered' : 'at its projected value'} value={money(s.price)} />
      {s.saleCosts > 0 && <Row label="Sale costs" note={formatRate(s.costsRate)} value={`-${money(s.saleCosts)}`} valueColor={BAD} />}
      <Row label="To the owners’ cash" value={`-${money(s.netProceeds)}`} valueColor={BAD} />
      {s.cost == null
        ? <Row label="Base cost" note="no purchase price, so the gain isn’t known" value="—" dim />
        : (
          <>
            <Row label="Base cost" note="purchase price, costs and improvements" value={money(s.cost)} dim />
            <Row label={(s.gainBeforeRelief ?? 0) >= 0 ? 'Gain' : 'Loss'} value={money(Math.abs(s.gainBeforeRelief ?? 0))} dim />
            {s.relief !== 0 && <Row label="Private residence relief" note={`${formatRate(Math.round(s.prr.fraction * 1000) / 1000)}: ${prrNote}`} value={`-${money(Math.abs(s.relief))}`} dim />}
            <Row label={(s.gain ?? 0) >= 0 ? 'Chargeable gain' : 'Allowable loss'} kind="total" value={money(Math.abs(s.gain ?? 0))} />
          </>
        )}
    </>
  );
}

/** A business, car, art or other asset for the year (FAT-107, board DrillAssets "Other assets"): its value, any sale and how it's taxed. */
export function OtherAssetCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const o = a.otherAsset!;
  const owners = o.owners.length === 1 ? name(o.owners[0].personId) : `Joint: ${o.owners.map((x) => `${name(x.personId)} ${formatRate(Number(x.share.toFixed(6)))}`).join(', ')}`;
  const s = o.sale;
  return (
    <Card title={`${a.label} (${OTHER_ASSET_KIND_LABELS[o.kind].toLowerCase()})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {s ? <OtherAssetSaleRows sale={s} money={money} /> : o.rateSource === 'held'
        ? <Row label="Growth" note="held at its value" value={money(0)} dim />
        : <Row label="Growth" note={`${formatRate(o.growthRate)}${o.rateSource === 'own' ? ' (its own rate)' : ' (business growth setting)'}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />}
      {a.transfersOut > 0 && !s && <Row label="Passes on at death" value={`-${money(a.transfersOut)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      {o.kind === 'business' && <Row label="Business relief" value={o.businessRelief ? 'Applies' : 'Doesn’t apply'} dim />}
      <Row label="Drawn in a shortfall" value="No: only a planned sale" dim />
      <Row label="Owner" value={owners} dim />
      {!s && (
        <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
          {o.kind === 'car' ? 'On a sale: no capital gains tax on a car.'
            : o.isWasting ? 'On a sale: no capital gains tax on a wasting asset.'
              : o.kind === 'art' ? 'On a sale: chattels rules for capital gains tax.'
                : 'On a sale: capital gains tax on the gain over the base cost.'}
        </p>
      )}
    </Card>
  );
}

/** An other asset sold at the start of the year (FAT-107): price, costs, any exemption, the chattels relief and the gain. */
function OtherAssetSaleRows({ sale: s, money }: { sale: NonNullable<NonNullable<AssetYear['otherAsset']>['sale']>; money: (v: number) => string }) {
  const exempt = s.exempt === 'car' ? 'a car' : s.exempt === 'wasting' ? 'a wasting asset' : s.exempt === 'chattel' ? 'a chattel at or below the exemption' : null;
  return (
    <>
      <Row label="Sold" note={s.priceEntered ? 'at the price entered' : 'at its value then'} value={money(s.price)} />
      {s.saleCosts > 0 && <Row label="Sale costs" note={formatRate(s.costsRate)} value={`-${money(s.saleCosts)}`} valueColor={BAD} />}
      <Row label="To the owners’ cash" value={`-${money(s.netProceeds)}`} valueColor={BAD} />
      {exempt
        ? <Row label="Capital gains tax" note={`exempt: ${exempt}`} value="None" dim />
        : s.cost == null
          ? <Row label="Base cost" note="none entered, so the gain isn’t known" value="—" dim />
          : (
            <>
              <Row label="Base cost" value={money(s.cost)} dim />
              <Row label={(s.gainBeforeRelief ?? 0) >= 0 ? 'Gain' : 'Loss'} value={money(Math.abs(s.gainBeforeRelief ?? 0))} dim />
              {s.relief !== 0 && <Row label="Chattels relief" note={(s.gainBeforeRelief ?? 0) >= 0 ? 'the gain is capped at 5/3 of the price over the exemption' : 'the loss is as if sold for the exemption'} value={`-${money(Math.abs(s.relief))}`} dim />}
              <Row label={(s.gain ?? 0) >= 0 ? 'Chargeable gain' : 'Allowable loss'} kind="total" value={money(Math.abs(s.gain ?? 0))} />
            </>
          )}
    </>
  );
}

/** A defined contribution pension for the year (FAT-67): the movement, its two parts and when it can be drawn on. */
/** What a transfer out cost, for its row: "£1,200 exit charge and £600 adviser fee taken from it". */
export function transferCostNote(t: Pick<DcTransferYear, 'exitCharge' | 'adviserFee' | 'feeFrom'> & { block?: boolean; lisaCharge?: number }, money: (v: number) => string): string | undefined {
  const taken = [
    t.exitCharge > 0 ? `${money(t.exitCharge)} exit charge` : null,
    t.adviserFee > 0 && t.feeFrom === 'transfer' ? `${money(t.adviserFee)} adviser fee` : null,
    (t.lisaCharge ?? 0) > 0 ? `${money(t.lisaCharge!)} Lifetime ISA withdrawal charge` : null,
  ].filter(Boolean);
  const notes = [
    taken.length ? `${taken.join(' and ')} taken from it` : null,
    t.adviserFee > 0 && t.feeFrom === 'cash' ? `${money(t.adviserFee)} adviser fee paid from cash` : null,
    t.block ? 'a block transfer' : null,
  ].filter(Boolean);
  return notes.length ? notes.join('; ') : undefined;
}

/**
 * An investment or cash ISA transfer out (FAT-174), for its row: "Bed and ISA: £8,000 gain",
 * "sold and moved in cash: £1,500 gain", then what it cost.
 */
function investmentTransferNote(t: InvestmentTransferYear, money: (v: number) => string): string | undefined {
  const gain = `${t.gain < 0 ? `${money(-t.gain)} loss` : `${money(t.gain)} gain`}`;
  const notes = [
    t.kind === 'bed_and_isa' ? `Bed and ISA: ${gain}` : t.kind === 'bed_and_sipp' ? `sold: ${gain}` : t.kind === 'gia_cash' ? `sold and moved in cash: ${gain}` : null,
    transferCostNote(t, money) ?? null,
  ].filter(Boolean);
  return notes.length ? notes.join('; ') : undefined;
}

/** An investment’s or cash account’s transfer rows (FAT-174; cash paid into an ISA, FAT-175): in, then out. */
function investmentTransferRows(moves: readonly InvestmentTransferYear[], money: (v: number) => string): ReactNode[] {
  return [
    ...moves.filter((t) => t.direction === 'in').map((t) => (
      <Row key={`${t.eventId}:in`} label={`${t.kind === 'cash_to_isa' ? 'Paid in' : 'Transferred in'} from ${t.otherLabel}`} note={t.monthsOutOfMarket > 0 ? `${t.monthsOutOfMarket} month${t.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : undefined}
        value={`+${money(t.arrives)}`} valueColor={GOOD} />
    )),
    ...moves.filter((t) => t.direction === 'out').map((t) => (
      <Row key={`${t.eventId}:out`} label={t.kind === 'cash_to_isa' ? `Paid into ${t.otherLabel}` : t.kind === 'bed_and_sipp' ? `Bed and SIPP into ${t.otherLabel}` : `Transferred out to ${t.otherLabel}`} note={investmentTransferNote(t, money)} value={`-${money(t.gross)}`} valueColor={BAD} />
    )),
    // Bed and ISA: what more was sold at the end of the year to pay the capital gains tax it causes
    ...moves.filter((t) => t.direction === 'out' && (t.soldForTax ?? 0) > 0).map((t) => (
      <Row key={`${t.eventId}:tax`} label="Sold for the capital gains tax" note={`end of year, for the ${t.kind === 'bed_and_sipp' ? 'Bed and SIPP' : 'Bed and ISA'} into ${t.otherLabel}; to the cash reserve`} value={`-${money(t.soldForTax!)}`} valueColor={BAD} />
    )),
  ];
}

const grossOut = (moves: readonly InvestmentTransferYear[] | undefined) => (moves ?? []).filter((t) => t.direction === 'out').reduce((s, t) => s + t.gross + (t.soldForTax ?? 0), 0);

export function DcPotCard({ asset: a, owner, money }: { asset: AssetYear; owner: string; money: (v: number) => string }) {
  const d = a.dcPension!;
  // transfers between pots (FAT-173) are their own rows; what's left of the asset's transfers is inheritance
  const moves = d.transfers ?? [];
  const inherited = a.transfersIn - moves.filter((t) => t.direction === 'in').reduce((s, t) => s + t.arrives, 0);
  const passesOn = a.transfersOut - moves.filter((t) => t.direction === 'out').reduce((s, t) => s + t.gross, 0);
  const access = d.inheritedFrom ? 'Inherited: can be drawn on at any age'
    : d.accessibleFrom == null ? 'Can’t be drawn on within the projection'
      : `Can be drawn on from ${longDate(d.accessibleFrom)}`;
  return (
    <Card title={`${owner}’s ${a.label}`}>
      <Row label="Start of year" value={money(a.opening)} />
      {inherited > 0.005 && <Row label="Inherited" value={`+${money(inherited)}`} valueColor={GOOD} />}
      {moves.filter((t) => t.direction === 'in').map((t) => (
        <Row key={`${t.eventId}:in`} label={`Transferred in from ${t.otherLabel}`} note={t.monthsOutOfMarket > 0 ? `${t.monthsOutOfMarket} month${t.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : undefined}
          value={`+${money(t.arrives)}`} valueColor={GOOD} />
      ))}
      {moves.filter((t) => t.direction === 'out').map((t) => (
        <Row key={`${t.eventId}:out`} label={`Transferred out to ${t.otherLabel}`} note={transferCostNote(t, money)} value={`-${money(t.gross)}`} valueColor={BAD} />
      ))}
      {a.withdrawals > 0 && <Row label="Withdrawn" note="start of year" value={`-${money(a.withdrawals)}`} valueColor={BAD} />}
      {a.contributions > 0 && <Row label="Contributions" note="end of year; see the pension contributions" value={`+${money(a.contributions)}`} valueColor={GOOD} />}
      <Row label="Growth" note={`${formatRate(d.growthRate)}${d.growthSource === 'own' ? ' (its own rate)' : ` (risk ${d.riskLevel} setting)`}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />
      {a.charges > 0 && <Row label="Charges" note={`${formatRate(d.chargeRate)} a year`} value={`-${money(a.charges)}`} valueColor={BAD} />}
      {passesOn > 0.005 && <Row label="Passes on at death" value={`-${money(passesOn)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      <Row label="Uncrystallised" note="not yet taken" value={money(d.uncrystallised.closing)} dim />
      <Row label="Crystallised" note="in drawdown" value={money(d.crystallised.closing)} dim />
      {d.crystallisedInYear > 0 && <Row label="Moved into drawdown this year" value={money(d.crystallisedInYear)} dim />}
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>{access}</p>
    </Card>
  );
}
