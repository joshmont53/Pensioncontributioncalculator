import { useState, type ReactNode } from 'react';
import type {
  Annuity, AnnuitySave, CasePersonProfile, Contribution, ContributionSave, IncomeWithDetails, DcPension, DcPensionSave, DbPension, DbPensionSave, PensionAllowancesSet, Person, Scenario, ScenarioEvent, ScenarioEventSave,
  StatePension, StatePensionSave,
} from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError, Menu, MenuItem, MenuNote } from '../../kit';
import { annuitySummary } from '../annuities';
import { fullName } from '../clients';
import { AnnuityForm } from '../components/AnnuityForm';
import { DbPensionForm } from '../components/DbPensionForm';
import { DcPensionForm } from '../components/DcPensionForm';
import { PensionChoice } from '../components/PensionChoice';
import { StatePensionForm } from '../components/StatePensionForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { dbPensionSummary } from '../dbPensions';
import { dcPensionSummary } from '../dcPensions';
import { plansFor } from '../dcWithdrawals';
import { DcWithdrawalPlans } from '../components/DcWithdrawalPlans';
import { DcTransfers } from '../components/DcTransfers';
import { transfersFor } from '../transfers';
import { PensionContributions } from '../components/PensionContributions';
import { contributionsFor } from '../contributions';
import { PensionAllowancesForm } from '../components/PensionAllowancesForm';
import { allowanceSummary } from '../lumpSumAllowance';
import { newInText } from '../scenarios';
import { choiceFor } from '../scenarioChoices';
import { statePensionSummary } from '../statePensions';

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** The case's first tax year, for contribution years (FAT-82). */
  caseStartTaxYear?: number;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  statePensions: StatePension[];
  dbPensions?: DbPension[];
  annuities?: Annuity[];
  dcPensions?: DcPension[];
  /** Pension contributions into the DC pots (FAT-82). */
  contributions?: Contribution[];
  /** The case's incomes: each pot holder's employments, to pay contributions through. */
  incomes?: IncomeWithDetails[];
  /** The case's person profiles: each client's lump sum allowances (FAT-69). */
  profiles?: CasePersonProfile[];
  /** The open scenario and the case's scenario choices (FAT-159): a scenario other than the base can change a pension's default choice. */
  scenario?: Scenario | null;
  events?: ScenarioEvent[];
  /** Opens this record's form straight away (from the Income section's link). */
  initialOpen?: string | null;
  reload: () => void;
}

/** What else deleting a DC pot removes: its withdrawals, and transfers out of or into it (FAT-173). */
function dcDeleteNote(events: ScenarioEvent[], id: string): string {
  const what = [
    events.some((e) => e.dcPensionId === id) ? 'withdrawals' : null,
    events.some((e) => e.assetId === id || e.targetAssetId === id) ? 'transfers' : null,
  ].filter(Boolean);
  return what.length ? `, with its ${what.join(' and ')} in every scenario` : '';
}

type Deleting = { kind: 'state'; record: StatePension } | { kind: 'db'; record: DbPension } | { kind: 'annuity'; record: Annuity } | { kind: 'dc'; record: DcPension };

/**
 * The Pensions section: guaranteed pension income and DC pots, each its own record (not an income type).
 * State Pension (FAT-63), defined benefit schemes (FAT-64), annuities already being paid (FAT-65)
 * and defined contribution pots (FAT-67).
 * Grouped by person; each record opens into its form in place.
 */
export function PensionsPanel({ caseId, clientId, valuationDate, caseStartTaxYear = Number(valuationDate.slice(0, 4)), people, statePensions, dbPensions = [], annuities = [], dcPensions = [], contributions = [], incomes = [], profiles = [], scenario = null, events = [], initialOpen = null, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new-state' | 'new-db' | 'new-annuity' | 'new-dc' | null>(initialOpen);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string) => (byId.has(id) ? fullName(byId.get(id)!) : 'Someone no longer in the household');
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const withoutState = clients.filter((p) => !statePensions.some((sp) => sp.personId === p.id));
  // who a joint-life pension can go to: anyone living in the household, plus whoever a record already names
  const household = (a?: Annuity) => people.filter((p) => (!p.archivedAt && !p.dateOfDeath) || p.id === a?.jointLifePersonId);

  // household order; State Pension first, then schemes, annuities and DC pots, each in the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const personIds = [...new Set([...statePensions.map((x) => x.personId), ...dbPensions.map((x) => x.personId), ...annuities.map((x) => x.personId), ...dcPensions.map((x) => x.personId)])]
    .sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));

  async function saveState(values: StatePensionSave) {
    await repo.statePensions.save(values);
    reload();
  }
  async function saveDb(id: string | null, values: DbPensionSave) {
    await repo.dbPensions.save(id, values);
    reload();
  }

  async function saveChoice(id: string | null, values: ScenarioEventSave) {
    await repo.scenarioEvents.save(id, values);
    reload();
  }
  async function clearChoice(id: string) {
    await repo.scenarioEvents.delete(id);
    reload();
  }
  /** The scenario's choice strip under a State Pension or DB row; none for the base scenario or a scheme already being paid. */
  const choice = (target: Parameters<typeof PensionChoice>[0]['target']) =>
    scenario && !scenario.isBase && !(target.kind === 'db' && target.record.inPayment) ? (
      <PensionChoice
        scenario={scenario} target={target} event={choiceFor(events, scenario.id, target.record)}
        onSave={saveChoice} onClear={clearChoice}
      />
    ) : null;

  async function saveAnnuity(id: string | null, values: AnnuitySave) {
    await repo.annuities.save(id, values);
    reload();
  }

  async function saveDc(id: string | null, values: DcPensionSave) {
    await repo.dcPensions.save(id, values);
    reload();
  }

  async function saveContribution(id: string | null, values: ContributionSave) {
    await repo.contributions.save(id, values);
    reload();
  }
  async function deleteContribution(id: string) {
    await repo.contributions.delete(id);
    reload();
  }

  async function saveAllowances(values: PensionAllowancesSet) {
    await repo.profiles.setPensionAllowances(values);
    reload();
  }

  async function remove(d: Deleting) {
    setActionError(null);
    try {
      if (d.kind === 'state') await repo.statePensions.delete(d.record.id);
      else if (d.kind === 'db') await repo.dbPensions.delete(d.record.id);
      else if (d.kind === 'annuity') await repo.annuities.delete(d.record.id);
      else await repo.dcPensions.delete(d.record.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const deleteButton = (label: string, d: Deleting) => (
    <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(d)} aria-label={`Delete ${label}`}>
      Delete
    </Button>
  );

  /** A record's row; it opens into its form. */
  const row = (id: string, label: string, title: string, badge: string | null | (string | null)[], summary: string, form: ReactNode, below: ReactNode = null) => {
    const isOpen = open === id;
    return (
      <li key={id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
        <button
          type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
          onClick={() => setOpen(isOpen ? null : id)}
          className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
        >
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink">{title}</span>
              {[badge].flat().map((b) => b && <Badge key={b} tone="neutral">{b}</Badge>)}
            </span>
            <span className="mt-0.5 block text-ink-muted">{summary}</span>
          </span>
        </button>
        {isOpen ? form : below}
      </li>
    );
  };

  const empty = statePensions.length === 0 && dbPensions.length === 0 && annuities.length === 0 && dcPensions.length === 0;
  const adding = open === 'new-state' || open === 'new-db' || open === 'new-annuity' || open === 'new-dc';
  return (
    <div className="space-y-3">
      <Menu label="Add pension" trigger={<span className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white">Add pension</span>} align="start">
        <MenuNote>Guaranteed pension income, and pension pots.</MenuNote>
        {withoutState.length > 0 ? (
          <MenuItem onSelect={() => setOpen('new-state')}>State Pension</MenuItem>
        ) : (
          <p className="px-3 py-2 text-sm text-ink-muted">State Pension: {clients.length ? 'every client has one' : 'add the clients under People first'}</p>
        )}
        {clients.length > 0 && <MenuItem onSelect={() => setOpen('new-db')}>Defined benefit scheme</MenuItem>}
        {clients.length > 0 && <MenuItem onSelect={() => setOpen('new-annuity')}>Annuity being paid</MenuItem>}
        {clients.length > 0 && <MenuItem onSelect={() => setOpen('new-dc')}>Defined contribution pension</MenuItem>}
      </Menu>
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new-state' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New State Pension</p>
          <StatePensionForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={withoutState} label="Add State Pension" onSave={saveState} onDone={() => setOpen(null)} />
        </div>
      )}
      {open === 'new-db' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New defined benefit scheme</p>
          <DbPensionForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} label="Add defined benefit scheme" onSave={(v) => saveDb(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {open === 'new-annuity' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New annuity</p>
          <AnnuityForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} household={household()} label="Add annuity" onSave={(v) => saveAnnuity(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {open === 'new-dc' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New defined contribution pension</p>
          <DcPensionForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} label="Add defined contribution pension" scenario={scenario} onSave={(v) => saveDc(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {empty && !adding && (
        <p className="text-sm text-ink-muted">
          {clients.length
            ? 'No pensions added yet. Add each client’s State Pension, from their DWP forecast or National Insurance record, any defined benefit schemes, any annuities being paid and any pension pots.'
            : 'Add the clients under People first; pensions are recorded for clients.'}
        </p>
      )}

      {personIds.map((personId) => {
        const person = byId.get(personId);
        return (
          <section key={personId} aria-label={nameOf(personId)} className="pt-2">
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{nameOf(personId)}</h3>
            <ul className="space-y-2.5">
              {statePensions.filter((sp) => sp.personId === personId).map((sp) => {
                const label = `State Pension, ${nameOf(personId)}`;
                return row(sp.id, label, 'State Pension', null, person ? statePensionSummary(sp, person) : 'Not projected', person && (
                  <StatePensionForm
                    caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={sp}
                    label={`Edit ${label}`} onSave={saveState} onDone={() => setOpen(null)} extra={deleteButton(label, { kind: 'state', record: sp })}
                  />
                ), choice({ kind: 'state', record: sp }));
              })}
              {dbPensions.filter((d) => d.personId === personId).map((d) => {
                const label = `${d.schemeName}, ${nameOf(personId)}`;
                return row(d.id, label, d.schemeName, 'Defined benefit', person ? dbPensionSummary(d, person) : 'Not projected', person && (
                  <DbPensionForm
                    caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={d}
                    label={`Edit ${label}`} onSave={(v) => saveDb(d.id, v)} onDone={() => setOpen(null)} extra={deleteButton(label, { kind: 'db', record: d })}
                  />
                ), choice({ kind: 'db', record: d }));
              })}
              {annuities.filter((a) => a.personId === personId).map((a) => {
                const label = `${a.provider} annuity, ${nameOf(personId)}`;
                return row(a.id, label, a.provider, 'Annuity', annuitySummary(a, people), person && (
                  <AnnuityForm
                    caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} household={household(a)} record={a}
                    label={`Edit ${label}`} onSave={(v) => saveAnnuity(a.id, v)} onDone={() => setOpen(null)} extra={deleteButton(label, { kind: 'annuity', record: a })}
                  />
                ));
              })}
              {dcPensions.filter((d) => d.personId === personId).map((d) => {
                const label = `${d.provider} pension, ${nameOf(personId)}`;
                return row(d.id, label, d.provider, ['Defined contribution', d.scenarioId && scenario ? newInText(scenario.name) : null], dcPensionSummary(d), person && (
                  <DcPensionForm
                    caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={d} scenario={scenario}
                    label={`Edit ${label}`} onSave={(v) => saveDc(d.id, v)} onDone={() => setOpen(null)} extra={deleteButton(label, { kind: 'dc', record: d })}
                  />
                ), person && (
                  <>
                    <PensionContributions
                      caseId={caseId} clientId={clientId} caseStartTaxYear={caseStartTaxYear} pot={d} contributions={contributionsFor(contributions, d.id)}
                      employments={incomes.filter((i) => i.incomeType === 'employment' && i.personId === personId)} onSave={saveContribution} onDelete={deleteContribution}
                    />
                    {scenario && <DcWithdrawalPlans scenario={scenario} pot={d} plans={plansFor(events, scenario.id, d.id)} onSave={saveChoice} onDelete={clearChoice} />}
                    {scenario && (
                      <DcTransfers
                        scenario={scenario} pot={d} targets={dcPensions.filter((x) => x.personId === personId && x.id !== d.id)} caseStartTaxYear={caseStartTaxYear}
                        holder={person} transfers={transfersFor(events, scenario.id, d.id)} onSave={saveChoice} onDelete={clearChoice}
                      />
                    )}
                  </>
                ));
              })}
              {person?.isClient && !person.archivedAt && !person.dateOfDeath && (dcPensions.some((d) => d.personId === personId) || dbPensions.some((d) => d.personId === personId && !d.inPayment)) && (() => {
                const profile = profiles.find((x) => x.personId === personId);
                const label = `Pension allowances, ${nameOf(personId)}`;
                return row(`allowances:${personId}`, label, 'Pension allowances', null, allowanceSummary(profile), (
                  <PensionAllowancesForm caseId={caseId} clientId={clientId} personId={personId} name={nameOf(personId)} profile={profile} onSave={saveAllowances} onDone={() => setOpen(null)} />
                ));
              })()}
            </ul>
          </section>
        );
      })}

      <p className="pt-3 text-sm text-ink-muted">
        {scenario?.isBase && (statePensions.length > 0 || dbPensions.some((d) => !d.inPayment)) && (
          <>The base scenario uses each pension’s own choices. To try a different deferral or retirement age, open another scenario: its choices show under each pension. </>
        )}
        The income each pension and annuity pays is worked out in the projection and shown under Income. It’s taxed as income, with no National Insurance; tax-free cash isn’t taxed. Pension pots grow in the projection; their year-by-year values are in the year drill-down. Contributions under a pot are paid in at the end of each year, in every scenario; one paid through an employment stops when the employment does. Money is taken from a pot by the withdrawals under it, which belong to the scenario: drawdown, UFPLS, tax-free cash only or a small pot lump sum, from an age. Tax-free cash from all of a client’s pensions is limited by their lump sum allowance, in the order it’s paid, and their first drawdown income or UFPLS triggers the money purchase annual allowance. Buying an annuity with a pension pot is a scenario decision, from Phase 7.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.kind === 'db' ? deleting.record.schemeName : deleting?.kind === 'annuity' ? `the ${deleting.record.provider} annuity` : deleting?.kind === 'dc' ? `the ${deleting.record.provider} pension` : 'State Pension'}?`}
        description={`It is removed from this case and every scenario in it${deleting && (deleting.kind === 'state' || deleting.kind === 'db') && events.some((e) => e.statePensionId === deleting.record.id || e.dbPensionId === deleting.record.id) ? ', with the scenario choices about it' : ''}${deleting?.kind === 'dc' ? dcDeleteNote(events, deleting.record.id) : ''}. Clones of the case keep their own copy.`}
        confirmLabel={deleting?.kind === 'db' ? 'Delete scheme' : deleting?.kind === 'annuity' ? 'Delete annuity' : deleting?.kind === 'dc' ? 'Delete pension' : 'Delete State Pension'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}
