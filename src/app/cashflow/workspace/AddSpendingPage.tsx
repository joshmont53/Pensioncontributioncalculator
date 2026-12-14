import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  GIFT_TREATMENT_LABELS, OUTGOING_CATEGORY_LABELS, taxYearLabel,
  type Outgoing, type OutgoingSave, type Person, type Projection, type Scenario, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { Badge, Button, InlineError, StepPage, type Step } from '../../kit';
import { cn } from '../../components/ui/utils';
import { formatPounds } from '../../format';
import { SpendingChanges } from '../components/SpendingChanges';
import { SpendingForm } from '../components/SpendingForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import {
  QUICK_STARTS, QUICK_START_GROUPS, SPENDING_ELSEWHERE, SPENDING_KIND_LABELS, risesText, scheduleOf, spendingChanges, spendingFigures, spendingTimeline,
  whenText, whereItShows, type QuickStart,
} from '../spending';

type StepId = 'what' | 'details' | 'later' | 'check';
const STEPS: Step<StepId>[] = [
  { id: 'what', label: 'What it is' }, { id: 'details', label: 'Details' }, { id: 'later', label: 'Over time and scenarios' }, { id: 'check', label: 'Check and save' },
];
const ORDER: StepId[] = STEPS.map((s) => s.id);
const FORM_ID = 'add-spending-form';
/** The chip's group, as the board's. */
const CHIP: Record<QuickStart['group'], string> = { 'Every year': 'Regular', 'Every few years': 'Repeating', Once: 'One-off', Gifts: 'Gift' };
const ESSENTIAL = '#257DE0';
const DISCRETIONARY = '#F47230';
const GIFT = '#EE7FAC';

type Draft = { id: string; values: ScenarioEventSave };
const uuid = () => crypto.randomUUID();
const META = { ownerId: '', createdAt: '', updatedAt: '' };

export interface AddSpendingPageProps {
  caseId: string;
  clientId: string;
  clientName: string;
  caseName: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included. */
  people: Person[];
  outgoings: Outgoing[];
  scenario: Scenario;
  scenarios: Scenario[];
  events: ScenarioEvent[];
  projection: Projection | null;
  spendingPath: string;
  sectionPath: (key: 'liabilities' | 'stress-tests') => string;
  /** After "Save spending": open it on Spending, with `notice` if a difference didn't save. */
  onSaved: (id: string, notice: string | null) => void;
  reload: () => void;
}

/** The record the form's values would save, for the preview and the differences (before it's saved). */
function draftRecord(v: OutgoingSave, id: string): Outgoing {
  return {
    everyYears: null, startTaxYear: null, startAge: null, startAgePersonId: null, endTaxYear: null, endAge: null, endAgePersonId: null,
    escalationRate: null, survivorShare: null, personId: null, gift: null,
    ...v,
    steps: (v.steps ?? []).map((s) => ({ fromKind: s.fromKind, fromTaxYear: s.fromTaxYear ?? null, fromAge: s.fromAge ?? null, personId: s.personId ?? null, amount: s.amount })),
    gift: v.gift ? { recipientPersonId: v.gift.recipientPersonId ?? null, recipientName: v.gift.recipientName ?? null, treatment: v.gift.treatment } : null,
    id, ...META,
  } as Outgoing;
}

/**
 * The Add spending page (FAT-100, board AddSpending): pick a quick start, fill in what and when, then how it changes
 * over time and what's different in each scenario, then check and save. Nothing is saved before step 4: the
 * differences on step 3 are held here and saved after the item, with its id. The form stays mounted from step 2 on.
 */
export function AddSpendingPage(props: AddSpendingPageProps) {
  const { caseId, clientId, clientName, caseName, caseStartTaxYear, people, scenario } = props;
  const repo = useRepository();
  const [step, setStep] = useState<StepId>('what');
  const [quick, setQuick] = useState<QuickStart | null>(null);
  const [round, setRound] = useState(0);
  const [values, setValues] = useState<OutgoingSave | null>(null);
  const [live, setLive] = useState<OutgoingSave | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  // where a step goes once the form is checked: a ref, as the form's submit runs before a re-render
  const after = useRef<StepId>('later');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftId, setDraftId] = useState(uuid);

  const clients = useMemo(() => people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath), [people]);
  const liveScenarios = useMemo(() => props.scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder), [props.scenarios]);
  const timeline = useMemo(() => spendingTimeline(props.projection, clients, caseStartTaxYear), [props.projection, clients, caseStartTaxYear]);
  const years = timeline.years.length > 1 ? timeline.years : Array.from({ length: 50 }, (_, i) => caseStartTaxYear + i); // not-config: tax years offered without a projection
  const kind = quick?.kind ?? null;

  function start(q: QuickStart) {
    setQuick(q);
    setValues(null);
    setLive(null);
    setDrafts([]);
    setDraftId(uuid());
    setRound((n) => n + 1);
    setError(null);
    setStep('details');
  }
  function reset() {
    setQuick(null);
    setValues(null);
    setLive(null);
    setDrafts([]);
    setDraftId(uuid());
    setRound((n) => n + 1);
    setStep('what');
  }
  /** Leaving step 2 or 3 forward goes through the form: it checks the values, and stays put (or goes to the error) if they're wrong. */
  function go(to: StepId) {
    setError(null);
    const leaving = step === 'details' || step === 'later';
    if (leaving && ORDER.indexOf(to) > ORDER.indexOf(step)) {
      after.current = to;
      (document.getElementById(FORM_ID) as HTMLFormElement | null)?.requestSubmit();
      return;
    }
    setStep(to);
  }
  const canVisit = (id: StepId) => id === 'what' || (id === 'details' ? quick != null : id === 'later' ? live != null : values != null);

  const shown = values ?? live;
  const record = shown ? draftRecord(shown, draftId) : null;
  const draftEvents: ScenarioEvent[] = drafts.map((d) => ({
    personId: null, statePensionId: null, dbPensionId: null, dcPensionId: null, investmentId: null, propertyId: null, bondId: null, assetId: null, targetAssetId: null,
    triggerKind: null, triggerValue: null, sortOrder: 0, ...d.values, id: d.id, ...META,
  }) as ScenarioEvent);

  async function saveAll(again: boolean) {
    if (!values) return;
    setSaving(true);
    setError(null);
    let id: string;
    try {
      id = (await repo.outgoings.save(null, values)).id;
    } catch (e) {
      setError(toRepositoryError(e).message);
      setSaving(false);
      return;
    }
    // the item is saved: a difference that fails doesn't lose it
    const failed: string[] = [];
    for (const d of drafts) {
      try { await repo.scenarioEvents.save(null, { ...d.values, outgoingId: id } as ScenarioEventSave); } catch (e) { failed.push(toRepositoryError(e).message); }
    }
    setSaving(false);
    props.reload();
    if (failed.length) {
      props.onSaved(id, `The spending is saved; ${failed.length} ${failed.length === 1 ? 'difference' : 'differences'} didn’t save: ${failed[0]}`);
      return;
    }
    if (again) reset();
    else props.onSaved(id, null);
  }

  // the preview: this item's years in today's money, the household's spending now with it, and where it shows
  const ok = record != null && Number.isFinite(record.amount) && record.amount > 0;
  const changes = record ? spendingChanges(draftEvents, scenario.id) : [];
  const own = ok ? scheduleOf(record, changes, timeline) : new Map<number, number>();
  const bars = timeline.years.map((y) => ({ year: y, value: own.get(y) ?? 0 }));
  const max = Math.max(1, ...bars.map((b) => b.value));
  const total = bars.reduce((t, b) => t + b.value, 0);
  const nowWithout = spendingFigures(props.outgoings, spendingChanges(props.events, scenario.id), timeline).now;
  const first = bars[0]?.value ?? 0;
  const colour = kind === 'gift' ? GIFT : record?.isEssential ? ESSENTIAL : DISCRETIONARY;
  const per = record?.frequency === 'monthly' ? ' a month' : record?.kind === 'repeating' ? ` every ${record.everyYears ?? '?'} years` : record?.frequency === 'annual' ? ' a year' : '';
  const payer = record?.personId ? people.find((p) => p.id === record.personId)?.firstName ?? 'Joint' : 'Joint';
  const last = timeline.years[timeline.years.length - 1];

  const preview = quick && record ? (
    <>
      <div className="rounded-xl border border-line bg-surface p-3.5">
        <p className="text-xs text-ink-muted">{kind === 'gift' ? 'Gift' : record.isEssential ? 'Essential' : 'Discretionary'} · {payer}</p>
        <p className="mt-0.5 text-[15px] font-semibold text-ink">{record.description || quick.label}</p>
        <p className={cn('mt-1 text-xl font-semibold tabular-nums', ok ? 'text-ink' : 'text-danger')}>{ok ? `${formatPounds(record.amount)}${per}` : 'Amount needed'}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge>{OUTGOING_CATEGORY_LABELS[record.category]}</Badge>
          <Badge>{record.gift ? GIFT_TREATMENT_LABELS[record.gift.treatment] : `Rises with ${risesText(record)}`}</Badge>
        </div>
      </div>
      <h3 className="mt-4 text-[13px] font-semibold text-ink">Each year, in today’s money</h3>
      <div role="img" aria-label={`Spending on this item from ${bars[0]?.year} to ${last}, total ${formatPounds(total)}`} className="mt-2 flex h-[110px] items-end gap-px">
        {bars.map((b) => (
          <div key={b.year} title={`${taxYearLabel(b.year)} · ${formatPounds(b.value)}`} className="flex h-full flex-1 items-end">
            <span className="block w-full rounded-t-[2px]" style={{ height: `${(b.value / max) * 100}%`, minHeight: b.value > 0 ? 2 : 0, background: colour }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-ink-muted">
        <span>{bars[0]?.year}</span>
        {timeline.retirementYear != null && timeline.retirementYear > bars[0]?.year && timeline.retirementYear < last && <span>{timeline.retirementYear} retire</span>}
        <span>{last}</span>
      </div>
      <p className="mt-2 text-xs text-ink-muted">{props.projection ? 'Hover a bar for the year.' : 'The projection isn’t worked out yet, so only the first year shows.'}</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] tabular-nums">
        <div className="contents"><dt className="text-ink-muted">Spending in {taxYearLabel(timeline.years[0])}</dt><dd className="text-right text-ink">{formatPounds(nowWithout)} → {formatPounds(nowWithout + first)}</dd></div>
        <div className="contents"><dt className="text-ink-muted">Total over the plan</dt><dd className="text-right text-ink">{formatPounds(total)}</dd></div>
      </dl>
      <section aria-label="Where it will show" className="mt-4 border-t border-line pt-3">
        <h3 className="text-[13px] font-semibold text-ink">Where it will show</h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] text-ink-2">{whereItShows(record).map((w) => <li key={w}>{w}</li>)}</ul>
      </section>
    </>
  ) : <p className="text-sm text-ink-muted">Pick what it is to see it here.</p>;

  const checkGroups = values && record ? [
    {
      title: 'What', to: 'details' as StepId, rows: [
        { l: 'Description', v: record.description },
        { l: 'Category', v: OUTGOING_CATEGORY_LABELS[record.category] },
        { l: 'Type', v: record.isEssential ? 'Essential' : 'Discretionary' },
        { l: 'Paid by', v: payer },
        { l: record.kind === 'repeating' ? 'Amount each time' : 'Amount', v: `${formatPounds(record.amount)}${per}` },
      ],
    },
    { title: 'When', to: 'details' as StepId, rows: [{ l: 'When', v: whenText(record, people) }] },
    ...(record.gift ? [{
      title: 'Who gets it and inheritance tax', to: 'details' as StepId, rows: [
        { l: 'To', v: record.gift.recipientPersonId ? people.find((p) => p.id === record.gift!.recipientPersonId)?.firstName ?? '—' : record.gift.recipientName ?? '—' },
        { l: 'Treatment', v: GIFT_TREATMENT_LABELS[record.gift.treatment] },
      ],
    }] : []),
    ...(record.kind === 'regular' || record.kind === 'repeating' ? [{
      title: 'Changes over time', to: 'later' as StepId,
      rows: [{ l: 'Changes over time', v: record.steps.length ? record.steps.map((s) => `${s.fromKind === 'retirement' ? 'Retirement' : s.fromKind === 'tax_year' ? taxYearLabel(s.fromTaxYear ?? 0) : `Age ${s.fromAge}`}: ${formatPounds(s.amount)}`).join(' · ') : 'None' }],
    }] : []),
    {
      title: 'Inflation and deaths', to: 'later' as StepId, rows: [
        { l: 'Rises with', v: risesText(record) },
        ...(record.kind !== 'gift' ? [{ l: 'After a death, keep', v: record.survivorShare != null ? `${Math.round(record.survivorShare * 100)}%` : 'All of it' }] : []),
      ],
    },
  ] : [];

  const i = ORDER.indexOf(step);
  return (
    <StepPage
      crumb={{ label: 'Spending', to: props.spendingPath }}
      title="Add spending"
      description={`${clientName} · ${caseName}. Mortgage payments, contributions and premiums come from their own pages.`}
      steps={STEPS}
      current={step}
      onStep={go}
      canVisit={canVisit}
      onBack={i > 0 ? () => go(ORDER[i - 1]) : undefined}
      onNext={step === 'details' || step === 'later' ? () => go(ORDER[i + 1]) : undefined}
      nextLabel={step === 'later' ? 'Check and save' : 'Continue'}
      actions={step === 'check' ? (
        <>
          <Button onClick={() => saveAll(false)} disabled={saving}>{saving ? 'Saving…' : 'Save spending'}</Button>
          <Button variant="secondary" onClick={() => saveAll(true)} disabled={saving}>Save and add another</Button>
        </>
      ) : undefined}
      preview={preview}
    >
      {error && <InlineError className="mb-4">{error}</InlineError>}
      {step === 'what' && (
        <div>
          {QUICK_START_GROUPS.map((g) => (
            <section key={g} aria-label={g} className="mb-5">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">{g}</h2>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                {QUICK_STARTS.filter((q) => q.group === g).map((q) => (
                  <button
                    key={q.id} type="button" onClick={() => start(q)} aria-pressed={quick?.id === q.id}
                    className={cn(
                      'rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/30',
                      quick?.id === q.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-ink-muted',
                    )}
                  >
                    <span className="block text-sm font-medium text-ink">{q.label}</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">{q.desc}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <div className="flex flex-wrap gap-2.5">
            {SPENDING_ELSEWHERE.map((e) => (
              <Link key={e.label} to={props.sectionPath(e.section)} className="flex-[1_1_240px] rounded-[10px] border border-dashed border-line-strong px-3 py-2.5 text-ink hover:border-ink-muted">
                <span className="text-sm font-medium">{e.label} ↗</span>
                <span className="block text-[12.5px] text-ink-muted">{e.desc}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {quick && kind && (
        <div hidden={step !== 'details' && step !== 'later'}>
          {step === 'details' && (
            <div className="mb-2 flex items-center gap-2.5">
              <Badge tone="brand">{CHIP[quick.group]} · {quick.label}</Badge>
              <button type="button" onClick={() => setStep('what')} className="text-[13px] text-brand hover:underline">Change</button>
            </div>
          )}
          {step === 'later' && <p className="text-[13.5px] text-ink-2">How it changes over time, and anything different in a scenario.</p>}
          <SpendingForm
            key={round} formId={FORM_ID} label={`Add ${quick.label}`} caseId={caseId} clientId={clientId} kind={kind} clients={clients} people={people}
            years={years} retirementYear={timeline.retirementYear} preset={quick.preset} part={step === 'later' ? 'later' : 'details'}
            onSave={async (v) => { setValues(v); }} onDone={() => setStep(after.current)} onChange={setLive}
            onInvalid={(part) => setStep(part)}
          />
          {step === 'later' && record && (
            <SpendingChanges
              scenarios={liveScenarios} scenarioId={scenario.id} caseId={caseId} outgoing={record} years={years} events={draftEvents}
              onSave={async (id, v) => setDrafts((xs) => (id ? xs.map((x) => (x.id === id ? { id, values: v } : x)) : [...xs, { id: uuid(), values: v }]))}
              onDelete={async (id) => setDrafts((xs) => xs.filter((x) => x.id !== id))}
            />
          )}
        </div>
      )}
      {step === 'check' && values && (
        <section aria-label="Check and save" className="rounded-2xl border border-line px-5 py-4">
          <p className="pb-1 text-[13px] text-ink-muted">{SPENDING_KIND_LABELS[values.kind]}</p>
          {checkGroups.map((g) => (
            <div key={g.title} className="border-b border-line-soft py-3 last:border-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">{g.title}</h3>
                <button type="button" onClick={() => setStep(g.to)} aria-label={`Edit ${g.title}`} className="text-[13px] text-brand hover:underline">Edit</button>
              </div>
              <dl className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-4 gap-y-1 text-[13px] tabular-nums">
                {g.rows.map((r) => <div key={r.l} className="contents"><dt className="text-ink-muted">{r.l}</dt><dd className="text-ink">{r.v}</dd></div>)}
              </dl>
            </div>
          ))}
          <p className="pt-3 text-[13px] text-ink-2">
            {drafts.length ? `${drafts.length} ${drafts.length === 1 ? 'difference' : 'differences'} in scenarios` : 'No differences in scenarios yet: add them now or later from the record.'}
          </p>
        </section>
      )}
    </StepPage>
  );
}
