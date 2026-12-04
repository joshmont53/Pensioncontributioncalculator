import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { taxYearLabel, type Case } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { casePath } from '../cases';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../format';
import { CASE_STATUS_LABELS } from '../labels';
import { CaseFormDialog } from './CaseFormDialog';
import { Section } from './Section';

interface Props {
  clientId: string;
  /** All the client's cases, archived included. */
  cases: Case[];
  reload: () => void;
}

/** The client's cases, newest valuation first, with New case and restore. */
export function CasesSection({ clientId, cases, reload }: Props) {
  const repo = useRepository();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const names = new Map(cases.map((c) => [c.id, c.name]));
  const archivedCount = cases.filter((c) => c.archivedAt).length;
  const shown = showArchived ? cases : cases.filter((c) => !c.archivedAt);

  async function restore(c: Case) {
    setActionError(null);
    try {
      await repo.cases.restore(c.id);
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <>
      <Section
        title="Cases"
        error={actionError}
        isEmpty={shown.length === 0}
        empty="No cases yet. A case is a dated fact-find, e.g. “Model 2026”."
        actions={
          <>
            {archivedCount > 0 && (
              <div className="flex items-center gap-2">
                <Switch id="show-archived-cases" checked={showArchived} onCheckedChange={setShowArchived} />
                <Label htmlFor="show-archived-cases" className="text-sm text-[#8a8a84]">
                  Show archived ({archivedCount})
                </Label>
              </div>
            )}
            <Button size="sm" onClick={() => setCreating(true)}>
              New case
            </Button>
          </>
        }
      >
        <ul className="divide-y divide-black/5">
          {shown.map((c) => (
            <li key={c.id} aria-label={c.name} className={`flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm ${c.archivedAt ? 'opacity-60' : ''}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={casePath(c.id)} className="font-medium text-[#1a1a18] hover:underline underline-offset-4">
                    {c.name}
                  </Link>
                  <Badge variant="outline">{CASE_STATUS_LABELS[c.status] ?? c.status}</Badge>
                  {c.archivedAt && <Badge variant="outline">Archived</Badge>}
                </div>
                <p className="text-[#8a8a84]">
                  Valued {formatDate(c.valuationDate)} · from {taxYearLabel(c.startTaxYear)}
                  {c.clonedFromCaseId && names.has(c.clonedFromCaseId) ? ` · cloned from ${names.get(c.clonedFromCaseId)}` : ''}
                </p>
              </div>
              {c.archivedAt && (
                <Button variant="outline" size="sm" onClick={() => restore(c)} aria-label={`Restore ${c.name}`}>
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <CaseFormDialog
        open={creating}
        onOpenChange={setCreating}
        mode="create"
        onSave={async (v) => {
          const created = await repo.cases.create({
            clientId, name: v.name, valuationDate: v.valuationDate, startTaxYear: v.startTaxYear, notes: v.notes,
          });
          navigate(casePath(created.id));
        }}
      />
    </>
  );
}
