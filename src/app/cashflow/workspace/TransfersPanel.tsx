import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { taxYearLabel, type AssumptionOverride, type Person, type Scenario, type ScenarioEvent, type ScenarioEventSave } from '@calc/core/cashflow';
import { Button, ConfirmDialog, DataTable, FormDialog, InlineError, Notice, PageHeader, SegmentedControl, Td, Th, Tr, panelSpace } from '../../kit';
import { cn } from '../../components/ui/utils';
import { TransferDrawer } from '../components/TransferDrawer';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { useViewPreference } from '../hooks/useViewPreference';
import { sortScenarios } from '../scenarios';
import {
  copiedTo, copyCheck, happenTerms, scenarioTransfers, transferPlans, transferRows,
  type CasePlans, type TransferPlan, type TransferRow,
} from '../transferPage';

interface Props {
  caseId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included. */
  people: Person[];
  /** The open scenario: the page shows its transfers. */
  scenario: Scenario;
  /** The case's scenarios, archived included. */
  scenarios: Scenario[];
  /** Every scenario's plans. */
  plans: CasePlans;
  /** Every scenario's events. */
  events: ScenarioEvent[];
  overrides: AssumptionOverride[];
  /** The open scenario's projection: its warnings in a year, and the years it spans. */
  yearWarnings: (year: number) => readonly string[];
  span: { first: number; last: number };
  /** The clients' life events in the span, e.g. "Ann’s State Pension age 2041/42". */
  milestones: string[];
  /** Another scenario's Transfers page. */
  scenarioHref: (scenarioId: string) => string;
  /** Add asset (or Pensions) with a new plan in the scenario, coming back here from `from`. */
  newPlanHref: (from: TransferPlan) => string;
  /** Back from adding a new plan: open Add transfer with these. */
  initial?: { from: string | null; to: string | null } | null;
  /** The drawer opened from `initial` has closed: drop it from the address. */
  onInitialDone?: () => void;
  reload: () => void;
}

const TITLE_ID = 'transfers-title';
const TICKS = 4; // not-config: the board's four year labels under the timeline

/**
 * The Transfers page (FAT-189, board Transfers): one scenario's transfers between plans, following the scenario open
 * in the sidebar. A Flow or Table view, a timeline, and Add transfer; each transfer can be edited or copied to another
 * scenario. Each plan's own record lists its transfers too.
 */
export function TransfersPanel(props: Props) {
  const { caseId, caseStartTaxYear, people, scenario, plans: all, events, overrides, span, milestones, reload } = props;
  const repo = useRepository();
  const [stored, setStored] = useViewPreference('facts.transfers', ['cards', 'table'], 'cards');
  const view = stored === 'table' ? 'table' : 'flow';
  const [editing, setEditing] = useState<ScenarioEvent | 'new' | null>(props.initial ? 'new' : null);
  const [initial, setInitial] = useState(props.initial ?? null);
  const [deleting, setDeleting] = useState<TransferRow | null>(null);
  const [copying, setCopying] = useState<TransferRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const live = sortScenarios(props.scenarios.filter((s) => !s.archivedAt));
  const plans = transferPlans(all, scenario.id);
  const rows = transferRows(events, plans, people, scenario, props.yearWarnings);
  const drawerOpen = editing !== null;
  const editingRow = editing && editing !== 'new' ? rows.find((r) => r.event.id === editing.id) ?? null : null;
  const count = `${rows.length} transfer${rows.length === 1 ? '' : 's'} in ${scenario.name}`;
  const at = (year: number) => `${Math.min(100, Math.max(0, ((year - span.first) / Math.max(1, span.last - span.first)) * 100)).toFixed(1)}%`;
  const ticks = Array.from({ length: TICKS }, (_, i) => Math.round(span.first + ((span.last - span.first) * i) / (TICKS - 1)));

  async function save(id: string | null, values: ScenarioEventSave) {
    await repo.scenarioEvents.save(id, values);
    setNotice(null);
    reload();
  }
  async function remove(r: TransferRow) {
    setActionError(null);
    try {
      await repo.scenarioEvents.delete(r.event.id);
      setEditing(null);
      reload();
    } catch (err) {
      setActionError(toRepositoryError(err).message);
    }
  }
  function add() {
    setNotice(null);
    setInitial(null);
    setEditing('new');
  }
  function edit(r: TransferRow) {
    setNotice(null);
    setEditing(r.event);
  }
  const what = (r: TransferRow) => `${r.kind} from ${r.fromName} to ${r.toName} in ${r.when}`;
  const actions = (r: TransferRow, short = false) => (
    <span className="flex gap-3 text-[12.5px]">
      <button type="button" className="text-brand hover:underline" aria-label={`Edit: ${what(r)}`} onClick={() => edit(r)}>Edit</button>
      <button type="button" className="text-brand hover:underline" aria-label={`Copy to another scenario: ${what(r)}`} onClick={() => { setNotice(null); setCopying(r); }}>
        {short ? 'Copy' : 'Copy to another scenario'}
      </button>
    </span>
  );

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(drawerOpen)}>
      <PageHeader
        id={TITLE_ID}
        title={`Transfers in ${scenario.name}`}
        description="Moving money between plans. Unlike the other facts, transfers belong to one scenario: each scenario has its own list."
        actions={(
          <>
            <SegmentedControl label="View" value={view} onChange={(v) => setStored(v === 'table' ? 'table' : 'cards')} options={[{ value: 'flow', label: 'Flow' }, { value: 'table', label: 'Table' }]} />
            <Button onClick={add}>Add transfer</Button>
          </>
        )}
      />
      {notice && <Notice role="status" className="mb-4">{notice}</Notice>}
      {actionError && <InlineError className="mb-4">{actionError}</InlineError>}

      <div className="flex flex-wrap items-center gap-3.5 rounded-xl border border-line-soft bg-surface-muted px-3.5 py-2.5">
        <span className="text-xs font-semibold tracking-[.06em] text-ink-3 uppercase">Scenario</span>
        <nav aria-label="Scenario" className="flex flex-wrap gap-1">
          {live.map((s) => {
            const on = s.id === scenario.id;
            return (
              <Link
                key={s.id} to={props.scenarioHref(s.id)} aria-current={on ? 'page' : undefined}
                className={cn('rounded-lg border px-3 py-1.5 text-[13px]', on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-muted')}
              >
                {s.name} <span className="opacity-70">{scenarioTransfers(events, s.id).length}</span>
              </Link>
            );
          })}
        </nav>
        <span className="ml-auto text-[12.5px] text-ink-muted">Follows the scenario open in the sidebar. Changes here affect {scenario.name} only.</span>
      </div>

      <section aria-label="When" className="mt-4 rounded-[14px] border border-line px-5 pt-3.5 pb-2.5">
        <div className="flex justify-between gap-3 text-[13px]">
          <span className="font-semibold">{count}</span>
          {milestones.length > 0 && <span className="text-right text-ink-muted">{milestones.join(' · ')}</span>}
        </div>
        <div className="relative mt-2 h-[34px]">
          <div className="absolute inset-x-0 top-4 h-0.5 bg-line" />
          {rows.map((r) => (
            <span key={r.event.id} title={`${r.kind} · ${r.when}`} style={{ left: at(r.year) }}
              className="absolute top-[9px] -ml-2 size-4 rounded-full border-2 border-surface bg-brand shadow-[0_0_0_1px_var(--color-brand)]" />
          ))}
        </div>
        <div className="flex justify-between text-[11px] text-ink-muted tabular-nums">{ticks.map((y, i) => <span key={i}>{y}</span>)}</div>
      </section>

      {rows.length === 0 && (
        <p className="mt-4 text-sm text-ink-muted">No transfers in {scenario.name} yet. Add one to move money from one plan to another in a tax year.</p>
      )}

      {view === 'flow' && rows.map((r) => (
        <article key={r.event.id} aria-label={what(r)} className="mt-3">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(170px,230px)_minmax(0,1fr)] items-center gap-3">
            <div className="rounded-xl border border-line px-3.5 py-3">
              <p className="text-sm font-medium">{r.fromName}</p>
              <p className="mt-0.5 text-[12.5px] text-ink-muted tabular-nums">{r.fromMeta}</p>
            </div>
            <div className="text-center">
              <p className="text-[13px] font-semibold">{r.kind}</p>
              <div aria-hidden="true" className="my-1 flex items-center">
                <span className="h-0.5 flex-1 bg-brand" />
                <span className="size-0 border-y-[5px] border-l-8 border-y-transparent border-l-brand" />
              </div>
              <p className="text-[12.5px] text-ink-2 tabular-nums">{r.amount} · {r.when}</p>
            </div>
            <div className="rounded-xl border border-line px-3.5 py-3">
              <p className="flex flex-wrap items-baseline gap-2 text-sm font-medium">
                {r.toName}
                {r.newText && <span className="rounded-[5px] bg-brand-soft px-1.5 py-px text-[11px] font-medium text-brand">{r.newText}</span>}
              </p>
              <p className="mt-0.5 text-[12.5px] text-ink-muted tabular-nums">{r.toMeta}</p>
            </div>
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-3">
            <p className="text-[12.5px] text-ink-2 tabular-nums">
              Costs: {r.costs}{r.notes && ` · ${r.notes}`}
              {r.warnings.map((w) => <span key={w}> · <span className="text-warn">⚠ {w}</span></span>)}
            </p>
            {actions(r)}
          </div>
        </article>
      ))}

      {view === 'table' && rows.length > 0 && (
        <DataTable aria-label={count} className="min-w-[820px]" frameClassName="mt-3.5">
          <thead>
            <tr><Th>Tax year</Th><Th>From</Th><Th>To</Th><Th>Type</Th><Th>Amount</Th><Th>Costs</Th><Th>Notes</Th><Th><span className="sr-only">Actions</span></Th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.event.id}>
                <Td>{r.when}</Td><Td>{r.fromName}</Td><Td>{r.toName}</Td><Td>{r.kind}</Td><Td>{r.amount}</Td><Td>{r.costs}</Td>
                <Td>{[r.notes, ...r.warnings.map((w) => `⚠ ${w}`)].filter(Boolean).join(' · ')}</Td>
                <Td className="whitespace-nowrap">{actions(r, true)}</Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      <p className="mt-[18px] rounded-[10px] bg-surface-muted px-3.5 py-3 text-[13px] text-ink-2">
        Each scenario keeps its own transfers; duplicating a scenario copies them. Each plan’s own record lists its transfers too. In the year drill-down they show on both plans as “Transferred out to …” and “Transferred in from …”, with any charge and fee. Regular payments in are on Contributions, not here.
      </p>

      <TransferDrawer
        open={drawerOpen}
        onClose={() => {
          setEditing(null);
          if (initial) props.onInitialDone?.();
          setInitial(null);
        }}
        caseId={caseId}
        scenario={scenario}
        plans={plans}
        people={people}
        caseStartTaxYear={caseStartTaxYear}
        event={editingRow?.event ?? null}
        initial={initial ?? undefined}
        terms={(year) => happenTerms(year, overrides, caseId, scenario.id)}
        newPlanHref={props.newPlanHref}
        onSave={save}
        onDelete={editingRow ? () => setDeleting(editingRow) : undefined}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this transfer?"
        description={deleting ? `${what(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete transfer"
        onConfirm={() => deleting && remove(deleting)}
      />

      {copying && (
        <CopyDialog
          row={copying} from={scenario} scenarios={live.filter((s) => s.id !== scenario.id)} plans={all}
          onClose={() => setCopying(null)}
          onCopy={async (to) => {
            await repo.scenarioEvents.save(null, copiedTo(copying.event, to.id));
            setCopying(null);
            setNotice(`Copied to ${to.name}: ${what(copying)}.`);
            reload();
          }}
        />
      )}
    </section>
  );
}

/** "Copy to another scenario": the scenarios that have both plans; the others greyed, with the reason. */
function CopyDialog({ row, from, scenarios, plans, onClose, onCopy }: {
  row: TransferRow; from: Scenario; scenarios: Scenario[]; plans: CasePlans; onClose: () => void; onCopy: (to: Scenario) => Promise<void>;
}) {
  const checks = scenarios.map((s) => ({ s, c: copyCheck(row.event, plans, from, s) }));
  const [to, setTo] = useState<string | null>(checks.find((x) => x.c.ok)?.s.id ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = scenarios.find((s) => s.id === to);
    if (!target) {
      setError('Choose a scenario to copy it to');
      return;
    }
    setSaving(true);
    try {
      await onCopy(target);
    } catch (err) {
      setError(toRepositoryError(err).message);
      setSaving(false);
    }
  }

  return (
    <FormDialog
      open onOpenChange={(o) => !o && onClose()} title="Copy to another scenario" onSubmit={submit} saving={saving} submitLabel="Copy transfer"
      description={`${row.kind} from ${row.fromName} to ${row.toName}, ${row.amount}, in ${row.when}. The copy is separate: changing one doesn’t change the other.`}
    >
      {scenarios.length === 0 ? <p className="text-sm text-ink-muted">There’s no other scenario in this case yet.</p> : (
        <div role="group" aria-label="Scenario to copy it to" className="grid gap-1.5">
          {checks.map(({ s, c }) => (
            <button
              key={s.id} type="button" aria-pressed={to === s.id} aria-disabled={!c.ok || undefined} onClick={() => c.ok && setTo(s.id)}
              className={cn('flex justify-between gap-3 rounded-[10px] border px-2.5 py-2 text-left text-[13.5px]',
                to === s.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface', c.ok ? 'text-ink' : 'cursor-not-allowed text-ink-muted')}
            >
              <span className="font-medium">{s.name}</span>
              {!c.ok && <span className="max-w-[260px] text-right text-xs">{c.reason}</span>}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </FormDialog>
  );
}

/** The clients' milestones in the span, for the timeline: "Ann’s State Pension age 2041/42". */
export const milestoneText = (events: { year: number; text: string }[]) => events.map((e) => `${e.text} ${taxYearLabel(e.year)}`);
