import { isVentureWrapper, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, type AssetYear, type LiabilityYear } from '@calc/core/cashflow';
import { useViewPreference } from '../../hooks/useViewPreference';
import {
  assetGroups, assetMovement, balanceSheet, hiddenAssets, isaUsed, isCashReserve, liquidAssets, mainHomeValue, owedCount, studentLoans,
  type AssetGroup,
} from '../../yearSummary';
import { ViewSwitch } from '../../../kit';
import { Card, GOOD, Hint, Row, Tile, Tiles, TX, type DrillContext } from './parts';
import { GROUP_FILL } from './SummaryTab';
import { PensionsPanel } from './PensionsPanel';
import { BondPanel, CashAccountPanel, CashIsaPanel, ClearedMonthlyPanel, DebtPanel, GeneralPanel, IsaAllowancePanel, IsaPanel, isLetProperty, LisaPanel, OtherAssetPanel, PremiumBondsPanel, PropertyPanel, ReservePanel, StudentLoanPanel, VenturePanel } from './boardPanels';
import { CASH_RISK_LEVEL } from '../../assetList';

// The Assets & liabilities tab (FAT-190, board DrillAssets): net worth tiles, then every asset and debt at the end of the
// year grouped by type, in three views. The Visual view is the board's panels, a section for each type the household has.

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
        In a shortfall, plans are drawn by the scenario’s draw order: each plan’s panel says what was taken and its place in the order.
      </Hint>
    </div>
  );
}

// ------------------------------------------------------------------ visual

function VisualView({ ctx, groups }: { ctx: DrillContext; groups: AssetGroup[] }) {
  const { year, money, name, clients } = ctx;
  const byKey = (k: AssetGroup['key']) => groups.find((g) => g.key === k)?.assets ?? [];
  const pensions = byKey('pensions');
  const bonds = byKey('bonds');
  // the board keeps cash ISAs with the cash, and fixed-term deposits beside them
  const isaGroup = byKey('isas');
  const isas = isaGroup.filter((a) => a.investment?.wrapper === 'isa');
  const lisas = isaGroup.filter((a) => a.investment?.wrapper === 'lisa');
  const cashAll = [...byKey('cash'), ...isaGroup.filter((a) => a.cashAccount)];
  const general = byKey('general');
  const gias = general.filter((a) => a.investment?.wrapper === 'gia');
  const venture = general.filter((a) => a.investment && isVentureWrapper(a.investment.wrapper));
  const reserves = cashAll.filter(isCashReserve);
  const accounts = cashAll.filter((a) => a.cashAccount && !a.cashAccount.isCashIsa && !a.cashAccount.isPremiumBonds && a.cashAccount.accountType !== 'fixed_term');
  const premium = cashAll.filter((a) => a.cashAccount?.isPremiumBonds);
  const isaOrFixed = cashAll.filter((a) => a.cashAccount && !a.cashAccount.isPremiumBonds && (a.cashAccount.isCashIsa || a.cashAccount.accountType === 'fixed_term'));
  const property = byKey('property');
  const homes = property.filter((a) => !isLetProperty(a));
  const lets = property.filter(isLetProperty);
  const other = byKey('other');
  const loans = studentLoans(year);
  const debts = year.liabilities;
  const clearedMonthly = (ctx.liabilities ?? []).filter((l) => l.clearedMonthly && !debts.some((d) => d.liabilityId === l.id));
  const owed = loans.reduce((t, l) => t + l.loan.closing, 0) + debts.reduce((t, l) => t + l.closing, 0);
  const living = clients.map((c) => ({ id: c.id, firstName: c.firstName, py: year.people.find((x) => x.personId === c.id)! })).filter((x) => x.py?.alive);
  const isaPaid = living.some((x) => isaUsed(x.py) > 0);
  const grid3 = 'grid items-start gap-4 md:grid-cols-3';
  return (
    <div className="space-y-4">
      {living.length > 0 && <PensionsPanel ctx={ctx} pots={pensions} />}

      {bonds.length > 0 && (
        <Card title="Investment bonds and the 5% allowance">
          <div className="space-y-6">{bonds.map((a) => <BondPanel key={a.assetId} ctx={ctx} asset={a} />)}</div>
        </Card>
      )}

      {isas.length + lisas.length > 0 || isaPaid ? (
        <Card title="ISAs and Lifetime ISAs">
          <div className={grid3}>
            {isas.map((a) => <IsaPanel key={a.assetId} ctx={ctx} asset={a} />)}
            <IsaAllowancePanel ctx={ctx} living={living} />
            {lisas.map((a) => <LisaPanel key={a.assetId} ctx={ctx} asset={a} />)}
          </div>
        </Card>
      ) : null}

      {gias.length + venture.length > 0 && (
        <Card title="General accounts and tax-advantaged shares">
          <div className={grid3}>
            {gias.map((a) => <GeneralPanel key={a.assetId} ctx={ctx} asset={a} />)}
            {venture.length > 0 && <VenturePanel ctx={ctx} assets={venture} />}
          </div>
        </Card>
      )}

      {cashAll.length > 0 && (
        <Card title="Cash and savings">
          <div className={grid3}>
            {reserves.map((a) => <ReservePanel key={a.assetId} ctx={ctx} asset={a} />)}
            {accounts.map((a) => <CashAccountPanel key={a.assetId} ctx={ctx} asset={a} />)}
            {premium.map((a) => <PremiumBondsPanel key={a.assetId} ctx={ctx} asset={a} />)}
            {isaOrFixed.length > 0 && <CashIsaPanel ctx={ctx} assets={isaOrFixed} />}
          </div>
        </Card>
      )}

      {property.length + other.length > 0 && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {property.length > 0 && (
            <Card title="Property">
              <div className="space-y-2.5">
                {homes.map((a) => <PropertyPanel key={a.assetId} ctx={ctx} asset={a} />)}
                {lets.map((a) => <PropertyPanel key={a.assetId} ctx={ctx} asset={a} />)}
              </div>
            </Card>
          )}
          {other.length > 0 && (
            <Card title="Other assets">
              <div className="space-y-2.5">{other.map((a) => <OtherAssetPanel key={a.assetId} ctx={ctx} asset={a} />)}</div>
            </Card>
          )}
        </div>
      )}

      {debts.length + loans.length + clearedMonthly.length > 0 && (
        <Card title="Liabilities" action={<span className="text-[15px] font-semibold tabular-nums" style={{ color: owed > 0 ? undefined : GOOD }}>{money(owed)} owed</span>}>
          <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
            {debts.map((l) => <DebtPanel key={l.liabilityId} ctx={ctx} debt={l} facts={ctx.liabilities?.find((x) => x.id === l.liabilityId)} />)}
            {clearedMonthly.map((l) => <ClearedMonthlyPanel key={l.id} debt={l} />)}
            {loans.map(({ personId, loan }) => <StudentLoanPanel key={loan.loanId} ctx={ctx} loan={loan} owner={name(personId)} />)}
          </div>
        </Card>
      )}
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
