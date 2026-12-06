import { useState } from 'react';
import type { Person, StatePension, StatePensionSave } from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, Menu, MenuItem, MenuNote } from '../../kit';
import { fullName } from '../clients';
import { StatePensionForm } from '../components/StatePensionForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { statePensionSummary } from '../statePensions';

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Everyone in the household, archived included (a record may name someone since archived). */
  people: Person[];
  statePensions: StatePension[];
  /** Opens this State Pension's form straight away (from the Income section's link). */
  initialOpen?: string | null;
  reload: () => void;
}

/**
 * The Pensions section (FAT-63): guaranteed pension income, each its own record (not an income type).
 * State Pension now; defined benefit schemes (FAT-64) and annuities in payment (FAT-65) follow.
 * Grouped by person; each record opens into its form in place.
 */
export function PensionsPanel({ caseId, clientId, valuationDate, people, statePensions, initialOpen = null, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new-state' | null>(initialOpen);
  const [deleting, setDeleting] = useState<StatePension | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string) => (byId.has(id) ? fullName(byId.get(id)!) : 'Someone no longer in the household');
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  const without = clients.filter((p) => !statePensions.some((sp) => sp.personId === p.id));

  // household order
  const order = new Map(people.map((p, n) => [p.id, n]));
  const sorted = [...statePensions].sort((a, b) => (order.get(a.personId) ?? Infinity) - (order.get(b.personId) ?? Infinity));

  async function save(values: StatePensionSave) {
    await repo.statePensions.save(values);
    reload();
  }

  async function remove(sp: StatePension) {
    setActionError(null);
    try {
      await repo.statePensions.delete(sp.id);
      setOpen(null);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <div className="space-y-3">
      <Menu label="Add pension" trigger={<span className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white">Add pension</span>} align="start">
        <MenuNote>Guaranteed pension income. Pension pots (DC) are assets, from Phase 3b.</MenuNote>
        {without.length > 0 ? (
          <MenuItem onSelect={() => setOpen('new-state')}>State Pension</MenuItem>
        ) : (
          <p className="px-3 py-2 text-sm text-ink-muted">State Pension: {clients.length ? 'every client has one' : 'add the clients under People first'}</p>
        )}
        <p className="px-3 py-2 text-sm text-ink-muted">Defined benefit scheme: coming in FAT-64</p>
        <p className="px-3 py-2 text-sm text-ink-muted">Annuity in payment: coming in FAT-65</p>
      </Menu>
      {actionError && <InlineError>{actionError}</InlineError>}

      {open === 'new-state' && (
        <div className="rounded-xl border border-brand">
          <p className="px-4 pt-3 text-sm font-medium text-ink">New State Pension</p>
          <StatePensionForm caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={without} label="Add State Pension" onSave={save} onDone={() => setOpen(null)} />
        </div>
      )}

      {statePensions.length === 0 && open !== 'new-state' && (
        <p className="text-sm text-ink-muted">
          {clients.length
            ? 'No pensions added yet. Add each client’s State Pension, from their DWP forecast or their National Insurance record.'
            : 'Add the clients under People first; pensions are recorded for clients.'}
        </p>
      )}

      {[...new Set(sorted.map((sp) => sp.personId))].map((personId) => (
        <section key={personId} aria-label={nameOf(personId)} className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{nameOf(personId)}</h3>
          <ul className="space-y-2.5">
            {sorted.filter((sp) => sp.personId === personId).map((sp) => {
              const person = byId.get(sp.personId);
              const label = `State Pension, ${nameOf(sp.personId)}`;
              const isOpen = open === sp.id;
              return (
                <li key={sp.id} aria-label={label} className={`rounded-xl border ${isOpen ? 'border-brand' : 'border-line'}`}>
                  <button
                    type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${label}`}
                    onClick={() => setOpen(isOpen ? null : sp.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="font-medium text-ink">State Pension</span>
                      <span className="mt-0.5 block text-ink-muted">{person ? statePensionSummary(sp, person) : 'Not projected'}</span>
                    </span>
                  </button>
                  {isOpen && person && (
                    <StatePensionForm
                      caseId={caseId} clientId={clientId} valuationDate={valuationDate} people={[person]} record={sp}
                      label={`Edit ${label}`} onSave={save} onDone={() => setOpen(null)}
                      extra={(
                        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(sp)} aria-label={`Delete ${label}`}>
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
      ))}

      <p className="pt-3 text-sm text-ink-muted">
        The income each pension pays is worked out in the projection and shown under Income. It’s taxed as income, with no National Insurance.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete State Pension?"
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete State Pension"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}
