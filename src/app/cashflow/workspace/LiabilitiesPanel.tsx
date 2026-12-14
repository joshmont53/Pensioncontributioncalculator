import { useMemo, useState } from 'react';
import {
  LIABILITY_CATEGORY_LABELS, resolveYearConfig, taxYearLabel,
  type AssumptionOverride, type CashAccount, type Liability, type LiabilitySave, type Person, type Property, type Scenario,
  type ScenarioEvent, type ScenarioEventSave, type StudentLoan, type StudentLoanSave,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, TypeTiles } from '../../kit';
import { formatMoney } from '../../format';
import { fullName } from '../clients';
import { LiabilityChanges } from '../components/LiabilityChanges';
import { LoanForm, MortgageForm } from '../components/LiabilityForms';
import { STUDENT_LOAN_PILLS, StudentLoanForm } from '../components/StudentLoanForm';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { liabilityGroups, liabilitySub, liabilityTags, liabilityTitle } from '../liabilities';
import { studentLoanSummary, studentLoansOf } from '../studentLoans';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  valuationDate: string;
  /** Everyone in the household, archived included (a loan may name someone since archived). */
  people: Person[];
  studentLoans: StudentLoan[];
  /** Mortgages, loans and credit (FAT-101). */
  liabilities: Liability[];
  /** The case's properties (what a mortgage is secured on) and cash accounts (what can offset it). */
  properties: Property[];
  cashAccounts: CashAccount[];
  /** The open scenario, the case's scenarios and their events: a mortgage's changes in each scenario. */
  scenario: Scenario;
  scenarios: Scenario[];
  events: ScenarioEvent[];
  /** The settings overrides the case sees: the base rate, for the monthly payment shown. */
  overrides: AssumptionOverride[];
  /** A mortgage, loan or credit card to open straight away (`?liability=`, e.g. from a property's linked records). */
  initialOpen?: string | null;
  reload: () => void;
}

type Kind = 'mort' | 'loan' | 'sl';
/** The add tiles, as the FactLiabilities board. */
const TILES: { value: Kind; label: string; description: string; disabled?: boolean; title?: string }[] = [
  { value: 'mort', label: 'Mortgage', description: 'New: repayment, interest only, part and part' },
  { value: 'loan', label: 'Loan or credit', description: 'New: personal loan, car finance, credit card' },
  { value: 'sl', label: 'Student loan', description: 'Plan 1, 2, 4, 5 or postgraduate' },
];
const KIND_LABELS: Record<Kind, string> = { mort: 'Mortgage', loan: 'Loan or credit', sl: 'Student loan' };
const FORM_ID = 'liability-form';
const TITLE_ID = 'liabilities-title';
const YEARS_OFFERED = 50; // not-config: tax years offered for a change

type Open = { kind: 'sl' | 'debt'; id: string };
type Deleting = { kind: 'sl'; loan: StudentLoan } | { kind: 'debt'; debt: Liability };

/**
 * The Liabilities page (FAT-86, FAT-101; as the FactLiabilities board): mortgages, loans and credit, and student loans.
 * Case facts, the same in every scenario; a mortgage's changes in a scenario sit on the record, under "Changes in each
 * scenario". A record opens in the panel beside the list.
 */
export function LiabilitiesPanel({ caseId, clientId, caseStartTaxYear, valuationDate, people, studentLoans, liabilities, properties, cashAccounts, scenario, scenarios, events, overrides, initialOpen = null, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<Open | null>(() => (initialOpen && liabilities.some((l) => l.id === initialOpen) ? { kind: 'debt', id: initialOpen } : null));
  // false: not adding; null: adding, no type picked yet
  const [adding, setAdding] = useState<Kind | null | false>(false);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const byId = new Map(people.map((p) => [p.id, p]));
  const loanRecord = open?.kind === 'sl' ? studentLoans.find((l) => l.id === open.id) ?? null : null;
  const debtRecord = open?.kind === 'debt' ? liabilities.find((l) => l.id === open.id) ?? null : null;
  const panelOpen = adding !== false || loanRecord !== null || debtRecord !== null;
  // the clients, then anyone a loan still names
  const order = people.filter((p) => clients.includes(p) || studentLoans.some((l) => l.personId === p.id));
  const loans = order.flatMap((p) => studentLoansOf(studentLoans, p.id));
  const holder = (l: StudentLoan) => byId.get(l.personId);
  const takenFor = (except: string | null) => (personId: string) => studentLoansOf(studentLoans, personId).filter((x) => x.id !== except).map((x) => x.plan);
  const live = scenarios.filter((s) => !s.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const years = Array.from({ length: YEARS_OFFERED }, (_, i) => caseStartTaxYear + i);
  const baseRate = useMemo(
    () => Number(resolveYearConfig(caseStartTaxYear, { overrides, caseId, scenarioId: scenario.id }).values['economic.baseRate']),
    [caseStartTaxYear, overrides, caseId, scenario.id],
  );
  const homes = properties.map((p) => ({ id: p.id, name: p.name }));
  // the case's own accounts: a scenario's new plan starts at nil (FAT-172)
  const accounts = cashAccounts.filter((a) => a.scenarioId == null).map((a) => ({ id: a.id, name: a.name }));
  const groups = liabilityGroups(liabilities);

  function select(o: Open) {
    setActionError(null);
    setAdding(false);
    setOpen(o);
  }
  function close() {
    setAdding(false);
    setOpen(null);
  }
  const done = () => { reload(); close(); };
  const saveLoan = (id: string | null) => async (values: StudentLoanSave) => { await repo.studentLoans.save(id, values); };
  const saveDebt = (id: string | null) => async (values: LiabilitySave) => { await repo.liabilities.save(id, values); };
  async function saveEvent(id: string | null, v: ScenarioEventSave) { await repo.scenarioEvents.save(id, v); reload(); }
  async function deleteEvent(id: string) { await repo.scenarioEvents.delete(id); reload(); }
  async function remove(d: Deleting) {
    setActionError(null);
    try {
      if (d.kind === 'sl') await repo.studentLoans.delete(d.loan.id);
      else await repo.liabilities.delete(d.debt.id);
      close();
      reload();
    } catch (err) {
      setActionError(toRepositoryError(err).message);
    }
  }

  const nameOf = (l: StudentLoan) => {
    const p = holder(l);
    return p ? fullName(p) : 'Someone no longer in the household';
  };
  const common = { formId: FORM_ID, caseId, clientId, caseStartTaxYear, valuationDate, onDone: done };
  const debtForm = (kind: 'mort' | 'loan', record: Liability | null) => {
    const label = record ? `Edit ${record.name}` : kind === 'mort' ? 'Add mortgage' : 'Add loan or credit';
    const formProps = { ...common, label, clients, record, onSave: saveDebt(record?.id ?? null) };
    return kind === 'mort'
      ? <MortgageForm key={record?.id ?? 'new-mort'} {...formProps} properties={homes} cashAccounts={accounts} />
      : <LoanForm key={record?.id ?? 'new-loan'} {...formProps} />;
  };
  const isEmpty = loans.length === 0 && liabilities.length === 0;
  const debtKind: 'mort' | 'loan' | null = debtRecord ? (debtRecord.category === 'mortgage' ? 'mort' : 'loan') : null;
  const current = loanRecord ?? debtRecord;
  const tiles = TILES.map((t) => (t.value === 'mort' && homes.length === 0 ? { ...t, disabled: true, title: 'Add the property under Assets first' } : t));

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(panelOpen)}>
      <PageHeader
        id={TITLE_ID}
        title="Liabilities"
        description="Mortgages, loans, credit and student loans."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <Button
              onClick={() => { setOpen(null); setActionError(null); setAdding(null); }}
              disabled={clients.length === 0} title={clients.length === 0 ? 'Add the clients under People first' : undefined}
            >
              Add liability
            </Button>
          </>
        )}
      />
      {actionError && !panelOpen && <InlineError className="mb-4">{actionError}</InlineError>}

      {isEmpty && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length ? 'No liabilities added yet. Add each mortgage, loan, credit card and student loan.' : 'Add the clients under People first.'}
        </p>
      )}

      {groups.map((g) => (
        <RecordGroup key={g.name} title={g.name} total={formatMoney(g.items.reduce((t, l) => t + l.balance, 0))}>
          {g.items.map((l) => {
            const title = liabilityTitle(l, homes);
            return (
              <RecordRow
                key={l.id} label={`Open ${title}`} title={title} sub={liabilitySub(l, people)} tags={liabilityTags(l, caseStartTaxYear, baseRate)}
                value={formatMoney(l.balance)} onSelect={() => select({ kind: 'debt', id: l.id })} selected={open?.kind === 'debt' && open.id === l.id}
              />
            );
          })}
        </RecordGroup>
      ))}

      {loans.length > 0 && (
        <RecordGroup title="Student loans" total={formatMoney(loans.reduce((t, l) => t + l.balance, 0))}>
          {loans.map((l) => (
            <RecordRow
              key={l.id} label={`Open ${STUDENT_LOAN_PILLS[l.plan]}, ${nameOf(l)}`} title={STUDENT_LOAN_PILLS[l.plan]}
              sub={`${holder(l)?.firstName ?? 'Someone no longer in the household'} · repayments from ${taxYearLabel(l.firstRepaymentTaxYear)}`}
              value={formatMoney(l.balance)} onSelect={() => select({ kind: 'sl', id: l.id })} selected={open?.kind === 'sl' && open.id === l.id}
            />
          ))}
        </RecordGroup>
      )}

      <p className="mt-5 text-[13px] text-ink-muted">
        Click a record to edit it. Facts are the same in every scenario; plans for a scenario sit on the record, under “in each scenario”.
      </p>

      <RecordPanel
        open={panelOpen}
        onOpenChange={(o) => !o && close()}
        kicker={loanRecord ? 'Liabilities · Student loan' : debtKind ? `Liabilities · ${KIND_LABELS[debtKind]}` : 'Liabilities'}
        title={loanRecord ? `Edit: ${STUDENT_LOAN_PILLS[loanRecord.plan]}, ${nameOf(loanRecord)}` : debtRecord ? `Edit: ${debtRecord.name}` : 'Add liability'}
        typeLabel={loanRecord ? 'Student loan' : debtRecord ? LIABILITY_CATEGORY_LABELS[debtRecord.category] : undefined}
        saveLabel={current ? 'Save changes' : 'Add liability'}
        formId={FORM_ID}
        onDelete={loanRecord ? () => setDeleting({ kind: 'sl', loan: loanRecord }) : debtRecord ? () => setDeleting({ kind: 'debt', debt: debtRecord }) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {adding !== false && (
          <>
            <TypeTiles options={tiles} value={adding} onChange={(k) => setAdding(k)} />
            {adding === 'sl' && <StudentLoanForm key="new" {...common} label="Add student loan" people={clients} takenFor={takenFor(null)} onSave={saveLoan(null)} />}
            {(adding === 'mort' || adding === 'loan') && debtForm(adding, null)}
          </>
        )}
        {loanRecord && (
          <StudentLoanForm
            key={loanRecord.id} {...common} label={`Edit ${studentLoanSummary(loanRecord)}`} loan={loanRecord}
            people={order.filter((p) => clients.includes(p) || p.id === loanRecord.personId)} takenFor={takenFor(loanRecord.id)} onSave={saveLoan(loanRecord.id)}
          />
        )}
        {debtRecord && debtKind && (
          <>
            {debtForm(debtKind, debtRecord)}
            {debtKind === 'mort' && (
              <LiabilityChanges
                key={`changes${debtRecord.id}`} scenarios={live} scenarioId={scenario.id} caseId={caseId} liability={debtRecord} years={years} events={events}
                onSave={saveEvent} onDelete={deleteEvent}
              />
            )}
          </>
        )}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting?.kind === 'sl' ? 'Delete this student loan?' : `Delete ${deleting?.kind === 'debt' ? deleting.debt.name : 'it'}?`}
        description={deleting?.kind === 'sl'
          ? `${studentLoanSummary(deleting.loan)}. It’s removed from every scenario.`
          : deleting?.kind === 'debt'
            ? `It’s removed from this case and every scenario in it${events.some((e) => e.liabilityId === deleting.debt.id) ? ', with its changes in each scenario' : ''}. Clones of the case keep their own copy.`
            : ''}
        confirmLabel={deleting?.kind === 'sl' ? 'Delete loan' : 'Delete liability'}
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
