import { STUDENT_LOAN_PLAN_LABELS, taxYearLabel, longDate, type AssetYear, type LiabilityYear, type PersonYear, type ProjectionYear } from '@calc/core/cashflow';
import { useViewPreference } from '../../hooks/useViewPreference';
import {
  assetGroups, assetMovement, balanceSheet, hiddenAssets, isaUsed, isCashReserve, liquidAssets, mainHomeValue, owedCount, studentLoans,
  type AssetGroup,
} from '../../yearSummary';
import { ViewSwitch } from '../../../kit';
import { BondCard, CashAccountCard, DcPotCard, InvestmentCard, OtherAssetCard, PropertyCard, StudentLoanCard } from './assetCards';
import { Avatar, BAD, Bar, Card, GOOD, Hint, NET_BLUE, Row, Tile, Tiles, TX, type DrillContext } from './parts';
import { GROUP_FILL } from './SummaryTab';
import { CASH_RISK_LEVEL } from '../../assetList';

// The Assets & liabilities tab (FAT-190, board DrillAssets): net worth tiles, then every asset and debt at the end of the
// year grouped by type, in three views. The Visual view keeps each asset's full card.

const SEGMENT_GRID_MAX = 200; // not-config: more segments than this aren't drawn one by one

/** Who owns an asset: a name, or "Joint". */
function ownerOf(a: AssetYear, name: (id: string) => string): string {
  if (isCashReserve(a)) return name(a.assetId.replace('cash-reserve:', ''));
  if (a.dcPension) return name(a.personId!);
  const owners = a.cashAccount?.owners ?? a.investment?.owners ?? a.bond?.owners ?? a.property?.owners ?? a.otherAsset?.owners ?? [];
  return owners.length === 1 ? name(owners[0].personId) : owners.length > 1 ? 'Joint' : '—';
}

/**
 * Its risk level (FAT-171), as the DrillAssets board's "Risk": an investment's or DC pension's level, 1 for cash,
 * "Property" for property; "–" for the rest (bonds and other assets have no level).
 */
function riskOf(a: AssetYear): string {
  const level = a.investment?.riskLevel ?? a.dcPension?.riskLevel;
  if (level != null) return String(level);
  if (a.cashAccount || isCashReserve(a)) return String(CASH_RISK_LEVEL);
  if (a.property) return 'Property';
  return '–';
}

/** What an asset is called on this tab: "Ann’s Acme SIPP", "Ann’s cash reserve", "Share portfolio". */
function assetName(a: AssetYear, name: (id: string) => string): string {
  if (isCashReserve(a)) return `${name(a.assetId.replace('cash-reserve:', ''))}’s cash reserve`;
  if (a.dcPension) return `${name(a.personId!)}’s ${a.label}`;
  return a.label ?? a.assetId;
}

export function AssetsTab({ ctx }: { ctx: DrillContext }) {
  const { year, money } = ctx;
  const [view, setView] = useViewPreference('drill.assets', ['visual', 'cards', 'table'], 'visual');
  const b = balanceSheet(year);
  const groups = assetGroups(year);
  const loans = studentLoans(year);
  const hidden = hiddenAssets(year);
  const home = mainHomeValue(year);
  const spending = year.household.outgoings;
  const change = b.netEnd - b.netStart;
  return (
    <div role="tabpanel" aria-label="Assets & liabilities" className="space-y-4">
      <Tiles>
        <Tile label="Net worth, end of year" value={money(b.netEnd)} note={Math.abs(change) < 0.5 ? 'No change on the year' : `${change > 0 ? 'Up' : 'Down'} ${money(Math.abs(change))} on the year`} />
        <Tile label="Without the home" value={money(b.netEnd - home)} note={home > 0 ? `Leaving out the main home, ${money(home)}` : 'No main home recorded'} />
        <Tile label="Years of spending in savings" value={spending > 0 ? (liquidAssets(year) / spending).toFixed(1) : '—'} note={spending > 0 ? `Liquid assets, at this year’s ${money(spending)}` : 'No spending this year'} />
        <Tile label="Owed" value={money(b.owedEnd)} valueColor={b.owedEnd > 0 ? undefined : GOOD} note={owedCount(year) || 'No debts recorded'} />
      </Tiles>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[760px] text-[13px]" style={{ color: TX.sec }}>
          Every asset and debt at the end of {taxYearLabel(year.year)}, grouped by type: pensions, bonds, ISAs, general accounts, cash, property, other assets and liabilities.
        </p>
        <ViewSwitch label="View" value={view} onChange={setView} views={['visual', 'cards', 'table']} />
      </div>
      {hidden.length > 0 && (
        <Hint>Not shown, as they were nil all year (sold or used up in an earlier year): {hidden.map((a) => a.label).join(', ')}.</Hint>
      )}

      {view === 'visual' && <VisualView ctx={ctx} groups={groups} />}
      {view === 'cards' && <CardsView ctx={ctx} groups={groups} />}
      {view === 'table' && <TableView ctx={ctx} groups={groups} />}

      <Hint>
        {loans.length > 0 && 'Student loans add interest on the balance at the start of the year; repayments come from income (see the tax card), the last one no more than what’s owed. '}
        {groups.some((g) => g.key === 'property') && 'Property grows at its rate; rent from it is under Income detail. A sale is at the start of the year: the price less sale costs goes to the owners’ cash, and the gain is after private residence relief, and a mortgage on it is repaid. A let property’s mortgage interest gives Section 24 relief, not a deduction from the rent. '}
        {groups.some((g) => g.key === 'general' || g.key === 'isas') && 'Investment sales come off at the start of the year, each taking its share of the base cost; then the rest grows at its total return, less charges. The yield is dividend income; reinvested, it adds to the base cost. '}
        {year.assets.some((a) => a.cashAccount) && 'Cash accounts earn interest on the balance at the start of the year, which stays in the account. '}
        {groups.some((g) => g.key === 'pensions') && 'Pension withdrawals come off at the start of the year; then each pot grows at its rate, less charges. '}
        {groups.some((g) => g.key === 'other') && 'Other assets are held at their value unless projected, and aren’t drawn on in a shortfall; a planned sale is at the start of the year, and the price less sale costs goes to the owners’ cash. '}
        The draw order (Phase 6) and each plan’s risk level (FAT-171) arrive later.
      </Hint>
    </div>
  );
}

// ------------------------------------------------------------------ visual

function VisualView({ ctx, groups }: { ctx: DrillContext; groups: AssetGroup[] }) {
  const { year, money, name, clients, settings } = ctx;
  const byKey = (k: AssetGroup['key']) => groups.find((g) => g.key === k);
  const pensions = byKey('pensions');
  const bonds = byKey('bonds');
  const isas = byKey('isas');
  const general = byKey('general');
  const cash = byKey('cash');
  const property = byKey('property');
  const other = byKey('other');
  const loans = studentLoans(year);
  const debts = year.liabilities;
  const owed = loans.reduce((t, l) => t + l.loan.closing, 0) + debts.reduce((t, l) => t + l.closing, 0);
  const isaLimit = Number(settings['isa.annualLimit'] ?? 0);
  const living = clients.map((c) => ({ c, p: year.people.find((x) => x.personId === c.id) })).filter((x) => x.p?.alive);
  return (
    <div className="space-y-4">
      {pensions && (
        <Card title={pensions.title}>
          <div className="space-y-6">
            {[...new Set(pensions.assets.map((a) => a.personId!))].map((id) => {
              const pots = pensions.assets.filter((a) => a.personId === id);
              const unc = pots.reduce((t, a) => t + a.dcPension!.uncrystallised.closing, 0);
              const dd = pots.reduce((t, a) => t + a.dcPension!.crystallised.closing, 0);
              const py = year.people.find((p) => p.personId === id);
              const total = unc + dd;
              return (
                <div key={id} role="group" aria-label={`${name(id)}’s pensions`}>
                  <div className="mb-3 flex items-center gap-2">
                    <Avatar name={name(id)} index={ctx.avatarIndex(id)} size="md" />
                    <span className="text-[15px] font-semibold">{name(id)}’s pensions</span>
                    {py?.age != null && <span className="text-[13px]" style={{ color: TX.hint }}>aged {py.age}</span>}
                  </div>
                  <div className="mb-3 grid grid-cols-3 gap-2.5">
                    {[['Total pension wealth', total], ['Uncrystallised', unc], ['In drawdown', dd]].map(([k, v]) => (
                      <div key={k as string} className="rounded-[10px] bg-surface-muted px-3.5 py-2.5">
                        <p className="text-xs" style={{ color: TX.hint }}>{k}</p>
                        <p className="mt-0.5 text-lg font-semibold tabular-nums">{money(v as number)}</p>
                      </div>
                    ))}
                  </div>
                  {total > 0 && (
                    <div role="img" aria-label={`Uncrystallised ${money(unc)}, in drawdown ${money(dd)}`} className="mb-3 flex h-3 gap-[2px] overflow-hidden rounded-full">
                      {unc > 0 && <span style={{ flex: `${unc} 1 0`, background: '#F47230' }} />}
                      {dd > 0 && <span style={{ flex: `${dd} 1 0`, background: '#FBC9A9' }} />}
                    </div>
                  )}
                  {py?.mpaa && <Hint className="mb-3">The money purchase annual allowance applies from {longDate(py.mpaa.triggeredOn)}.</Hint>}
                  <div className="grid gap-3 md:grid-cols-2">
                    {pots.map((a) => <DcPotCard key={a.assetId} asset={a} owner={name(id)} money={money} />)}
                  </div>
                </div>
              );
            })}
          </div>
          <Hint className="mt-4">There’s no lifetime allowance: it was abolished on 6 April 2024. The lump sum allowance and the lump sum and death benefit allowance are on each person’s record; their use each year arrives with the contribution checks in Phase 4.</Hint>
        </Card>
      )}

      {bonds && (
        <Card title={bonds.title}>
          <div className="space-y-4">
            {bonds.assets.map((a) => <div key={a.assetId} className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]"><BondCard asset={a} name={name} money={money} /><Segments asset={a} /></div>)}
          </div>
        </Card>
      )}

      {isas && (
        <Card title={isas.title}>
          <div className="grid items-start gap-3 md:grid-cols-2">
            {isas.assets.map((a) => (a.cashAccount ? <CashAccountCard key={a.assetId} asset={a} name={name} money={money} /> : <InvestmentCard key={a.assetId} asset={a} name={name} money={money} />))}
            <IsaAllowance living={living.map(({ c, p }) => ({ who: c.firstName, used: isaUsed(p!), note: isaParts(p!, money) }))} limit={isaLimit} money={money} />
          </div>
        </Card>
      )}

      {general && (
        <Card title={general.title}>
          <div className="grid items-start gap-3 md:grid-cols-2">{general.assets.map((a) => <InvestmentCard key={a.assetId} asset={a} name={name} money={money} />)}</div>
        </Card>
      )}

      {cash && (
        <Card title={cash.title}>
          <div className="grid items-start gap-3 md:grid-cols-2">
            {cash.assets.map((a) => (a.cashAccount ? <CashAccountCard key={a.assetId} asset={a} name={name} money={money} /> : <ReserveCard key={a.assetId} asset={a} name={name} money={money} />))}
          </div>
        </Card>
      )}

      {property && (
        <Card title={property.title}>
          <div className="grid items-start gap-3 md:grid-cols-2">{property.assets.map((a) => (
            <PropertyCard key={a.assetId} asset={a} name={name} money={money} mortgages={mortgagesOn(year, a)} creditRate={section24Rate(year, a)} />
          ))}</div>
        </Card>
      )}

      {other && (
        <Card title={other.title}>
          <div className="grid items-start gap-3 md:grid-cols-2">{other.assets.map((a) => <OtherAssetCard key={a.assetId} asset={a} name={name} money={money} />)}</div>
        </Card>
      )}

      <Card title="Liabilities" action={<span className="text-[13px] font-semibold tabular-nums">{money(owed)} owed</span>}>
        {loans.length + debts.length > 0
          ? (
            <div className="grid items-start gap-3 md:grid-cols-2">
              {debts.map((l) => <DebtCard key={l.liabilityId} debt={l} name={name} money={money} />)}
              {loans.map(({ personId, loan }) => <StudentLoanCard key={loan.loanId} loan={loan} owner={name(personId)} year={year.year} money={money} />)}
            </div>
          )
          : <Hint>No debts recorded.</Hint>}
      </Card>
    </div>
  );
}

/** A client's cash reserve: where the surplus is saved and a shortfall is drawn from. */
function ReserveCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  return (
    <Card title={assetName(a, name)}>
      <Row label="Start of year" value={money(a.opening)} />
      {/* FAT-109: the cash interest setting on the balance at 6 April, kept in the reserve */}
      {a.growth !== 0 && <Row label="Interest" note="the cash interest setting, on the start of year" value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />}
      {a.contributions > 0 && <Row label="Saved" note="surplus, sale proceeds and payouts" value={`+${money(a.contributions)}`} valueColor={GOOD} />}
      {a.transfersIn > 0 && <Row label="Moved in" value={`+${money(a.transfersIn)}`} valueColor={GOOD} />}
      {a.withdrawals > 0 && <Row label="Drawn" note="to cover a shortfall" value={`-${money(a.withdrawals)}`} valueColor={BAD} />}
      {a.transfersOut > 0 && <Row label="Moved out" value={`-${money(a.transfersOut)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} valueColor={NET_BLUE} />
    </Card>
  );
}

/** Each bond segment as a square: still held, or cashed in. */
function Segments({ asset }: { asset: AssetYear }) {
  const b = asset.bond!;
  const bought = b.segmentsBought;
  if (bought <= 0 || bought > SEGMENT_GRID_MAX) return null;
  const held = b.surrendered ? 0 : b.segments;
  const gone = bought - held;
  return (
    <div>
      <p className="mb-2 text-[13px] font-medium">Segments</p>
      <div role="img" aria-label={`${bought} segments: ${gone} cashed in, ${held} still invested`} className="grid grid-cols-10 gap-1">
        {Array.from({ length: bought }, (_, i) => <span key={i} className="aspect-square rounded-[3px]" style={{ background: i < gone ? '#7C3AED' : '#00B894' }} />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs" style={{ color: TX.sec }}>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[#7C3AED]" />Cashed in: {gone}</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[#00B894]" />Still invested: {held}</span>
      </div>
    </div>
  );
}

/** What made up a person's ISA subscriptions this year: payments in, Bed and ISA and Lifetime ISA payments. */
function isaParts(p: PersonYear, money: (v: number) => string): string {
  const lisa = (p.lisaPayments ?? []).reduce((t, x) => t + x.paid, 0);
  const parts = [
    (p.isaPayments ?? 0) > 0 ? `${money(p.isaPayments!)} paid in` : '',
    (p.isaSubscriptions ?? 0) > 0 ? `${money(p.isaSubscriptions!)} by Bed and ISA` : '',
    lisa > 0 ? `${money(lisa)} into the Lifetime ISA` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing paid in';
}

function IsaAllowance({ living, limit, money }: { living: { who: string; used: number; note: string }[]; limit: number; money: (v: number) => string }) {
  return (
    <div role="group" aria-label="ISA allowance this year" className="rounded-xl border border-line px-[18px] py-4">
      <p className="mb-3 text-sm font-semibold">ISA allowance this year</p>
      {living.map((x) => (
        <div key={x.who} className="mb-3">
          <div className="mb-1 flex justify-between text-[13px] tabular-nums"><span>{x.who}</span><span>{money(x.used)} of {money(limit)}</span></div>
          <Bar share={limit ? x.used / limit : 0} fill={x.used > limit ? '#DC2626' : '#00B894'} />
          <Hint className="mt-1">{x.note}</Hint>
        </div>
      ))}
      <Hint>Payments in, Bed and ISA and Lifetime ISA payments all count. Unused allowance is lost at 5 April.</Hint>
    </div>
  );
}

// ------------------------------------------------------------------ cards and table

function signed(v: number, money: (v: number) => string): string {
  return Math.abs(v) < 0.5 ? '–' : `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`;
}

function CardsView({ ctx, groups }: { ctx: DrillContext; groups: AssetGroup[] }) {
  const { year, money, name } = ctx;
  const loans = studentLoans(year);
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label}>
          <div className="mb-2 flex items-baseline justify-between text-sm font-semibold tabular-nums">
            <span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: GROUP_FILL[g.key] }} />{g.label}</span>
            <span>{money(g.closing)}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.assets.map((a) => {
              const m = assetMovement(a);
              return (
                <article key={a.assetId} aria-label={assetName(a, name)} className="rounded-xl border border-line px-[18px] py-4">
                  <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-medium">{assetName(a, name)}</span><span className="text-xs" style={{ color: TX.hint }}>{ownerOf(a, name)}</span></div>
                  <p className="mt-2 text-xl font-semibold tabular-nums">{money(m.end)}</p>
                  <p className="text-xs tabular-nums" style={{ color: TX.hint }}>from {money(m.start)} at the start</p>
                  <div className="mt-2">
                    <Row label="Growth" note="after charges" value={signed(m.growth, money)} />
                    <Row label="Paid in" value={signed(m.paidIn, money)} />
                    <Row label="Taken out" value={signed(-m.takenOut, money)} />
                    <Row label="Risk" value={riskOf(a)} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      <section aria-label="Liabilities">
        <div className="mb-2 flex items-baseline justify-between text-sm font-semibold tabular-nums"><span>Liabilities</span><span>{money(loans.reduce((t, l) => t + l.loan.closing, 0) + year.liabilities.reduce((t, l) => t + l.closing, 0))}</span></div>
        {loans.length + year.liabilities.length > 0
          ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {year.liabilities.map((l) => <DebtCard key={l.liabilityId} debt={l} name={name} money={money} />)}
              {loans.map(({ personId, loan }) => (
                <article key={loan.loanId} aria-label={`${name(personId)}’s ${STUDENT_LOAN_PLAN_LABELS[loan.plan]}`} className="rounded-xl border border-line px-[18px] py-4">
                  <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-medium">{STUDENT_LOAN_PLAN_LABELS[loan.plan]}</span><span className="text-xs" style={{ color: TX.hint }}>{name(personId)}</span></div>
                  <p className="mt-2 text-xl font-semibold tabular-nums">{money(loan.closing)} owed</p>
                  <p className="text-xs tabular-nums" style={{ color: TX.hint }}>from {money(loan.opening)} at the start</p>
                  <div className="mt-2">
                    <Row label="Interest" value={signed(loan.interest, money)} />
                    <Row label="Repaid" value={signed(-loan.repayment, money)} />
                    {loan.writtenOff > 0 && <Row label="Written off" value={signed(-loan.writtenOff, money)} />}
                  </div>
                </article>
              ))}
            </div>
          )
          : <Hint>No debts recorded.</Hint>}
      </section>
    </div>
  );
}

/** The mortgages secured on a property this year (FAT-102). */
function mortgagesOn(year: ProjectionYear, a: AssetYear): LiabilityYear[] {
  return year.liabilities.filter((l) => l.category === 'mortgage' && l.securedOnAssetId === a.property?.propertyId);
}

/** The rate of its owners' Section 24 reduction this year, from the first owner who has one (FAT-102). */
function section24Rate(year: ProjectionYear, a: AssetYear): number | null {
  for (const o of a.property?.owners ?? []) {
    const r = year.people.find((p) => p.personId === o.personId)?.taxDetail?.section24?.rate;
    if (r != null) return r;
  }
  return null;
}

/** Who pays a debt this year: one name, or "Joint". */
function payersText(l: LiabilityYear, name: (id: string) => string): string {
  const payers = l.payers ?? [];
  return payers.length === 1 ? name(payers[0].personId) : 'Joint';
}

/** A mortgage, loan or credit card at the end of the year (FAT-101); its own panel per type comes in FAT-110. */
function DebtCard({ debt: l, name, money }: { debt: LiabilityYear; name: (id: string) => string; money: (v: number) => string }) {
  const d = l.detail;
  return (
    <article aria-label={l.name ?? 'Debt'} className="rounded-xl border border-line px-[18px] py-4">
      <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-medium">{l.name}</span><span className="text-xs" style={{ color: TX.hint }}>{payersText(l, name)}</span></div>
      <p className="mt-2 text-xl font-semibold tabular-nums">{money(l.closing)} owed</p>
      <p className="text-xs tabular-nums" style={{ color: TX.hint }}>from {money(l.opening)} at the start</p>
      <div className="mt-2">
        <Row label="Interest" value={signed(l.interest, money)} />
        <Row label="Repaid" value={signed(-l.repayments, money)} />
        {d && d.earlyRepaymentCharge > 0 && <Row label="Early repayment charge" value={money(d.earlyRepaymentCharge)} />}
      </div>
    </article>
  );
}

function TableView({ ctx, groups }: { ctx: DrillContext; groups: AssetGroup[] }) {
  const { year, money, name } = ctx;
  const loans = studentLoans(year);
  const all = groups.flatMap((g) => g.assets.map(assetMovement));
  const total = (f: (m: ReturnType<typeof assetMovement>) => number) => all.reduce((t, m) => t + f(m), 0);
  const th = 'px-2 py-1.5 text-right text-xs font-medium whitespace-nowrap';
  const td = 'px-2 py-2 border-t border-line-soft text-right';
  return (
    <Card title="Asset breakdown: how each one moved this year">
      <div className="overflow-x-auto">
        <table aria-label="Asset breakdown" className="w-full min-w-[920px] border-collapse text-[13px] tabular-nums">
          <thead style={{ color: TX.hint }}>
            <tr>
              <th className={`${th} text-left`}>Asset</th><th className={`${th} text-left`}>Owner</th><th className={`${th} text-left`}>Risk</th>
              <th className={th}>Start</th><th className={th}>Growth</th><th className={th}>Paid in</th><th className={th}>Taken out</th><th className={th}>End</th>
              <th className={`${th} w-[120px] text-left`}>Change</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={g.key} g={g} name={name} money={money} td={td} />
            ))}
            <tr className="font-semibold">
              <td className={`${td} text-left`} colSpan={3}>Total</td>
              <td className={td}>{money(total((m) => m.start))}</td>
              <td className={td}>{signed(total((m) => m.growth), money)}</td>
              <td className={td}>{signed(total((m) => m.paidIn), money)}</td>
              <td className={td}>{signed(-total((m) => m.takenOut), money)}</td>
              <td className={td}>{money(total((m) => m.end))}</td>
              <td className={td} />
            </tr>
            <tr><td colSpan={9} className="px-2 pt-4 pb-1 text-left text-[11px] font-semibold uppercase tracking-[.07em]" style={{ color: TX.hint }}>Liabilities</td></tr>
            {year.liabilities.map((l) => (
              <tr key={l.liabilityId}>
                <td className={`${td} text-left`}>{l.name ?? 'Debt'}</td>
                <td className={`${td} text-left`}>{payersText(l, name)}</td>
                <td className={`${td} text-left`}>–</td>
                <td className={td}>{money(l.opening)}</td>
                <td className={td}>{signed(l.interest, money)}</td>
                <td className={td}>–</td>
                <td className={td}>{signed(-l.repayments, money)}</td>
                <td className={td}>{money(l.closing)}</td>
                <td className={td} />
              </tr>
            ))}
            {loans.length + year.liabilities.length > 0
              ? loans.map(({ personId, loan }) => (
                <tr key={loan.loanId}>
                  <td className={`${td} text-left`}>{STUDENT_LOAN_PLAN_LABELS[loan.plan]}</td>
                  <td className={`${td} text-left`}>{name(personId)}</td>
                  <td className={`${td} text-left`}>–</td>
                  <td className={td}>{money(loan.opening)}</td>
                  <td className={td}>{signed(loan.interest, money)}</td>
                  <td className={td}>–</td>
                  <td className={td}>{signed(-(loan.repayment + loan.writtenOff), money)}</td>
                  <td className={td}>{money(loan.closing)}</td>
                  <td className={td} />
                </tr>
              ))
              : <tr><td colSpan={9} className={`${td} text-left`} style={{ color: TX.hint }}>None this year.</td></tr>}
          </tbody>
        </table>
      </div>
      <Hint className="mt-3">Growth is after charges. Paid in and taken out include moves between plans; interest on a loan adds to what’s owed.</Hint>
    </Card>
  );
}

function GroupRows({ g, name, money, td }: { g: AssetGroup; name: (id: string) => string; money: (v: number) => string; td: string }) {
  return (
    <>
      <tr className="bg-surface-muted font-semibold">
        <td className={`${td} text-left`} colSpan={7}><span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: GROUP_FILL[g.key] }} />{g.label}</span></td>
        <td className={td}>{money(g.closing)}</td>
        <td className={td} />
      </tr>
      {g.assets.map((a) => {
        const m = assetMovement(a);
        const pct = m.start > 0 ? (m.end - m.start) / m.start : 0;
        const w = Math.min(50, Math.abs(pct) * 50);
        return (
          <tr key={a.assetId}>
            <td className={`${td} text-left`}>{assetName(a, name)}</td>
            <td className={`${td} text-left`} style={{ color: TX.hint }}>{ownerOf(a, name)}</td>
            <td className={`${td} text-left`}>{riskOf(a)}</td>
            <td className={td}>{money(m.start)}</td>
            <td className={td}>{signed(m.growth, money)}</td>
            <td className={td}>{signed(m.paidIn, money)}</td>
            <td className={td}>{signed(-m.takenOut, money)}</td>
            <td className={`${td} font-medium`}>{money(m.end)}</td>
            <td className={`${td} text-left`}>
              <span aria-label={m.start > 0 ? `${pct >= 0 ? 'Up' : 'Down'} ${Math.abs(Math.round(pct * 100))}%` : 'New this year'} role="img" className="relative block h-2 w-full rounded-full bg-[#F3F4F6]">
                <span className="absolute top-0 h-full rounded-full" style={{ width: `${w}%`, left: pct >= 0 ? '50%' : `${50 - w}%`, background: pct >= 0 ? '#15803D' : '#A32D2D' }} />
              </span>
            </td>
          </tr>
        );
      })}
    </>
  );
}
