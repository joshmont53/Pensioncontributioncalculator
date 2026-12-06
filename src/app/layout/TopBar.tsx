import { lazy, Suspense, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { buttonStyles, Menu, MenuLink } from '../kit';
import { cn } from '../components/ui/utils';
import { calculators } from '../config/calculators';

// The one top bar across the app (FAT-151). The calculators stay public: a
// visitor who isn't signed in sees the logo, Tools and "Sign in". The signed-in
// parts (Home, Clients, client search, account) need Supabase, so they load
// separately, and only for someone who has signed in before or is in the cash
// flow area, so the public calculators still don't download Supabase.

const SignedInBar = lazy(() => import('../cashflow/shell/SignedInBar'));

const TOOLS = calculators.filter((c) => c.id !== 'cash-flow' && c.status === 'available');

export const LOGIN_PATH = '/cash-flow/login';

/** Supabase keeps a signed-in session in localStorage as sb-<project>-auth-token. */
export function hasStoredSession(storage: Pick<Storage, 'length' | 'key'> = localStorage): boolean {
  try {
    for (let i = 0; i < storage.length; i++) if (/^sb-.+-auth-token$/.test(storage.key(i) ?? '')) return true;
  } catch {
    // storage blocked: treat as signed out
  }
  return false;
}

export function ToolsMenu() {
  return (
    <Menu label="Tools" triggerClassName={buttonStyles({ variant: 'secondary', size: 'md' })} trigger={<>Tools <ChevronDown className="size-3.5" aria-hidden /></>}>
      {TOOLS.map((t) => (
        <MenuLink key={t.id} to={t.path}><t.icon className="size-4 text-ink-muted" aria-hidden />{t.label}</MenuLink>
      ))}
    </Menu>
  );
}

export function NavLink({ to, current, children }: { to: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      to={to} aria-current={current ? 'page' : undefined}
      className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', current ? 'bg-brand-soft text-brand' : 'text-ink-3 hover:bg-surface-muted hover:text-ink')}
    >
      {children}
    </Link>
  );
}

/** The bar's layout: logo, then whatever the signed-in or signed-out state adds around Tools. */
export function TopBarFrame({ nav, search, account }: { nav?: ReactNode; search?: ReactNode; account?: ReactNode }) {
  return (
    <header className="shrink-0 border-b border-line bg-surface font-app text-ink">
      <div className="flex min-h-[60px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 md:px-8">
        <Link to="/" className="flex items-center gap-2.5 text-[15px] font-semibold text-ink">
          <span aria-hidden className="flex size-7 items-center justify-center rounded-[7px] bg-brand text-xs font-bold text-white">FA</span>
          <span className="hidden sm:inline">Financial Adviser Tools</span>
          <span className="sr-only sm:hidden">Financial Adviser Tools</span>
        </Link>
        {nav && <nav aria-label="Main" className="flex gap-1">{nav}</nav>}
        {search && <div className="order-last w-full md:order-none md:w-auto md:max-w-[420px] md:flex-[1_1_260px]">{search}</div>}
        <div className="ml-auto flex items-center gap-3">
          <ToolsMenu />
          {account}
        </div>
      </div>
    </header>
  );
}

export function SignInLink() {
  return <Link to={LOGIN_PATH} className={buttonStyles({ variant: 'primary', size: 'md' })}>Sign in</Link>;
}

export function TopBar() {
  const { pathname } = useLocation();
  const signedOutBar = <TopBarFrame account={pathname.startsWith(LOGIN_PATH) ? undefined : <SignInLink />} />;
  if (!pathname.startsWith('/cash-flow') && !hasStoredSession()) return signedOutBar;
  return (
    <Suspense fallback={<TopBarFrame />}>
      <SignedInBar />
    </Suspense>
  );
}
