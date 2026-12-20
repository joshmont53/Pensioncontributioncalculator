import { useState } from 'react';
import {
  POLICY_TYPE_LABELS,
  type Income, type Liability, type Person, type PolicyType, type ProtectionPolicy, type ProtectionPolicySave, type Scenario, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, DataTable, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, SubCard, Td, Th, Tr, TypeTiles, ViewSwitch } from '../../kit';
import { ProtectionChanges } from '../components/ProtectionChanges';
import { ProtectionForm } from '../components/ProtectionForms';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useViewPreference } from '../hooks/useViewPreference';
import { liabilityTitle } from '../liabilities';
import {
  coverGaps, employerPaidNote, POLICY_COLOURS, policyCover, policyKind, policyLanes, policyLives, policyName, policySub, policyTerm, premiumsTotal, premiumText, TIMELINE_YEARS,
} from '../protection';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (a policy may name someone since archived). */
  people: Person[];
  policies: ProtectionPolicy[];
  /** The case's incomes: a policy can be through a job. */
  incomes: Income[];
  /** The case's debts: decreasing cover can fall with a mortgage. */
  liabilities: Liability[];
  /** The case's properties, for the mortgages' names. */
  properties: { id: string; name: string }[];
  scenario: Scenario;
  scenarios: Scenario[];
  events: ScenarioEvent[];
  reload: () => void;
}

const FORM_ID = 'protection-form';
const TITLE_ID = 'protection-title';
const YEARS_OFFERED = 50; // not-config: tax years offered for a change
const TICKS = 4; // not-config(not a tax figure): the board's five year marks, four spans
/** The add tiles, as the FactProtection board. */
const TILES: { value: PolicyType; label: string; description: string }[] = [
  { value: 'life', label: POLICY_TYPE_LABELS.life, description: 'Level, decreasing or whole of life' },
  { value: 'family_income_benefit', label: POLICY_TYPE_LABELS.family_income_benefit, description: 'An income to a set date' },
  { value: 'critical_illness', label: POLICY_TYPE_LABELS.critical_illness, description: 'A lump sum on diagnosis' },
  { value: 'income_protection', label: POLICY_TYPE_LABELS.income_protection, description: 'Replaces pay while off work' },
];
const IN_TRUST = { color: '#1D4E3A', background: '#E8F2EC' };
const NOT_IN_TRUST = { color: '#4B5563', background: '#F3F4F6' };

/**
 * The Protection page (FAT-104; boards Protection and FactProtection): life cover, family income benefit, critical
 * illness and income protection, as Cards (the policies list), a Table or a Timeline. Premiums are paid from cash
 * while a policy is in force, and show on Spending as Auto outgoings. Payouts and "If something happened" arrive in
 * Phase 8. A record opens in the panel beside the list; life cover's changes in each scenario sit under its form.
 */
export function ProtectionPanel({ caseId, clientId, caseStartTaxYear, people, policies, incomes, liabilities, properties, scenario, scenarios, events, reload }: Props) {
  const repo = useRepository();
  const [view, setView] = useViewPreference('facts.protection', ['cards', 'table', 'visual'], 'cards');
  const [open, setOpen] = useState<string | null>(null);
  // false: not adding; null: adding, no type picked yet
  const [adding, setAdding] = useState<PolicyType | null | false>(false);
  const [deleting, setDeleting] = useState<ProtectionPolicy | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const current = open ? policies.find((p) => p.id === open) ?? null : null;
  const panelOpen = adding !== false || current !== null;
  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const years = Array.from({ length: YEARS_OFFERED }, (_, i) => caseStartTaxYear + i);
  const mortgages = liabilities.filter((l) => l.category === 'mortgage').map((l) => ({ id: l.id, name: liabilityTitle(l, properties) }));
  // cover through a job ends with it (FAT-198): a job with a set last tax year ends on 5 April after it
  const jobEnds = new Map(incomes.filter((i) => i.incomeType === 'employment' && i.endTaxYear != null && !i.endAtRetirement).map((i) => [i.id, i.endTaxYear! + 1]));
  const lanes = policyLanes(policies, people, caseStartTaxYear, jobEnds);
  const gaps = coverGaps(policies, clients);
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => caseStartTaxYear + (i * TIMELINE_YEARS) / TICKS);

  function select(id: string) {
    setActionError(null);
    setAdding(false);
    setOpen(id);
  }
  function close() {
    setAdding(false);
    setOpen(null);
  }
  const done = () => { reload(); close(); };
  const save = (id: string | null) => async (v: ProtectionPolicySave) => { await repo.protectionPolicies.save(id, v); };
  async function saveEvent(id: string | null, v: ScenarioEventSave) { await repo.scenarioEvents.save(id, v); reload(); }
  async function deleteEvent(id: string) { await repo.scenarioEvents.delete(id); reload(); }
  async function remove(p: ProtectionPolicy) {
    setActionError(null);
    try {
      await repo.protectionPolicies.delete(p.id);
      close();
      reload();
    } catch (err) {
      setActionError(toRepositoryError(err).message);
    }
  }

  const form = (type: PolicyType, record: ProtectionPolicy | null) => (
    <ProtectionForm
      key={record?.id ?? `new-${type}`} formId={FORM_ID} label={record ? `Edit ${policyName(record, people)}` : `Add ${POLICY_TYPE_LABELS[type].toLowerCase()}`}
      caseId={caseId} clientId={clientId} type={type} incomes={incomes} mortgages={mortgages}
      // a policy may cover someone since archived: keep them on its own form
      clients={record ? people.filter((p) => clients.includes(p) || record.lives.includes(p.id)) : clients}
      record={record} onSave={save(record?.id ?? null)} onDone={done}
    />
  );
  const claims = (
    <SubCard
      title="Claims to test, in each scenario" addLabel="Add claim" onAdd={() => {}} addDisabled
      note="Usually tested as a stress test; a scenario can assume a claim too." items={[]} empty="Claims arrive in Phase 8, with the payouts."
    />
  );
  const laterNote = (type: PolicyType) => (type === 'life'
    ? 'Once it’s saved, add here: changes in each scenario.'
    : type === 'critical_illness' ? 'Once it’s saved, add here: claims to test, in each scenario.' : null);
  const title = current ? policyName(current, people) : '';
  const trustBadge = (p: ProtectionPolicy) => (
    <span className="rounded-md px-2 py-[3px] text-xs" style={p.inTrust ? IN_TRUST : NOT_IN_TRUST}>{p.inTrust ? 'In trust' : 'Not in trust'}</span>
  );

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Protection"
        description="Premiums go into spending automatically, unless an employer pays them. Payouts happen in the year of the death or claim."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <ViewSwitch label="View" value={view} onChange={setView} labels={{ visual: 'Timeline' }} />
            <Button
              onClick={() => { setOpen(null); setActionError(null); setAdding(null); }}
              disabled={clients.length === 0} title={clients.length === 0 ? 'Add the clients under People first' : undefined}
            >
              Add policy
            </Button>
          </>
        )}
      />
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {policies.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length ? 'No policies added yet. Add each life cover, family income benefit, critical illness and income protection policy.' : 'Add the clients under People first.'}
        </p>
      )}

      {view === 'cards' && policies.length > 0 && (
        <RecordGroup title="Policies" total={premiumsTotal(policies)}>
          {policies.map((p) => {
            const name = policyName(p, people);
            return (
              <RecordRow
                key={p.id} label={`Open ${name}`} title={name} sub={policySub(p, people)} tags={[premiumText(p)]} value={policyCover(p)}
                onSelect={() => select(p.id)} selected={open === p.id}
              />
            );
          })}
        </RecordGroup>
      )}

      {view === 'table' && policies.length > 0 && (
        <DataTable aria-label="Policies" className="min-w-[760px]">
          <thead>
            <tr><Th>Policy</Th><Th>Lives</Th><Th>Cover</Th><Th>Term</Th><Th>Premium</Th><Th>Trust</Th></tr>
          </thead>
          <tbody>
            {policies.map((p) => (
              <Tr key={p.id} selected={open === p.id}>
                <Td className="font-medium text-ink">
                  <button type="button" onClick={() => select(p.id)} aria-label={`Open ${policyName(p, people)}`} className="text-left hover:underline">{policyKind(p)}</button>
                </Td>
                <Td>{policyLives(p, people)}</Td>
                <Td className="font-semibold text-ink tabular-nums">{policyCover(p)}</Td>
                <Td>{policyTerm(p)}</Td>
                <Td className="tabular-nums">{premiumText(p)}</Td>
                <Td>{trustBadge(p)}</Td>
              </Tr>
            ))}
            <tr className="font-semibold text-ink">
              <td colSpan={4} className="border-t border-line px-4 py-3">Premiums, total</td>
              <td className="border-t border-line px-4 py-3 tabular-nums">
                {premiumsTotal(policies)}
                {employerPaidNote(policies, people) && <span className="font-normal text-ink-muted"> {employerPaidNote(policies, people)}</span>}
              </td>
              <td className="border-t border-line" />
            </tr>
          </tbody>
        </DataTable>
      )}

      {view === 'visual' && policies.length > 0 && (
        <section aria-label="Timeline" className="rounded-xl border border-line px-[18px] py-4">
          <p className="mb-3 text-[13px] text-ink-muted">When each policy is in force, and how its cover changes. Height shows the cover.</p>
          <div className="mb-1 grid grid-cols-[200px_1fr] gap-3 text-[11px] tabular-nums text-ink-muted">
            <span />
            <span className="relative h-3.5">
              {ticks.map((y, i) => <span key={y} className="absolute -translate-x-1/2" style={{ left: `${(i / TICKS) * 100}%` }}>{y}</span>)}
            </span>
          </div>
          {lanes.map((l) => (
            <div key={l.id} className="grid grid-cols-[200px_1fr] items-end gap-3 border-t border-line-soft py-2.5">
              <span className="text-[13px] font-medium text-ink">{l.kind}<span className="block text-xs font-normal tabular-nums text-ink-muted">{l.sub}</span></span>
              <span className="relative h-11" style={{ background: 'repeating-linear-gradient(90deg, transparent 0 calc(25% - 1px), #F0F1F3 calc(25% - 1px) 25%)' }}>
                <span
                  role="img" aria-label={l.title} title={l.title} className="absolute bottom-0 rounded-[2px]"
                  style={{ left: `${l.x * 100}%`, width: `${l.width * 100}%`, height: `${l.height * 100}%`, background: l.colour, clipPath: l.falling ? 'polygon(0 0, 100% 100%, 0 100%)' : 'none' }}
                />
                <span className="absolute bottom-0.5 whitespace-nowrap text-[11px] tabular-nums text-ink-2" style={{ left: `calc(${(l.x + l.width) * 100}% + 6px)` }}>{l.end}</span>
              </span>
            </div>
          ))}
          <div className="mt-2.5 flex flex-wrap gap-3.5 text-xs text-ink-2">
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: POLICY_COLOURS.life }} />Life cover</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: POLICY_COLOURS.income_protection }} />Income protection</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: POLICY_COLOURS.critical_illness }} />Critical illness</span>
            {gaps.map((g) => <span key={g}>{g}</span>)}
          </div>
        </section>
      )}

      {policies.length > 0 && (
        <section aria-label="If something happened" className="mt-[18px] rounded-2xl border border-line px-5 py-4">
          <h2 className="text-base font-semibold text-ink">If something happened this year</h2>
          <p className="mt-1 text-[13px] text-ink-muted">Runs each event as a stress test on Base, with the policies paying out.</p>
          <p className="mt-3 text-sm font-medium text-ink">Arrives in Phase 8, with the payouts.</p>
        </section>
      )}

      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={current ? `Protection · ${POLICY_TYPE_LABELS[current.policyType]}` : 'Protection'}
        title={current ? `Edit: ${title}` : 'Add policy'}
        typeLabel={current ? POLICY_TYPE_LABELS[current.policyType] : undefined}
        saveLabel={current ? 'Save changes' : adding ? `Add ${POLICY_TYPE_LABELS[adding].toLowerCase()}` : 'Add policy'}
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {adding !== false && (
          <>
            <TypeTiles options={TILES} value={adding} onChange={(t) => setAdding(t)} />
            {adding && form(adding, null)}
            {adding && laterNote(adding) && <p className="mt-4 text-[12.5px] text-ink-muted">{laterNote(adding)}</p>}
          </>
        )}
        {current && (
          <>
            {form(current.policyType, current)}
            {current.policyType === 'life' && (
              <ProtectionChanges
                key={`changes${current.id}`} scenarios={live} scenarioId={scenario.id} caseId={caseId} policyId={current.id} years={years} events={events}
                onSave={saveEvent} onDelete={deleteEvent}
              />
            )}
            {current.policyType === 'critical_illness' && claims}
          </>
        )}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting ? policyName(deleting, people) : 'it'}?`}
        description={`It’s removed from this case and every scenario in it${deleting && events.some((e) => e.policyId === deleting.id) ? ', with its changes in each scenario' : ''}. Clones of the case keep their own copy.`}
        confirmLabel="Delete policy"
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
