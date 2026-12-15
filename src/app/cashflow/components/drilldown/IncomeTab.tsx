import { useRef, useState, type ReactNode } from 'react';
import { CircleCheck, Maximize2 } from 'lucide-react';
import { taxYearLabel, taxYearOf, type ProjectionYear } from '@calc/core/cashflow';
import { bondWithdrawalRows, capitalSourceRows, incomeSourceRows, inflowRows, keptLabel, outflowNote, yearCash, type IncomeSourceRow } from '../../drilldown';
import { allowanceRings } from '../../yearSummary';
import { useViewPreference } from '../../hooks/useViewPreference';
import { formatRate } from '../../../format';
import { Button, ViewDialog, ViewSwitch } from '../../../kit';
import { TaxBandChart } from '../TaxBandChart';
import { IncomeSourceCards, IncomeSourcesTable, IncomeSourceVisual, notIncomeNote } from './IncomeSources';
import { AllowanceRing, Avatar, BAD, Card, GOOD, Hint, NEAR, OVER, Row, Tile, Tiles, TX, type DrillContext } from './parts';
import { AnnualAllowanceRows, GiftAidRows, PensionContributionRows, TaxCards } from './taxWorking';
import { ShortfallPanels } from './ShortfallPanels';

// The Income detail tab (FAT-190, board DrillIncome; in a shortfall year, how it was funded first, FAT-116): the headline figures, the income sources in three views, the tax
// bands, the tax and relief cards with their working, the year against the spending target, the ISA allowance and net
// income.

/** Income tax alone: the tax less National Insurance and student loan repayments, so bond gains and venture relief are in it. */
const incomeTaxOf = (p: ProjectionYear['people'][number]) => p.tax - (p.taxDetail?.nationalInsurance.total ?? 0) - (p.taxDetail?.studentLoan?.total ?? 0);

export function IncomeTab({ ctx, incomes, dbPensions, annuities, onOutflow }: {
  ctx: DrillContext;
  /** Opens the Outflow detail tab, from the system-made transactions (FAT-116). */
  onOutflow?: () => void;
  incomes: Parameters<typeof incomeSourceRows>[1];
  dbPensions: Parameters<typeof incomeSourceRows>[3];
  annuities: Parameters<typeof incomeSourceRows>[4];
}) {
  const { year, people, clients, money, name, avatarIndex, basis, firstYear, k } = ctx;
  const [view, setView] = useViewPreference('drill.income', ['table', 'cards', 'visual'], 'table');
  const rows = incomeSourceRows(year, incomes, people, dbPensions, annuities);
  const inflows = inflowRows(year, incomes);
  const sales = capitalSourceRows(year);
  const bondRows = bondWithdrawalRows(year, money);
  // each person's capital gains tax for the year (FAT-91)
  const cgtByPerson = year.people.flatMap((p) => (p.taxDetail?.capitalGainsTax ? [{ personId: p.personId, c: p.taxDetail.capitalGainsTax }] : []));
  const h = year.household;
  const cash = yearCash(year);
  const earners = clients.map((c) => year.people.find((p) => p.personId === c.id)).filter((p) => p && p.grossIncome > 0);
  const incomeTax = year.people.reduce((t, p) => t + incomeTaxOf(p), 0);
  const ni = year.people.reduce((t, p) => t + (p.taxDetail?.nationalInsurance.total ?? 0), 0);
  const oneOff = rows.filter((r) => r.escalation === 'One-off').reduce((t, r) => t + r.amount, 0);
  const notIncome = notIncomeNote(inflows, sales, bondRows, money, name);
  const extra = [ni > 0 ? `${money(ni)} National Insurance` : '', h.capitalGainsTax > 0 ? `${money(h.capitalGainsTax)} capital gains tax` : ''].filter(Boolean);

  return (
    <div role="tabpanel" aria-label="Income detail" className="space-y-4">
      <ShortfallPanels ctx={ctx} onOutflow={onOutflow} />

      <Tiles>
        <Tile label="Gross income" value={money(cash.gross)} note={earners.length ? earners.map((p) => `${name(p!.personId)} ${money(p!.grossIncome)}`).join(' · ') : 'No income this year'} />
        <Tile label="Income tax" value={money(incomeTax)} note={extra.length ? `Plus ${extra.join(' and ')}` : 'No National Insurance or capital gains tax'} />
        <Tile label="Net income" value={money(cash.net)} note={year.people.some((p) => p.taxDetail?.studentLoan) ? 'After income tax, NI and student loans' : 'After income tax and NI'} />
        <Tile
          label="Regular income" value={money(cash.gross - oneOff)}
          note={cash.drawn > 0 ? `${money(cash.drawn)} more drawn from the cash reserve to cover the shortfall` : oneOff > 0 ? `Plus ${money(oneOff)} one-off` : 'No shortfall to cover'}
        />
      </Tiles>

      <Card title="Income sources this tax year" action={<ViewSwitch label="View" value={view} onChange={setView} views={['table', 'cards', 'visual']} />}>
        {view === 'table' && <IncomeSourcesTable rows={rows} inflows={inflows} sales={sales} bondRows={bondRows} cgtByPerson={cgtByPerson} basis={basis} firstYear={firstYear} money={money} name={name} avatarIndex={avatarIndex} />}
        {view === 'cards' && <IncomeSourceCards rows={rows} money={money} name={name} avatarIndex={avatarIndex} />}
        {view === 'visual' && <IncomeSourceVisual rows={rows} people={clients.map((c) => c.id)} money={money} name={name} avatarIndex={avatarIndex} />}
        {view !== 'table' && notIncome && <Hint className="mt-3">{notIncome}</Hint>}
      </Card>

      <Card title="Income and tax bands">
        <TaxBandChart year={year} rows={rows} clients={clients} k={k} avatar={(id) => <Avatar name={name(id)} index={avatarIndex(id)} />} />
      </Card>

      <div className="grid items-start gap-4 md:grid-cols-3">
        <TaxCard ctx={ctx} rows={rows} />
        <ReliefCard ctx={ctx} />
        <SpendingTargetCard year={year} money={money} />
      </div>

      <AnnualAllowances ctx={ctx} />

      <Card title="Net income summary"><NetIncomeSummary ctx={ctx} /></Card>
    </div>
  );
}

// ------------------------------------------------------------------ cards with their working

/**
 * A card with a headline figure, a few rows, and its working: shown in the card ("Show working"), which then takes the
 * full width, or in a dialog ("Open full working") that can be copied as text.
 */
function WorkingCard({ ctx, title, big, bigColor, sub, rows, note, working }: {
  ctx: DrillContext; title: string; big: string; bigColor?: string; sub: string; rows: { k: string; v: string; strong?: boolean }[]; note: string; working: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const copy = async () => {
    const text = `${title}: the full working\n${taxYearLabel(ctx.year.year)} · ${ctx.scenarioName} · ${big}\n\n${body.current?.innerText ?? body.current?.textContent ?? ''}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Card title={title} className={open ? 'md:col-span-3' : ''}>
      <p className="text-[22px] font-semibold tabular-nums" style={{ color: bigColor ?? TX.pri }}>{big}</p>
      <p className="mt-0.5 mb-2.5 text-[13px]" style={{ color: TX.hint }}>{sub}</p>
      {rows.map((r) => <Row key={r.k} label={r.k} value={r.v} kind={r.strong ? 'total' : 'plain'} />)}
      <Hint className="mt-2.5">{note}</Hint>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide working ▴' : 'Show working ▾'}</Button>
        <Button variant="ghost" size="sm" onClick={() => { setCopied(false); setFull(true); }}><Maximize2 className="size-3.5" aria-hidden />Open full working</Button>
      </div>
      {open && <div className="mt-4 border-t border-line pt-3">{working}</div>}
      <ViewDialog
        open={full} onOpenChange={setFull} title={`${title}: the full working`}
        description={`${taxYearLabel(ctx.year.year)} · ${ctx.scenarioName} · ${ctx.basis === 'real' ? 'today’s money' : 'nominal'} · ${big}`}
        actions={(
          <>
            <Button variant="secondary" size="sm" onClick={copy}>{copied ? 'Copied' : 'Copy as text'}</Button>
            <Button variant="secondary" size="sm" disabled title="Reports arrive in a later phase">Add to the report</Button>
          </>
        )}
      >
        <div ref={body}>{working}</div>
        <Hint className="mt-4">Every rate and threshold here comes from the settings for {taxYearLabel(ctx.year.year)}, on the Assumptions page.</Hint>
      </ViewDialog>
    </Card>
  );
}

function TaxCard({ ctx, rows }: { ctx: DrillContext; rows: IncomeSourceRow[] }) {
  const { year, clients, money, name, k } = ctx;
  const h = year.household;
  const gross = yearCash(year).gross;
  const total = h.tax + h.capitalGainsTax + h.lisaWithdrawalCharge;
  const taxed = clients.map((c) => year.people.find((p) => p.personId === c.id)).filter((p) => p?.taxDetail);
  const higher = year.people.some((p) => p.taxDetail?.incomeTax.bands.some((b) => b.band !== 'basic' && b.amount > 0));
  const cardRows = [
    ...taxed.map((p) => ({ k: `${name(p!.personId)}, tax & NI`, v: money(p!.tax) })),
    ...year.people.filter((p) => (p.capitalGainsTax ?? 0) > 0).map((p) => ({ k: `${name(p.personId)}, capital gains tax`, v: money(p.capitalGainsTax!) })),
    ...(h.lisaWithdrawalCharge > 0 ? [{ k: 'Lifetime ISA withdrawal charge', v: money(h.lisaWithdrawalCharge) }] : []),
  ];
  return (
    <WorkingCard
      ctx={ctx} title="Total tax liability" big={money(total)}
      sub={gross > 0 ? `${formatRate(Number((total / gross).toFixed(3)))} of gross income.${higher ? '' : ' No higher-rate tax.'}` : 'No income this year.'}
      rows={cardRows.length ? cardRows : [{ k: 'Tax', v: money(0) }]}
      note="Each person’s bands, allowances and reliefs, step by step."
      working={<TaxCards year={year} rows={rows} clients={clients} money={money} k={k} />}
    />
  );
}

function ReliefCard({ ctx }: { ctx: DrillContext }) {
  const { year, money, name } = ctx;
  const reliefs = year.people.map((p) => p.taxDetail?.relief).filter((r) => r != null);
  const sum = (f: (r: NonNullable<(typeof reliefs)[number]>) => number) => reliefs.reduce((t, r) => t + f(r!), 0);
  const ras = sum((r) => r.reliefAtSource?.basicRateAdded ?? 0);
  const higher = sum((r) => (r.reliefAtSource?.higherRate ?? 0) + (r.giftAid?.higherRate ?? 0));
  const payroll = sum((r) => (r.salarySacrifice ? r.salarySacrifice.incomeTax + r.salarySacrifice.ni : 0) + (r.netPay?.incomeTax ?? 0));
  const giftAid = sum((r) => r.giftAid?.claimedByCharity ?? 0);
  const contributions = year.lines.filter((l) => l.category === 'asset' && l.id.includes(':contribution:'));
  const into = contributions.reduce((t, l) => t + l.amount, 0);
  const donated = year.people.reduce((t, p) => t + (p.taxDetail?.giftAid?.gross ?? 0), 0);
  const sub = into > 0 || donated > 0
    ? `${[into > 0 ? `${money(into)} into pensions` : '', donated > 0 ? `${money(donated)} of Gift Aid, grossed up` : ''].filter(Boolean).join(' and ')}.`
    : 'No pension contributions or Gift Aid this year.';
  return (
    <WorkingCard
      ctx={ctx} title="Tax relief on contributions" big={money(ras + higher + payroll + giftAid)} sub={sub}
      rows={[
        { k: 'Relief at source, basic rate', v: money(ras) },
        { k: 'Higher-rate relief claimed', v: money(higher) },
        ...(payroll > 0 ? [{ k: 'Salary sacrifice and net pay', v: money(payroll) }] : []),
        { k: 'Gift Aid, claimed by the charities', v: money(giftAid) },
      ]}
      note="Each contribution and donation. How each one extends the bands is in the tax working."
      working={(
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-[.07em]" style={{ color: TX.hint }}>Pension contributions</div>
            <PensionContributionRows year={year} name={name} money={money} />
            <div className="mt-3 mb-1 text-[11px] font-semibold uppercase tracking-[.07em]" style={{ color: TX.hint }}>Annual allowance test</div>
            <AnnualAllowanceRows year={year} name={name} money={money} />
          </div>
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-[.07em]" style={{ color: TX.hint }}>Gift Aid</div>
            <GiftAidRows year={year} name={name} money={money} />
          </div>
        </div>
      )}
    />
  );
}

/** The year against what's spent: the surplus or shortfall after tax. A shortfall's working is at the top of the tab (FAT-116). */
function SpendingTargetCard({ year, money }: { year: ProjectionYear; money: (v: number) => string }) {
  const h = year.household;
  const cash = yearCash(year);
  const net = cash.net;
  const cgtPaid = h.capitalGainsTax;
  const lisaOut = cash.lisaPaid + cash.lisaCharge + cash.subscribed + cash.accountsPaid + cash.topUps;
  const leftWithKept = net + cash.inflows - h.outgoings - cash.paidIn - cgtPaid - lisaOut;
  const ok = leftWithKept >= 0;
  return (
    <Card title="Against the spending target">
      <p className="text-[22px] font-semibold tabular-nums" style={{ color: ok ? GOOD : BAD }}>{ok ? '+' : '−'}{money(Math.abs(leftWithKept))}</p>
      <p className="mt-0.5 mb-2.5 text-[13px]" style={{ color: TX.hint }}>{ok ? 'Surplus, saved to the cash reserve.' : h.unfundedShortfall > 0 ? 'Shortfall, not all of it funded.' : 'Shortfall, funded from the cash reserve.'}</p>
      <Row label="Projected gross income" value={money(cash.gross)} />
      <Row label="Total tax & NI" value={`−${money(h.tax)}`} valueColor={BAD} />
      <Row label="Projected net income" kind="total" value={money(net)} valueColor={GOOD} />
      {cash.inflows > 0 && <Row label="Gifts, inheritances and payouts" note="not income" value={`+${money(cash.inflows)}`} valueColor={GOOD} />}
      <Row label="Total outflows" note={outflowNote(h)} value={`−${money(h.outgoings)}`} />
      {cash.paidIn > 0 && <Row label="Pension contributions paid" value={`−${money(cash.paidIn)}`} />}
      {cash.accountsPaid > 0 && <Row label="Payments into accounts" note="ISAs, general and cash accounts" value={`−${money(cash.accountsPaid)}`} />}
      {cash.topUps > 0 && <Row label="Bond top-ups" value={`−${money(cash.topUps)}`} />}
      {cgtPaid > 0 && <Row label="Capital gains tax" note="on asset sales" value={`−${money(cgtPaid)}`} />}
      {cash.lisaPaid > 0 && <Row label="Lifetime ISA payments" note="no tax relief" value={`−${money(cash.lisaPaid)}`} />}
      {cash.lisaCharge > 0 && <Row label="Lifetime ISA withdrawal charge" value={`−${money(cash.lisaCharge)}`} />}
      {cash.subscribed > 0 && <Row label="VCT, EIS and SEIS subscriptions" note="relief is in the tax" value={`−${money(cash.subscribed)}`} />}
      <Row label={ok ? 'Surplus' : 'Shortfall'} kind="grand" value={`${ok ? '+' : '−'}${money(Math.abs(leftWithKept))}`} valueColor={ok ? GOOD : BAD} />
      {cash.kept > 0 && <Row label={`Of which ${keptLabel(cash).replace(/^./, (c) => c.toLowerCase())}`} value={money(cash.kept)} dim />}
      {leftWithKept > 0 && (
        <div className="mt-3 rounded-lg border border-[rgba(99,153,34,.3)] bg-[#EAF3DE] px-4 py-3.5 text-[12.5px] leading-[1.65] text-[#173404]">
          <strong className="mb-1 flex items-center gap-1.5 text-[13px]"><CircleCheck className="size-3.5" aria-hidden /> Surplus — {money(leftWithKept)}</strong>
          {cash.inflows > 0 ? 'Net income, with gifts, inheritances and payouts,' : 'Net income'} is {money(leftWithKept)} a year ({money(leftWithKept / 12)} a month) more than outgoings{cash.paidIn > 0 ? ' and pension contributions' : ''}{cash.accountsPaid > 0 ? ' and payments into accounts' : ''}{cash.topUps > 0 ? ' and bond top-ups' : ''}{cgtPaid > 0 ? ' and capital gains tax' : ''}{cash.lisaPaid > 0 ? ' and Lifetime ISA payments' : ''}{cash.lisaCharge > 0 ? ' and the Lifetime ISA withdrawal charge' : ''}{cash.subscribed > 0 ? ' and VCT, EIS and SEIS subscriptions' : ''}{cash.kept > 0 ? `. ${money(cash.kept)} of it ${cash.reinvested > 0.005 ? `is ${keptLabel(cash).replace(/^./, (c) => c.toLowerCase())}` : `is interest that stays in ${cash.keptIn === 'cash accounts' ? 'the cash accounts' : cash.keptIn}`}; the rest is saved to the cash reserve.` : ', and is saved to the cash reserve.'}
        </div>
      )}
      <Hint className="mt-2.5">In a shortfall year, how it was funded, step by step, is at the top of this tab.</Hint>
    </Card>
  );
}

// ------------------------------------------------------------------ allowances and net income

function AnnualAllowances({ ctx }: { ctx: DrillContext }) {
  const { year, clients, money, settings, avatarIndex } = ctx;
  const people = clients.map((c) => ({ c, p: year.people.find((x) => x.personId === c.id) })).filter((x) => x.p?.alive);
  if (people.length === 0) return null;
  return (
    <Card title="Annual allowances used this tax year">
      <div className={`grid gap-6 ${people.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {people.map(({ c, p }) => {
          const isa = allowanceRings(p!, settings, money, year.year).find((r) => r.key === 'isa')!;
          const left = Math.max(0, (isa.of ?? 0) - isa.used);
          return (
            <div key={c.id} role="group" aria-label={`${c.firstName}’s annual allowances`}>
              <p className="mb-3 flex items-center gap-2 text-sm font-medium"><Avatar name={c.firstName} index={avatarIndex(c.id)} size="md" />{c.firstName}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-[10px] border border-line p-3.5">
                  <div className="flex items-start gap-3">
                    <AllowanceRing ring={{ ...isa, label: 'ISA allowance' }} money={money} size={64} />
                  </div>
                  <div className="mt-2">
                    <Row label="Annual allowance" value={money(isa.of ?? 0)} />
                    <Row label="Paid in this year" value={money(isa.used)} />
                    <Row label="Remaining" value={money(left)} />
                    <Row label="Carry forward" value="Not allowed" />
                  </div>
                  <Hint className="mt-2">Unused allowance is lost at 5 April.</Hint>
                </div>
                <PensionAllowanceCard p={p!} ctx={ctx} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-4 text-xs" style={{ color: TX.sec }}>
        <span>Ring colours:</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[#00B894]" />ISA</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[#257DE0]" />Pension</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: NEAR }} />80% or more used, with a “Near the limit” label</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: OVER }} />Over the limit, with an “Over the limit” label</span>
      </div>
    </Card>
  );
}

/** The pension annual allowance card: the ring, the allowance, what was paid in and carry forward (FAT-103). */
function PensionAllowanceCard({ p, ctx }: { p: ProjectionYear['people'][number]; ctx: DrillContext }) {
  const { money, settings, year } = ctx;
  const ring = allowanceRings(p, settings, money, year.year).find((r) => r.key === 'pension')!;
  const aa = p.annualAllowance;
  const mpaa = aa?.limitedBy === 'mpaa';
  const of = ring.of ?? 0;
  const note = mpaa && p.mpaa
    ? `Money purchase annual allowance since ${p.mpaa.how === 'before the projection' ? 'before the projection' : `${p.mpaa.how.replace(/^the first /, '')} in ${taxYearLabel(taxYearOf(p.mpaa.triggeredOn))}`}. The ${money(aa!.allowance)} standard allowance no longer applies.`
    : aa && aa.excess > 0 ? `${money(aa.excess)} over the allowance: the annual allowance charge of ${money(aa.charge)} is in the tax.`
      : aa && aa.taperReduction > 0 ? `Tapered by ${money(aa.taperReduction)}: adjusted income is ${money(aa.adjustedIncome)}.`
        : 'Unused allowance carries forward 3 years, while a member of a pension scheme.';
  return (
    <div className="rounded-[10px] border border-line p-3.5">
      <div className="flex items-start gap-3">
        <AllowanceRing ring={{ ...ring, label: mpaa ? 'Pension: MPAA' : 'Pension annual allowance' }} money={money} size={64} />
      </div>
      <div className="mt-2">
        <Row label="Allowance" value={mpaa ? `${money(of)} (MPAA)` : money(aa ? aa.allowance : of)} />
        <Row label="Contributions this year" value={money(aa?.input ?? 0)} />
        <Row label="Remaining" value={money(Math.max(0, of - (aa?.input ?? 0)))} />
        <Row label="Carry forward" value={mpaa ? 'Not available' : aa && aa.carryForwardAvailable > 0 ? `${money(aa.carryForwardAvailable)}${aa.carryForwardUsed > 0 ? `, ${money(aa.carryForwardUsed)} used` : ''}` : 'None'} />
      </div>
      <Hint className="mt-2">{note}</Hint>
    </div>
  );
}

/** Each client's gross income, tax, NI and student loans, and the household's, with the shares of gross. */
function NetIncomeSummary({ ctx }: { ctx: DrillContext }) {
  const { year, clients, money, name } = ctx;
  const cols = [
    ...clients.map((c) => year.people.find((p) => p.personId === c.id)).filter((p) => p && p.grossIncome > 0).map((p) => ({ who: name(p!.personId), ps: [p!] })),
    { who: 'Household', ps: year.people },
  ];
  const gross = yearCash(year).gross;
  const pct = (v: number) => (gross > 0 ? `${((v / gross) * 100).toFixed(1)}% of gross` : undefined);
  return (
    <div className={`grid gap-7 ${cols.length >= 3 ? 'md:grid-cols-3' : cols.length === 2 ? 'md:grid-cols-2' : ''}`}>
      {cols.map(({ who, ps }) => {
        const sum = (f: (p: ProjectionYear['people'][number]) => number) => ps.reduce((t, p) => t + f(p), 0);
        const g = sum((p) => p.grossIncome);
        const it = sum(incomeTaxOf);
        const ni = sum((p) => p.taxDetail?.nationalInsurance.total ?? 0);
        const sl = sum((p) => p.taxDetail?.studentLoan?.total ?? 0);
        const tax = sum((p) => p.tax);
        const household = who === 'Household';
        return (
          <div key={who} role="group" aria-label={`${who}: net income`}>
            <p className="mb-1 text-[13px] font-semibold">{who}</p>
            <Row label="Gross income" value={`+${money(g)}`} valueColor={GOOD} />
            <Row label="Income tax" value={`−${money(it)}`} valueColor={it > 0 ? BAD : undefined} />
            <Row label="National Insurance" value={`−${money(ni)}`} valueColor={ni > 0 ? BAD : undefined} />
            {sl > 0 && <Row label="Student loan repayments" value={`−${money(sl)}`} valueColor={BAD} />}
            {household && <Row label="Tax & NI" note={pct(tax)} value={money(tax)} dim />}
            <Row label="Net income" kind="total" note={household ? pct(g - tax) : undefined} value={money(g - tax)} valueColor={GOOD} />
          </div>
        );
      })}
    </div>
  );
}
