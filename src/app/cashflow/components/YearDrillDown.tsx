import { useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, Info, LayoutDashboard, Landmark, ShieldCheck, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react';
import { longDate, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, taxYearOf, type Annuity, type StudentLoanBalanceYear, type AssetYear, type BondTransferYear, type DcTransferYear, type InvestmentTransferYear, type DbPension, type IncomeWithDetails, type Person, type PersonTaxDetail, type PersonYear, type ProjectionYear, type CgtResult, type BondChargeableEvent, type BondGainsTaxResult, INVESTMENT_WRAPPER_LABELS, isTaxFreeWrapper, isVentureWrapper, VENTURE_SCHEMES } from '@calc/core/cashflow';
import { agesText, assetActiveInYear, bondWithdrawalRows, capitalSourceNote, capitalSourceRows, incomeSourceRows, inflowRows, nonSavingsText, outflowCategories, outflowNote, yearCash, type BondWithdrawalRow, type CapitalSourceRow, type IncomeSourceRow } from '../drilldown';
import { BOND_WRAPPER_LABELS, bondAllowanceTracker, bondEncashmentRows } from '../bonds';
import { PROPERTY_USE_LABELS } from '../properties';
import { formatPounds, formatRate } from '../../format';
import type { Basis } from '../projection';
import { Button, color, SegmentedControl, TabList } from '../../kit';
import { TaxBandChart } from './TaxBandChart';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import { studentLoanRateExplanation } from '../studentLoans';

// The year drill-down (FAT-60), laid out as in the prototype: Summary and
// Income detail tabs, with the later tabs as placeholders until their phases.
// Every figure comes from the engine's projection for the year.

const TX = { pri: color.ink, sec: color.ink3, hint: color.inkMuted };
const NET_BLUE = '#185FA5';
const GOOD = color.brand;
const BAD = color.danger;

/** Client avatar colours, by order (as in the prototype). */
const AVATARS = ['bg-[#E6F1FB] text-[#0C447C]', 'bg-[#EAF3DE] text-[#3B6D11]'];
const PILLS = { earned: 'bg-[#E6F1FB] text-[#0C447C]', savings: 'bg-[#FAF0D7] text-[#7A5A12]', dividend: 'bg-[#EEE8F7] text-[#4E3380]', free: 'bg-[#E1F5EE] text-[#0F6E56]' };
/** The capital gains tax pill (asset sales), as in the prototype. */
const CAPITAL_PILL = 'bg-[#FEF3E2] text-[#B45309]';
/** The pill on an asset sale row: CGT, tax-free in an ISA, or a Lifetime ISA's tax-free or charged withdrawal (FAT-97). */
function capitalPill(r: CapitalSourceRow): { label: string; tone: string } {
  if (r.kind === 'isa') return { label: 'Tax-free (ISA)', tone: PILLS.free };
  if (r.kind === 'venture') return { label: `Exempt (${INVESTMENT_WRAPPER_LABELS[r.scheme ?? 'vct']})`, tone: PILLS.free };
  if (r.kind === 'lisa') {
    return r.charge && r.charge > 0 ? { label: `${formatRate(Number((r.charge / r.proceeds).toFixed(6)))} charge`, tone: CAPITAL_PILL } : { label: 'Tax-free (LISA)', tone: PILLS.free };
  }
  return { label: 'Capital gains tax', tone: CAPITAL_PILL };
}

type Tab = 'summary' | 'income' | 'outflow' | 'assets' | 'iht';
const TABS: { id: Tab; label: string; icon: ReactNode; phase?: string }[] = [
  { id: 'summary', label: 'Summary', icon: <LayoutDashboard className="size-[13px]" /> },
  { id: 'income', label: 'Income detail', icon: <TrendingUp className="size-[13px]" /> },
  { id: 'outflow', label: 'Outflow detail', icon: <TrendingDown className="size-[13px]" />, phase: 'Spending, debts and commitments arrive in Phase 4.' },
  { id: 'assets', label: 'Assets & liabilities', icon: <Landmark className="size-[13px]" />, phase: 'Assets, the balance sheet and pension plans arrive in Phase 5.' },
  { id: 'iht', label: 'Inheritance', icon: <ShieldCheck className="size-[13px]" />, phase: 'Estates and inheritance tax arrive in Phase 8.' },
];

// ------------------------------------------------------------------ building blocks

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`rounded-xl border-[0.5px] border-line bg-white px-5 py-4 ${className}`}>
      <h3 className="mb-2.5 border-b-[0.5px] border-line pb-2 text-[10.5px] font-medium uppercase tracking-[.07em]" style={{ color: TX.hint }}>{title}</h3>
      {children}
    </section>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-0.5 border-b-[0.5px] border-line pt-2.5 pb-1 text-[10px] font-medium uppercase tracking-[.07em]" style={{ color: TX.hint }}>{children}</div>;
}

type RowKind = 'plain' | 'total' | 'grand';
function Row({ label, note, value, kind = 'plain', valueColor, dim, labelColor }: {
  label: ReactNode; note?: ReactNode; value?: ReactNode; kind?: RowKind; valueColor?: string; dim?: boolean; labelColor?: string;
}) {
  const k = kind === 'total' ? 'font-semibold border-t border-black/15 pt-2 mt-1 border-b-0'
    : kind === 'grand' ? 'font-bold text-[13px] border-t-2 border-black/20 pt-2.5 mt-1.5 border-b-0'
      : 'border-b-[0.5px] border-black/6 last:border-b-0';
  return (
    <div className={`flex items-baseline justify-between gap-1.5 py-[5px] text-[12.5px] ${k}`}>
      <span className="flex-1" style={{ color: labelColor ?? (kind === 'plain' ? TX.sec : TX.pri) }}>
        {label}
        {note && <span className="ml-1 text-[10px] font-normal" style={{ color: TX.hint }}>{note}</span>}
      </span>
      {value !== undefined && (
        <span className={`shrink-0 tabular-nums ${dim ? 'font-normal' : 'font-medium'}`} style={{ color: dim ? TX.hint : valueColor ?? TX.pri }}>{value}</span>
      )}
    </div>
  );
}

function Avatar({ name, index }: { name: string; index: number }) {
  return (
    <span aria-hidden className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[8px] font-semibold ${AVATARS[index % AVATARS.length]}`}>
      {name[0]}
    </span>
  );
}

// ------------------------------------------------------------------ the drill-down

interface Props {
  year: ProjectionYear;
  /** Living people, clients first. */
  people: Person[];
  incomes: IncomeWithDetails[];
  /** The schemes behind any DB pension rows (FAT-64). */
  dbPensions?: DbPension[];
  /** The annuities behind any annuity rows (FAT-65). */
  annuities?: Annuity[];
  householdName: string;
  scenarioName: string;
  basis: Basis;
  onBasisChange: (basis: Basis) => void;
  firstYear: number;
  onBack: () => void;
  /** Previous and next projected years, beside the title (FAT-154). */
  hasPrevious?: boolean;
  hasNext?: boolean;
  onStep?: (by: -1 | 1) => void;
}

export function YearDrillDown({ year, people, incomes, dbPensions = [], annuities = [], householdName, scenarioName, basis, onBasisChange, firstYear, onBack, hasPrevious, hasNext, onStep }: Props) {
  const [tab, setTab] = useState<Tab>('summary');
  const k = basis === 'real' ? year.cpiIndex : 1;
  const money = (v: number) => formatPounds(v / k);
  const clients = people.filter((p) => p.isClient);
  const name = (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Unknown';
  const avatarIndex = (id: string) => Math.max(0, clients.findIndex((c) => c.id === id));
  const rows = incomeSourceRows(year, incomes, people, dbPensions, annuities);
  const inflows = inflowRows(year, incomes);
  const sales = capitalSourceRows(year);
  const bondRows = bondWithdrawalRows(year, money);
  // each person's capital gains tax for the year (FAT-91)
  const cgtByPerson = year.people.flatMap((p) => (p.taxDetail?.capitalGainsTax ? [{ personId: p.personId, c: p.taxDetail.capitalGainsTax }] : []));
  const h = year.household;
  const cash = yearCash(year);
  const net = cash.net;
  const surplus = cash.saved - cash.drawn;
  // capital gains tax (FAT-91) is paid from the cash reserves, so it's an outflow here though it isn't in net income
  const cgtPaid = h.capitalGainsTax;
  // Lifetime ISA payments come out of take-home pay and the withdrawal charge out of the reserve, as CGT does (FAT-97)
  // new VCT, EIS and SEIS subscriptions come out of take-home pay too (FAT-98)
  const lisaOut = cash.lisaPaid + cash.lisaCharge + cash.subscribed;
  // gifts, inheritances and protection payouts aren't income, but are paid into the reserves (FAT-99)
  const left = net + cash.inflows - cash.kept - cash.paidIn - h.outgoings - cgtPaid - lisaOut;
  const leftWithKept = net + cash.inflows - h.outgoings - cash.paidIn - cgtPaid - lisaOut;
  const ages = agesText(year, people);
  const reserves = year.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));
  // assets already at nil from an earlier year (sold, drawn down) get no card; one that reaches nil this year does
  const listed = year.assets.filter((a) => a.dcPension || a.cashAccount || a.property || a.investment || a.bond);
  const hiddenAssets = listed.filter((a) => !assetActiveInYear(a));
  const shown = listed.filter((a) => assetActiveInYear(a));
  const pots = shown.filter((a) => a.dcPension);
  const cashAccounts = shown.filter((a) => a.cashAccount);
  const properties = shown.filter((a) => a.property);
  const investments = shown.filter((a) => a.investment);
  const bonds = shown.filter((a) => a.bond);
  // student loans (FAT-88): each client's loans still running at the start of the year
  const studentLoans = year.people.flatMap((p) => (p.studentLoans ?? []).map((b) => ({ personId: p.personId, b })));
  const hasAssets = listed.length > 0 || studentLoans.length > 0;
  const placeholder = tab === 'assets' && hasAssets ? undefined : TABS.find((t) => t.id === tab)?.phase;

  return (
    <div>
      <div className="flex items-center gap-3 pb-1">
        <Button variant="secondary" size="sm" onClick={onBack}>
          <ArrowLeft className="size-3.5" aria-hidden /> Back to cash flow
        </Button>
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-medium" style={{ color: TX.pri }}>{taxYearLabel(year.year)}</h1>
            {onStep && (
              <>
                <Button variant="ghost" size="sm" aria-label="Previous year" disabled={!hasPrevious} onClick={() => onStep(-1)}><ChevronLeft className="size-4" aria-hidden /></Button>
                <Button variant="ghost" size="sm" aria-label="Next year" disabled={!hasNext} onClick={() => onStep(1)}><ChevronRight className="size-4" aria-hidden /></Button>
              </>
            )}
          </div>
          <p className="mt-px text-xs" style={{ color: TX.sec }}>{[householdName, scenarioName, ages].filter(Boolean).join(' · ')}</p>
          {basis === 'real' && (
            <p className="mt-1"><span className="rounded-full border-[0.5px] border-brand-line bg-brand-soft px-2.5 py-0.5 text-[11px] text-brand">▼ Today’s money (inflation-adjusted to {taxYearLabel(firstYear)} prices)</span></p>
          )}
        </div>
        <SegmentedControl label="Money" className="ml-auto" value={basis} onChange={onBasisChange} options={[{ value: 'nominal', label: 'Money of each year' }, { value: 'real', label: 'Today’s money' }]} />
      </div>

      <TabList label="Year detail" className="mt-4 mb-[18px]" value={tab} onChange={setTab} tabs={TABS.map((t) => ({ id: t.id, label: <>{t.icon} {t.label}</> }))} />

      {tab === 'summary' && (
        <div role="tabpanel" aria-label="Summary" className="space-y-3.5">
          <div className="grid gap-3.5 md:grid-cols-3">
            <Card title="Net income vs outflows">
              <Row label="Gross income" value={money(cash.gross)} />
              <Row label="Tax & NI" value={`-${money(h.tax)}`} />
              <Row label="Net income" kind="total" value={money(net)} valueColor={NET_BLUE} />
              {cash.inflows > 0 && <Row label="Gifts, inheritances and payouts" note="not income" labelColor={GOOD} value={`+${money(cash.inflows)}`} valueColor={GOOD} />}
              <div className="h-2" />
              <Row label="Total outflows" note={outflowNote(h)} value={`-${money(h.outgoings)}`} />
              {cash.kept > 0 && <Row label="Interest kept in cash accounts" value={`-${money(cash.kept)}`} />}
              {cash.paidIn > 0 && <Row label="Pension contributions paid" value={`-${money(cash.paidIn)}`} />}
              {cgtPaid > 0 && <Row label="Capital gains tax" note="on asset sales" value={`-${money(cgtPaid)}`} />}
              {cash.lisaPaid > 0 && <Row label="Lifetime ISA payments" note="no tax relief" value={`-${money(cash.lisaPaid)}`} />}
              {cash.lisaCharge > 0 && <Row label="Lifetime ISA withdrawal charge" value={`-${money(cash.lisaCharge)}`} />}
              {cash.subscribed > 0 && <Row label="VCT, EIS and SEIS subscriptions" note="relief is in the tax" value={`-${money(cash.subscribed)}`} />}
              {cash.drawn > 0 && <Row label="From cash reserve" labelColor={GOOD} value={`+${money(cash.drawn)}`} valueColor={GOOD} />}
              <Row
                label={h.unfundedShortfall > 0 ? 'Unfunded shortfall' : surplus > 0 ? 'Surplus' : '✔ Fully funded'} kind="grand"
                value={<span className="text-lg">{h.unfundedShortfall > 0 ? `-${money(h.unfundedShortfall)}` : surplus > 0 ? `+${money(surplus)}` : '£0'}</span>}
                valueColor={h.unfundedShortfall > 0 ? BAD : GOOD}
              />
              {cash.saved > 0 && <Row label={<span className="text-[11px]">Surplus saved to cash reserve</span>} labelColor={NET_BLUE} value={<span className="text-[11px]">{money(cash.saved)}</span>} valueColor={NET_BLUE} />}
            </Card>
            <Card title="Outflows by category">
              {h.outgoings > 0
                ? <>{outflowCategories(h).map((c) => <Row key={c.label} label={c.label} value={money(c.amount)} />)}<p className="px-1 pt-2 text-[11.5px]" style={{ color: TX.hint }}>Other spending arrives in Phase 4.</p></>
                : <p className="p-4 text-[13px]" style={{ color: TX.hint }}>No outflow records for this year. Spending arrives in Phase 4.</p>}
            </Card>
            <Card title="Surplus / shortfall">
              <SurplusBox surplus={left} kept={cash.kept > 0} paidIn={cash.paidIn > 0} cgt={cgtPaid > 0} lisaPaid={cash.lisaPaid > 0} lisaCharge={cash.lisaCharge > 0} subscribed={cash.subscribed > 0} inflows={cash.inflows > 0} money={money} />
              <div className="mt-3">
                <Row label="Monthly equivalent" value={`${left >= 0 ? '+' : '-'}${money(Math.abs(left) / 12)}`} valueColor={left >= 0 ? GOOD : BAD} />
                <div className="h-2" />
                <Row label={<span className="font-medium">Cash reserves (end of year)</span>} />
                {reserves.map((a) => {
                  const owner = a.assetId.replace('cash-reserve:', '');
                  return <Row key={a.assetId} label={`${name(owner)}’s cash reserve`} value={money(a.closing)} valueColor={NET_BLUE} />;
                })}
                <Row label="Total" kind="total" value={money(reserves.reduce((t, a) => t + a.closing, 0))} />
                {cashAccounts.length > 0 && (
                  <>
                    <div className="h-2" />
                    <Row label={<span className="font-medium">Cash accounts (end of year)</span>} />
                    {cashAccounts.map((a) => <Row key={a.assetId} label={a.label} value={money(a.closing)} />)}
                  </>
                )}
                {investments.length > 0 && (
                  <>
                    <div className="h-2" />
                    <Row label={<span className="font-medium">Investments (end of year)</span>} />
                    {investments.map((a) => <Row key={a.assetId} label={a.label} value={money(a.closing)} />)}
                  </>
                )}
                {pots.length > 0 && (
                  <>
                    <div className="h-2" />
                    <Row label={<span className="font-medium">Pension pots (end of year)</span>} />
                    {pots.map((a) => <Row key={a.assetId} label={`${name(a.personId!)}’s ${a.label}`} value={money(a.closing)} />)}
                  </>
                )}
              </div>
            </Card>
          </div>
          <Card title="At a glance">
            <AtAGlance year={year} name={name} money={money} />
          </Card>
        </div>
      )}

      {tab === 'income' && (
        <div role="tabpanel" aria-label="Income detail" className="space-y-3.5">
          <Card title="Income sources this tax year">
            <IncomeSources rows={rows} inflows={inflows} sales={sales} bondRows={bondRows} cgtByPerson={cgtByPerson} basis={basis} firstYear={firstYear} money={money} name={name} avatarIndex={avatarIndex} />
          </Card>
          <Card title="Income and tax bands">
            <TaxBandChart year={year} rows={rows} clients={clients} k={k} avatar={(id) => <Avatar name={name(id)} index={avatarIndex(id)} />} />
          </Card>
          <div className="grid items-start gap-3.5 md:grid-cols-3">
            <Card title="Total tax liability">
              <TaxCards year={year} rows={rows} clients={clients} money={money} k={k} />
            </Card>
            <Card title="Tax relief on contributions">
              <div className="mb-2.5 text-[11px] font-medium uppercase tracking-[.05em]" style={{ color: TX.hint }}>Pension contributions</div>
              <PensionContributionRows year={year} name={name} money={money} />
              <div className="mt-3 mb-2.5 text-[11px] font-medium uppercase tracking-[.05em]" style={{ color: TX.hint }}>Gift Aid</div>
              <GiftAidRows year={year} name={name} money={money} />
            </Card>
            <Card title="Surplus / shortfall">
              <Row label="Projected gross income" value={money(cash.gross)} />
              <Row label="Total tax & NI" value={`−${money(h.tax)}`} valueColor={BAD} />
              <Row label="Projected net income" kind="total" value={money(net)} valueColor={GOOD} />
              {cash.inflows > 0 && <Row label="Gifts, inheritances and payouts" note="not income" value={`+${money(cash.inflows)}`} valueColor={GOOD} />}
              <Row label="Total outflows" note={outflowNote(h)} value={`−${money(h.outgoings)}`} />
              {cash.paidIn > 0 && <Row label="Pension contributions paid" value={`−${money(cash.paidIn)}`} />}
              {cgtPaid > 0 && <Row label="Capital gains tax" note="on asset sales" value={`−${money(cgtPaid)}`} />}
              {cash.lisaPaid > 0 && <Row label="Lifetime ISA payments" note="no tax relief" value={`−${money(cash.lisaPaid)}`} />}
              {cash.lisaCharge > 0 && <Row label="Lifetime ISA withdrawal charge" value={`−${money(cash.lisaCharge)}`} />}
              {cash.subscribed > 0 && <Row label="VCT, EIS and SEIS subscriptions" note="relief is in the tax" value={`−${money(cash.subscribed)}`} />}
              <Row label={leftWithKept >= 0 ? 'Surplus' : 'Shortfall'} kind="grand" value={<span className="text-base">{leftWithKept >= 0 ? '+' : '−'}{money(Math.abs(leftWithKept))}</span>} valueColor={leftWithKept >= 0 ? GOOD : BAD} />
              {cash.kept > 0 && <Row label={<span className="text-[11px]">Of which interest kept in cash accounts</span>} value={<span className="text-[11px]">{money(cash.kept)}</span>} dim />}
              {leftWithKept > 0 && (
                <div className="mt-3 rounded-lg border-[0.5px] border-[rgba(99,153,34,.3)] bg-[#EAF3DE] px-4 py-3.5 text-[12.5px] leading-[1.65] text-[#173404]">
                  <strong className="mb-1 flex items-center gap-1.5 text-[13px]"><CircleCheck className="size-3.5" aria-hidden /> Surplus — {money(leftWithKept)}</strong>
                  {cash.inflows > 0 ? 'Net income, with gifts, inheritances and payouts,' : 'Net income'} is {money(leftWithKept)} a year ({money(leftWithKept / 12)} a month) more than outgoings{cash.paidIn > 0 ? ' and pension contributions' : ''}{cgtPaid > 0 ? ' and capital gains tax' : ''}{cash.lisaPaid > 0 ? ' and Lifetime ISA payments' : ''}{cash.lisaCharge > 0 ? ' and the Lifetime ISA withdrawal charge' : ''}{cash.subscribed > 0 ? ' and VCT, EIS and SEIS subscriptions' : ''}{cash.kept > 0 ? `. ${money(cash.kept)} of it is interest that stays in the cash accounts; the rest is saved to the cash reserve.` : ', and is saved to the cash reserve.'}
                </div>
              )}
            </Card>
          </div>
          <Card title="Net income summary">
            <NetIncomeSummary year={year} money={money} />
          </Card>
        </div>
      )}

      {tab === 'assets' && hasAssets && (
        <div role="tabpanel" aria-label="Assets & liabilities" className="space-y-3">
          {hiddenAssets.length > 0 && (
            <p className="text-[11.5px]" style={{ color: TX.hint }}>
              Not shown, as they were nil all year (sold or used up in an earlier year): {hiddenAssets.map((a) => a.label).join(', ')}.
            </p>
          )}
          {cashAccounts.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {cashAccounts.map((a) => <CashAccountCard key={a.assetId} asset={a} name={name} money={money} />)}
            </div>
          )}
          {pots.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {pots.map((a) => <DcPotCard key={a.assetId} asset={a} owner={name(a.personId!)} money={money} />)}
            </div>
          )}
          {investments.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {investments.map((a) => <InvestmentCard key={a.assetId} asset={a} name={name} money={money} />)}
            </div>
          )}
          {bonds.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {bonds.map((a) => <BondCard key={a.assetId} asset={a} name={name} money={money} />)}
            </div>
          )}
          {properties.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {properties.map((a) => <PropertyCard key={a.assetId} asset={a} name={name} money={money} />)}
            </div>
          )}
          {studentLoans.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {studentLoans.map(({ personId, b }) => <StudentLoanCard key={b.loanId} loan={b} owner={name(personId)} year={year.year} money={money} />)}
            </div>
          )}
          <p className="text-[12px]" style={{ color: TX.hint }}>
            {studentLoans.length > 0 && 'Student loans add interest on the balance at the start of the year; repayments come from income (see the tax card), the last one no more than what’s owed. '}
            {properties.length > 0 && 'Property grows at its rate; rent from it is under Income detail. A sale is at the start of the year: the price less sale costs goes to the owners’ cash, and the gain is after private residence relief. Mortgages come in Phase 4; capital gains tax next (FAT-91). '}
            {investments.length > 0 && 'Investment sales come off at the start of the year, each taking its share of the base cost; then the rest grows at its total return, less charges. The yield is dividend income; reinvested, it adds to the base cost. Capital gains tax on the gains comes next (FAT-91). '}
            {cashAccounts.length > 0 && 'Cash accounts earn interest on the balance at the start of the year, which stays in the account; paying in and taking out arrive in Phase 5. '}
            {pots.length > 0 && 'Pension withdrawals come off at the start of the year; then each pot grows at its rate, less charges. Contributions arrive in Phase 3f. '}
            The balance sheet, other assets and the full pension picture arrive in Phase 5.
          </p>
        </div>
      )}

      {placeholder && (
        <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label} className="rounded-xl border-[0.5px] border-line bg-white px-5 py-8 text-center text-[13px]" style={{ color: TX.hint }}>
          {placeholder}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ cards

/** A student loan for the year (FAT-88): interest, repayment, what's left and when it's written off. */
function StudentLoanCard({ loan: b, owner, year, money }: { loan: StudentLoanBalanceYear; owner: string; year: number; money: (v: number) => string }) {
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
function CashAccountCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const c = a.cashAccount!;
  const owners = c.owners.length === 1 ? name(c.owners[0].personId) : `Joint: ${c.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  return (
    <Card title={`${a.label} (${c.isCashIsa ? 'cash ISA' : 'cash'})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {investmentTransferRows(c.transfers ?? [], money)}
      <Row label="Interest" note={`${formatRate(c.interestRate)}${c.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`+${money(a.growth)}`} valueColor={GOOD} />
      {a.transfersOut - grossOut(c.transfers) > 0.005 && <Row label="Passes on at death" value={`-${money(a.transfersOut - grossOut(c.transfers))}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
      <Row label="Owner" value={owners} dim />
      <p className="mt-2 text-[11px]" style={{ color: TX.hint }}>
        {c.isCashIsa ? 'The interest is tax-free.' : 'Each owner’s share of the interest is their savings income, taxed after their other income.'}
      </p>
    </Card>
  );
}

/**
 * A general investment account for the year (FAT-89): sales and their gains, income, growth and the base cost. A stocks
 * and shares ISA (FAT-167) has no gains or base cost; a Lifetime ISA (FAT-97) adds what's paid in, the bonus and any
 * withdrawal charge.
 */
function InvestmentCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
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
      <Row label="Growth" note={`${formatRate(v.growthRate)}${v.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}, the ${formatRate(v.yieldRate)} yield included`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />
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
function BondCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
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

/** A property for the year (FAT-78): its growth and who owns it. */
function PropertyCard({ asset: a, name, money }: { asset: AssetYear; name: (id: string) => string; money: (v: number) => string }) {
  const p = a.property!;
  const owners = p.owners.length === 1 ? name(p.owners[0].personId) : `Joint: ${p.owners.map((o) => `${name(o.personId)} ${formatRate(Number(o.share.toFixed(6)))}`).join(', ')}`;
  return (
    <Card title={`${a.label} (${PROPERTY_USE_LABELS[p.propertyUse].toLowerCase()})`}>
      <Row label="Start of year" value={money(a.opening)} />
      {p.sale ? <PropertySaleRows sale={p.sale} money={money} /> : <Row label="Growth" note={`${formatRate(p.growthRate)}${p.rateSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />}
      {a.transfersOut > 0 && !p.sale && <Row label="Passes on at death" value={`-${money(a.transfersOut)}`} valueColor={BAD} />}
      <Row label="End of year" kind="total" value={money(a.closing)} />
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

/** A defined contribution pension for the year (FAT-67): the movement, its two parts and when it can be drawn on. */
/** What a transfer out cost, for its row: "£1,200 exit charge and £600 adviser fee taken from it". */
function transferCostNote(t: Pick<DcTransferYear, 'exitCharge' | 'adviserFee' | 'feeFrom'> & { block?: boolean; lisaCharge?: number }, money: (v: number) => string): string | undefined {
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

function DcPotCard({ asset: a, owner, money }: { asset: AssetYear; owner: string; money: (v: number) => string }) {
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
      <Row label="Growth" note={`${formatRate(d.growthRate)}${d.growthSource === 'own' ? ' (its own rate)' : ' (setting)'}`} value={`${a.growth < 0 ? '-' : '+'}${money(Math.abs(a.growth))}`} valueColor={a.growth < 0 ? BAD : GOOD} />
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

/** The year's pension contributions, pot by pot (FAT-82); how the relief shows on the tax card comes with FAT-84. */
function PensionContributionRows({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const lines = year.lines.filter((l) => l.category === 'asset' && l.id.includes(':contribution:'));
  if (lines.length === 0) return <p className="py-2.5 text-[11.5px]" style={{ color: TX.hint }}>No pension contributions this year.</p>;
  return (
    <>
      {lines.map((l) => <Row key={l.id} label={`${name(l.personId!)}: ${l.label.replace('Pension contribution: ', '')}`} value={money(l.amount)} note={l.explanation} />)}
      <Row label="Total into pensions" kind="total" value={money(lines.reduce((t, l) => t + l.amount, 0))} />
      {year.people.filter((p) => p.taxDetail?.relief && (p.taxDetail.relief.salarySacrifice || p.taxDetail.relief.netPay || p.taxDetail.relief.reliefAtSource)).map((p) => {
        const r = p.taxDetail!.relief!;
        const parts = [
          r.salarySacrifice ? `${money(r.salarySacrifice.incomeTax + r.salarySacrifice.ni)} income tax and NI saved by salary sacrifice` : '',
          r.netPay ? `${money(r.netPay.incomeTax)} income tax saved on net pay` : '',
          r.reliefAtSource ? `${money(r.reliefAtSource.basicRateAdded)} added by the provider` : '',
          r.reliefAtSource && r.reliefAtSource.higherRate > 0.005 ? `${money(r.reliefAtSource.higherRate)} through self-assessment` : '',
        ].filter(Boolean);
        const total = (r.salarySacrifice ? r.salarySacrifice.incomeTax + r.salarySacrifice.ni : 0) + (r.netPay?.incomeTax ?? 0) + (r.reliefAtSource ? r.reliefAtSource.basicRateAdded + r.reliefAtSource.higherRate : 0);
        const own = (r.salarySacrifice?.amount ?? 0) + (r.netPay?.amount ?? 0) + (r.reliefAtSource?.gross ?? 0);
        return (
          <Row key={p.personId} label={`${name(p.personId)}’s effective relief`} note={parts.join('; ')} valueColor={GOOD}
            value={`${money(total)}${own > 0 ? ` (${formatRate(Number((total / own).toFixed(3)))})` : ''}`} />
        );
      })}
    </>
  );
}

/**
 * How much of a person's tax figures is relief on their contributions (FAT-84): salary sacrifice, net pay, relief at
 * source and Gift Aid. Already in the tax above: the tax with and without each, from the engine.
 */
function ReliefSections({ d, money }: { d: PersonTaxDetail; money: (v: number) => string }) {
  const r = d.relief;
  if (!r) return null;
  const note = (text: string) => <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{text}</div>;
  const saved = (v: number) => (v > 0.005 ? `−${money(v)}` : money(0));
  return (
    <>
      {r.salarySacrifice && (
        <>
          <SectionLabel>Salary sacrifice</SectionLabel>
          {note('Pay given up for an employer pension contribution: no income tax or NI on it. Already in the figures above.')}
          <Row label="Salary given up" value={money(r.salarySacrifice.amount)} />
          <Row label="Income tax saved" value={saved(r.salarySacrifice.incomeTax)} valueColor={GOOD} />
          <Row label="NI saved" value={saved(r.salarySacrifice.ni)} valueColor={GOOD} />
        </>
      )}
      {r.netPay && (
        <>
          <SectionLabel>Net pay pension contributions</SectionLabel>
          {note('Taken from pay before income tax, so relieved at the highest rate paid; NI is still on the full pay. Already in the figures above.')}
          <Row label="Taken from pay" value={money(r.netPay.amount)} />
          <Row label="Income tax saved" value={saved(r.netPay.incomeTax)} valueColor={GOOD} />
        </>
      )}
      {r.reliefAtSource && (
        <>
          <SectionLabel>Pension relief (relief at source)</SectionLabel>
          {note('The provider adds basic rate tax. The gross contribution extends the basic and higher rate bands and comes off adjusted net income; a higher or additional rate taxpayer claims the extra relief through self-assessment. Already in the tax above.')}
          <Row label="Paid by the client (net)" value={money(r.reliefAtSource.paid)} />
          <Row label="Basic rate tax added by the provider" value={`+${money(r.reliefAtSource.basicRateAdded)}`} dim />
          <Row label="Gross contribution" value={money(r.reliefAtSource.gross)} />
          <Row label="Basic rate band extended by" value={money(r.reliefAtSource.gross)} dim />
          <Row label="Extra relief through self-assessment" note={r.reliefAtSource.higherRate > 0.005 ? 'higher and additional rate, and any allowance restored' : 'none: no tax above the basic rate to relieve'} value={saved(r.reliefAtSource.higherRate)} valueColor={GOOD} />
        </>
      )}
      {r.giftAid && (
        <>
          <SectionLabel>Gift Aid donations</SectionLabel>
          {note('The charity claims basic rate tax. The gross donation extends the basic and higher rate bands and comes off adjusted net income; a higher or additional rate taxpayer claims the extra relief through self-assessment. Already in the tax above.')}
          <Row label="Donations paid" value={money(r.giftAid.paid)} />
          <Row label="Basic rate tax claimed by the charity" value={`+${money(r.giftAid.claimedByCharity)}`} dim />
          <Row label="Gross Gift Aid" value={money(r.giftAid.gross)} />
          <Row label="Basic rate band extended by" value={money(r.giftAid.gross)} dim />
          <Row label="Extra relief through self-assessment" note={r.giftAid.higherRate > 0.005 ? 'higher and additional rate, and any allowance restored' : 'none: no tax above the basic rate to relieve'} value={saved(r.giftAid.higherRate)} valueColor={GOOD} />
        </>
      )}
    </>
  );
}

/** Each client's Gift Aid donations (FAT-83): paid, and grossed up. */
function GiftAidRows({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const given = year.people.filter((p) => p.taxDetail?.giftAid);
  if (given.length === 0) return <p className="py-2.5 text-[11.5px]" style={{ color: TX.hint }}>No Gift Aid donations this year.</p>;
  return (
    <>
      {given.flatMap((p) => p.taxDetail!.giftAid!.donations.map((d) => (
        <Row key={`${p.personId}:${d.contributionId}`} label={`${name(p.personId)}: ${d.charityName ?? 'charity'}`} value={money(d.gross)}
          note={`${money(d.paid)} paid; the charity claims ${money(d.gross - d.paid)}`} />
      )))}
      <Row label="Total grossed up" kind="total" value={money(given.reduce((t, p) => t + p.taxDetail!.giftAid!.gross, 0))} />
    </>
  );
}

function SurplusBox({ surplus, kept, paidIn = false, cgt = false, lisaPaid = false, lisaCharge = false, subscribed = false, inflows = false, money }: { surplus: number; kept: boolean; paidIn?: boolean; cgt?: boolean; lisaPaid?: boolean; lisaCharge?: boolean; subscribed?: boolean; inflows?: boolean; money: (v: number) => string }) {
  const ok = surplus >= 0;
  return (
    <div className="rounded-[10px] p-4 text-center" style={{ background: ok ? color.brandSoft : color.dangerSoft, color: ok ? color.brand : color.danger }}>
      <div className="mb-1.5 flex items-center justify-center gap-1 text-[13px] font-medium">{ok ? <><CircleCheck className="size-3.5" aria-hidden /> Surplus</> : <><TriangleAlert className="size-3.5" aria-hidden /> Shortfall</>}</div>
      <div className="text-[28px] font-bold tabular-nums">{ok ? '+' : '-'}{money(Math.abs(surplus))}</div>
      <div className="mt-1.5 text-[11px] opacity-80">{`Net income${inflows ? ', plus gifts, inheritances and payouts' : ''}${kept ? ', less interest kept in cash accounts' : ''}${paidIn ? ', less pension contributions paid' : ''}${cgt ? ', less capital gains tax' : ''}${lisaPaid ? ', less Lifetime ISA payments' : ''}${lisaCharge ? ', less the Lifetime ISA withdrawal charge' : ''}${subscribed ? ', less VCT, EIS and SEIS subscriptions' : ''}, vs total outflows`}</div>
    </div>
  );
}

function AtAGlance({ year, name, money }: { year: ProjectionYear; name: (id: string) => string; money: (v: number) => string }) {
  const items = year.lines.filter((l) => l.category === 'event' || l.category === 'note');
  if (items.length === 0) return <p className="py-1 text-[13px]" style={{ color: TX.hint }}>Nothing to note this year.</p>;
  return (
    <ul>
      {items.map((l) => (
        <li key={l.id} className="flex items-start gap-2 border-b-[0.5px] border-black/6 py-[7px] text-[13px] last:border-b-0" style={{ color: TX.pri }}>
          <Info className="mt-0.5 size-3.5 shrink-0 text-[#185FA5]" aria-hidden />
          <span>
            {l.category === 'note' && l.personId ? `${name(l.personId)}: ` : ''}
            {l.category === 'note' && l.label !== 'Note' ? `${l.label}${l.amount !== 0 ? ` ${money(l.amount)}` : ''}. ` : ''}
            {l.explanation ?? l.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

function IncomeSources({ rows, inflows, sales, bondRows, cgtByPerson, basis, firstYear, money, name, avatarIndex }: {
  rows: IncomeSourceRow[]; inflows: IncomeSourceRow[]; sales: CapitalSourceRow[]; bondRows: BondWithdrawalRow[]; cgtByPerson: { personId: string; c: CgtResult }[]; basis: Basis; firstYear: number; money: (v: number) => string; name: (id: string) => string; avatarIndex: (id: string) => number;
}) {
  if (rows.length === 0 && inflows.length === 0 && sales.length === 0 && bondRows.length === 0) return <p className="p-4 text-[13px]" style={{ color: TX.hint }}>No active income records for this tax year.</p>;
  const th = 'px-2 py-1.5 text-left text-[11px] font-medium';
  const td = 'px-2 py-[7px] border-b-[0.5px] border-black/6';
  return (
    <>
      <table className="w-full text-[12.5px]" aria-label="Income sources">
        <thead style={{ color: TX.sec }}>
          <tr>
            <th className={th}>Person</th><th className={th}>Category</th><th className={th}>Description</th>
            <th className={`${th} text-right`}>Gross ({basis === 'real' ? `today’s money` : 'nominal'})</th>
            <th className={th}>Tax treatment</th><th className={th}>Escalation</th>
          </tr>
        </thead>
        <tbody style={{ color: TX.pri }}>
          {rows.map((r) => (
            <tr key={r.lineId}>
              <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
              <td className={td}>{r.category}</td>
              <td className={td}>{r.description}</td>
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
                  <td className={td}>{r.category}</td>
                  <td className={td}>{r.description}</td>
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
                  <td className={td}>{r.kind === 'property' ? 'Property sale' : r.kind === 'isa' ? 'ISA sale' : r.kind === 'lisa' ? 'LISA withdrawal' : r.kind === 'venture' ? `${INVESTMENT_WRAPPER_LABELS[r.scheme ?? 'vct']} sale` : 'Investment sale'}</td>
                  <td className={td}>{r.description}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.proceeds)}</td>
                  <td className={td}><span className={`inline-block whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[10px] ${capitalPill(r).tone}`}>{capitalPill(r).label}</span></td>
                  <td className={`${td} text-[11px]`} style={{ color: TX.hint }}>{capitalSourceNote(r, money)}</td>
                </tr>
              ))}
              {bondRows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="inline-flex items-center gap-1.5"><Avatar name={name(r.personId)} index={avatarIndex(r.personId)} />{name(r.personId)}</span></td>
                  <td className={td}>Bond withdrawal</td>
                  <td className={td}>{r.description}</td>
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

const S24_LIMITS = { costs: 'the finance costs', profits: 'the property profits', income: 'adjusted total income' } as const;

function TaxCard({ p, year, rows, label, index, money, k }: {
  p: PersonYear; year: ProjectionYear; rows: IncomeSourceRow[]; label: string; index: number; money: (v: number) => string; k: number;
}) {
  const d = p.taxDetail!;
  const it = d.incomeTax;
  const st = d.savingsTax;
  const dt = d.dividendTax;
  const pt = d.propertyTax;
  const ps = d.propertyTaxSettings;
  const s24 = d.section24;
  // Gift Aid (FAT-83): any charge where too little tax is paid; the bands extended by relief at source and Gift Aid
  const gaCharge = d.giftAid?.charge ?? 0;
  const bg = d.bondGains;
  const vc = d.ventureCapital;
  const ext = d.bandExtension;
  const ownRates = Boolean(pt && ps && (ps.basicRate !== d.incomeTaxSettings.basicRate || ps.higherRate !== d.incomeTaxSettings.higherRate || ps.additionalRate !== d.incomeTaxSettings.additionalRate));
  const split = d.personalAllowanceSplit;
  const elsewhere = [split.property > 0 ? `${money(split.property)} against property income` : '', split.savings > 0 ? `${money(split.savings)} against savings` : '', split.dividends > 0 ? `${money(split.dividends)} against dividends` : ''].filter(Boolean).join(', ');
  const psa = st?.personalSavingsAllowance ?? { allowance: 0, amount: 0 };
  const ni = d.nationalInsurance;
  const s = d.nationalInsuranceSettings;
  const nonSavings = nonSavingsText(year, rows, p.personId, k);
  const bandNames = { basic: 'Basic rate', higher: 'Higher rate', additional: 'Additional rate' } as const;
  const dividendNames = { basic: 'ordinary', higher: 'upper', additional: 'additional' } as const;
  const jobs = ni.class1.jobs.reduce((t, j) => t + j.chargeableEarnings, 0);
  return (
    <div>
      <div className="mb-2.5 flex items-center gap-1.5">
        <Avatar name={label} index={index} />
        <span className="text-xs font-medium" style={{ color: TX.sec }}>{label} — gross {money(p.grossIncome)}</span>
      </div>
      <SectionLabel>Non-savings income tax</SectionLabel>
      <Row
        label="Personal allowance (0%)" dim value="—"
        note={it.personalAllowanceLost > 0
          ? `${money(it.personalAllowance)} exempt (${money(it.personalAllowanceLost)} lost to the allowance taper)`
          : `${money(it.personalAllowance)} exempt`}
      />
      {nonSavings && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{nonSavings}</div>}
      {ext && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          Basic rate band {money(d.incomeTaxSettings.basicRateLimit)}, extended by {money(ext.total)} for {[ext.reliefAtSource > 0 ? `${money(ext.reliefAtSource)} of relief at source pension contributions` : '', ext.giftAid > 0 ? `${money(ext.giftAid)} of Gift Aid` : ''].filter(Boolean).join(' and ')} (gross); adjusted net income {money(it.adjustedNetIncome)}
        </div>
      )}
      {nonSavings && elsewhere && it.personalAllowanceUsed < it.personalAllowance - 0.005 && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          {money(it.personalAllowanceUsed)} of the allowance used here; {elsewhere}{it.personalAllowanceUsed < Math.min(it.personalAllowance, it.personalAllowanceUsed + it.taxableIncome) - 0.005 ? ', as that gives less tax (ITA 2007 s25)' : ''}
        </div>
      )}
      {it.bands.filter((b) => b.amount > 0).map((b) => (
        <Row key={b.band} label={`${bandNames[b.band]} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
      ))}
      {it.taxableIncome === 0 && nonSavings && <Row label="All within personal allowance" note="no income tax on non-savings income" dim value="—" />}
      {pt || st || dt || s24 || vc || gaCharge > 0 ? <Row label="Tax on non-savings income" kind="total" value={money(it.tax)} /> : <Row label="Total income tax" kind="total" value={money(it.tax)} />}

      {pt && (
        <>
          <SectionLabel>Property income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
            {money(pt.propertyIncome)} property income, taxed after the other income{ownRates ? ', at the property rates (ITA 2007 s11CA)' : ', at the main rates (the property rates start in 2027/28)'}; no National Insurance
          </div>
          {pt.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(pt.personalAllowanceUsed)}`} dim value="—" />}
          {pt.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`${ownRates ? 'Property ' + bandNames[b.band].toLowerCase() : bandNames[b.band]} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          {pt.taxableProperty === 0 && <Row label="All within personal allowance" note="no income tax on property income" dim value="—" />}
          <Row label="Tax on property income" kind="total" value={money(pt.tax)} />
        </>
      )}
      {s24 && (
        <>
          {!pt && <SectionLabel>Property income tax</SectionLabel>}
          <Row
            label={`Finance cost relief (Section 24, ${formatRate(s24.rate)})`}
            note={`on ${money(s24.relieved)}, the lowest of ${S24_LIMITS[s24.limitedBy]}`}
            value={s24.applied > 0 ? `−${money(s24.applied)}` : '—'} dim={s24.applied === 0}
          />
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
            {money(s24.financeCosts)} of mortgage interest{s24.broughtForward > 0 ? ` and ${money(s24.broughtForward)} brought forward` : ''}: not taken off the rent, a tax reduction instead
            {s24.applied < s24.reduction - 0.005 ? `; capped at the tax due` : ''}
            {s24.carriedForward > 0.005 ? `; ${money(s24.carriedForward)} carried forward` : ''}
          </div>
        </>
      )}

      {st && (
        <>
          <SectionLabel>Savings income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(st.savingsIncome)} savings interest, taxed after the other income</div>
          {st.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(st.personalAllowanceUsed)}, the allowance left`} dim value="—" />}
          {st.startingRate.amount > 0 && (
            <Row label={`Starting rate for savings (${formatRate(st.startingRate.rate)})`} note={`on ${money(st.startingRate.amount)}`} dim={st.startingRate.tax === 0} value={st.startingRate.tax > 0 ? money(st.startingRate.tax) : '—'} />
          )}
          {psa.allowance > 0
            ? psa.amount > 0 && <Row label="Personal savings allowance (0%)" note={`on ${money(psa.amount)} of ${money(psa.allowance)}`} dim value="—" />
            : <Row label="No personal savings allowance" note="some income in the additional rate band" dim value="—" />}
          {st.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`Savings ${bandNames[b.band].toLowerCase()} (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          <Row label="Tax on savings" kind="total" value={money(st.tax)} />
        </>
      )}

      {dt && (
        <>
          <SectionLabel>Dividend income tax</SectionLabel>
          <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(dt.dividendIncome)} dividends, taxed after all other income</div>
          {dt.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(dt.personalAllowanceUsed)}`} dim value="—" />}
          {dt.dividendAllowance.amount > 0 && <Row label="Dividend allowance (0%)" note={`on ${money(dt.dividendAllowance.amount)} of ${money(dt.dividendAllowance.allowance)}`} dim value="—" />}
          {dt.bands.filter((b) => b.amount > 0).map((b) => (
            <Row key={b.band} label={`Dividend ${dividendNames[b.band]} rate (${formatRate(b.rate)})`} note={`on ${money(b.amount)}`} value={money(b.tax)} />
          ))}
          <Row label="Tax on dividends" kind="total" value={money(dt.tax)} />
        </>
      )}
      {bg && <BondGainsSection b={bg} money={money} />}
      {vc && <VentureSection v={vc} year={year.year} money={money} />}
      {gaCharge > 0 && (
        <>
          <SectionLabel>Gift Aid</SectionLabel>
          <Row label="Gift Aid tax charge" note={`the charities claim ${money(d.giftAid!.taxTreatedAsDeducted)}; ITA 2007 ss423, 424`} value={money(gaCharge)} />
        </>
      )}
      {(pt || st || dt || s24 || bg || vc || gaCharge > 0) && <Row label="Total income tax" kind="total" value={money(it.tax + (pt?.tax ?? 0) + (st?.tax ?? 0) + (dt?.tax ?? 0) - (s24?.applied ?? 0) + (bg?.tax ?? 0) - (vc?.applied ?? 0) + (vc?.withdrawn ?? 0) + gaCharge)} />}

      <ReliefSections d={d} money={money} />

      <SectionLabel>National Insurance</SectionLabel>
      {ni.class1.total > 0 && (
        <Row label={`Class 1 (${formatRate(s.employeeMainRate)} / ${formatRate(s.employeeUpperRate)})`} note={`employee, on earnings ${money(jobs)}`} value={money(ni.class1.total)} />
      )}
      {ni.class1.annualMaximumReduction > 0 && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>Includes {money(ni.class1.annualMaximumReduction)} off for the annual maximum (more than one job)</div>}
      {ni.class4.total > 0 && (
        <Row label={`Class 4 (${formatRate(s.class4MainRate)} / ${formatRate(s.class4UpperRate)})`} note={`self-employed, on profits ${money(ni.class4.profits)}`} value={money(ni.class4.total)} />
      )}
      {ni.class4.annualMaximumReduction > 0 && <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>Includes {money(ni.class4.annualMaximumReduction)} off for the annual maximum (Class 1 paid too)</div>}
      {ni.total === 0 && <Row label="No National Insurance" note={ni.class4.overStatePensionAge ? 'over State Pension age' : 'no earnings or profits above the thresholds'} dim value="—" />}
      <Row label="Total NI" kind="total" value={money(ni.total)} />

      {d.studentLoan && (
        <>
          <SectionLabel>Student loans</SectionLabel>
          <Row
            label="Income repaid on"
            note={d.studentLoan.basis === 'paye'
              ? 'pay from each job, on its own'
              : `total income${d.studentLoan.unearnedIncome > 0 ? (d.studentLoan.unearnedCounted ? ', all unearned income included (over the threshold)' : ', unearned income left out (not over the threshold)') : ''}${d.studentLoan.reliefAtSourceDeducted > 0 ? `, less ${money(d.studentLoan.reliefAtSourceDeducted)} gross pension contributions` : ''}`}
            value={money(d.studentLoan.income)} dim
          />
          {d.studentLoan.loans.map((l) => (
            <Row key={l.loanId} label={`${STUDENT_LOAN_PLAN_LABELS[l.plan]} (${formatRate(l.rate)})`}
              note={p.studentLoans?.find((b) => b.loanId === l.loanId)?.event === 'repaid' ? `over ${money(l.threshold)}; repaid in full (capped at what was owed)` : `over ${money(l.threshold)}`}
              value={money(l.repayment)} />
          ))}
          <Row label="Student loan repayments" kind="total" note={d.studentLoan.basis === 'paye' ? 'through PAYE, each job on its own' : 'through self-assessment'} value={money(d.studentLoan.total)} />
        </>
      )}

      <Row label={d.studentLoan ? 'Total tax, NI & student loans' : 'Total tax & NI'} kind="grand" value={money(p.tax)} />
      {p.grossIncome > 0 && (
        <div className="text-right text-[10.5px]" style={{ color: TX.hint }}>
          {formatRate(Number((p.tax / p.grossIncome).toFixed(3)))} effective rate on gross income ({formatRate(Number((ni.total / p.grossIncome).toFixed(3)))} is NI)
        </div>
      )}
      {d.capitalGainsTax && <CgtSection c={d.capitalGainsTax} money={money} />}
      {(p.lisaWithdrawalCharge ?? 0) > 0 && (
        <>
          <SectionLabel>Lifetime ISA withdrawals</SectionLabel>
          <Row label="Lifetime ISA withdrawal charge" note="not income tax; paid from the cash reserve" kind="total" value={money(p.lisaWithdrawalCharge!)} />
        </>
      )}
    </div>
  );
}

const VENTURE_NAMES = { vct: 'VCT', eis: 'EIS', seis: 'SEIS' } as const;

/**
 * VCT, EIS and SEIS relief (FAT-98): each scheme's relief claimed this year (carried back from next year's
 * subscriptions too), capped at the tax due, and any relief withdrawn on shares sold inside their holding period.
 */
function VentureSection({ v, year, money }: { v: NonNullable<PersonTaxDetail['ventureCapital']>; year: number; money: (n: number) => string }) {
  const capped = v.byLot.some((l) => l.given < l.due - 0.005); // not-config: half a penny, a rounding tolerance
  const over = v.byLot.reduce((t, l) => t + l.overLimit, 0);
  return (
    <>
      <SectionLabel>Venture capital relief</SectionLabel>
      {VENTURE_SCHEMES.filter((k) => v.byLot.some((l) => l.scheme === k)).map((k) => {
        const lots = v.byLot.filter((l) => l.scheme === k);
        const cost = lots.reduce((t, l) => t + l.cost - l.overLimit, 0);
        const from = [...new Set(lots.map((l) => taxYearOf(l.date)).filter((y) => y > year))];
        return (
          <Row key={k} label={`${VENTURE_NAMES[k]} relief`}
            note={`${money(v.byScheme[k].due)} due on ${money(cost)} subscribed${from.length > 0 ? ` (carried back from ${from.map(taxYearLabel).join(', ')})` : ''}`}
            value={v.byScheme[k].given > 0 ? `−${money(v.byScheme[k].given)}` : '—'} dim={v.byScheme[k].given === 0} />
        );
      })}
      {(capped || over > 0.005 || v.applied < v.reduction - 0.005) && (
        <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>
          {[
            capped ? `capped at the ${money(v.reduction)} of tax due; the rest is lost` : '',
            over > 0.005 ? `${money(over)} over the yearly limit gets no relief` : '',
            v.applied < v.reduction - 0.005 ? `it uses up tax the bond gains’ tax treated as paid would have covered, so it takes ${money(v.applied)} off` : '',
          ].filter(Boolean).join('; ')}
        </div>
      )}
      {v.withdrawn > 0 && <Row label="Relief withdrawn" note="shares sold inside their holding period; charged as income tax" value={money(v.withdrawn)} />}
    </>
  );
}

/**
 * Income tax on bond gains (FAT-95): the gains taxed as the highest part of income, then top-slicing relief, any
 * deficiency relief and the tax treated as paid on onshore gains. The last row is what the gains add to income tax.
 */
function BondGainsSection({ b, money }: { b: BondGainsTaxResult; money: (v: number) => string }) {
  const s = b.slice;
  const t = b.topSlicing;
  const psa = s.personalSavingsAllowance;
  const minus = (v: number) => `-${money(v)}`;
  return (
    <>
      <SectionLabel>Investment bond gains</SectionLabel>
      <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>{money(b.gains)} of chargeable event gains, savings income taxed as the top slice of income</div>
      {b.onshoreGains > 0 && <Row label="Onshore bond gains" note="tax at the savings basic rate treated as paid" value={money(b.onshoreGains)} dim />}
      {b.gains - b.onshoreGains > 0.005 && <Row label="Offshore bond gains" note="no tax treated as paid" value={money(b.gains - b.onshoreGains)} dim />} {/* not-config(not a tax figure): half a penny */}
      {s.personalAllowanceUsed > 0 && <Row label="Personal allowance (0%)" note={`on ${money(s.personalAllowanceUsed)}, the allowance left`} dim value="—" />}
      {s.startingRate.amount > 0 && <Row label={`Starting rate for savings (${formatRate(s.startingRate.rate)})`} note={`on ${money(s.startingRate.amount)}`} dim={s.startingRate.tax === 0} value={s.startingRate.tax > 0 ? money(s.startingRate.tax) : '—'} />}
      {psa.amount > 0 && <Row label="Personal savings allowance (0%)" note={`on ${money(psa.amount)}, what the interest left of ${money(psa.allowance)}`} dim value="—" />}
      {s.bands.filter((x) => x.amount > 0).map((x) => (
        <Row key={x.band} label={`Savings ${x.band} rate (${formatRate(x.rate)})`} note={`on ${money(x.amount)}`} value={money(x.tax)} />
      ))}
      <Row label="Tax on the gains" kind="total" value={money(s.tax)} />
      <Row
        label="Top-slicing relief"
        note={t.relief > 0
          ? `annual equivalent ${money(t.annualEquivalent)} (each gain over its complete years)${t.relief < t.worked - 0.005 ? '; capped at the tax on the gains, less any tax treated as paid' : ''}; ITTOIA 2005 ss535-537` /* not-config(not a tax figure): half a penny */
          : t.worked > 0 ? 'none: the tax treated as paid already covers the tax on the gains' : 'none: the slice is taxed no lower than the whole'}
        dim={t.relief === 0} value={t.relief > 0 ? minus(t.relief) : '—'}
      />
      {b.deficiency && b.deficiency.relief > 0 && <Row label="Deficiency relief" note={`${money(b.deficiency.deficiency)} loss on a surrender; s539`} value={minus(b.deficiency.relief)} />}
      {b.taxTreatedAsPaid.amount > 0
        ? <Row label={`Tax treated as paid (${formatRate(b.taxTreatedAsPaid.rate)})`} note={`onshore gains ${money(b.onshoreGains)}${b.taxTreatedAsPaid.used < b.taxTreatedAsPaid.amount - 0.005 ? `; ${money(b.taxTreatedAsPaid.used)} used, the rest isn’t repayable` : ''}; s530`} value={minus(b.taxTreatedAsPaid.used)} /> /* not-config(not a tax figure): half a penny */
        : <Row label="No tax treated as paid" note="offshore bonds only" dim value="—" />}
      <Row label="Income tax from the gains" kind="total" note={b.tax < 0 ? 'the tax treated as paid is more than the tax on the gains; the rest comes off other tax' : undefined} value={b.tax < 0 ? minus(-b.tax) : money(b.tax)} />
    </>
  );
}

/** Capital gains tax (FAT-91): gains, losses, the annual exempt amount and the rates; on gains, so apart from the tax on income. */
function CgtSection({ c, money }: { c: CgtResult; money: (v: number) => string }) {
  const lossesUsed = Math.min(c.losses, c.gains);
  return (
    <>
      <SectionLabel>Capital gains tax</SectionLabel>
      <div className="py-[3px] pl-3.5 text-[11px]" style={{ color: TX.hint }}>On this year’s gains, apart from the tax on income: paid from the cash reserve, not counted in net income</div>
      <Row label="Gains" value={money(c.gains)} />
      {lossesUsed > 0 && <Row label="Losses this year" note={c.losses > c.gains ? `${money(c.losses)}; the rest is carried forward` : undefined} value={`-${money(lossesUsed)}`} />}
      {c.lossesBroughtForward > 0 && (
        <Row label="Losses brought forward" note={`${money(c.broughtForwardUsed)} of ${money(c.lossesBroughtForward)} used, down to the annual exempt amount`} value={c.broughtForwardUsed > 0 ? `-${money(c.broughtForwardUsed)}` : '—'} dim={c.broughtForwardUsed === 0} />
      )}
      <Row label="Annual exempt amount" note={`${money(c.exemptUsed)} of ${money(c.annualExemptAmount)} used`} value={c.exemptUsed > 0 ? `-${money(c.exemptUsed)}` : '—'} dim={c.exemptUsed === 0} />
      <Row label="Taxable gains" value={money(c.taxableGains)} />
      {c.basic.amount > 0 && <Row label={`Basic rate (${formatRate(c.basic.rate)})`} note={`on ${money(c.basic.amount)}, the basic rate band left after income`} value={money(c.basic.tax)} />}
      {c.higher.amount > 0 && <Row label={`Higher rate (${formatRate(c.higher.rate)})`} note={`on ${money(c.higher.amount)}`} value={money(c.higher.tax)} />}
      <Row label="Capital gains tax" kind="total" value={money(c.tax)} />
      {c.lossesCarriedForward > 0 && <Row label="Losses carried forward" value={money(c.lossesCarriedForward)} dim />}
    </>
  );
}

function TaxCards({ year, rows, clients, money, k }: { year: ProjectionYear; rows: IncomeSourceRow[]; clients: Person[]; money: (v: number) => string; k: number }) {
  const taxed = clients
    .map((c, i) => ({ c, i, p: year.people.find((x) => x.personId === c.id) }))
    .filter(({ p }) => p?.taxDetail);
  if (taxed.length === 0) return <p className="py-1 text-[13px]" style={{ color: TX.hint }}>No income this year, so no tax.</p>;
  const gross = yearCash(year).gross;
  return (
    <div>
      {taxed.map(({ c, i, p }, n) => (
        <div key={c.id}>
          {n > 0 && <div className="my-3 h-px bg-black/8" />}
          <TaxCard p={p!} year={year} rows={rows} label={c.firstName} index={i} money={money} k={k} />
        </div>
      ))}
      <div className="mt-2.5 border-t-2 border-black/20 pt-2.5">
        <Row label="Combined tax liability" kind="grand" value={<span className="text-base">{money(year.household.tax)}</span>} />
        <div className="mt-0.5 text-right text-[10.5px]" style={{ color: TX.hint }}>
          {gross > 0 ? formatRate(Number((year.household.tax / gross).toFixed(3))) : '0%'} effective rate on total gross income
        </div>
        {year.household.capitalGainsTax > 0 && <Row label="Combined capital gains tax" note="on gains, paid from the cash reserves" kind="total" value={money(year.household.capitalGainsTax)} />}
        {year.household.lisaWithdrawalCharge > 0 && <Row label="Combined Lifetime ISA withdrawal charge" note="paid from the cash reserves" kind="total" value={money(year.household.lisaWithdrawalCharge)} />}
      </div>
    </div>
  );
}

function NetIncomeSummary({ year, money }: { year: ProjectionYear; money: (v: number) => string }) {
  const gross = yearCash(year).gross;
  const incomeTax = year.people.reduce((t, p) => t + (p.taxDetail?.incomeTax.tax ?? 0) + (p.taxDetail?.propertyTax?.tax ?? 0) + (p.taxDetail?.savingsTax?.tax ?? 0) + (p.taxDetail?.dividendTax?.tax ?? 0) - (p.taxDetail?.section24?.applied ?? 0) + (p.taxDetail?.giftAid?.charge ?? 0), 0);
  const ni = year.people.reduce((t, p) => t + (p.taxDetail?.nationalInsurance.total ?? 0), 0);
  const studentLoans = year.people.reduce((t, p) => t + (p.taxDetail?.studentLoan?.total ?? 0), 0);
  const net = gross - year.household.tax;
  const pct = (v: number) => (gross > 0 ? `${((v / gross) * 100).toFixed(1)}% of gross` : '');
  const wrow = 'flex items-baseline justify-between gap-1.5 border-b-[0.5px] border-black/5 py-[5px] text-[12.5px] last:border-b-0';
  return (
    <div className="grid gap-7 md:grid-cols-2">
      <div>
        <div className={wrow}><span style={{ color: TX.sec }}>Total gross income</span><span className="font-medium tabular-nums text-brand">+{money(gross)}</span></div>
        {incomeTax > 0 && <div className={wrow}><span style={{ color: TX.sec }}>Income tax</span><span className="font-medium tabular-nums text-danger">−{money(incomeTax)}</span></div>}
        {ni > 0 && <div className={wrow}><span style={{ color: TX.sec }}>National Insurance</span><span className="font-medium tabular-nums text-danger">−{money(ni)}</span></div>}
        {studentLoans > 0 && <div className={wrow}><span style={{ color: TX.sec }}>Student loan repayments</span><span className="font-medium tabular-nums text-danger">−{money(studentLoans)}</span></div>}
        <div className="mt-2 flex items-baseline justify-between border-t-2 border-black/15 pt-2 text-sm font-bold">
          <span>Projected net income</span><span className="tabular-nums text-brand">{money(net)}</span>
        </div>
      </div>
      <div>
        <div className="mb-2.5 text-[10px] uppercase tracking-[.07em]" style={{ color: TX.hint }}>Where gross income goes</div>
        {net > 0 && (
          <div className="mb-2 flex items-center justify-between rounded-[10px] bg-ink px-4 py-2.5 text-white">
            <div><div className="text-[13px] font-semibold">In your bank</div><div className="mt-0.5 text-[10px] opacity-70">projected net income</div></div>
            <div className="text-right"><div className="text-[19px] font-bold tabular-nums">{money(net)}</div><div className="mt-px text-[10px] opacity-70">{pct(net)}</div></div>
          </div>
        )}
        {year.household.tax > 0 && (
          <div className="flex items-center justify-between rounded-[10px] bg-[#f0efeb] px-4 py-2.5 text-ink">
            <div><div className="text-[13px] font-semibold">Tax &amp; NI</div><div className="mt-0.5 text-[10px] opacity-70">income tax + NI combined</div></div>
            <div className="text-right"><div className="text-[19px] font-bold tabular-nums">{money(year.household.tax)}</div><div className="mt-px text-[10px] opacity-70">{pct(year.household.tax)}</div></div>
          </div>
        )}
      </div>
    </div>
  );
}
