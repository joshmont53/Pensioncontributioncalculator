import { useState } from 'react';
import {
  ageOn, householdRoles, longDate, riskLevelText,
  type Case, type CasePersonProfile, type IncomeWithDetails, type Person, type Relationship, type Scenario, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError, Label, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, Switch, TypeTiles } from '../../kit';
import { fullName } from '../clients';
import { PersonPanelForm } from '../components/PersonPanelForm';
import { PersonRelationships } from '../components/PersonRelationships';
import { PersonRetirement } from '../components/PersonRetirement';
import { retirementTag } from '../retirement';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { todayIso } from '../../format';
import { ROLE_LABELS, SEX_LABELS } from '../labels';
import { lifeExpectancies, type LifeExpectancy } from '../lifeExpectancy';
import { mpaaTag } from '../lumpSumAllowance';

interface Props {
  clientId: string;
  /** Everyone in the household, archived included. */
  people: Person[];
  relationships: Relationship[];
  /** The case open in the workspace, for each client's figures in it. */
  caseRecord: Case | null;
  profiles: CasePersonProfile[];
  /** The case's scenarios and the one open (FAT-199: a client's retirement age in each). */
  scenarios?: Scenario[];
  scenarioId?: string;
  retirementAges?: ScenarioRetirementAge[];
  /** The case's incomes: a client's that end at retirement are named by their retirement age. */
  incomes?: IncomeWithDetails[];
  reload: () => void;
}

const PERSON_FORM = 'person-form';
const TITLE_ID = 'people-title';
const RESIDENCY_WORDS = { ruk: 'rest of the UK', scotland: 'Scotland', wales: 'Wales' } as const;

/**
 * The People page (FAT-153; as the FactPeople board from FAT-186): clients, then family and others. A person opens
 * in the record panel beside the list, with their details, a client's figures in the open case (life expectancy,
 * pension allowances, brought-forward figures) under one Save, and their relationships.
 */
export function PeoplePanel({ clientId, people, relationships, caseRecord, profiles, scenarios = [], scenarioId, retirementAges = [], incomes = [], reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [archiving, setArchiving] = useState<Person | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const today = todayIso();

  const active = people.filter((p) => !p.archivedAt);
  const archivedCount = people.length - active.length;
  const shown = showArchived ? people : active;
  const expectancy = new Map<string, LifeExpectancy>(caseRecord ? lifeExpectancies(active, profiles, caseRecord).map((e) => [e.person.id, e]) : []);
  const profileOf = (id: string) => profiles.find((p) => p.personId === id);
  const person = open && open !== 'new' ? people.find((p) => p.id === open) ?? null : null;
  const panelOpen = open === 'new' || person !== null;
  // FAT-199: the scenarios that aren't archived, Base first, and the open one's ages
  const live = scenarios.filter((x) => !x.archivedAt).sort((a, b) => Number(b.isBase) - Number(a.isBase) || a.sortOrder - b.sortOrder);
  const retirement = scenarioId ? { ages: retirementAges, scenarioId, baseScenarioId: live.find((x) => x.isBase)?.id ?? null } : null;

  async function act(fn: () => Promise<unknown>) {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }
  function select(id: string | 'new' | null) {
    setActionError(null);
    setOpen(id);
  }

  const row = (p: Person) => {
    const name = fullName(p);
    const e = expectancy.get(p.id);
    const tags: string[] = [];
    if (p.archivedAt) tags.push('Archived');
    if (p.isClient && caseRecord && !p.archivedAt && !p.dateOfDeath) {
      if (e?.ageAtDeath != null) tags.push(`Life expectancy ${e.ageAtDeath} (${e.override != null ? 'set by adviser' : 'ONS'})`);
      if (retirement) tags.push(retirementTag(retirement, p.id));
      tags.push(mpaaTag(profileOf(p.id)));
      const attitude = profileOf(p.id)?.attitudeToRisk;
      if (attitude != null) tags.push(`Attitude to risk ${riskLevelText(attitude)}`);
    }
    return (
      <RecordRow
        key={p.id} label={`Open ${name}`} title={name} sub={personMeta(p, people, relationships, today)} tags={tags}
        value={p.isClient ? 'Client' : undefined} onSelect={() => select(p.id)} selected={open === p.id}
      />
    );
  };
  const clients = shown.filter((p) => p.isClient);
  const others = shown.filter((p) => !p.isClient);

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="People"
        description="The clients modelled in the cash flow, and the family and others around them."
        actions={(
          <>
            {archivedCount > 0 && (
              <span className="flex items-center gap-2">
                <Switch id="show-archived-people" checked={showArchived} onCheckedChange={setShowArchived} />
                <Label htmlFor="show-archived-people" className="text-sm text-ink-muted">Show archived ({archivedCount})</Label>
              </span>
            )}
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <Button onClick={() => select('new')}>Add person</Button>
          </>
        )}
      />
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {shown.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">No people added yet. Add the clients first, then children and anyone else involved.</p>
      )}
      {clients.length > 0 && <RecordGroup title="Clients" total={clients.length}>{clients.map(row)}</RecordGroup>}
      {others.length > 0 && <RecordGroup title="Family and others" total={others.length}>{others.map(row)}</RecordGroup>}
      <p className="mt-2 rounded-[10px] bg-surface-muted px-4 py-3 text-[13px] text-ink-2">
        Case-level details (case name, valuation date, first projected tax year, status) stay in the case settings.
      </p>
      <p className="mt-4 text-xs text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && select(null)}
        kicker={person ? 'People · Person' : 'People'}
        title={person ? `Edit: ${fullName(person)}` : 'Add person'}
        typeLabel={person ? 'Person' : undefined}
        saveLabel={person ? 'Save changes' : 'Add person'}
        formId={PERSON_FORM}
        onArchive={person && !person.archivedAt ? () => setArchiving(person) : undefined}
        notice={person?.archivedAt ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <Badge tone="outline">Archived</Badge>
            Hidden from the household; nothing is deleted.
            <Button type="button" size="sm" variant="secondary" onClick={() => act(() => repo.people.restore(person.id))} aria-label={`Restore ${fullName(person)}`}>Restore</Button>
          </p>
        ) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {open === 'new' && (
          <>
            <TypeTiles options={[{ value: 'person', label: 'Person', description: 'A client, a child or anyone else in the household' }]} value="person" onChange={() => undefined} />
            <PersonPanelForm
              formId={PERSON_FORM} clientId={clientId} people={people} caseRecord={caseRecord}
              onDone={() => { reload(); select(null); }} reload={reload}
            />
            <p className="mt-4 text-xs text-ink-muted">Once it’s saved, add here: relationships.</p>
          </>
        )}
        {person && (
          <>
            <PersonPanelForm
              key={person.id}
              formId={PERSON_FORM} clientId={clientId} people={people} person={person} caseRecord={caseRecord}
              profile={profileOf(person.id)} expectancy={expectancy.get(person.id)}
              onDone={() => { reload(); select(null); }} reload={reload}
            />
            {person.isClient && !person.archivedAt && scenarioId && live.length > 0 && (
              <PersonRetirement
                key={`retirement:${person.id}`} person={person} scenarios={live} scenarioId={scenarioId} ages={retirementAges} incomes={incomes}
                onSet={async (sid, input) => { await repo.retirementAges.set(sid, input); reload(); }}
              />
            )}
            <PersonRelationships key={person.id} clientId={clientId} person={person} people={people} relationships={relationships} reload={reload} />
          </>
        )}
      </RecordPanel>

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving ? fullName(archiving) : ''}?`}
        description="They are hidden from the household, and their relationships are kept. Nothing is deleted; use “Show archived” to restore them."
        confirmLabel="Archive person"
        onConfirm={() => archiving && act(async () => { await repo.people.archive(archiving.id); setOpen(null); })}
      />
    </section>
  );
}

/**
 * A row's line under the name, as on the board: a client "Born 14 March 1981 · 45 · female · rest of the UK";
 * anyone else "19 · child"; someone who has died "Died 3 March 2020".
 */
function personMeta(p: Person, people: Person[], relationships: Relationship[], today: string): string {
  if (p.dateOfDeath && p.dateOfDeath <= today) return `Died ${longDate(p.dateOfDeath)}`;
  if (p.isClient) {
    if (!p.dateOfBirth) return 'No date of birth yet';
    const parts = [`Born ${longDate(p.dateOfBirth)}`, String(ageOn(p.dateOfBirth, today))];
    if (p.sex) parts.push(SEX_LABELS[p.sex].toLowerCase());
    parts.push(RESIDENCY_WORDS[p.taxResidency]);
    return parts.join(' · ');
  }
  const roles = householdRoles(p, people, relationships, today).filter((r) => r !== 'client' && r !== 'deceased').map((r) => ROLE_LABELS[r].toLowerCase());
  return [p.dateOfBirth ? String(ageOn(p.dateOfBirth, today)) : null, roles.join(', ') || null].filter(Boolean).join(' · ');
}
