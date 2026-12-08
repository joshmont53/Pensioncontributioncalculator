import { useState } from 'react';
import { type Annuity, type DbPension, type IncomeWithDetails, type Person, type Property, type StatePension } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, InlineError } from '../../kit';
import { fullName } from '../clients';
import { IncomeForm } from '../components/IncomeForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatMoney } from '../../format';
import { incomeRecipients, incomeSummary, rentalText, riseText } from '../incomes';
import { CERTAINTY_LABELS, INCOME_TYPE_LABELS } from '../labels';
import { annuityPeriod, annuitySummary } from '../annuities';
import { dbFirstYear, dbPensionSummary } from '../dbPensions';
import { statePensionFirstYear, statePensionSummary } from '../statePensions';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** Everyone in the household, archived included (an income may name someone since archived). */
  people: Person[];
  incomes: IncomeWithDetails[];
  /** The case's properties, which rental income belongs to (FAT-78). */
  properties?: Property[];
  /** Shown read-only: the engine works out their income (FAT-63). */
  statePensions?: StatePension[];
  /** Shown read-only, likewise (FAT-64). */
  dbPensions?: DbPension[];
  annuities?: Annuity[];
  /** Opens a pension record in the Pensions section. */
  onOpenPension?: (id: string) => void;
  reload: () => void;
}

/** The Income section (FAT-153): grouped by who receives it; each income opens into its form in place. */
export function IncomePanel({ caseId, clientId, caseStartTaxYear, people, incomes, properties = [], statePensions = [], dbPensions = [], annuities = [], onOpenPension, reload }: Props) {
  const repo = useRepository();
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<IncomeWithDetails | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id && byId.has(id) ? fullName(byId.get(id)!) : 'No recipient');
  /** Rental income has no single recipient: it's named by its property, and grouped on its own. */
  const propertyName = (i: IncomeWithDetails) => properties.find((p) => p.id === i.rental?.propertyAssetId)?.name ?? 'No property';
  const whoOf = (i: IncomeWithDetails) => (i.incomeType === 'rental' ? propertyName(i) : nameOf(i.personId));
  const groupName = (id: string | null) => (id == null && incomes.some((i) => i.personId == null && i.incomeType === 'rental') ? 'Rental income' : nameOf(id));
  const titleOf = (i: IncomeWithDetails) => i.description ?? INCOME_TYPE_LABELS[i.incomeType];
  const noClients = incomeRecipients(people).length === 0;

  // household order, then the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const groups = [...new Set<string | null>([...incomes.map((i) => i.personId), ...statePensions.map((sp) => sp.personId), ...dbPensions.map((d) => d.personId), ...annuities.map((a) => a.personId)])]
    .sort((a, b) => (order.get(a ?? '') ?? Infinity) - (order.get(b ?? '') ?? Infinity))
    .map((personId) => ({ personId, items: incomes.filter((i) => i.personId === personId), pensions: statePensions.filter((sp) => sp.personId === personId), schemes: dbPensions.filter((d) => d.personId === personId), paidAnnuities: annuities.filter((a) => a.personId === personId) }));

  /** A pension worked out by the engine: read-only here, opening its record in Pensions. */
  const pensionRow = (id: string, title: string, who: string, summary: string) => (
    <li key={id} aria-label={`${title}, ${who}`} className="rounded-xl border border-dashed border-line">
      <button
        type="button" onClick={() => onOpenPension?.(id)} aria-label={`Open ${title}, ${who}, in Pensions`}
        className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm"
      >
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">{title}</span>
            <Badge tone="outline">From Pensions</Badge>
          </span>
          <span className="mt-0.5 block text-ink-muted">{summary}</span>
        </span>
        <span className="shrink-0 text-xs text-ink-muted underline underline-offset-4">Edit in Pensions</span>
      </button>
    </li>
  );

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
      properties={properties}
      income={income}
      label={income ? `Edit ${titleOf(income)}, ${whoOf(income)}` : 'Add income'}
      onSave={(v) => save(income?.id ?? null, v)}
      onDone={() => setOpen(null)}
      extra={income && (
        <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(income)} aria-label={`Delete ${titleOf(income)}, ${whoOf(income)}`}>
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

      {incomes.length === 0 && statePensions.length === 0 && dbPensions.length === 0 && annuities.length === 0 && open !== 'new' && (
        <p className="text-sm text-ink-muted">
          {noClients
            ? 'Add the clients under People first; income is recorded for clients.'
            : 'No income added yet. Add salaries, self-employed profits and any other income the household receives.'}
        </p>
      )}

      {groups.map(({ personId, items, pensions, schemes, paidAnnuities }) => (
        <section key={personId ?? 'none'} aria-label={groupName(personId)} className="pt-2">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{groupName(personId)}</h3>
          <ul className="space-y-2.5">
            {items.map((i) => {
              const title = titleOf(i);
              const label = `${title}, ${whoOf(i)}`;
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
                      {i.rental && <span className="block text-ink-muted">{rentalText(i.rental, propertyName(i), riseText(i))}</span>}
                    </span>
                  </button>
                  {isOpen && form(i)}
                </li>
              );
            })}
            {pensions.map((sp) => {
              const person = byId.get(sp.personId);
              return pensionRow(sp.id, 'State Pension', nameOf(sp.personId),
                person ? `${statePensionFirstYear(person, sp.deferralYears, caseStartTaxYear)} · ${statePensionSummary(sp, person)}` : 'Not projected');
            })}
            {schemes.map((d) => {
              const person = byId.get(d.personId);
              return pensionRow(d.id, d.schemeName, nameOf(d.personId),
                person ? `${dbFirstYear(d, person, caseStartTaxYear)} · ${dbPensionSummary(d, person)}` : 'Not projected');
            })}
            {paidAnnuities.map((a) => pensionRow(a.id, `${a.provider} annuity`, nameOf(a.personId), `${annuityPeriod(a, caseStartTaxYear)} · ${annuitySummary(a, people)}`))}
          </ul>
        </section>
      ))}

      <p className="pt-3 text-sm text-ink-muted">
        Amounts are in today’s money, as at the valuation date. Rental income belongs to a property (add it under Assets first) and is split between its owners by their shares.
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
