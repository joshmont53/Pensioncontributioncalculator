import { useState } from 'react';
import { taxYearLabel, type Person, type StudentLoan, type StudentLoanSave } from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, TypeTiles } from '../../kit';
import { formatMoney } from '../../format';
import { fullName } from '../clients';
import { STUDENT_LOAN_PILLS, StudentLoanForm } from '../components/StudentLoanForm';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { studentLoanSummary, studentLoansOf } from '../studentLoans';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  valuationDate: string;
  /** Everyone in the household, archived included (a loan may name someone since archived). */
  people: Person[];
  studentLoans: StudentLoan[];
  reload: () => void;
}

type Kind = 'mort' | 'loan' | 'sl';
/** The add tiles, as the FactLiabilities board: mortgages and loans arrive in Phase 4. */
const TILES: { value: Kind; label: string; description: string; disabled?: boolean; title?: string }[] = [
  { value: 'mort', label: 'Mortgage', description: 'New: repayment, interest only, part and part', disabled: true, title: 'Arrives in Phase 4' },
  { value: 'loan', label: 'Loan or credit', description: 'New: personal loan, car finance, credit card', disabled: true, title: 'Arrives in Phase 4' },
  { value: 'sl', label: 'Student loan', description: 'Plan 1, 2, 4, 5 or postgraduate' },
];
const FORM_ID = 'liability-form';
const TITLE_ID = 'liabilities-title';

/**
 * The Liabilities page (FAT-86; as the FactLiabilities board from FAT-188): student loans so far, one per plan per
 * client, repaid from income through PAYE or self-assessment. Case facts, the same in every scenario. A record opens
 * in the panel beside the list. Mortgages and other loans come in Phase 4.
 */
export function LiabilitiesPanel({ caseId, clientId, caseStartTaxYear, valuationDate, people, studentLoans, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | null>(null);
  // false: not adding; null: adding, no type picked yet
  const [adding, setAdding] = useState<Kind | null | false>(false);
  const [deleting, setDeleting] = useState<StudentLoan | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const byId = new Map(people.map((p) => [p.id, p]));
  const current = open ? studentLoans.find((l) => l.id === open) ?? null : null;
  const panelOpen = adding !== false || current !== null;
  // the clients, then anyone a loan still names
  const order = people.filter((p) => clients.includes(p) || studentLoans.some((l) => l.personId === p.id));
  const loans = order.flatMap((p) => studentLoansOf(studentLoans, p.id));
  const holder = (l: StudentLoan) => byId.get(l.personId);
  const takenFor = (except: string | null) => (personId: string) => studentLoansOf(studentLoans, personId).filter((x) => x.id !== except).map((x) => x.plan);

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
  const save = (id: string | null) => async (values: StudentLoanSave) => { await repo.studentLoans.save(id, values); };
  async function remove(l: StudentLoan) {
    setActionError(null);
    try {
      await repo.studentLoans.delete(l.id);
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

      {loans.length === 0 && (
        <p className="mb-4 text-sm text-ink-muted">
          {clients.length ? 'No liabilities added yet. Add each client’s student loans; mortgages and other loans arrive in Phase 4.' : 'Add the clients under People first.'}
        </p>
      )}

      {loans.length > 0 && (
        <RecordGroup title="Student loans" total={formatMoney(loans.reduce((t, l) => t + l.balance, 0))}>
          {loans.map((l) => (
            <RecordRow
              key={l.id} label={`Open ${STUDENT_LOAN_PILLS[l.plan]}, ${nameOf(l)}`} title={STUDENT_LOAN_PILLS[l.plan]}
              sub={`${holder(l)?.firstName ?? 'Someone no longer in the household'} · repayments from ${taxYearLabel(l.firstRepaymentTaxYear)}`}
              value={formatMoney(l.balance)} onSelect={() => select(l.id)} selected={open === l.id}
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
        kicker={current ? 'Liabilities · Student loan' : 'Liabilities'}
        title={current ? `Edit: ${STUDENT_LOAN_PILLS[current.plan]}, ${nameOf(current)}` : 'Add liability'}
        typeLabel={current ? 'Student loan' : undefined}
        saveLabel={current ? 'Save changes' : 'Add liability'}
        formId={FORM_ID}
        onDelete={current ? () => setDeleting(current) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {adding !== false && (
          <>
            <TypeTiles options={TILES} value={adding} onChange={(k) => setAdding(k)} />
            {adding === 'sl' && <StudentLoanForm key="new" {...common} label="Add student loan" people={clients} takenFor={takenFor(null)} onSave={save(null)} />}
          </>
        )}
        {current && (
          <StudentLoanForm
            key={current.id} {...common} label={`Edit ${studentLoanSummary(current)}`} loan={current}
            people={order.filter((p) => clients.includes(p) || p.id === current.personId)} takenFor={takenFor(current.id)} onSave={save(current.id)}
          />
        )}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this student loan?"
        description={deleting ? `${studentLoanSummary(deleting)}. It’s removed from every scenario.` : ''}
        confirmLabel="Delete loan"
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
