import { useState } from 'react';
import { useNavigate } from 'react-router';
import { taxYearLabel, type Case } from '@calc/core/cashflow';
import { Badge, ConfirmDialog, InlineError, Menu, MenuItem, MenuLink, MenuNote } from '../../kit';
import { casePath } from '../cases';
import { clientPath } from '../clients';
import { CaseFormDialog, type CaseFormMode } from '../components/CaseFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../../format';
import { CASE_STATUS_LABELS } from '../labels';
import { ChevronDownIcon } from './icons';

interface Props {
  clientId: string;
  /** All the client's cases, archived included, newest valuation first. */
  cases: Case[];
  /** The case open in the workspace, if any. */
  current: Case | null;
  reload: () => void;
}

/** Switches between the household's cases, and creates, edits, clones, archives and restores them. */
export function CaseSwitcher({ clientId, cases, current, reload }: Props) {
  const repo = useRepository();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<CaseFormMode | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(cases.map((c) => [c.id, c.name]));
  const live = cases.filter((c) => !c.archivedAt);
  const archived = cases.filter((c) => c.archivedAt);

  async function act(fn: () => Promise<unknown>, after: () => void = reload) {
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  const item = (c: Case) => (
    <MenuLink key={c.id} to={casePath(c.id)}>
      <span className="flex-1">{c.name}{c.id === current?.id && <span className="sr-only"> (open)</span>}</span>
      <Badge tone="outline">{c.archivedAt ? 'Archived' : CASE_STATUS_LABELS[c.status]}</Badge>
    </MenuLink>
  );

  return (
    <div>
      <Menu
        label={current ? `Case: ${current.name}` : 'Case: none yet'}
        align="start"
        width={300}
        triggerClassName="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left hover:bg-surface-muted"
        trigger={
          <>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold tracking-wide text-ink-muted uppercase">Case</span>
              <span className="block truncate text-sm font-medium text-ink">{current?.name ?? 'No case yet'}</span>
            </span>
            {current && <Badge tone={current.status === 'active' ? 'brand' : 'outline'}>{current.archivedAt ? 'Archived' : CASE_STATUS_LABELS[current.status]}</Badge>}
            <ChevronDownIcon />
          </>
        }
      >
        {current && (
          <MenuNote>
            Valued {formatDate(current.valuationDate)} · from {taxYearLabel(current.startTaxYear)}
            {current.clonedFromCaseId && names.has(current.clonedFromCaseId) ? ` · cloned from ${names.get(current.clonedFromCaseId)}` : ''}
            {current.notes && <span className="mt-1 block whitespace-pre-line text-ink-2">{current.notes}</span>}
          </MenuNote>
        )}
        {live.map(item)}
        {archived.length > 0 && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">Archived</p>}
        {archived.map(item)}
        <div className="my-1 border-t border-line-soft" />
        <MenuItem onSelect={() => setDialog('create')}>New case</MenuItem>
        {current && (
          <>
            <MenuItem onSelect={() => setDialog('edit')}>Edit {current.name}</MenuItem>
            <MenuItem onSelect={() => setDialog('clone')}>Clone {current.name}</MenuItem>
            {current.archivedAt
              ? <MenuItem onSelect={() => act(() => repo.cases.restore(current.id))}>Restore {current.name}</MenuItem>
              : <MenuItem onSelect={() => setArchiving(true)}>Archive {current.name}</MenuItem>}
          </>
        )}
      </Menu>
      {error && <InlineError className="mt-2">{error}</InlineError>}

      <CaseFormDialog
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        mode={dialog ?? 'create'}
        caseRecord={dialog === 'create' ? undefined : (current ?? undefined)}
        onSave={async (v) => {
          if (dialog === 'create') {
            const created = await repo.cases.create({ clientId, name: v.name, valuationDate: v.valuationDate, startTaxYear: v.startTaxYear, notes: v.notes });
            navigate(casePath(created.id));
          } else if (dialog === 'clone' && current) {
            const copy = await repo.cases.clone(current.id, { name: v.name, valuationDate: v.valuationDate, startTaxYear: v.startTaxYear });
            navigate(casePath(copy.id));
          } else if (current) {
            await repo.cases.update(current.id, v);
            reload();
          }
        }}
      />
      {current && (
        <ConfirmDialog
          open={archiving}
          onOpenChange={setArchiving}
          title={`Archive ${current.name}?`}
          description="The case is hidden from the client’s list of cases. Nothing is deleted, and you can restore it from the case menu."
          confirmLabel="Archive case"
          onConfirm={() => act(() => repo.cases.archive(current.id), () => navigate(clientPath(clientId)))}
        />
      )}
    </div>
  );
}
