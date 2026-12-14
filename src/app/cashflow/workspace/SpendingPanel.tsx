import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  OUTGOING_CATEGORY_LABELS, taxYearLabel,
  type Outgoing, type OutgoingSave, type Person, type Projection, type Scenario, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { Button, buttonStyles, ConfirmDialog, DataTable, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, Td, Th, Tr, ViewSwitch } from '../../kit';
import { formatPounds } from '../../format';
import { SpendingChanges } from '../components/SpendingChanges';
import { SpendingForm } from '../components/SpendingForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useViewPreference } from '../hooks/useViewPreference';
import { repaymentOutgoings } from '../liabilities';
import { premiumsInYear } from '../protection';
import {
  SPENDING_KIND_LABELS, changeText, risesText, spendingChanges, spendingFigures, spendingGroups, spendingSub, spendingTags, spendingTimeline, spendingValue,
  whenText, yearlyAmount,
} from '../spending';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included. */
  people: Person[];
  outgoings: Outgoing[];
  scenario: Scenario;
  scenarios: Scenario[];
  /** Every scenario's events. */
  events: ScenarioEvent[];
  /** The open scenario's projection: its years, ages, deaths and retirement. */
  projection: Projection | null;
  /** The Add spending page. */
  addPath: string;
  /** Opens this record's panel straight away (`?item=`, e.g. after the Add page saves). */
  initialOpen?: string | null;
  /** Shown at the top, e.g. a difference the Add page couldn't save. */
  notice?: string | null;
  reload: () => void;
}

const FORM_ID = 'spending-form';
const TITLE_ID = 'spending-title';
const ESSENTIAL = '#257DE0';
const DISCRETIONARY = '#F47230';
const TILE = 'rounded-xl border border-line px-4 py-[13px]';

/**
 * The Spending page (FAT-100; boards Spending and FactSpending): what the household spends, in today's money, as Cards
 * (essential, then discretionary), a Table or a Visual. A record opens in the panel beside the list, with what's
 * different in each scenario under its form. Adding is on its own page. The figures are the open scenario's.
 */
export function SpendingPanel({
  caseId, clientId, caseStartTaxYear, people, outgoings, scenario, scenarios, events, projection, addPath, initialOpen = null, notice = null, reload,
}: Props) {
  const repo = useRepository();
  const [view, setView] = useViewPreference('facts.spending', ['cards', 'table', 'visual'], 'cards');
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [deleting, setDeleting] = useState<Outgoing | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = useMemo(() => people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath), [people]);
  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);

  const timeline = useMemo(() => spendingTimeline(projection, clients, caseStartTaxYear), [projection, clients, caseStartTaxYear]);
  const changes = useMemo(() => spendingChanges(events, scenario.id), [events, scenario.id]);
  const figures = useMemo(() => spendingFigures(outgoings, changes, timeline), [outgoings, changes, timeline]);
  // FAT-102: the debts' repayments this year, made from Liabilities (Auto outgoings): beside the categories, not in the totals
  const debtNow = useMemo(() => {
    const y = projection?.years.find((x) => x.year === figures.firstYear);
    return y ? repaymentOutgoings(y, people, []).reduce((t, o) => t + o.amount, 0) : 0;
  }, [projection, figures.firstYear, people]);
  // FAT-104: the protection premiums this year, from the Protection tab (Auto outgoings), beside them
  const premiumsNow = premiumsInYear(projection?.years.find((x) => x.year === figures.firstYear));
  const groups = spendingGroups(outgoings);
  const ordered = groups.flatMap((g) => g.items);
  const current = open ? outgoings.find((o) => o.id === open) ?? null : null;
  const panelOpen = current !== null;
  const years = timeline.years.length > 1 ? timeline.years : Array.from({ length: 50 }, (_, i) => caseStartTaxYear + i); // not-config: tax years offered without a projection

  const select = (id: string) => { setActionError(null); setOpen(id); };
  const close = () => setOpen(null);
  const done = () => { reload(); close(); };
  const save = (id: string) => async (v: OutgoingSave) => { await repo.outgoings.save(id, v); };
  async function saveEvent(id: string | null, v: ScenarioEventSave) { await repo.scenarioEvents.save(id, v); reload(); }
  async function deleteEvent(id: string) { await repo.scenarioEvents.delete(id); reload(); }
  async function remove(o: Outgoing) {
    setActionError(null);
    try {
      await repo.outgoings.delete(o.id);
      close();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const share = figures.now > 0 ? Math.round((figures.essentialNow / figures.now) * 100) : 0; // not-config: a percentage
  const max = Math.max(1, ...figures.years.map((y) => y.essential + y.discretionary));
  const maxCat = Math.max(1, debtNow, premiumsNow, ...figures.byCategory.map((c) => c.amount));
  const axis = [
    { year: figures.firstYear, label: String(figures.firstYear) },
    ...(figures.retirementYear != null ? [{ year: figures.retirementYear, label: `${figures.retirementYear} retire` }] : []),
    { year: timeline.years[timeline.years.length - 1], label: String(timeline.years[timeline.years.length - 1]) },
  ].filter((a, i, all) => all.findIndex((b) => b.year === a.year) === i);

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Spending"
        description="What the household spends, today’s money. Mortgage payments, contributions and premiums come from their own tabs."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <ViewSwitch label="View" value={view} onChange={setView} />
            {clients.length > 0
              ? <Link to={addPath} className={buttonStyles({})}>Add spending</Link>
              : <Button disabled title="Add the clients under People first">Add spending</Button>}
          </>
        )}
      />
      {notice && <InlineError className="mb-4">{notice}</InlineError>}
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {outgoings.length === 0 ? (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length
            ? 'No spending added yet. Add what the household spends each year, purchases that repeat every few years, one-off costs and gifts.'
            : 'Add the clients under People first.'}
        </p>
      ) : (
        <div className="mb-[18px] grid gap-3 sm:grid-cols-3">
          <div className={TILE}>
            <p className="text-xs text-ink-muted">Spending now</p>
            <p className="mt-1 text-[21px] font-semibold tabular-nums text-ink">{formatPounds(figures.now)} a year</p>
          </div>
          <div className={TILE}>
            <p className="text-xs text-ink-muted">Essential</p>
            <p className="mt-1 text-[21px] font-semibold tabular-nums text-ink">{formatPounds(figures.essentialNow)} <span className="text-[13px] font-normal text-ink-muted">{share}%</span></p>
          </div>
          <div className={TILE}>
            <p className="text-xs text-ink-muted">{figures.retirementYear != null ? `In retirement, from ${figures.retirementYear}` : 'In retirement'}</p>
            <p className="mt-1 text-[21px] font-semibold tabular-nums text-ink">
              {figures.inRetirement != null ? `${formatPounds(figures.inRetirement)} a year` : <span className="text-[15px] font-normal text-ink-muted">Already retired</span>}
            </p>
          </div>
        </div>
      )}

      {view === 'cards' && groups.map((g) => (
        <RecordGroup key={g.name} title={g.name} total={`${formatPounds(g.total)} a year`}>
          {g.items.map((o) => (
            <RecordRow
              key={o.id} label={`Open ${o.description}`} title={o.description} sub={spendingSub(o, people)} tags={spendingTags(o, people)} value={spendingValue(o)}
              onSelect={() => select(o.id)} selected={open === o.id}
            />
          ))}
        </RecordGroup>
      ))}

      {view === 'table' && ordered.length > 0 && (
        <DataTable aria-label="Spending" className="min-w-[900px]">
          <thead>
            <tr><Th>Item</Th><Th>Category</Th><Th>Type</Th><Th num>A year</Th><Th>When</Th><Th>Changes</Th><Th>Rises with</Th></tr>
          </thead>
          <tbody>
            {ordered.map((o) => (
              <Tr key={o.id} selected={open === o.id}>
                <Td className="font-medium text-ink">
                  <button type="button" onClick={() => select(o.id)} aria-label={`Open ${o.description}`} className="text-left hover:underline">{o.description}</button>
                </Td>
                <Td>{OUTGOING_CATEGORY_LABELS[o.category]}</Td>
                <Td>{o.isEssential ? 'Essential' : 'Discretionary'}</Td>
                <Td num>{o.frequency === 'once' ? formatPounds(o.amount) : formatPounds(yearlyAmount(o))}</Td>
                <Td>{whenText(o, people)}</Td>
                <Td className="text-ink-2">{changeText(o, people)}</Td>
                <Td>{risesText(o)}</Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      {view === 'visual' && ordered.length > 0 && (
        <div className="flex flex-wrap gap-4">
          <section aria-label="Spending over time" className="min-w-0 flex-[2_1_560px] rounded-2xl border border-line px-5 py-4">
            <h2 className="text-[15px] font-semibold text-ink">Spending over time, today’s money</h2>
            <div className="my-2.5 flex gap-4 text-xs text-ink-2">
              <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: ESSENTIAL }} />Essential</span>
              <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: DISCRETIONARY }} />Discretionary</span>
            </div>
            <div
              role="img" aria-label={`Spending each year, essential and discretionary, ${taxYearLabel(figures.firstYear)} to ${taxYearLabel(timeline.years[timeline.years.length - 1])}`}
              className="flex h-[220px] items-end gap-0.5 border-b border-line-strong"
            >
              {figures.years.map((y) => (
                <div key={y.year} title={`${taxYearLabel(y.year)} · essential ${formatPounds(y.essential)} · discretionary ${formatPounds(y.discretionary)}`} className="flex h-full flex-1 flex-col justify-end">
                  <span className="block rounded-t-sm" style={{ height: `${(y.discretionary / max) * 100}%`, background: DISCRETIONARY }} />
                  <span className="mt-px block" style={{ height: `${(y.essential / max) * 100}%`, background: ESSENTIAL }} />
                </div>
              ))}
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-ink-muted">{axis.map((a) => <span key={a.year}>{a.label}</span>)}</div>
          </section>
          <section aria-label="By category" className="min-w-0 flex-[1_1_320px] rounded-2xl border border-line px-5 py-4">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">By category, this year</h2>
            {[...figures.byCategory.map((c) => ({ key: c.category, label: c.label, amount: c.amount })), ...(debtNow > 0 ? [{ key: 'debt', label: 'Debt repayment *', amount: debtNow }] : []), ...(premiumsNow > 0 ? [{ key: 'premiums', label: 'Insurance premiums *', amount: premiumsNow }] : [])].map((c) => (
              <div key={c.key} className="grid grid-cols-[130px_1fr_70px] items-center gap-2.5 py-[5px] text-[13px]">
                <span>{c.label}</span>
                <span className="h-2.5 rounded-[3px] bg-surface-sunken"><span className="block h-full rounded-[3px]" style={{ width: `${(c.amount / maxCat) * 100}%`, background: ESSENTIAL }} /></span>
                <span className="text-right tabular-nums">{formatPounds(c.amount)}</span>
              </div>
            ))}
            <p className="mt-2 text-xs text-ink-muted">{debtNow > 0 || premiumsNow > 0 ? '* From the Liabilities and Protection tabs.' : 'Debt repayments and insurance premiums come from the Liabilities and Protection tabs.'}</p>
          </section>
        </div>
      )}

      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={current ? `Spending · ${SPENDING_KIND_LABELS[current.kind]}` : 'Spending'}
        title={current ? `Edit: ${current.description}` : ''}
        typeLabel={current ? SPENDING_KIND_LABELS[current.kind] : undefined}
        saveLabel="Save changes"
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {current && (
          <>
            <SpendingForm
              key={current.id} formId={FORM_ID} label={`Edit ${current.description}`} caseId={caseId} clientId={clientId} kind={current.kind}
              clients={clients} people={people} years={years} record={current} onSave={save(current.id)} onDone={done}
            />
            <SpendingChanges
              key={`changes${current.id}`} scenarios={live} scenarioId={scenario.id} caseId={caseId} outgoing={current} years={years} events={events}
              onSave={saveEvent} onDelete={deleteEvent}
            />
          </>
        )}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.description ?? 'it'}?`}
        description={`It is removed from this case and every scenario in it${deleting && events.some((e) => e.outgoingId === deleting.id) ? ', with its differences in each scenario' : ''}. Clones of the case keep their own copy.`}
        confirmLabel="Delete spending"
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
