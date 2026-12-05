import { useState } from 'react';
import type { IncomeWithDetails, Person } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatMoney } from '../format';
import { incomeRecipients, incomeSummary } from '../incomes';
import { CERTAINTY_LABELS, INCOME_TYPE_LABELS } from '../labels';
import { ConfirmDialog } from './form';
import { IncomeFormDialog } from './IncomeFormDialog';
import { Section } from './Section';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (an income may name someone since archived). */
  people: Person[];
  incomes: IncomeWithDetails[];
  reload: () => void;
}

/** A case's incomes (FAT-56): earnings, gifts and other income, grouped by who receives them. */
export function IncomesSection({ caseId, clientId, caseStartTaxYear, people, incomes, reload }: Props) {
  const repo = useRepository();
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState<IncomeWithDetails | 'new' | null>(null);
  const [deleting, setDeleting] = useState<IncomeWithDetails | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id && byId.has(id) ? fullName(byId.get(id)!) : 'No recipient');
  const titleOf = (i: IncomeWithDetails) => i.description ?? INCOME_TYPE_LABELS[i.incomeType];
  const recipients = incomeRecipients(people, editing && editing !== 'new' ? editing.personId : null);
  const noClients = incomeRecipients(people).length === 0;

  // household order (as listed on the client page), then the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const groups = [...new Set(incomes.map((i) => i.personId))]
    .sort((a, b) => (order.get(a ?? '') ?? Infinity) - (order.get(b ?? '') ?? Infinity))
    .map((personId) => ({ personId, items: incomes.filter((i) => i.personId === personId) }));

  async function remove(i: IncomeWithDetails) {
    setActionError(null);
    try {
      await repo.incomes.delete(i.id);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <>
      <Section
        title="Income"
        error={actionError}
        isEmpty={incomes.length === 0}
        empty={
          noClients
            ? 'Add the clients on the client page first; income is recorded for clients.'
            : 'No income added yet. Add salaries, self-employed profits and any other income the household receives.'
        }
        actions={
          <Button size="sm" onClick={() => setEditing('new')} disabled={noClients}>
            Add income
          </Button>
        }
      >
        <div className="space-y-4 px-6 pb-4">
          {groups.map(({ personId, items }) => (
            <div key={personId ?? 'none'}>
              <h3 className="mb-2 text-sm font-medium text-[#8a8a84]">{nameOf(personId)}</h3>
              <ul className="grid gap-3 sm:grid-cols-2">
                {items.map((i) => {
                  const title = titleOf(i);
                  const label = `${title}, ${nameOf(i.personId)}`;
                  return (
                    <li key={i.id} aria-label={label} className="rounded-xl border border-black/8 p-4 text-sm">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[#1a1a18]">{title}</span>
                        {i.description && <Badge variant="secondary">{INCOME_TYPE_LABELS[i.incomeType]}</Badge>}
                        {i.certainty !== 'confirmed' && <Badge variant="outline">{CERTAINTY_LABELS[i.certainty]}</Badge>}
                      </div>
                      <p className="text-[#1a1a18]">{incomeSummary(i, caseStartTaxYear)}</p>
                      {(i.employment?.bonusAmount ?? 0) > 0 && (
                        <p className="text-[#8a8a84]">Plus a bonus of {formatMoney(i.employment!.bonusAmount)} a year</p>
                      )}
                      {i.employment?.isDirector && <p className="text-[#8a8a84]">Company director</p>}
                      {i.selfEmployment?.usesTradingAllowance && <p className="text-[#8a8a84]">No expenses claimed: trading allowance used</p>}
                      <div className="mt-3 flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => setEditing(i)} aria-label={`Edit ${label}`}>
                          Edit
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setDeleting(i)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <IncomeFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        caseId={caseId}
        clientId={clientId}
        caseStartTaxYear={caseStartTaxYear}
        recipients={recipients}
        income={editing === 'new' || editing === null ? undefined : editing}
        onSave={async (values) => {
          await repo.incomes.save(editing === 'new' || editing === null ? null : editing.id, values);
          reload();
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting ? titleOf(deleting) : 'income'}?`}
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete income"
        onConfirm={() => deleting && remove(deleting)}
      />
    </>
  );
}
