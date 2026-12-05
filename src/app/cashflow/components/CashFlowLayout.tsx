import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { useAuth } from '../auth/AuthProvider';
import type { LoadState } from '../hooks/useLoad';
import { card } from '../styles';

export interface Crumb {
  label: string;
  /** Omit for the current page. */
  to?: string;
}

/** Page frame for every signed-in cash flow screen: title, breadcrumbs, user and sign out. */
export function CashFlowLayout({ crumbs = [], children }: { crumbs?: Crumb[]; children: ReactNode }) {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-full bg-[#faf9f6] px-6 py-10 md:px-10">
      <div className="max-w-5xl mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-4 mb-2">
          <Link to="/cash-flow" className="text-2xl font-semibold text-[#1a1a18] hover:underline underline-offset-4">
            Cash Flow Modeller
          </Link>
          <div className="flex items-center gap-3 text-sm text-[#8a8a84]">
            <Link to="/cash-flow/settings" className="text-[#1a1a18] hover:underline underline-offset-4">
              Settings
            </Link>
            <span>
              Signed in as <span className="text-[#1a1a18]">{user?.email}</span>
            </span>
            <Button variant="outline" size="sm" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </header>
        <nav aria-label="Breadcrumb" className="text-sm text-[#8a8a84] mb-8 min-h-5">
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="mx-2">›</span>}
              {c.to ? (
                <Link to={c.to} className="hover:text-[#1a1a18] hover:underline underline-offset-4">
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page" className="text-[#1a1a18]">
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
  if (state.status === 'loading') {
    return <p className="text-sm text-[#8a8a84]">Loading…</p>;
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className={`${card} p-6 text-sm`}>
        <p className="text-red-700 mb-3">{state.error.message}</p>
        <Button variant="outline" size="sm" onClick={state.reload}>
          Try again
        </Button>
      </div>
    );
  }
  return null;
}
