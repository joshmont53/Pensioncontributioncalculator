import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Bar, BarChart, ResponsiveContainer, XAxis } from 'recharts';
import type { Person } from '@calc/core/cashflow';
import { color, ErrorState, LoadingState } from '../../kit';
import { formatPounds, todayIso } from '../../format';
import { clientPath } from '../clients';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { useRepository } from '../data/RepositoryProvider';
import { useLoad } from '../hooks/useLoad';
import { bookSummary, clientProjections, greeting, needsAttention, recentlyOpened, type ClientProjection, type HomeData } from '../home';
import { chartRows, yearSummary } from '../projection';
import { scenarioPath } from '../scenarios';
import { SETTINGS_PATH } from '../settings';

// Home (FAT-156), laid out as in the mockup: white, with colourful cards. Every
// figure is the engine's or a count of the adviser's own records; the CRM cards
// (reviews, assets under management, revenue) are empty states until their data exists.

const TEAL = '#1F6670';
const eyebrow = 'text-xs font-semibold tracking-[.06em] uppercase';

/** Signed in, `/` shows this. */
export function HomeDashboard({ now = new Date() }: { now?: Date }) {
  const repo = useRepository();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const today = todayIso(now);

  // A few requests in all, however many clients; the projections run here, in the browser.
  const state = useLoad<HomeData>(async () => {
    const [clients, people, cases, scenarios, opens, profiles, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, bonds, subscriptionLots, contributions, studentLoans, outgoings, liabilities, protectionPolicies, otherAssets, events, overrides, funding, retirementAges] = await Promise.all([
      repo.clients.list(), repo.people.listAll(), repo.cases.listAll(), repo.scenarios.listAll(), repo.clientOpens.list(),
      repo.profiles.listAll(), repo.incomes.listAll(), repo.statePensions.listAll(), repo.dbPensions.listAll(), repo.annuities.listAll(), repo.dcPensions.listAll(), repo.cashAccounts.listAll(), repo.properties.listAll(), repo.investments.listAll(), repo.bonds.listAll(), repo.subscriptionLots.listAll(), repo.contributions.listAll(), repo.studentLoans.listAll(), repo.outgoings.listAll(), repo.liabilities.listAll(), repo.protectionPolicies.listAll(), repo.otherAssets.listAll(), repo.scenarioEvents.listAll(), repo.overrides.listAll(), repo.scenarioFunding.listAll(), repo.retirementAges.listAll(),
    ]);
    return { clients, people, cases, scenarios, opens, profiles, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, bonds, subscriptionLots, contributions, studentLoans, outgoings, liabilities, protectionPolicies, otherAssets, events, overrides, funding, retirementAges };
  }, [repo]);

  const derived = useMemo(() => {
    if (state.status !== 'ready') return null;
    const projections = clientProjections(state.data, today);
    return {
      projections,
      recent: recentlyOpened(state.data, projections, today),
      attention: needsAttention(projections),
      book: bookSummary(state.data),
    };
  }, [state, today]);

  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now).replace(',', '');

  return (
    <main className="flex min-h-full flex-col bg-surface px-6 py-8 font-app text-ink md:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">{greeting(now)}</h1>
      <p className="mt-1.5 mb-7 text-[15px] text-ink-muted">{date}</p>

      {state.status === 'loading' && <LoadingState />}
      {state.status === 'error' && <ErrorState message={state.error.message} onRetry={state.reload} />}
      {derived && state.status === 'ready' && (
        <div className="grid flex-1 gap-5 lg:grid-cols-3 lg:grid-rows-[minmax(420px,1.5fr)_minmax(240px,1fr)]">
          <RecentCard recent={derived.recent} people={state.data.people} />
          <AttentionCard attention={derived.attention} checked={derived.projections.length} />
          <ReviewsCard />
          <BookCard book={derived.book} />
          <QuickActions onNewClient={() => setCreating(true)} />
        </div>
      )}

      <ClientFormDialog
        open={creating}
        onOpenChange={setCreating}
        onSave={async (values) => {
          const created = await repo.clients.create(values);
          navigate(clientPath(created.id));
        }}
      />
    </main>
  );
}

function RecentCard({ recent, people }: { recent: ReturnType<typeof recentlyOpened>; people: Person[] }) {
  if (!recent) {
    return (
      <section aria-label="Recently opened" className="flex flex-col rounded-2xl bg-brand-soft p-6 lg:col-span-2">
        <p className={`${eyebrow} text-brand`}>Recently opened</p>
        <h2 className="mt-1.5 text-[22px] font-semibold">No client opened yet</h2>
        <p className="mt-1 text-sm text-ink-2">Open a client and their cash flow shows here, ready to pick up where you left off.</p>
        <Link to="/cash-flow" className="mt-4 w-fit rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-hover">Go to clients</Link>
      </section>
    );
  }
  const p = recent.projected;
  const years = p?.projection?.years ?? [];
  const first = years.length ? yearSummary(years[0], people.filter((x) => x.clientId === recent.client.id), 'nominal') : null;
  const href = p ? scenarioPath(p.caseRecord.id, p.scenario.id) : clientPath(recent.client.id);
  return (
    <section aria-label="Recently opened" className="flex flex-col rounded-2xl bg-brand-soft p-6 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className={`${eyebrow} text-brand`}>Recently opened</p>
          <h2 className="mt-1.5 text-[22px] font-semibold">{recent.client.name}</h2>
          <p className="mt-0.5 text-sm text-ink-2">{[recent.people, p?.caseRecord.name, p && `${p.scenario.name} scenario`].filter(Boolean).join(' · ')}</p>
        </div>
        <Link to={href} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-hover">
          {p ? 'Open cash flow' : 'Open client'}
        </Link>
      </div>
      {first && (
        <dl className="my-5 flex flex-wrap gap-8 tabular-nums">
          <Figure label={`Income ${first.label}`} value={formatPounds(first.gross)} />
          <Figure label="Tax and NI" value={formatPounds(first.tax)} />
          <Figure label="Net income" value={formatPounds(first.net)} />
        </dl>
      )}
      {p?.projection && years.length > 0 ? (
        <MiniChart projected={p} people={people.filter((x) => x.clientId === recent.client.id)} />
      ) : (
        <p className="mt-4 text-sm text-ink-2">{p?.error ? `The projection couldn’t be worked out: ${p.error}` : 'No case yet: add one to see the cash flow here.'}</p>
      )}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold">{value}</dd>
    </div>
  );
}

/** Net income and tax by year, as on the scenario's chart (same rows), without its controls. */
function MiniChart({ projected, people }: { projected: ClientProjection; people: Person[] }) {
  const rows = chartRows(projected.projection!, people, 'nominal');
  const range = `${rows[0].label} to ${rows[rows.length - 1].label}`;
  return (
    <div className="flex min-h-[190px] flex-1 flex-col rounded-xl bg-white px-4 pt-4 pb-2">
      <ul aria-label="Key" className="mb-2 flex gap-4 text-xs text-ink-2">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: color.seriesNet }} />Net income</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: color.seriesTax }} />Tax and NI</li>
      </ul>
      <div role="img" aria-label={`Income and tax by year, ${range}`} className="min-h-[150px] flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 24, bottom: 0, left: 24 }} barCategoryGap={1}>
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'rgba(0,0,0,0.1)' }} interval={Math.max(0, Math.ceil(rows.length / 6) - 1)} tick={{ fontSize: 11, fill: color.inkMuted }} />
            <Bar dataKey="net" stackId="cash" fill={color.seriesNet} isAnimationActive={false} />
            <Bar dataKey="tax" stackId="cash" fill={color.seriesTax} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function AttentionCard({ attention, checked }: { attention: ReturnType<typeof needsAttention>; checked: number }) {
  const shown = attention.slice(0, 4);
  return (
    <section aria-label="Needs attention" className="flex flex-col rounded-2xl bg-warn-soft p-6">
      <p className={`${eyebrow} text-warn`}>Needs attention</p>
      <h2 className="mt-1.5 mb-4 text-[22px] font-semibold">
        {attention.length === 0 ? 'Nothing to check' : attention.length === 1 ? '1 client' : `${attention.length} clients`}
      </h2>
      {attention.length === 0 ? (
        <p className="text-sm text-ink-2">
          {checked === 0 ? 'No client has a case yet.' : `The projections for ${checked === 1 ? 'your client' : `all ${checked} clients`} ran without warnings.`}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {shown.map(({ projected: p, issues }) => (
            <li key={p.client.id}>
              <Link to={scenarioPath(p.caseRecord.id, p.scenario.id)} className="block rounded-[10px] bg-white px-3.5 py-3 text-ink hover:ring-1 hover:ring-warn-line">
                <span className="block text-sm font-semibold">{p.client.name}</span>
                <span className="mt-0.5 block text-[13px] text-ink-2">
                  {issues[0]}
                  {issues.length > 1 && <span className="text-ink-muted"> · and {issues.length - 1} more</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link to="/cash-flow" className="mt-auto pt-4 text-sm font-medium text-warn hover:underline">
        {attention.length > shown.length ? `View all clients (${attention.length - shown.length} more to check)` : 'View all clients'}
      </Link>
    </section>
  );
}

function ReviewsCard() {
  return (
    <section aria-label="Reviews today" className="rounded-2xl p-6 text-white" style={{ background: TEAL }}>
      <p className={`${eyebrow} text-white/80`}>Reviews today</p>
      <h2 className="mt-1.5 mb-2.5 text-[22px] font-semibold">Not set up yet</h2>
      <p className="mb-4 text-sm leading-relaxed text-white/90">
        Review dates and meetings come with the client records. Once they’re added, today’s reviews show here with a link to each client.
      </p>
      <span className="inline-block rounded-lg border border-white/45 px-3 py-2 text-[13px]">Coming later</span>
    </section>
  );
}

function BookCard({ book }: { book: ReturnType<typeof bookSummary> }) {
  const parts = [`${book.active} active`, `${book.draft} draft ${book.draft === 1 ? 'case' : 'cases'}`, book.noCase ? `${book.noCase} with no case` : null].filter(Boolean);
  return (
    <section aria-label="Your book" className="rounded-2xl bg-info p-6 text-white">
      <p className={`${eyebrow} text-white/80`}>Your book</p>
      <h2 className="mt-1.5 mb-1 text-[22px] font-semibold tabular-nums">{book.clients === 1 ? '1 client' : `${book.clients} clients`}</h2>
      <p className="mb-4 text-sm text-white/90">{parts.join(', ')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Tile label="Assets under management" value="With assets, Phase 3" />
        <Tile label="Ongoing revenue" value="Not set up yet" />
      </div>
    </section>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] bg-white/12 p-3">
      <p className="text-xs text-white/80">{label}</p>
      <p className="mt-1 text-[15px] font-semibold">{value}</p>
    </div>
  );
}

function QuickActions({ onNewClient }: { onNewClient: () => void }) {
  const item = 'flex items-center justify-between rounded-[10px] border border-line px-3.5 py-3.5 text-sm font-medium text-ink hover:bg-surface-muted';
  const arrow = (c: ReactNode) => <span aria-hidden>{c}</span>;
  return (
    <section aria-label="Quick actions" className="rounded-2xl border border-line p-6">
      <p className={`${eyebrow} text-ink-muted`}>Quick actions</p>
      <div className="mt-3.5 flex flex-col gap-2.5">
        <button type="button" onClick={onNewClient} className={`${item} text-left`}>New client {arrow('+')}</button>
        <Link to="/cash-flow" className={item}>Find a client {arrow('→')}</Link>
        <Link to={SETTINGS_PATH} className={item}>Adviser settings {arrow('→')}</Link>
      </div>
    </section>
  );
}

