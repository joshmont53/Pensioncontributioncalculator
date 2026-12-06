import { useState } from 'react';
import { ageOn, deathTaxYear, householdRoles, statePensionAge, taxYearLabel, type Case, type CasePersonProfile, type Person, type Relationship } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError, Label, Switch } from '../../kit';
import { fullName } from '../clients';
import { AgeAtDeathForm } from '../components/LifeExpectancyPanel';
import { PersonForm } from '../components/PersonForm';
import { RelationshipsSection } from '../components/RelationshipsSection';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate, todayIso } from '../../format';
import { ROLE_LABELS } from '../labels';
import { lifeExpectancies, type LifeExpectancy } from '../lifeExpectancy';

interface Props {
  clientId: string;
  /** Everyone in the household, archived included. */
  people: Person[];
  relationships: Relationship[];
  /** The case open in the workspace, for each client's figures in it. */
  caseRecord: Case | null;
  profiles: CasePersonProfile[];
  reload: () => void;
}

/** The People section (FAT-153): each person is a row that opens into their form in place. */
export function PeoplePanel({ clientId, people, relationships, caseRecord, profiles, reload }: Props) {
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

  async function act(fn: () => Promise<unknown>) {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  async function saveAgeAtDeath(personId: string, ageAtDeath: number | null) {
    if (!caseRecord) return;
    try {
      await repo.profiles.setAgeAtDeath({ caseId: caseRecord.id, clientId: caseRecord.clientId, personId, ageAtDeath });
    } catch (err) {
      throw toRepositoryError(err);
    }
    reload();
  }

  async function save(person: Person | undefined, values: Parameters<typeof repo.people.create>[0]) {
    if (!person) await repo.people.create(values);
    else {
      const { clientId: _clientId, ...patch } = values;
      await repo.people.update(person.id, patch);
    }
    reload();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button onClick={() => setOpen('new')} disabled={open === 'new'}>Add person</Button>
        {archivedCount > 0 && (
          <div className="flex items-center gap-2">
            <Switch id="show-archived-people" checked={showArchived} onCheckedChange={setShowArchived} />
            <Label htmlFor="show-archived-people" className="text-sm text-ink-muted">Show archived ({archivedCount})</Label>
          </div>
        )}
      </div>
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New person</p>
          <PersonForm clientId={clientId} people={people} onSave={(v) => save(undefined, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {shown.length === 0 && open !== 'new' && (
        <p className="text-sm text-ink-muted">No people added yet. Add the clients first, then children and anyone else involved.</p>
      )}

      <ul className="space-y-3">
        {shown.map((p) => {
          const name = fullName(p);
          const isOpen = open === p.id;
          const roles = householdRoles(p, people, relationships, today);
          const e = expectancy.get(p.id);
          return (
            <li key={p.id} aria-label={name} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'} ${p.archivedAt ? 'opacity-70' : ''}`}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Close' : 'Edit'} ${name}`}
                onClick={() => setOpen(isOpen ? null : p.id)}
                className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left"
              >
                <span aria-hidden className={`flex size-8 flex-none items-center justify-center rounded-full text-sm font-semibold ${p.isClient ? 'bg-brand-soft text-brand' : 'bg-surface-muted text-ink-2'}`}>
                  {p.firstName.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">{name}</span>
                  <span className="mt-0.5 block text-sm text-ink-muted tabular-nums">{personMeta(p, today, e)}</span>
                </span>
                <span className="flex flex-wrap justify-end gap-1">
                  {roles.map((r) => <Badge key={r} tone={r === 'client' ? 'brand' : 'neutral'}>{ROLE_LABELS[r]}</Badge>)}
                  {p.archivedAt && <Badge tone="outline">Archived</Badge>}
                </span>
              </button>
              {isOpen && (
                <>
                  <PersonForm
                    clientId={clientId}
                    people={people}
                    person={p}
                    onSave={(v) => save(p, v)}
                    onDone={() => setOpen(null)}
                    extra={
                      p.archivedAt ? (
                        <Button type="button" size="sm" variant="secondary" onClick={() => act(() => repo.people.restore(p.id))} aria-label={`Restore ${name}`}>Restore</Button>
                      ) : (
                        <Button type="button" size="sm" variant="secondary" onClick={() => setArchiving(p)} aria-label={`Archive ${name}`}>Archive</Button>
                      )
                    }
                  />
                  {/* outside the person's form: it has a form of its own */}
                  {p.isClient && caseRecord && e && !p.archivedAt && (
                    <div className="px-4 pb-4">
                      <InThisCase key={`${p.id}:${e.override ?? ''}`} person={p} e={e} caseRecord={caseRecord} onSave={saveAgeAtDeath} />
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <div className="pt-4">
        <RelationshipsSection clientId={clientId} people={people} relationships={relationships} reload={reload} />
      </div>

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving ? fullName(archiving) : ''}?`}
        description="They are hidden from the household, and their relationships are kept. Nothing is deleted; use “Show archived” to restore them."
        confirmLabel="Archive person"
        onConfirm={() => archiving && act(async () => { await repo.people.archive(archiving.id); setOpen(null); })}
      />
    </div>
  );
}

/** "45 · born 15 June 1980 · to age 90", or "died 3 May 2019". */
function personMeta(p: Person, today: string, e: LifeExpectancy | undefined): string {
  if (p.dateOfDeath && p.dateOfDeath <= today) return `Died ${formatDate(p.dateOfDeath)}`;
  if (!p.dateOfBirth) return p.isClient ? 'No date of birth yet' : 'Not modelled';
  const parts = [String(ageOn(p.dateOfBirth, today)), `born ${formatDate(p.dateOfBirth)}`];
  if (p.isClient && e?.ageAtDeath != null) parts.push(`to age ${e.ageAtDeath}`);
  if (!p.isClient) parts.push('not modelled');
  return parts.join(' · ');
}

/** A client's figures in the open case. Age at death is changed under Life expectancy. */
function InThisCase({ person, e, caseRecord, onSave }: {
  person: Person; e: LifeExpectancy; caseRecord: Case; onSave: (personId: string, ageAtDeath: number | null) => Promise<void>;
}) {
  const spa = person.dateOfBirth ? statePensionAge(person.dateOfBirth) : null;
  return (
    <section aria-label={`${person.firstName} in ${caseRecord.name}`} className="rounded-lg bg-surface-muted px-4 py-3 text-sm">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">In {caseRecord.name}</h3>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
        <dt className="text-ink-2">State Pension age</dt>
        <dd className="text-right text-ink tabular-nums">{spa ? (spa.date ? `${spa.description}, on ${formatDate(spa.date)}` : spa.description) : 'Needs a date of birth'}</dd>
        <dt className="text-ink-2">ONS life expectancy</dt>
        <dd className="text-right text-ink tabular-nums">{e.ons ? `to age ${e.ons.ageAtDeath}` : 'Needs date of birth and sex'}</dd>
        <dt className="text-ink-2">Age at death used</dt>
        <dd className="text-right text-ink tabular-nums">
          {e.ageAtDeath != null ? `${e.ageAtDeath}${e.override != null ? ' (set by you)' : ' (ONS)'}` : '—'}
        </dd>
        {e.ageAtDeath != null && person.dateOfBirth && (
          <>
            <dt className="text-ink-2">Final year modelled</dt>
            <dd className="text-right text-ink tabular-nums">{taxYearLabel(deathTaxYear(person.dateOfBirth, e.ageAtDeath))}</dd>
          </>
        )}
      </dl>
      <div className="mt-3 border-t border-line pt-3">
        <AgeAtDeathForm e={e} startTaxYear={caseRecord.startTaxYear} onSave={onSave} idPrefix="people-age-at-death" />
      </div>
      <p className="mt-2 text-xs text-ink-muted">Applies to every scenario in {caseRecord.name}.</p>
    </section>
  );
}
