import { useState, type ReactNode } from 'react';
import { isCapitalInflow, taxYearLabel, type Annuity, type DbPension, type IncomeType, type IncomeWithDetails, type Person, type Property, type Scenario, type ScenarioRetirementAge, type StatePension } from '@calc/core/cashflow';
import { Button, ConfirmDialog, InlineError, PageHeader, panelSpace, RecordGroup, RecordPanel, RecordRow, TypeTiles } from '../../kit';
import { fullName } from '../clients';
import { IncomeForm } from '../components/IncomeForm';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatMoney } from '../../format';
import { annualIncomeTotal, incomeRecipients, incomeSummary, rentalText, riseText } from '../incomes';
import { CERTAINTY_LABELS, INCOME_TYPE_LABELS, INCOME_TYPE_TILES } from '../labels';
import { annuityPeriod, annuitySummary } from '../annuities';
import { dbFirstYear, dbPensionSummary } from '../dbPensions';
import { statePensionFirstYear, statePensionSummary } from '../statePensions';
import { retirementEndText } from '../retirement';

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
  /** The case's scenarios, the open one and every scenario's retirement ages (FAT-199). */
  scenarios?: Scenario[];
  scenarioId?: string;
  retirementAges?: ScenarioRetirementAge[];
  reload: () => void;
}

const INCOME_FORM = 'income-form';
const TITLE_ID = 'income-title';

/**
 * The Income page (FAT-153, on the facts layout from FAT-186, board FactIncome): each person's income with its total
 * a year, then rent by property, then money received. Each income opens in the record panel; adding starts with a
 * type tile. Pensions are read-only here and open in Pensions.
 */
export function IncomePanel({
  caseId, clientId, caseStartTaxYear, people, incomes, properties = [], statePensions = [], dbPensions = [], annuities = [], onOpenPension,
  scenarios = [], scenarioId, retirementAges = [], reload,
}: Props) {
  const repo = useRepository();
  // FAT-199: scenarios that aren't archived, Base first, for an income that ends at retirement
  const live = scenarios.filter((x) => !x.archivedAt).sort((a, b) => Number(b.isBase) - Number(a.isBase) || a.sortOrder - b.sortOrder);
  const retirement = scenarioId ? { ages: retirementAges, scenarioId, baseScenarioId: live.find((x) => x.isBase)?.id ?? null } : undefined;
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [addType, setAddType] = useState<IncomeType | null>(null);
  const [deleting, setDeleting] = useState<IncomeWithDetails | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id && byId.has(id) ? fullName(byId.get(id)!) : 'No recipient');
  /** Rental income has no single recipient: it's named by its property, and grouped on its own. */
  const propertyName = (i: IncomeWithDetails) => properties.find((p) => p.id === i.rental?.propertyAssetId)?.name ?? 'No property';
  const whoOf = (i: IncomeWithDetails) => (i.incomeType === 'rental' ? propertyName(i) : nameOf(i.personId));
  const titleOf = (i: IncomeWithDetails) => i.description ?? INCOME_TYPE_LABELS[i.incomeType];
  const noClients = incomeRecipients(people).length === 0;
  const editing = open && open !== 'new' ? incomes.find((i) => i.id === open) ?? null : null;

  const rents = incomes.filter((i) => i.incomeType === 'rental');
  const received = incomes.filter((i) => isCapitalInflow(i.incomeType));
  const earned = incomes.filter((i) => i.incomeType !== 'rental' && !isCapitalInflow(i.incomeType));
  // household order, then the order they were added
  const order = new Map(people.map((p, n) => [p.id, n]));
  const groups = [...new Set<string | null>([...earned.map((i) => i.personId), ...statePensions.map((sp) => sp.personId), ...dbPensions.map((d) => d.personId), ...annuities.map((a) => a.personId)])]
    .sort((a, b) => (order.get(a ?? '') ?? Infinity) - (order.get(b ?? '') ?? Infinity))
    .map((personId) => ({ personId, items: earned.filter((i) => i.personId === personId), pensions: statePensions.filter((sp) => sp.personId === personId), schemes: dbPensions.filter((d) => d.personId === personId), paidAnnuities: annuities.filter((a) => a.personId === personId) }));

  function close() {
    setOpen(null);
    setAddType(null);
  }

  /** A pension worked out by the engine: read-only here, opening its record in Pensions. */
  const pensionRow = (id: string, title: string, who: string, summary: string) => (
    <RecordRow key={id} label={`Open ${title}, ${who}, in Pensions`} title={title} sub={summary} tags={['From Pensions']} onSelect={() => onOpenPension?.(id)} />
  );

  const incomeRow = (i: IncomeWithDetails) => {
    const tags = [...(i.description ? [INCOME_TYPE_LABELS[i.incomeType]] : []), ...(i.certainty !== 'confirmed' ? [CERTAINTY_LABELS[i.certainty]] : [])];
    const lines: ReactNode[] = [incomeSummary(i, caseStartTaxYear, retirement ? retirementEndText(retirement, i.personId) : undefined)];
    if ((i.employment?.bonusAmount ?? 0) > 0) lines.push(`Plus a bonus of ${formatMoney(i.employment!.bonusAmount)} a year`);
    if (i.employment?.isDirector) lines.push('Company director');
    if (i.selfEmployment?.usesTradingAllowance) lines.push('No expenses claimed: trading allowance used');
    if (i.rental) lines.push(rentalText(i.rental, propertyName(i), riseText(i)));
    if (isCapitalInflow(i.incomeType)) lines.push(nameOf(i.personId));
    return (
      <RecordRow
        key={i.id} label={`Open ${titleOf(i)}, ${whoOf(i)}`} title={titleOf(i)} tags={tags} selected={open === i.id}
        sub={lines.map((l, n) => <span key={n} className="block">{l}</span>)}
        onSelect={() => setOpen(i.id)}
      />
    );
  };

  async function save(id: string | null, values: Parameters<typeof repo.incomes.save>[1]) {
    await repo.incomes.save(id, values);
    reload();
  }

  async function remove(i: IncomeWithDetails) {
    setActionError(null);
    try {
      await repo.incomes.delete(i.id);
      close();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const form = (type: IncomeType, income?: IncomeWithDetails) => (
    <IncomeForm
      key={income?.id ?? 'new'}
      caseId={caseId}
      clientId={clientId}
      caseStartTaxYear={caseStartTaxYear}
      recipients={incomeRecipients(people, income?.personId ?? null)}
      properties={properties}
      income={income}
      fixedType={type}
      formId={INCOME_FORM}
      label={income ? `Edit ${titleOf(income)}, ${whoOf(income)}` : 'Add income'}
      onSave={(v) => save(income?.id ?? null, v)}
      onDone={close}
      retirement={{ scenarios: live, ages: retirementAges }}
    />
  );

  return (
    <section aria-labelledby={TITLE_ID} className={panelSpace(open === 'new' || editing !== null)}>
      <PageHeader
        id={TITLE_ID}
        title="Income"
        description="Earnings, investment and property income, and money received. Pensions are on their own page."
        actions={(
          <>
            <Button variant="secondary" disabled title="Arrives in Phase 12">Import from a fact-find</Button>
            <Button onClick={() => setOpen('new')} disabled={noClients}>Add income</Button>
          </>
        )}
      />
      {actionError && open === null && <InlineError className="mb-4">{actionError}</InlineError>}

      {incomes.length === 0 && statePensions.length === 0 && dbPensions.length === 0 && annuities.length === 0 && (
        <p className="mb-6 text-sm text-ink-muted">
          {noClients
            ? 'Add the clients under People first; income is recorded for clients.'
            : 'No income added yet. Add salaries, self-employed profits and any other income the household receives.'}
        </p>
      )}

      {groups.map(({ personId, items, pensions, schemes, paidAnnuities }) => {
        const total = annualIncomeTotal(items, caseStartTaxYear);
        return (
          <RecordGroup key={personId ?? 'none'} title={nameOf(personId)} total={total > 0 ? `${formatMoney(total)} a year` : undefined}>
            {items.map(incomeRow)}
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
          </RecordGroup>
        );
      })}
      {rents.length > 0 && <RecordGroup title="Rental income">{rents.map(incomeRow)}</RecordGroup>}
      {received.length > 0 && <RecordGroup title="Money received">{received.map(incomeRow)}</RecordGroup>}

      <p className="text-sm text-ink-muted">
        Amounts are in today’s money, as at the valuation date. Each person’s total is their regular income a year in {taxYearLabel(caseStartTaxYear)}, before tax. Rental income belongs to a property (add it under Assets first) and is split between its owners by their shares. Money received (gifts, inheritances and protection payouts) isn’t taxed as income.
      </p>

      <RecordPanel
        open={open === 'new' || editing !== null}
        onOpenChange={(o) => !o && close()}
        kicker="Income"
        title={editing ? `${titleOf(editing)}, ${whoOf(editing)}` : 'Add income'}
        typeLabel={editing ? INCOME_TYPE_LABELS[editing.incomeType] : undefined}
        formId={INCOME_FORM}
        onDelete={editing ? () => setDeleting(editing) : undefined}
      >
        {actionError && <InlineError className="mb-4">{actionError}</InlineError>}
        {open === 'new' && <TypeTiles options={INCOME_TYPE_TILES} value={addType} onChange={setAddType} />}
        {open === 'new' && addType && form(addType)}
        {editing && form(editing.incomeType, editing)}
      </RecordPanel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting ? titleOf(deleting) : 'income'}?`}
        description="It is removed from this case and every scenario in it. Clones of the case keep their own copy."
        confirmLabel="Delete income"
        onConfirm={() => deleting && remove(deleting)}
      />
    </section>
  );
}
