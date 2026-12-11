import { useState } from 'react';
import {
  ageOn, deathTaxYear, householdRoles, statePensionAge, taxYearLabel,
  type CapitalLossesBroughtForwardSet, type Case, type CasePersonProfile, type PensionAllowancesSet, type Person, type Relationship, type Section24BroughtForwardSet,
} from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError, Label, MoreDetail, PageHeader, RecordGroup, RecordPanel, RecordRow, Switch } from '../../kit';
import { fullName } from '../clients';
import { AgeAtDeathForm } from '../components/LifeExpectancyPanel';
import { BroughtForwardForm } from '../components/BroughtForwardForm';
import { PensionAllowancesForm } from '../components/PensionAllowancesForm';
import { PersonForm } from '../components/PersonForm';
import { RelationshipsSection } from '../components/RelationshipsSection';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate, formatMoney, todayIso } from '../../format';
import { ROLE_LABELS } from '../labels';
import { lifeExpectancies, type LifeExpectancy } from '../lifeExpectancy';
import { allowanceSummary, mpaaTag } from '../lumpSumAllowance';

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

const PERSON_FORM = 'person-form';
const TITLE_ID = 'people-title';

/**
 * The People page (FAT-153, on the facts layout from FAT-186, board FactPeople): clients, then family and others;
 * each person opens in the record panel, with their figures in the open case, their pension allowances and
 * brought-forward figures, and their relationships.
 */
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
  const profileOf = (id: string) => profiles.find((p) => p.personId === id);
  const person = open && open !== 'new' ? people.find((p) => p.id === open) ?? null : null;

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

  async function save(p: Person | null, values: Parameters<typeof repo.people.create>[0]) {
    if (!p) await repo.people.create(values);
    else {
      const { clientId: _clientId, ...patch } = values;
      await repo.people.update(p.id, patch);
    }
    reload();
  }

  const row = (p: Person) => {
    const name = fullName(p);
    const e = expectancy.get(p.id);
    const tags = householdRoles(p, people, relationships, today).map((r) => ROLE_LABELS[r]);
    if (p.archivedAt) tags.push('Archived');
    if (p.isClient && caseRecord && !p.archivedAt && !p.dateOfDeath) {
      if (e?.ageAtDeath != null) tags.push(`Life expectancy ${e.ageAtDeath} (${e.override != null ? 'set by you' : 'ONS'})`);
      tags.push(mpaaTag(profileOf(p.id)));
    }
    return (
      <RecordRow key={p.id} label={`Open ${name}`} title={name} sub={personMeta(p, today, e)} tags={tags} onSelect={() => setOpen(p.id)} selected={open === p.id} />
    );
  };
  const clients = shown.filter((p) => p.isClient);
  const others = shown.filter((p) => !p.isClient);

  return (
    <section aria-labelledby={TITLE_ID}>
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
            <Button onClick={() => setOpen('new')}>Add person</Button>
          </>
        )}
      />
      {actionError && open === null && <InlineError className="mb-4">{actionError}</InlineError>}

      {shown.length === 0 && (
        <p className="text-sm text-ink-muted">No people added yet. Add the clients first, then children and anyone else involved.</p>
      )}
      {clients.length > 0 && <RecordGroup title="Clients" total={clients.length}>{clients.map(row)}</RecordGroup>}
      {others.length > 0 && <RecordGroup title="Family and others" total={others.length}>{others.map(row)}</RecordGroup>}
      <p className="text-sm text-ink-muted">Case-level details, such as the valuation date and the years modelled, stay in the case settings.</p>

      <RecordPanel
        open={open !== null && (open === 'new' || person !== null)}
        onOpenChange={(o) => !o && setOpen(null)}
        kicker={person ? (person.isClient ? 'Client' : 'Family and others') : 'People'}
        title={person ? fullName(person) : 'Add person'}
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
          <PersonForm clientId={clientId} people={people} onSave={(v) => save(null, v)} onDone={() => setOpen(null)} formId={PERSON_FORM} />
        )}
        {person && (
          <>
            <PersonForm key={person.id} clientId={clientId} people={people} person={person} onSave={(v) => save(person, v)} onDone={() => setOpen(null)} formId={PERSON_FORM} />
            {person.isClient && caseRecord && !person.archivedAt && !person.dateOfDeath && (
              <CaseSections
                person={person} e={expectancy.get(person.id)} caseRecord={caseRecord} profile={profileOf(person.id)} profiles={profiles}
                onSaveAgeAtDeath={saveAgeAtDeath} reload={reload}
              />
            )}
            <div className="mt-6">
              <RelationshipsSection clientId={clientId} people={people} relationships={relationships} reload={reload} personId={person.id} />
            </div>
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

/** A client's parts that belong to the open case: life expectancy, pension allowances and brought-forward figures. */
function CaseSections({ person, e, caseRecord, profile, profiles, onSaveAgeAtDeath, reload }: {
  person: Person; e: LifeExpectancy | undefined; caseRecord: Case; profile: CasePersonProfile | undefined; profiles: CasePersonProfile[];
  onSaveAgeAtDeath: (personId: string, ageAtDeath: number | null) => Promise<void>; reload: () => void;
}) {
  const repo = useRepository();
  // Cancel (or a save) remounts that one sub-form, so it shows its saved figures again. Each is keyed on its own
  // figures only, so saving one (or the age at death) keeps what's typed in the others.
  const [resets, setResets] = useState({ allowances: 0, s24: 0, cgt: 0 });
  const reset = (k: keyof typeof resets) => () => setResets((r) => ({ ...r, [k]: r[k] + 1 }));
  const allowanceFields = profile && {
    lsaUsed: profile.lsaUsed, lsdbaUsed: profile.lsdbaUsed, pensionProtection: profile.pensionProtection, protectedAmount: profile.protectedAmount,
    protectedLsa: profile.protectedLsa, protectedLsdba: profile.protectedLsdba, mpaaTriggeredOn: profile.mpaaTriggeredOn, smallPotsTaken: profile.smallPotsTaken,
  };
  const ids = { caseId: caseRecord.id, clientId: caseRecord.clientId };
  const before = taxYearLabel(caseRecord.startTaxYear);

  async function saveAllowances(values: PensionAllowancesSet) {
    await repo.profiles.setPensionAllowances(values);
    reload();
  }
  async function saveSection24(values: Section24BroughtForwardSet) {
    await repo.profiles.setSection24BroughtForward(values);
    reload();
  }
  async function saveLosses(values: CapitalLossesBroughtForwardSet) {
    await repo.profiles.setCapitalLossesBroughtForward(values);
    reload();
  }
  const money = (n: number | undefined) => (n ? formatMoney(n) : 'none');

  return (
    <>
      <p className="mt-6 text-sm text-ink-muted">Save at the bottom saves {person.firstName}’s details. Each section below has its own Save.</p>
      {e && <InThisCase key={`${person.id}:${e.override ?? ''}`} person={person} e={e} caseRecord={caseRecord} onSave={onSaveAgeAtDeath} />}
      <MoreDetail title={`Pension allowances before ${before}`}>
        <p className="mb-2 text-sm text-ink-muted">{allowanceSummary(profile)}</p>
        <PensionAllowancesForm key={`${resets.allowances}:${JSON.stringify(allowanceFields ?? null)}`} {...ids} personId={person.id} name={fullName(person)} profile={profile} onSave={saveAllowances} onDone={reset('allowances')} />
      </MoreDetail>
      <MoreDetail title={`Brought forward from before ${before}`}>
        <p className="mb-2 text-sm text-ink-muted">
          Finance costs {money(profile?.section24FinanceCostsBf)} · Capital losses {money(profile?.capitalLossesBf)}
        </p>
        <BroughtForwardForm key={`${resets.s24}:${profile?.section24FinanceCostsBf ?? 0}`} kind="section24" {...ids} people={[person]} profiles={profiles} onSave={saveSection24} onDone={reset('s24')} />
        <BroughtForwardForm key={`${resets.cgt}:${profile?.capitalLossesBf ?? 0}`} kind="capitalLosses" {...ids} people={[person]} profiles={profiles} onSave={saveLosses} onDone={reset('cgt')} />
      </MoreDetail>
    </>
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
    <section aria-label={`${person.firstName} in ${caseRecord.name}`} className="mt-6 rounded-lg bg-surface-muted px-4 py-3 text-sm">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Life expectancy in this case</h3>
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
