import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../components/ui/utils';
import { Button, buttonStyles } from './Button';

export interface Step<S extends string> { id: S; label: string }

/**
 * A full page for adding something in steps, with a live preview on the
 * right (FAT-184, boards AddAsset and AddSpending). The caller owns the
 * steps and their labels, which step is current, and which can be visited.
 * Cancel goes back to the page in `crumb`.
 */
export function StepPage<S extends string>({
  crumb, title, description, steps, current, onStep, canVisit, onBack, onNext, nextLabel = 'Next', nextDisabled = false, actions, preview, children,
}: {
  crumb: { label: string; to: string };
  title: string;
  description?: ReactNode;
  steps: Step<S>[];
  current: S;
  onStep: (id: S) => void;
  canVisit?: (id: S) => boolean;
  onBack?: () => void;
  /** Without it (e.g. a first step where picking moves on), there's no next button. */
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Buttons after Back in place of the next button, e.g. the last step's saves. */
  actions?: ReactNode;
  preview: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-ink-muted">
        <Link to={crumb.to} className="hover:text-ink">{crumb.label}</Link> <span aria-hidden="true">/</span> {title}
      </nav>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
          {description && <p className="mt-1 max-w-[720px] text-sm text-ink-muted">{description}</p>}
        </div>
        <Link to={crumb.to} className={buttonStyles({ variant: 'secondary' })}>Cancel</Link>
      </div>

      <ol aria-label="Steps" className="mb-6 flex flex-wrap gap-2">
        {steps.map((s, i) => {
          const on = s.id === current;
          const enabled = on || (canVisit ? canVisit(s.id) : true);
          return (
            <li key={s.id}>
              <button
                type="button"
                aria-current={on ? 'step' : undefined}
                disabled={!enabled}
                onClick={() => onStep(s.id)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-50',
                  on ? 'border-ink bg-surface-muted font-medium text-ink' : 'border-line text-ink-3 hover:text-ink',
                )}
              >
                <span className={cn('inline-grid size-5 place-items-center rounded-full text-[11px] tabular-nums', on ? 'bg-ink text-white' : 'bg-surface-sunken')}>{i + 1}</span>
                {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-start gap-6">
        {/* not-config: layout from the FAT-178 board (form at least 560px, preview 320 to 400px) */}
        <div className="min-w-0 flex-[999_1_560px]">
          {children}
          {(onBack || onNext || actions) && (
            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {onBack && <Button variant="secondary" onClick={onBack}>Back</Button>}
              {actions ?? (onNext && <Button onClick={onNext} disabled={nextDisabled}>{nextLabel}</Button>)}
            </div>
          )}
        </div>
        <aside aria-label="Preview" className="sticky top-4 max-w-[400px] min-w-0 flex-[1_1_320px] rounded-2xl border border-line bg-surface-muted p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">Preview</p>
          {preview}
        </aside>
      </div>
    </div>
  );
}
