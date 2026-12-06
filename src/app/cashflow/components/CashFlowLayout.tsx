import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorState, LoadingState } from '../../kit';
import type { LoadState } from '../hooks/useLoad';

export interface Crumb {
  label: string;
  /** Omit for the current page. */
  to?: string;
}

/** Page frame for every signed-in cash flow screen: breadcrumbs, then the page. The top bar (account, sign out) is the app shell's. */
export function CashFlowLayout({ crumbs = [], wide = false, children }: { crumbs?: Crumb[]; /** Use the full width (tables). */ wide?: boolean; children: ReactNode }) {
  return (
    <div className="min-h-full bg-surface px-6 py-8 font-app text-ink md:px-10">
      <div className={wide ? undefined : 'max-w-5xl mx-auto'}>
        {crumbs.length > 0 && <nav aria-label="Breadcrumb" className="text-sm text-ink-muted mb-6 min-h-5">
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="mx-2">›</span>}
              {c.to ? (
                <Link to={c.to} className="hover:text-ink hover:underline underline-offset-4">
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page" className="text-ink">
                  {c.label}
                </span>
              )}
            </Fragment>
          ))}
        </nav>}
        {children}
      </div>
    </div>
  );
}

/** Loading and error placeholders shared by the screens. */
export function LoadStatus({ state }: { state: LoadState<unknown> & { reload: () => void } }) {
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'error') return <ErrorState message={state.error.message} onRetry={state.reload} />;
  return null;
}
