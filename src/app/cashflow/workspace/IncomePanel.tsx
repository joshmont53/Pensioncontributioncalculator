import { useState } from 'react';
import { type IncomeWithDetails, type Person } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError } from '../../kit';
import { fullName } from '../clients';
import { IncomeForm } from '../components/IncomeForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatMoney } from '../../format';
import { incomeRecipients, incomeSummary } from '../incomes';
import { CERTAINTY_LABELS, INCOME_TYPE_LABELS } from '../labels';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (an income may name someone since archived). */
  people: Person[];
  incomes: IncomeWithDetails[];
  reload: () => void;
}

/** The Income section (FAT-153): grouped by who receives it; each income opens into its form in place. */
export function IncomePanel({ caseId, clientId, caseStartTaxYear, people, incomes, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<IncomeWithDetails | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id && byId.has(id) ? fullName(byId.get(id)!) : 'No recipient');
  const titleOf = (i: IncomeWithDetails) => i.description ?? INCOME_TYPE_LABELS[i.incomeType];
  const noClients = incomeRecipients(people).length === 0;

  // household order, then the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const groups = [...new Set(incomes.map((i) => i.personId))]
    .sort((a, b) => (order.get(a ?? '') ?? Infinity) - (order.get(b ?? '') ?? Infinity))
    .map((personId) => ({ personId, items: incomes.filter((i) => i.personId === personId) }));

  async function save(id: string | null, values: Parameters<typeof repo.incomes.save>[1]) {
    await repo.incomes.save(id, values);
    reload();
  }

  async function remove(i: IncomeWithDetails) {
    setActionError(null);
    try {
      await repo.incomes.delete(i.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const form = (income?: IncomeWithDetails) => (
    <IncomeForm
      caseId={caseId}
      clientId={clientId}
      caseStartTaxYear={caseStartTaxYear}
      recipients={incomeRecipients(people, income?.personId ?? null)}
      income={income}
      label={income ? `Edit ${titleOf(income)}, ${nameOf(income.personId)}` : 'Add income'}
      onSave={(v) => save(income?.id ?? null, v)}
      onDone={() => setOpen(null)}
      extra={income && (
        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(income)} aria-label={`Delete ${titleOf(income)}, ${nameOf(income.personId)}`}>
          Delete
        </Button>
      )}
    />
  );

  return (
    <div className="space-y-3">
      <Button onClick={() => setOpen('new')} disabled={noClients || open === 'new'}>Add income</Button>
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New income</p>
          {form()}
        </div>
      )}

      {incomes.length === 0 && open !== 'new' && (
        <p className="text-sm text-ink-muted">
          {noClients
            ? 'Add the clients under People first; income is recorded for clients.'
            : 'No income added yet. Add salaries, self-employed profits and any other income the household receives.'}
        </p>
      )}

      {groups.map(({ personId, items }) => (
        <section key={personId ?? 'none'} aria-label={nameOf(personId)} className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{nameOf(personId)}</h3>
          <ul className="space-y-2.5">
            {items.map((i) => {
              const title = titleOf(i);
              const label = `${title}, ${nameOf(i.personId)}`;
              const isOpen = open === i.id;
              return (
                <li key={i.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : i.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{title}</span>
                        {i.description && <Badge tone="neutral">{INCOME_TYPE_LABELS[i.incomeType]}</Badge>}
                        {i.certainty !== 'confirmed' && <Badge tone="outline">{CERTAINTY_LABELS[i.certainty]}</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{incomeSummary(i, caseStartTaxYear)}</span>
                      {(i.employment?.bonusAmount ?? 0) > 0 && <span className="block text-ink-muted">Plus a bonus of {formatMoney(i.employment!.bonusAmount)} a year</span>}
                      {i.employment?.isDirector && <span className="block text-ink-muted">Company director</span>}
                      {i.selfEmployment?.usesTradingAllowance && <span className="block text-ink-muted">No expenses claimed: trading allowance used</span>}
                    </span>
                  </button>
                  {isOpen && form(i)}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <p className="pt-3 text-sm text-ink-muted">
        Amounts are in today’s money, as at the valuation date. Rental income needs a property, so it’s added with the property under Assets from Phase 3e.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting ? titleOf(deleting) : 'income'}?`}
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete income"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}
