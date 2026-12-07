import { useState } from 'react';
import type { CashAccount, CashAccountSave, Person } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError } from '../../kit';
import { cashAccountSummary } from '../cashAccounts';
import { CashAccountForm } from '../components/CashAccountForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  cashAccounts: CashAccount[];
  reload: () => void;
}

/**
 * The Assets section. Cash accounts so far (FAT-73), each owned by one client or jointly; pension pots are
 * under Pensions. Investments, property and other assets arrive in Phases 3d, 3e and 5.
 */
export function AssetsPanel({ caseId, clientId, valuationDate, people, cashAccounts, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new-cash' | null>(null);
  const [deleting, setDeleting] = useState<CashAccount | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);

  async function save(id: string | null, values: CashAccountSave) {
    await repo.cashAccounts.save(id, values);
    reload();
  }
  async function remove(a: CashAccount) {
    setActionError(null);
    try {
      await repo.cashAccounts.delete(a.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <div className="space-y-3">
      {clients.length > 0 ? (
        <Button type="button" onClick={() => setOpen('new-cash')}>Add cash account</Button>
      ) : (
        <p className="text-sm text-ink-muted">Add the clients under People first; assets are owned by clients.</p>
      )}
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new-cash' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New cash account</p>
          <CashAccountForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} label="Add cash account" onSave={(v) => save(null, v)} onDone={() => setOpen(null)} />
        </div>
      )}

      {cashAccounts.length === 0 && open !== 'new-cash' && clients.length > 0 && (
        <p className="text-sm text-ink-muted">No cash accounts added yet. Add each current account, savings account and cash ISA, with its balance and interest rate.</p>
      )}

      {cashAccounts.length > 0 && (
        <section aria-label="Cash" className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Cash</h3>
          <ul className="space-y-2.5">
            {cashAccounts.map((a) => {
              const label = `${a.name} cash account`;
              const isOpen = open === a.id;
              return (
                <li key={a.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : a.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{a.name}</span>
                        {a.isCashIsa && <Badge tone="neutral">Cash ISA</Badge>}
                        {a.owners.length > 1 && <Badge tone="neutral">Joint</Badge>}
                      </span>
                      <span className="mt-0.5 block text-ink-muted">{cashAccountSummary(a, people)}</span>
                    </span>
                  </button>
                  {isOpen && (
                    <CashAccountForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={clients} record={a}
                      label={`Edit ${label}`} onSave={(v) => save(a.id, v)} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(a)} aria-label={`Delete ${label}`}>
                          Delete
                        </Button>
                      )}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="pt-3 text-sm text-ink-muted">
        Each account earns interest on its balance at the start of each tax year, at its own rate or the cash interest setting. The interest stays in the account, and each owner’s share is their savings income: taxed after their other income, with the starting rate for savings and the personal savings allowance, or tax-free in a cash ISA. Paying in and taking money out come in Phase 5. Pension pots are under Pensions.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete the ${deleting?.name ?? ''} account?`}
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete account"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}
