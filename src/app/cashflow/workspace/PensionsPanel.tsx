import { useRef, useState, type ReactNode } from 'react';
import type {
  Annuity, AnnuitySave, Contribution, IncomeWithDetails, DcPension, DcPensionSave, DbPension, DbPensionSave, Person, Scenario, ScenarioEvent, ScenarioEventSave,
  StatePension, StatePensionSave, AssumptionOverride, CasePersonProfile,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, SubCard, TypeTiles } from '../../kit';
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
import { DC_PENSION_TYPE_LABELS } from '../dcPensions';
import { planSummary, plansFor } from '../dcWithdrawals';
import { DcWithdrawalPlans } from '../components/DcWithdrawalPlans';
import type { PreviewAnnuity } from '../components/DcAnnuityForm';
import { DcTransfers } from '../components/DcTransfers';
import { contributionSummary, contributionsFor } from '../contributions';
import { contributionTag, pensionGroupTotal, perYear, statePensionValue } from '../pensionList';
import { riskTerms } from '../riskLevels';
import { newInText } from '../scenarios';
import { statePensionSummary } from '../statePensions';
import { formatMoney } from '../../format';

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
  /** The open scenario and the case's scenario choices (FAT-159): a scenario other than the base can change a pension's default choice. */
  scenario?: Scenario | null;
  events?: ScenarioEvent[];
  /** The settings' overrides and the clients' profiles: each risk level's rate and each attitude to risk (FAT-171). */
  overrides?: AssumptionOverride[];
  profiles?: CasePersonProfile[];
  /** Opens this record's panel straight away (from the Income and Contributions pages' links). */
  initialOpen?: string | null;
  /** From the Transfers page's "+ A new plan": open Add pension on a defined contribution pot new in the scenario. */
  addForTransfer?: boolean;
  /** After that pot is saved: back to the Transfers page. */
  onAddedForTransfer?: (id: string) => void;
  /** The case's scenarios, for the pills on what hangs off a record. */
  scenarios?: Scenario[];
  /** Every DC pot in the case, new in any scenario included: where a transfer in another scenario can go. */
  everyDcPension?: DcPension[];
  /** Opens a contribution on the Contributions page, or adds one into a pot (FAT-187: they're edited there). */
  onOpenContribution?: (to: { id: string } | { potId: string }) => void;
  /** What buying an annuity would do (FAT-200), for the Annuitise form's worked line. */
  previewAnnuity?: PreviewAnnuity;
  reload: () => void;
}

type Kind = 'dc' | 'db' | 'state' | 'annuity';
type Rec =
  | { kind: 'dc'; record: DcPension } | { kind: 'db'; record: DbPension } | { kind: 'state'; record: StatePension } | { kind: 'annuity'; record: Annuity };

/** The panel's type names and the add tiles, as the FactPensions board. */
const TYPE_LABELS: Record<Kind, string> = { dc: 'Defined contribution', db: 'Defined benefit', state: 'State Pension', annuity: 'Annuity' };
const TILES: { value: Kind; label: string; description: string }[] = [
  { value: 'dc', label: 'Defined contribution', description: 'SIPP, personal, workplace, GPP, SSAS' },
  { value: 'db', label: 'Defined benefit', description: 'Final salary or career average' },
  { value: 'state', label: 'State Pension', description: 'From a forecast or qualifying years' },
  { value: 'annuity', label: 'Annuity', description: 'Already bought, in payment' },
];
/** What can be added to a saved record of each type, for the add panel's note. */
const LATER: Record<Kind, string> = {
  dc: 'contributions; withdrawals in each scenario; transfers in each scenario',
  db: 'when it’s taken, in each scenario',
  state: 'deferral in each scenario',
  annuity: '',
};

const FORM_ID = 'pension-form';
const TITLE_ID = 'pensions-title';

/** What else deleting a DC pot removes: its contributions, its withdrawals, and transfers out of or into it (FAT-173). */
function dcDeleteNote(events: ScenarioEvent[], contributions: Contribution[], id: string): string {
  const what = [
    contributionsFor(contributions, id).length ? 'contributions' : null,
    events.some((e) => e.dcPensionId === id) ? 'withdrawals' : null,
    events.some((e) => e.assetId === id || e.targetAssetId === id) ? 'transfers' : null,
  ].filter(Boolean);
  const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
  return what.length ? `, with its ${list} in every scenario` : '';
}

// "Drawdown" goes lower case in a tag; "UFPLS" doesn't
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/**
 * The Pensions page (FAT-63 to FAT-67; as the FactPensions board from FAT-187): each client's DC pots, defined benefit
 * schemes, State Pension and annuities, grouped by person. A record opens in the panel beside the list; what hangs
 * off it (contributions, withdrawals, transfers, scenario choices) sits under its form.
 */
export function PensionsPanel({ caseId, clientId, valuationDate, caseStartTaxYear = Number(valuationDate.slice(0, 4)), people, statePensions, dbPensions = [], annuities = [], dcPensions = [], contributions = [], incomes = [], scenario = null, events = [], overrides = [], profiles = [], initialOpen = null, scenarios = [], everyDcPension = dcPensions, onOpenContribution, addForTransfer = false, onAddedForTransfer, previewAnnuity, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | null>(initialOpen);
  // false: not adding; null: adding, no type picked yet
  const [adding, setAdding] = useState<Kind | null | false>(addForTransfer ? 'dc' : false);
  const [deleting, setDeleting] = useState<Rec | null>(null);
  // the pot added for a transfer, to go back to the Transfers page with
  const addedForTransfer = useRef<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string) => (byId.has(id) ? fullName(byId.get(id)!) : 'Someone no longer in the household');
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const risk = riskTerms(caseStartTaxYear, overrides, caseId, scenario?.id ?? null, profiles);
  const withoutState = clients.filter((p) => !statePensions.some((sp) => sp.personId === p.id));
  // who a joint-life pension can go to: anyone living in the household, plus whoever a record already names
  const household = (a?: Annuity) => people.filter((p) => (!p.archivedAt && !p.dateOfDeath) || p.id === a?.jointLifePersonId);

  const all: Rec[] = [
    ...dcPensions.map((record) => ({ kind: 'dc' as const, record })),
    ...dbPensions.map((record) => ({ kind: 'db' as const, record })),
    ...statePensions.map((record) => ({ kind: 'state' as const, record })),
    ...annuities.map((record) => ({ kind: 'annuity' as const, record })),
  ];
  const current = open ? all.find((r) => r.record.id === open) ?? null : null;
  const panelOpen = adding !== false || current !== null;

  // household order; DC pots, then schemes, State Pension and annuities, each in the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const personIds = [...new Set(all.map((r) => r.record.personId))].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));

  /** A record's title, as on its row and its panel. */
  const titleOf = (r: Rec): string => {
    if (r.kind === 'dc') {
      const type = DC_PENSION_TYPE_LABELS[r.record.pensionType];
      const twin = dcPensions.some((d) => d.id !== r.record.id && d.personId === r.record.personId && d.pensionType === r.record.pensionType);
      return twin ? `${type} (${r.record.provider})` : type;
    }
    if (r.kind === 'db') return r.record.schemeName;
    if (r.kind === 'state') return 'State Pension';
    return r.record.provider;
  };

  function select(id: string | null) {
    setActionError(null);
    setAdding(false);
    setOpen(id);
  }
  function close() {
    setAdding(false);
    setOpen(null);
  }
  const done = () => { reload(); close(); };

  async function saveChoice(id: string | null, values: ScenarioEventSave) {
    await repo.scenarioEvents.save(id, values);
    reload();
  }
  async function clearChoice(id: string) {
    await repo.scenarioEvents.delete(id);
    reload();
  }
  const saveState = async (v: StatePensionSave) => { await repo.statePensions.save(v); };
  const saveDb = async (id: string | null, v: DbPensionSave) => { await repo.dbPensions.save(id, v); };
  const saveAnnuity = async (id: string | null, v: AnnuitySave) => { await repo.annuities.save(id, v); };
  const saveDc = async (id: string | null, v: DcPensionSave) => {
    const saved = await repo.dcPensions.save(id, v);
    if (id == null && addForTransfer) addedForTransfer.current = saved.id;
  };
  const doneDc = () => {
    const back = addedForTransfer.current;
    if (back && onAddedForTransfer) {
      reload();
      onAddedForTransfer(back);
    } else done();
  };

  async function remove(d: Rec) {
    setActionError(null);
    try {
      if (d.kind === 'state') await repo.statePensions.delete(d.record.id);
      else if (d.kind === 'db') await repo.dbPensions.delete(d.record.id);
      else if (d.kind === 'annuity') await repo.annuities.delete(d.record.id);
      else await repo.dcPensions.delete(d.record.id);
      close();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const row = (r: Rec) => {
    const who = nameOf(r.record.personId);
    const person = byId.get(r.record.personId);
    let sub: string;
    let value: string;
    let tags: string[] = [];
    if (r.kind === 'dc') {
      sub = `Defined contribution · ${r.record.provider}`;
      value = r.record.scenarioId ? '' : formatMoney(r.record.fundValue);
      tags = [
        ...(r.record.scenarioId && scenario ? [newInText(scenario.name)] : []),
        ...contributionsFor(contributions, r.record.id).map(contributionTag),
        ...(scenario ? plansFor(events, scenario.id, r.record.id).map((e) => `${scenario.name}: ${lowerFirst(planSummary(e).split(':')[0])}`) : []),
      ];
    } else if (r.kind === 'db') {
      sub = `Defined benefit · ${person ? dbPensionSummary(r.record, person) : 'Not projected'}`;
      value = perYear(r.record.annualPension);
    } else if (r.kind === 'state') {
      sub = person ? statePensionSummary(r.record, person) : 'Not projected';
      value = statePensionValue(r.record);
    } else {
      sub = `Annuity · ${annuitySummary(r.record, people)}`;
      value = perYear(r.record.annualAmount);
    }
    return (
      <RecordRow
        key={r.record.id} label={`Open ${titleOf(r)}, ${who}`} title={titleOf(r)} sub={sub} value={value} tags={tags}
        onSelect={() => select(r.record.id)} selected={open === r.record.id}
      />
    );
  };

  const live = scenarios.filter((x) => !x.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const openId = scenario?.id ?? '';

  /** The open record's form, and what hangs off it. */
  const editing = (r: Rec): ReactNode => {
    const person = byId.get(r.record.personId);
    if (!person) return <p className="text-sm text-ink-muted">This pension names someone no longer in the household, so it isn’t projected.</p>;
    const label = `Edit ${titleOf(r)}, ${fullName(person)}`;
    const choice = (target: Parameters<typeof PensionChoice>[0]['target']) =>
      live.length > 0 && !(target.kind === 'db' && target.record.inPayment) ? (
        <PensionChoice key={target.record.id} scenarios={live} scenarioId={openId} target={target} events={events} onSave={saveChoice} onClear={clearChoice} />
      ) : null;
    if (r.kind === 'state') {
      return (
        <>
          <StatePensionForm key={r.record.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={r.record} label={label} onSave={saveState} onDone={done} />
          {choice({ kind: 'state', record: r.record })}
        </>
      );
    }
    if (r.kind === 'db') {
      return (
        <>
          <DbPensionForm key={r.record.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={r.record} label={label} onSave={(v) => saveDb(r.record.id, v)} onDone={done} />
          {choice({ kind: 'db', record: r.record })}
        </>
      );
    }
    if (r.kind === 'annuity') {
      return <AnnuityForm key={r.record.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} household={household(r.record)} record={r.record} label={label} onSave={(v) => saveAnnuity(r.record.id, v)} onDone={done} />;
    }
    const d = r.record;
    // a pot new in a scenario is only in that one
    const potScenarios = d.scenarioId ? live.filter((x) => x.id === d.scenarioId) : live;
    const employments = incomes.filter((i) => i.incomeType === 'employment' && i.personId === d.personId);
    return (
      <>
        <DcPensionForm key={d.id} formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={d} scenario={scenario} risk={risk} label={label} onSave={(v) => saveDc(d.id, v)} onDone={done} />
        <SubCard
          title="Contributions"
          note="All the options are on the Contributions page."
          addLabel="Add contribution"
          onAdd={onOpenContribution ? () => onOpenContribution({ potId: d.id }) : undefined}
          items={contributionsFor(contributions, d.id).map((x) => {
            const text = contributionSummary(x, employments, caseStartTaxYear);
            return { key: x.id, text, editLabel: `Edit ${text}`, onEdit: () => onOpenContribution?.({ id: x.id }) };
          })}
          empty="None yet."
        />
        {potScenarios.length > 0 && (
          <>
            <DcWithdrawalPlans key={`w${d.id}`} scenarios={potScenarios} scenarioId={openId} pot={d} events={events} onSave={saveChoice} onDelete={clearChoice}
              holder={person} people={people} firstYear={caseStartTaxYear} previewAnnuity={previewAnnuity}
            />
            <DcTransfers
              key={`t${d.id}`} scenarios={potScenarios} scenarioId={openId} pot={d} others={everyDcPension.filter((x) => x.personId === d.personId && x.id !== d.id)}
              caseStartTaxYear={caseStartTaxYear} holder={person} events={events} onSave={saveChoice} onDelete={clearChoice}
            />
          </>
        )}
      </>
    );
  };

  const addForm = (kind: Kind): ReactNode => {
    if (kind === 'state') return <StatePensionForm key="state" formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={withoutState} label="Add State Pension" onSave={saveState} onDone={done} />;
    if (kind === 'db') return <DbPensionForm key="db" formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} label="Add defined benefit scheme" onSave={(v) => saveDb(null, v)} onDone={done} />;
    if (kind === 'annuity') return <AnnuityForm key="annuity" formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} household={household()} label="Add annuity" onSave={(v) => saveAnnuity(null, v)} onDone={done} />;
    return <DcPensionForm key="dc" formId={FORM_ID} caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} scenario={scenario} risk={risk} label="Add defined contribution pension" onSave={(v) => saveDc(null, v)} onDone={doneDc} preset={addForTransfer ? { scenarioPlan: true } : undefined} />;
  };

  const deleteTitle = deleting?.kind === 'db' ? deleting.record.schemeName : deleting?.kind === 'annuity' ? `the ${deleting.record.provider} annuity` : deleting?.kind === 'dc' ? `the ${deleting.record.provider} pension` : 'State Pension';
  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Pensions"
        description="Pension pots, final salary schemes, State Pensions and annuities. Allowances and protections are on each person."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <Button onClick={() => { setOpen(null); setActionError(null); setAdding(null); }} disabled={clients.length === 0} title={clients.length === 0 ? 'Add the clients under People first' : undefined}>Add pension</Button>
          </>
        )}
      />
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {all.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length
            ? 'No pensions added yet. Add each client’s State Pension, from their DWP forecast or National Insurance record, any defined benefit schemes, any annuities being paid and any pension pots.'
            : 'Add the clients under People first; pensions are recorded for clients.'}
        </p>
      )}

      {personIds.map((personId) => {
        const mine = all.filter((r) => r.record.personId === personId);
        const of = <K extends Kind>(k: K) => mine.filter((r) => r.kind === k).map((r) => r.record) as Extract<Rec, { kind: K }>['record'][];
        return (
          <RecordGroup key={personId} title={nameOf(personId)} total={pensionGroupTotal({ dc: of('dc'), db: of('db'), state: of('state'), annuities: of('annuity') })}>
            {mine.map(row)}
          </RecordGroup>
        );
      })}

      <p className="mt-5 rounded-[10px] bg-surface-muted px-3.5 py-3 text-[13px] text-ink-2">
        Lump sum allowances, protections, the MPAA date and small pots taken are set on each person (People).
      </p>
      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={current ? `Pensions · ${TYPE_LABELS[current.kind]}` : 'Pensions'}
        title={current ? `Edit: ${titleOf(current)}` : 'Add pension'}
        typeLabel={current ? TYPE_LABELS[current.kind] : undefined}
        saveLabel={current ? 'Save changes' : 'Add pension'}
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {adding !== false && (
          <>
            <TypeTiles
              options={TILES.map((t) => ({ ...t, disabled: t.value === 'state' && withoutState.length === 0 }))}
              value={adding} onChange={(k) => setAdding(k)}
            />
            {adding && addForm(adding)}
            {adding && LATER[adding] && <p className="mt-3.5 rounded-lg bg-surface-muted px-3 py-2.5 text-[13px] text-ink-2">Once it’s saved, add here: {LATER[adding]}.</p>}
          </>
        )}
        {current && editing(current)}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleteTitle}?`}
        description={`It is removed from this case and every scenario in it${deleting && (deleting.kind === 'state' || deleting.kind === 'db') && events.some((e) => e.statePensionId === deleting.record.id || e.dbPensionId === deleting.record.id) ? ', with the scenario choices about it' : ''}${deleting?.kind === 'dc' ? dcDeleteNote(events, contributions, deleting.record.id) : ''}. Clones of the case keep their own copy.`}
        confirmLabel={deleting?.kind === 'db' ? 'Delete scheme' : deleting?.kind === 'annuity' ? 'Delete annuity' : deleting?.kind === 'dc' ? 'Delete pension' : 'Delete State Pension'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
