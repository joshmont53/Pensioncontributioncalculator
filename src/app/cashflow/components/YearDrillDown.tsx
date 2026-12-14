import { useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { taxYearLabel, type Annuity, type DbPension, type IncomeWithDetails, type Liability, type Person, type ProjectionYear, type SubscriptionLot } from '@calc/core/cashflow';
import { agesText } from '../drilldown';
import { yearStatus } from '../yearSummary';
import { formatPounds } from '../../format';
import type { Basis } from '../projection';
import { Button, SegmentedControl, TabList } from '../../kit';
import { cn } from '../../components/ui/utils';
import { AssetsTab } from './drilldown/AssetsTab';
import { IncomeTab } from './drilldown/IncomeTab';
import { OutflowTab } from './drilldown/OutflowTab';
import { SummaryTab } from './drilldown/SummaryTab';
import type { DrillContext, PropertyFacts } from './drilldown/parts';

// The year drill-down (FAT-60; restyled to the DrillTabs board in FAT-190): the year, its status and the tabs. Each tab
// is its own file under drilldown/. Every figure comes from the engine's projection for the year.

type Tab = 'summary' | 'income' | 'outflow' | 'assets' | 'iht' | 'rates';
const TABS: { id: Tab; label: string; later?: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'income', label: 'Income detail' },
  { id: 'outflow', label: 'Outflow detail' },
  { id: 'assets', label: 'Assets & liabilities' },
  { id: 'iht', label: 'Inheritance', later: 'Estates and inheritance tax arrive in Phase 8.' },
  { id: 'rates', label: 'Rates & bands', later: 'The rates and bands used this year, and where each one came from, arrive later. Until then they’re on the Assumptions page.' },
];

const STATUS_TONE = { bad: 'bg-[#FCEBEB] text-[#A32D2D]', good: 'bg-brand-soft text-brand', plain: 'bg-surface-sunken text-ink-3' } as const;

interface Props {
  year: ProjectionYear;
  /** Living people, clients first. */
  people: Person[];
  incomes: IncomeWithDetails[];
  /** The schemes behind any DB pension rows (FAT-64). */
  dbPensions?: DbPension[];
  /** The annuities behind any annuity rows (FAT-65). */
  annuities?: Annuity[];
  /** The case's properties, to name a mortgage by what it's on (FAT-105). */
  properties?: readonly PropertyFacts[];
  /** The case's debts and VCT/EIS/SEIS subscriptions, for the Assets & liabilities panels (FAT-110). */
  liabilities?: readonly Liability[];
  subscriptionLots?: readonly SubscriptionLot[];
  /** Every projected year, for the commitments ahead and the policies that have ended (FAT-105). */
  years?: readonly ProjectionYear[];
  /** The year's settings, resolved for this case and scenario: the allowances the engine doesn't report (FAT-190). */
  settings?: Record<string, unknown>;
  scenarioName: string;
  basis: Basis;
  onBasisChange: (basis: Basis) => void;
  firstYear: number;
  onBack: () => void;
  /** Previous and next projected years, beside the title (FAT-154). */
  hasPrevious?: boolean;
  hasNext?: boolean;
  onStep?: (by: -1 | 1) => void;
  /** The scenario's Draw order page (FAT-116). */
  drawOrderHref?: string;
}

export function YearDrillDown({ year, people, incomes, dbPensions = [], annuities = [], properties = [], liabilities = [], subscriptionLots = [], years = [], settings = {}, scenarioName, basis, onBasisChange, firstYear, onBack, hasPrevious, hasNext, onStep, drawOrderHref }: Props) {
  const [tab, setTab] = useState<Tab>('summary');
  const k = basis === 'real' ? year.cpiIndex : 1;
  const clients = people.filter((p) => p.isClient);
  const ctx: DrillContext = {
    year, people, clients, settings, basis, firstYear, scenarioName, k,
    money: (v: number) => formatPounds(v / k),
    name: (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Unknown',
    avatarIndex: (id: string) => Math.max(0, clients.findIndex((c) => c.id === id)),
    dbPensions, annuities, years, liabilities, subscriptionLots, properties, drawOrderHref,
  };
  const status = yearStatus(year);
  const later = TABS.find((t) => t.id === tab)!;
  const stepClass = 'size-[30px] rounded-[7px] border border-line bg-white p-0';

  return (
    <div>
      <div className="flex flex-wrap items-start gap-4">
        <Button variant="secondary" onClick={onBack}>
          <ArrowLeft className="size-3.5" aria-hidden /> Back to cash flow
        </Button>
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {onStep && <Button variant="ghost" className={stepClass} aria-label="Previous year" disabled={!hasPrevious} onClick={() => onStep(-1)}><ChevronLeft className="size-4" aria-hidden /></Button>}
            <h1 className="text-[22px] font-semibold tabular-nums text-ink">{taxYearLabel(year.year)}</h1>
            {onStep && <Button variant="ghost" className={stepClass} aria-label="Next year" disabled={!hasNext} onClick={() => onStep(1)}><ChevronRight className="size-4" aria-hidden /></Button>}
            <span className={cn('rounded-md px-2 py-[3px] text-xs font-medium', STATUS_TONE[status.tone])}>{status.label}</span>
          </div>
          <p className="mt-1 text-sm text-ink-muted">{[scenarioName, agesText(year, people)].filter(Boolean).join(' · ')}</p>
          {basis === 'real' && (
            <p className="mt-1.5"><span className="rounded-full border border-brand-line bg-brand-soft px-2.5 py-0.5 text-[11px] text-brand">▼ Today’s money (inflation-adjusted to {taxYearLabel(firstYear)} prices)</span></p>
          )}
        </div>
        <SegmentedControl label="Money" className="ml-auto" value={basis} onChange={onBasisChange} options={[{ value: 'nominal', label: 'Nominal' }, { value: 'real', label: 'Today’s money' }]} />
      </div>

      <TabList label="Year detail" className="mt-5 mb-5" value={tab} onChange={setTab} tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} />

      {tab === 'summary' && <SummaryTab ctx={ctx} />}
      {tab === 'income' && <IncomeTab ctx={ctx} incomes={incomes} dbPensions={dbPensions} annuities={annuities} onOutflow={() => setTab('outflow')} />}
      {tab === 'outflow' && <OutflowTab ctx={ctx} properties={properties} years={years} />}
      {tab === 'assets' && <AssetsTab ctx={ctx} />}
      {later.later && (
        <div role="tabpanel" aria-label={later.label} className="rounded-xl border border-line bg-white px-5 py-8 text-center text-[13px] text-ink-muted">
          {later.later}
        </div>
      )}
    </div>
  );
}
