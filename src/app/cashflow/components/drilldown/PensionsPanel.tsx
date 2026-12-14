import type { ReactNode } from 'react';
import { DC_PCLS_FRACTION, longDate, taxYearLabel, type AssetYear, type DcPensionType, type PersonYear } from '@calc/core/cashflow';
import { formatPounds } from '../../../format';
import { DC_PENSION_TYPE_LABELS } from '../../dcPensions';
import { dbStartAge, indexationText } from '../../dbPensions';
import { Avatar, capClass, TX, type DrillContext } from './parts';
import { transferCostNote } from './assetCards';

// The Assets & liabilities tab's "Pensions and allowances" panel (FAT-110), as the DrillAssets board: for each living
// client, their pensions' tiles, the lump sum allowances, each DC pot, the State Pension and the annual allowance; then
// their DB pensions, annuities and protected tax-free cash (dashed examples when they have none); then the note.

const BLUE = '#257DE0';
const ORANGE = '#F47230';
const GREY = '#9CA3AF';
const GREEN = '#1D4E3A';

export const subBox = 'rounded-[10px] border border-[#EEF0F2] px-3.5 py-3';
export const exampleBox = 'rounded-[10px] border border-dashed border-[#C5C9CF] bg-[#FBFBFA] px-3.5 py-3';
const kText = 'text-xs text-[#6B7280]';
const vText = 'mt-[3px] text-[17px] font-semibold tabular-nums';

const pct = (share: number) => `${Math.round(share * 100)}%`; // not-config: as a whole percentage
const rate = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const clamp = (share: number) => Math.max(0, Math.min(1, share));

export function Badge({ children, tone = 'grey' }: { children: ReactNode; tone?: 'grey' | 'blue' | 'amber' | 'green' | 'red' | 'purple' }) {
  const tones = { grey: 'bg-[#F3F4F6] text-[#374151]', blue: 'bg-[#E0ECFB] text-[#1E4F8A]', amber: 'bg-[#FFF3D6] text-[#6B4A0B]', green: 'bg-[#DCF2E3] text-[#14532D]', red: 'bg-[#FCEBEB] text-[#A32D2D]', purple: 'bg-[#EFE7FB] text-[#4C1D95]' };
  return <span className={`inline-block whitespace-nowrap rounded-[5px] px-[7px] py-[2px] text-[11px] font-semibold ${tones[tone]}`}>{children}</span>;
}

/** A bar of a share of a limit: grey track, coloured fill. */
export function Track({ share, fill, height = 'h-2.5', label }: { share: number; fill: string; height?: string; label?: string }) {
  return (
    <div role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={`${height} overflow-hidden rounded-[5px] bg-[#EEF0F2]`}>
      <div className="h-full" style={{ width: `${clamp(share) * 100}%`, background: fill }} />
    </div>
  );
}

/** A label and value row, as the board's ".r" rows. */
export function Line({ k, v, last }: { k: ReactNode; v: ReactNode; last?: boolean }) {
  return (
    <div className={`flex justify-between gap-2.5 py-[5px] text-xs tabular-nums ${last ? '' : 'border-b border-[#F3F4F6]'}`}>
      <span className="text-[#4B5563]">{k}</span><span className="text-right">{v}</span>
    </div>
  );
}

/** A panel's title and badge. */
export function PanelHead({ title, badge, tone }: { title: string; badge?: ReactNode; tone?: Parameters<typeof Badge>[0]['tone'] }) {
  return (
    <div className="flex justify-between gap-2"><span className="text-[13px] font-semibold">{title}</span>{badge && <Badge tone={tone}>{badge}</Badge>}</div>
  );
}

const signed = (v: number, money: (v: number) => string) => (Math.abs(v) < 0.5 ? money(0) : `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`);

export function PensionsPanel({ ctx, pots }: { ctx: DrillContext; pots: AssetYear[] }) {
  const { year, money, name, clients, settings } = ctx;
  const living = clients.map((c) => ({ c, p: year.people.find((x) => x.personId === c.id) })).filter((x): x is { c: typeof x.c; p: PersonYear } => Boolean(x.p?.alive));
  const lsa = Number(settings['pensions.lumpSumAllowance'] ?? 0);
  const lsdba = Number(settings['pensions.lumpSumDeathBenefitAllowance'] ?? 0);
  const deathAge = Number(settings['pensions.deathBenefitTaxFreeAge'] ?? 0);
  const livingIds = new Set(living.map((x) => x.c.id));
  const dbs = (ctx.dbPensions ?? []).filter((d) => livingIds.has(d.personId));
  const annuities = (ctx.annuities ?? []).filter((a) => livingIds.has(a.personId));
  const protectedPots = pots.filter((a) => a.dcPension!.tfcRate != null && !a.dcPension!.inheritedFrom);
  const paidThisYear = (key: 'dbPensionId' | 'annuityId', id: string) => year.lines.filter((l) => l.category === 'income' && l[key] === id).reduce((t, l) => t + l.amount, 0);
  const under = living.filter((x) => x.p.age != null && x.p.age < deathAge);
  const over = living.filter((x) => x.p.age != null && x.p.age >= deathAge);

  return (
    <section aria-label="Pensions and allowances" className="rounded-xl border border-line bg-white px-[18px] py-4">
      <h3 className={capClass}>Pensions and allowances</h3>
      <div className="grid gap-6 lg:grid-cols-2">
        {living.map(({ c, p }) => <PersonPensions key={c.id} ctx={ctx} personId={c.id} py={p} pots={pots.filter((a) => a.personId === c.id)} deathAge={deathAge} />)}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {dbs.length > 0
          ? dbs.map((d) => {
            const paid = paidThisYear('dbPensionId', d.id);
            return (
              <div key={d.id} className={subBox} role="group" aria-label={`${d.schemeName}, defined benefit`}>
                <PanelHead title="Defined benefit pension" badge={`${name(d.personId)} · DB`} tone="blue" />
                <p className="mt-2 text-lg font-semibold tabular-nums">{paid > 0 ? `${money(paid)} this year` : `${formatPounds(d.annualPension)} a year`}</p>
                <Line k="Scheme" v={d.schemeName} />
                <Line k="Starts" v={d.inPayment ? 'In payment' : `At ${dbStartAge(d)}${paid > 0 ? ', in payment' : ''}`} />
                <Line k="Increases" v={d.increaseType === 'none' ? 'None' : indexationText(d.increaseType, d.increaseRate, d.increaseCap)} />
                <Line k="Spouse’s pension" v={d.survivorRate == null || d.survivorRate === 0 ? 'None' : pct(d.survivorRate)} />
                <Line k="Tax-free cash" v={d.taxFreeCash === 'none' ? 'None taken' : d.taxFreeCash === 'maximum' ? 'The most, counts against the LSA' : `${formatPounds(d.taxFreeCashAmount ?? 0)}, counts against the LSA`} last />
                {paid === 0 && <p className={`${kText} mt-1.5`}>As at {longDate(d.pensionAsAt)}.</p>}
              </div>
            );
          })
          : (
            <div className={exampleBox}>
              <PanelHead title="Defined benefit pension" badge="Example · DB" />
              <p className="mt-2 text-lg font-semibold tabular-nums">£9,400 a year</p>
              <Line k="Starts" v="At 65, in payment" />
              <Line k="Increases" v="CPI, capped at 5%" />
              <Line k="Spouse’s pension" v="50%" />
              <Line k="Tax-free cash taken" v="£42,000, counts against the LSA" last />
            </div>
          )}
        {annuities.length > 0
          ? annuities.map((a) => {
            const paid = paidThisYear('annuityId', a.id);
            const death = [a.jointLifePersonId ? `Joint life ${pct(a.jointLifeRate ?? 1)}` : 'Single life', a.guaranteeYears ? `${a.guaranteeYears}-year guarantee` : ''].filter(Boolean).join(' · ');
            return (
              <div key={a.id} className={subBox} role="group" aria-label={`${a.provider} annuity`}>
                <PanelHead title="Annuity" badge={name(a.personId)} tone="blue" />
                <p className="mt-2 text-lg font-semibold tabular-nums">{paid > 0 ? `${money(paid)} this year` : `${formatPounds(a.annualAmount)} a year`}</p>
                <Line k="Provider" v={a.provider} />
                <Line k="Increases" v={a.increaseType === 'none' ? 'None' : indexationText(a.increaseType, a.increaseRate, a.increaseCap)} />
                <Line k="On death" v={death} last />
              </div>
            );
          })
          : (
            <div className={exampleBox}>
              <PanelHead title="Annuity" badge="Example" />
              <p className="mt-2 text-lg font-semibold tabular-nums">£6,200 a year</p>
              <Line k="Bought" v="2041 with £110,000" />
              <Line k="Increases" v="RPI" />
              <Line k="On death" v="Joint life 50% · 10-year guarantee" last />
            </div>
          )}
        {protectedPots.length > 0
          ? protectedPots.map((a) => (
            <div key={a.assetId} className={subBox} role="group" aria-label={`${a.label}, protected tax-free cash`}>
              <PanelHead title="Protected tax-free cash" badge={name(a.personId!)} tone="blue" />
              <p className="mt-2 text-lg font-semibold tabular-nums">{rate(a.dcPension!.tfcRate!)} tax-free</p>
              <Line k="Plan" v={a.label} />
              <Line k="Lost on a transfer" v="Unless a block transfer" />
              <Line k="Guaranteed annuity rate" v={a.dcPension!.hasGuaranteedAnnuityRate ? 'Yes: lost on a transfer' : 'None'} last />
            </div>
          ))
          : (
            <div className={exampleBox}>
              <PanelHead title="Protected tax-free cash" badge="Example" />
              <p className="mt-2 text-lg font-semibold tabular-nums">32% tax-free</p>
              <Line k="Plan" v="Old personal pension" />
              <Line k="Lost on a transfer" v="Unless a block transfer" />
              <Line k="Guaranteed annuity rate" v="None" last />
            </div>
          )}
      </div>

      <p className="mt-3.5 rounded-lg bg-[#F9FAFB] px-3 py-2.5 text-xs leading-normal text-[#4B5563]">
        There’s no lifetime allowance to show: it was abolished on 6 April 2024. Its replacements are tracked instead. The lump sum allowance ({money(lsa)}) caps tax-free cash, and the lump sum and death benefit allowance ({money(lsdba)}) caps tax-free lump sums in life and on death. Anyone with a protection certificate gets a higher figure, set on the person’s record.
        {' '}{deathNote(under.map((x) => x.c.firstName), over.map((x) => x.c.firstName), deathAge)}
      </p>
    </section>
  );
}

/** The closing note's last sentence: who would pass on their pensions free of income tax if they died this year. */
function deathNote(under: string[], over: string[], age: number): string {
  const both = (names: string[]) => (names.length === 2 ? 'Both are' : `${names[0]} is`);
  const parts: string[] = [];
  if (under.length > 0) parts.push(`${both(under)} under ${age}, so if ${under.length === 2 ? 'either' : under[0]} died this year whoever inherits draws the pension free of income tax.`);
  if (over.length > 0) parts.push(`${both(over)} ${age} or over, so whoever inherits ${over.length === 2 ? 'their' : `${over[0]}’s`} pensions pays income tax on what they draw.`);
  return parts.join(' ');
}

function PersonPensions({ ctx, personId, py, pots, deathAge }: { ctx: DrillContext; personId: string; py: PersonYear; pots: AssetYear[]; deathAge: number }) {
  const { money, name, settings } = ctx;
  const who = name(personId);
  const unc = pots.reduce((t, a) => t + a.dcPension!.uncrystallised.closing, 0);
  const dd = pots.reduce((t, a) => t + a.dcPension!.crystallised.closing, 0);
  const lsaOf = py.lumpSumAllowance?.of ?? Number(settings['pensions.lumpSumAllowance'] ?? 0);
  const lsaUsed = py.lumpSumAllowance?.used ?? 0;
  const lsdbaOf = py.lumpSumAllowance?.lsdbaOf ?? Number(settings['pensions.lumpSumDeathBenefitAllowance'] ?? 0);
  const lsdbaUsed = py.lumpSumAllowance?.lsdbaUsed ?? 0;
  const lsaLeft = Math.max(0, lsaOf - lsaUsed);
  const own = pots.filter((a) => !a.dcPension!.inheritedFrom);
  const ownUnc = own.reduce((t, a) => t + a.dcPension!.uncrystallised.closing, 0);
  const tfcDue = own.reduce((t, a) => t + a.dcPension!.uncrystallised.closing * (a.dcPension!.tfcRate ?? DC_PCLS_FRACTION), 0);
  const standard = own.every((a) => a.dcPension!.tfcRate == null);
  return (
    <div role="group" aria-label={`${who}’s pensions`}>
      <div className="mb-3 flex items-center gap-2.5">
        <Avatar name={who} index={ctx.avatarIndex(personId)} size="md" />
        <span className="text-[15px] font-semibold">{who}’s pensions</span>
        {py.age != null && <span className="text-[13px]" style={{ color: TX.hint }}>aged {py.age}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {([['Total pension wealth', unc + dd], ['Uncrystallised', unc], ['In drawdown', dd]] as const).map(([k, v]) => (
          <div key={k} className={subBox}><p className={kText}>{k}</p><p className={vText}>{money(v)}</p></div>
        ))}
      </div>

      <div className={`${subBox} mt-2.5`}>
        <div className="flex flex-wrap justify-between gap-2.5 text-[13px]">
          <span className="font-medium">Lump sum allowance used</span>
          <span className="tabular-nums">{money(lsaUsed)} of {money(lsaOf)} · {pct(lsaOf ? lsaUsed / lsaOf : 0)}</span>
        </div>
        <div className="mt-2"><Track share={lsaOf ? lsaUsed / lsaOf : 0} fill={ORANGE} label={`Lump sum allowance ${pct(lsaOf ? lsaUsed / lsaOf : 0)} used`} /></div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5 tabular-nums">
          <div>
            <p className={kText}>Tax-free cash still to come from {own.length > 1 ? 'these pots' : 'this pot'}</p>
            <p className={vText}>{money(Math.min(tfcDue, lsaLeft))}</p>
            <p className={kText}>{standard ? `${pct(DC_PCLS_FRACTION)} of the uncrystallised ${money(ownUnc)}` : `The tax-free share of the uncrystallised ${money(ownUnc)}`}{tfcDue > lsaLeft + 0.5 ? ', capped at the allowance left' : ''}</p>
          </div>
          <div>
            <p className={kText}>Lump sum allowance left</p>
            <p className={vText}>{money(lsaLeft)}</p>
            <p className={kText}>The cap across all their pensions</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2.5 text-xs text-[#4B5563]">
          <span>Lump sum and death benefit allowance</span>
          <span className="tabular-nums">{money(lsdbaUsed)} of {money(lsdbaOf)} · {pct(lsdbaOf ? lsdbaUsed / lsdbaOf : 0)}</span>
        </div>
        <div className="mt-1.5"><Track share={lsdbaOf ? lsdbaUsed / lsdbaOf : 0} fill={GREY} height="h-1.5" /></div>
      </div>

      {pots.map((a) => <PotCard key={a.assetId} ctx={ctx} asset={a} py={py} who={who} deathAge={deathAge} />)}

      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
        <StatePensionBox ctx={ctx} py={py} />
        <AllowanceBox ctx={ctx} py={py} />
      </div>
    </div>
  );
}

/** One DC pot, as the board's pot card. */
function PotCard({ ctx, asset: a, py, who, deathAge }: { ctx: DrillContext; asset: AssetYear; py: PersonYear; who: string; deathAge: number }) {
  const { money, people } = ctx;
  const d = a.dcPension!;
  const unc = d.uncrystallised.closing;
  const dd = d.crystallised.closing;
  const inherited = d.inheritedFrom != null;
  const plan = inherited ? 'Inherited pension' : d.pensionType && d.pensionType in DC_PENSION_TYPE_LABELS ? DC_PENSION_TYPE_LABELS[d.pensionType as DcPensionType] : 'Pension';
  const status = dd > 0.5 ? 'flexible drawdown' : 'not yet taken';
  const state = unc > 0.5 && dd > 0.5 ? 'Partly crystallised' : dd > 0.5 ? 'Fully crystallised' : unc > 0.5 ? 'Uncrystallised' : 'Empty';
  const drawn = d.drawn;
  const income = drawn ? drawn.drawdown + drawn.ufpls + drawn.smallPot : 0;
  const parts = drawn ? ([[drawn.drawdown, 'drawdown'], [drawn.ufpls, 'UFPLS'], [drawn.smallPot, 'small pot lump sum']] as const).filter(([v]) => v > 0) : [];
  const tfc = d.taxFreeToDate;
  const dob = people.find((p) => p.id === a.personId)?.dateOfBirth;
  // the age, and the calendar year they reach it (as the board: "57, reached in 2038")
  const mpa = d.minimumPensionAge;
  const reachedIn = mpa && dob ? Number(dob.slice(0, 4)) + mpa.age : null;
  const minimum = inherited ? 'Any age: it’s inherited'
    : !mpa || reachedIn == null ? 'Not reached within the projection'
      : `${mpa.age}${mpa.protected ? ' (protected)' : ''}, ${reachedIn <= ctx.year.year ? 'reached' : 'reaches it'} in ${reachedIn}`;
  const death = py.age == null ? '—' : py.age < deathAge ? `Under ${deathAge}: tax-free to whoever inherits` : `${deathAge} or over: taxed as the income of whoever inherits`;
  const moves = d.transfers ?? [];
  return (
    <div className={`${subBox} mt-2.5`} role="group" aria-label={`${who}’s ${a.label}`}>
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div><p className="text-sm font-semibold">{plan}</p><p className={`${kText} mt-0.5`}>{a.label} · {status}</p></div>
        <div className="flex flex-wrap gap-1.5"><Badge tone="blue">DC</Badge><Badge tone={state === 'Uncrystallised' ? 'grey' : 'amber'}>{state}</Badge></div>
      </div>
      {unc + dd > 0.5 && (
        <div role="img" aria-label={`Uncrystallised ${money(unc)}, in drawdown ${money(dd)}`} className="mt-3 flex h-3.5 gap-[2px]">
          {unc > 0.5 && <span className="rounded-l-[3px]" style={{ flex: `${unc} 1 0`, background: BLUE, borderTopRightRadius: dd > 0.5 ? 0 : 3, borderBottomRightRadius: dd > 0.5 ? 0 : 3 }} />}
          {dd > 0.5 && <span className="rounded-r-[3px]" style={{ flex: `${dd} 1 0`, background: ORANGE, borderTopLeftRadius: unc > 0.5 ? 0 : 3, borderBottomLeftRadius: unc > 0.5 ? 0 : 3 }} />}
        </div>
      )}
      <div className="mt-2.5 grid grid-cols-3 gap-2.5 tabular-nums">
        <div><p className={kText}><span className="mr-[5px] inline-block size-2 rounded-[2px]" style={{ background: BLUE }} />Uncrystallised</p><p className={`${vText} text-[15px]`}>{money(unc)}</p></div>
        <div><p className={kText}><span className="mr-[5px] inline-block size-2 rounded-[2px]" style={{ background: ORANGE }} />In drawdown</p><p className={`${vText} text-[15px]`}>{money(dd)}</p></div>
        <div>
          <p className={kText}>Tax-free cash taken</p>
          <p className={`${vText} text-[15px]`}>{!tfc ? 'None' : tfc.firstYear === tfc.lastYear ? `${money(tfc.amount)} in ${taxYearLabel(tfc.firstYear)}` : `${money(tfc.amount)}, ${taxYearLabel(tfc.firstYear)} to ${taxYearLabel(tfc.lastYear)}`}</p>
        </div>
      </div>
      <div className="mt-2">
        <Line k="Income drawn this year" v={income > 0.5 ? (parts.length > 1 ? `${money(income)}: ${parts.map(([v, k]) => `${money(v)} ${k}`).join(', ')}` : `${money(income)}${parts.length === 1 && parts[0][1] !== 'drawdown' ? ` (${parts[0][1]})` : ''}`) : money(0)} />
        {drawn && drawn.taxFree > 0.5 && <Line k="Tax-free cash this year" v={money(drawn.taxFree)} />}
        {moves.map((t) => {
          const note = t.direction === 'out' ? transferCostNote(t, money) : t.monthsOutOfMarket > 0 ? `${t.monthsOutOfMarket} month${t.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : undefined;
          return <Line key={`${t.eventId}:${t.direction}`} k={<>{t.direction === 'in' ? `Transferred in from ${t.otherLabel}` : `Transferred out to ${t.otherLabel}`}{note && <span className="block text-[11px] text-[#6B7280]">{note}</span>}</>} v={t.direction === 'in' ? `+${money(t.arrives)}` : `−${money(t.gross)}`} />;
        })}
        <Line k="Paid in this year" v={money(a.contributions)} />
        <Line k="Growth this year" v={signed(a.growth - a.charges, money)} />
        <Line k="Minimum pension age" v={minimum} />
        <Line k={`If ${who} died this year`} v={death} last />
      </div>
      {tfc == null && <p className={`${kText} mt-1.5`}>Tax-free cash taken before {taxYearLabel(ctx.firstYear)} counts in the lump sum allowance used above, not here.</p>}
    </div>
  );
}

function StatePensionBox({ ctx, py }: { ctx: DrillContext; py: PersonYear }) {
  const { year } = ctx;
  const sp = py.statePension;
  if (!sp) {
    return (
      <div className={subBox}>
        <p className="text-[13px] font-semibold">State Pension</p>
        <p className={`${kText} mt-2`}>No State Pension recorded: add it on Pensions.</p>
      </div>
    );
  }
  const today = formatPounds(sp.annual / year.cpiIndex);
  const full = !sp.fromForecast && sp.qualifyingYears != null && sp.qualifyingYears >= sp.fullRateYears;
  const startYear = sp.start ? Number(sp.start.slice(0, 4)) - (sp.start.slice(5) < '04-06' ? 1 : 0) : null;
  const at = sp.startAge != null ? `, at ${sp.startAge}` : '';
  const when = startYear == null ? 'Already being paid'
    : startYear < year.year ? `Paid since ${taxYearLabel(startYear)}${at}`
      : startYear === year.year ? `From this year, ${longDate(sp.start!)}${at}`
        : startYear === year.year + 1 ? `From next year, ${taxYearLabel(startYear)}${at}`
          : `From ${taxYearLabel(startYear)}${at}`;
  return (
    <div className={subBox} role="group" aria-label="State Pension">
      <p className="text-[13px] font-semibold">State Pension</p>
      {sp.qualifyingYears != null ? (
        <>
          <div className="mt-2 flex justify-between text-xs text-[#4B5563]"><span>Qualifying years</span><span className="tabular-nums">{sp.qualifyingYears} of {sp.fullRateYears}</span></div>
          <div className="mt-[5px]"><Track share={sp.qualifyingYears / sp.fullRateYears} fill={GREEN} height="h-1.5" /></div>
        </>
      ) : <p className={`${kText} mt-2`}>From the forecast entered</p>}
      <p className="mt-2 text-[13px] tabular-nums">{sp.annual > 0 ? `${full ? 'Full rate: ' : ''}${today} a year in today’s money` : 'Nothing: fewer than the years needed'}</p>
      <p className={`${kText} mt-0.5`}>{when}</p>
    </div>
  );
}

function AllowanceBox({ ctx, py }: { ctx: DrillContext; py: PersonYear }) {
  const { money, settings } = ctx;
  const aa = py.annualAllowance;
  const input = aa?.input ?? 0;
  if (py.mpaa) {
    const limit = Number(settings['pensions.moneyPurchaseAnnualAllowance'] ?? 0);
    const since = py.mpaa.how === 'before the projection' ? `since ${longDate(py.mpaa.triggeredOn)}, before the projection` : `since ${py.mpaa.how} in ${taxYearLabel(Number(py.mpaa.triggeredOn.slice(0, 4)))}`;
    return (
      <div className={subBox} role="group" aria-label="Annual allowance">
        <p className="text-[13px] font-semibold">Annual allowance</p>
        <div className="mt-2 flex justify-between text-xs text-[#4B5563]"><span>MPAA used</span><span className="tabular-nums">{money(input)} of {money(limit)}</span></div>
        <div className="mt-[5px]"><Track share={limit ? input / limit : 0} fill={BLUE} height="h-1.5" /></div>
        <p className="mt-2 text-xs leading-[1.45] text-[#4B5563]">The money purchase annual allowance has applied {since}. No carry forward.</p>
      </div>
    );
  }
  const limit = aa?.limit ?? Number(settings['pensions.annualAllowance'] ?? 0);
  return (
    <div className={subBox} role="group" aria-label="Annual allowance">
      <p className="text-[13px] font-semibold">Annual allowance</p>
      <div className="mt-2 flex justify-between text-xs text-[#4B5563]"><span>Used</span><span className="tabular-nums">{money(input)} of {money(limit)}</span></div>
      <div className="mt-[5px]"><Track share={limit ? input / limit : 0} fill={BLUE} height="h-1.5" /></div>
      <p className="mt-2 text-xs leading-[1.45] text-[#4B5563]">
        {aa ? `${aa.taperReduction > 0 ? `Tapered by ${money(aa.taperReduction)}. ` : ''}${aa.carryForwardAvailable > 0 ? `${money(aa.carryForwardAvailable)} carry forward from the last three years.` : 'No carry forward available.'}${aa.excess > 0 ? ` ${money(aa.excess)} over: an annual allowance charge.` : ''}` : 'Nothing paid in this year. The money purchase annual allowance doesn’t apply.'}
      </p>
    </div>
  );
}
