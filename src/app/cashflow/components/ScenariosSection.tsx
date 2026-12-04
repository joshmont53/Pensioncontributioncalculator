import { useState } from 'react';
import { Link } from 'react-router';
import type { Scenario } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { scenarioPath, sortScenarios } from '../scenarios';
import { ConfirmDialog } from './form';
import { ScenarioFormDialog, type ScenarioFormMode } from './ScenarioFormDialog';
import { Section } from './Section';

interface Props {
  caseId: string;
  /** All the case's scenarios, archived included. */
  scenarios: Scenario[];
  reload: () => void;
}

type Editing = { mode: ScenarioFormMode; scenario?: Scenario } | null;
type Confirming = { kind: 'base' | 'archive'; scenario: Scenario } | null;

/** The case's scenarios: create, rename, duplicate, make base, archive and restore. */
export function ScenariosSection({ caseId, scenarios, reload }: Props) {
  const repo = useRepository();
  const [editing, setEditing] = useState<Editing>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const current = sortScenarios(scenarios.filter((s) => !s.archivedAt));
  const archived = sortScenarios(scenarios.filter((s) => s.archivedAt));
  const shown = showArchived ? [...current, ...archived] : current;
  const base = current.find((s) => s.isBase);
  const nameOf = new Map(scenarios.map((s) => [s.id, s.name]));

  async function act(fn: () => Promise<unknown>) {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <>
      <Section
        title="Scenarios"
        error={actionError}
        isEmpty={shown.length === 0}
        empty="No scenarios."
        actions={
          <>
            {archived.length > 0 && (
              <div className="flex items-center gap-2">
                <Switch id="show-archived-scenarios" checked={showArchived} onCheckedChange={setShowArchived} />
                <Label htmlFor="show-archived-scenarios" className="text-sm text-[#8a8a84]">
                  Show archived ({archived.length})
                </Label>
              </div>
            )}
            <Button size="sm" onClick={() => setEditing({ mode: 'create' })}>
              New scenario
            </Button>
          </>
        }
      >
        <ul className="divide-y divide-black/5">
          {shown.map((s) => (
            <li key={s.id} aria-label={s.name} className={`flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm ${s.archivedAt ? 'opacity-60' : ''}`}>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  {s.archivedAt ? (
                    <span className="font-medium text-[#1a1a18]">{s.name}</span>
                  ) : (
                    <Link to={scenarioPath(caseId, s.id)} className="font-medium text-[#1a1a18] underline-offset-4 hover:underline">
                      {s.name}
                    </Link>
                  )}
                  {s.isBase && <Badge>Base</Badge>}
                  {s.archivedAt && <Badge variant="outline">Archived</Badge>}
                </div>
                {s.description && <p className="text-[#8a8a84]">{s.description}</p>}
                {s.clonedFromScenarioId && nameOf.has(s.clonedFromScenarioId) && (
                  <p className="text-xs text-[#8a8a84]">Copied from {nameOf.get(s.clonedFromScenarioId)}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {s.archivedAt ? (
                  <Button variant="outline" size="sm" onClick={() => act(() => repo.scenarios.restore(s.id))} aria-label={`Restore ${s.name}`}>
                    Restore
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => setEditing({ mode: 'edit', scenario: s })} aria-label={`Edit ${s.name}`}>
                      Edit
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setEditing({ mode: 'duplicate', scenario: s })} aria-label={`Duplicate ${s.name}`}>
                      Duplicate
                    </Button>
                    {!s.isBase && (
                      <Button variant="outline" size="sm" onClick={() => setConfirming({ kind: 'base', scenario: s })} aria-label={`Make ${s.name} the base`}>
                        Make base
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={s.isBase}
                      title={s.isBase ? 'Make another scenario the base first' : undefined}
                      aria-describedby={s.isBase ? `base-archive-note-${s.id}` : undefined}
                      onClick={() => setConfirming({ kind: 'archive', scenario: s })}
                      aria-label={`Archive ${s.name}`}
                    >
                      Archive
                    </Button>
                    {s.isBase && (
                      <span id={`base-archive-note-${s.id}`} className="sr-only">
                        The base scenario can't be archived. Make another scenario the base first.
                      </span>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <ScenarioFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        mode={editing?.mode ?? 'create'}
        scenario={editing?.scenario}
        scenarios={scenarios}
        onSave={async ({ name, description }) => {
          if (!editing) return;
          if (editing.mode === 'create') {
            // At the end, after every scenario (archived included, as duplicate_scenario does).
            const sortOrder = Math.max(0, ...scenarios.map((x) => x.sortOrder)) + 1;
            await repo.scenarios.create({ caseId, name, description, sortOrder });
          }
          else if (editing.mode === 'duplicate' && editing.scenario) await repo.scenarios.duplicate(editing.scenario.id, { name });
          else if (editing.scenario) await repo.scenarios.update(editing.scenario.id, { name, description });
          reload();
        }}
      />

      <ConfirmDialog
        open={confirming?.kind === 'base'}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={`Make ${confirming?.scenario.name ?? ''} the base scenario?`}
        description={`${confirming?.scenario.name ?? ''} becomes the base.${base ? ` ${base.name} becomes an ordinary scenario.` : ''}`}
        confirmLabel="Make base"
        onConfirm={() => confirming && act(() => repo.scenarios.setBase(confirming.scenario.id))}
      />

      <ConfirmDialog
        open={confirming?.kind === 'archive'}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={`Archive ${confirming?.scenario.name ?? ''}?`}
        description="It is hidden from the case and won’t be copied when the case is cloned. Nothing is deleted; use “Show archived” to restore it."
        confirmLabel="Archive scenario"
        onConfirm={() => confirming && act(() => repo.scenarios.archive(confirming.scenario.id))}
      />
    </>
  );
}
