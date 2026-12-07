import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Scenario } from '@calc/core/cashflow';
import { ConfirmDialog, InlineError, Menu, MenuItem } from '../../kit';
import { ScenarioFormDialog, type ScenarioFormMode } from '../components/ScenarioFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { scenarioPath, sortScenarios } from '../scenarios';
import { MoreIcon } from './icons';

interface Props {
  caseId: string;
  /** All the case's scenarios, archived included. */
  scenarios: Scenario[];
  /** The scenario open in the workspace. */
  currentId: string | null;
  /** Where a scenario's link goes, e.g. its timeline or its settings, keeping ?money. */
  linkTo: (s: Scenario) => string;
  reload: () => void;
}

type Editing = { mode: ScenarioFormMode; scenario?: Scenario } | null;
type Confirming = { kind: 'base' | 'archive'; scenario: Scenario } | null;

/** The case's scenarios in the sidebar: open one, or create, rename, duplicate, make base, archive and restore. */
export function ScenarioList({ caseId, scenarios, currentId, linkTo, reload }: Props) {
  const repo = useRepository();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Editing>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = sortScenarios(scenarios.filter((s) => !s.archivedAt));
  const archived = sortScenarios(scenarios.filter((s) => s.archivedAt));
  // an archived scenario opened by its link stays listed while it's open
  const shown = [...current, ...archived.filter((s) => showArchived || s.id === currentId)];
  const base = current.find((s) => s.isBase);

  async function act(fn: () => Promise<unknown>, after: () => void = reload) {
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  return (
    <nav aria-label="Scenarios">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">Scenarios</h2>
        {archived.length > 0 && (
          <button type="button" className="text-xs text-ink-muted hover:text-ink" aria-pressed={showArchived} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Hide archived' : `Show archived (${archived.length})`}
          </button>
        )}
      </div>
      <ul className="space-y-0.5">
        {shown.map((s) => {
          const isCurrent = s.id === currentId;
          return (
            <li key={s.id} aria-label={s.name} className={`group flex items-center rounded-lg ${isCurrent ? 'bg-brand-soft' : 'hover:bg-surface-muted'}`}>
              <Link
                to={linkTo(s)}
                aria-current={isCurrent ? 'page' : undefined}
                className={`flex min-w-0 flex-1 items-center justify-between gap-2 px-2.5 py-2 text-sm ${isCurrent ? 'font-medium text-brand' : 'text-ink-2'} ${s.archivedAt ? 'opacity-70' : ''}`}
              >
                <span className="truncate">{s.name}</span>
                {s.isBase && s.name.trim().toLowerCase() !== 'base' && <span className="text-[11px] text-brand">Base</span>}
                {s.archivedAt && <span className="text-[11px] text-ink-muted">Archived</span>}
              </Link>
              <Menu label={`Actions for ${s.name}`} align="start" width={200} trigger={<MoreIcon />}
                triggerClassName="mr-1 flex size-7 flex-none items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink">
                {s.archivedAt ? (
                  <MenuItem onSelect={() => act(() => repo.scenarios.restore(s.id))}>Restore</MenuItem>
                ) : (
                  <>
                    <MenuItem onSelect={() => setEditing({ mode: 'edit', scenario: s })}>Rename or describe</MenuItem>
                    <MenuItem onSelect={() => setEditing({ mode: 'duplicate', scenario: s })}>Duplicate</MenuItem>
                    {!s.isBase && <MenuItem onSelect={() => setConfirming({ kind: 'base', scenario: s })}>Make base</MenuItem>}
                    {s.isBase
                      ? <p className="px-3 py-2 text-xs text-ink-muted">The base can’t be archived. Make another scenario the base first.</p>
                      : <MenuItem onSelect={() => setConfirming({ kind: 'archive', scenario: s })}>Archive</MenuItem>}
                  </>
                )}
              </Menu>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => setEditing({ mode: 'create' })} className="mt-0.5 w-full rounded-lg px-2.5 py-2 text-left text-sm text-ink-muted hover:bg-surface-muted hover:text-ink">
        + New scenario
      </button>
      {error && <InlineError className="mt-2">{error}</InlineError>}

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
            const created = await repo.scenarios.create({ caseId, name, description, sortOrder });
            navigate(scenarioPath(caseId, created.id));
          } else if (editing.mode === 'duplicate' && editing.scenario) {
            const copy = await repo.scenarios.duplicate(editing.scenario.id, { name });
            navigate(scenarioPath(caseId, copy.id));
          } else if (editing.scenario) {
            await repo.scenarios.update(editing.scenario.id, { name, description });
          }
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
        onConfirm={() => {
          const s = confirming?.scenario;
          if (!s) return;
          // archiving the open scenario moves to the base
          act(() => repo.scenarios.archive(s.id), () => {
            if (s.id === currentId && base) navigate(scenarioPath(caseId, base.id));
            reload();
          });
        }}
      />
    </nav>
  );
}
