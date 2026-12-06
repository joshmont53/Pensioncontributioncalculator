import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, ErrorState, LoadingState } from '../../kit';
import { useAuth } from '../auth/AuthProvider';
import type { LoadState } from '../hooks/useLoad';

export interface Crumb {
  label: string;
  /** Omit for the current page. */
  to?: string;
}

/** Page frame for every signed-in cash flow screen: title, breadcrumbs, user and sign out. */
export function CashFlowLayout({ crumbs = [], children }: { crumbs?: Crumb[]; children: ReactNode }) {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-full bg-surface px-6 py-10 font-app text-ink md:px-10">
      <div className="max-w-5xl mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-4 mb-2">
          <Link to="/cash-flow" className="text-2xl font-semibold tracking-[-0.02em] text-ink hover:underline underline-offset-4">
            Cash Flow Modeller
          </Link>
          <div className="flex items-center gap-3 text-sm text-ink-muted">
            <Link to="/cash-flow/settings" className="text-ink hover:underline underline-offset-4">
              Settings
            </Link>
            <span>
              Signed in as <span className="text-ink">{user?.email}</span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </header>
        <nav aria-label="Breadcrumb" className="text-sm text-ink-muted mb-8 min-h-5">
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
        </nav>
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
