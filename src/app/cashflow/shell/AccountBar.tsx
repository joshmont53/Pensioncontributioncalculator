import { useLocation } from 'react-router';
import { Menu, MenuItem, MenuLink, MenuNote } from '../../kit';
import { LOGIN_PATH, NavLink, SignInLink, TopBarFrame } from '../../layout/TopBar';
import { useAuth } from '../auth/AuthProvider';
import { ClientSearch } from './ClientSearch';

/** The top bar's signed-in parts: Home, Clients, client search and the account menu. Signed out, "Sign in". */
export function AccountBar() {
  const { status, user, signOut } = useAuth();
  const { pathname } = useLocation();
  if (status === 'loading') return <TopBarFrame />;
  if (status !== 'signed-in') return <TopBarFrame account={pathname.startsWith(LOGIN_PATH) || status === 'unconfigured' ? undefined : <SignInLink />} />;

  const email = user?.email ?? '';
  const clientsArea = pathname.startsWith('/cash-flow') && !pathname.startsWith('/cash-flow/settings');
  return (
    <TopBarFrame
      nav={<>
        <NavLink to="/" current={pathname === '/'}>Home</NavLink>
        <NavLink to="/cash-flow" current={clientsArea}>Clients</NavLink>
      </>}
      search={<ClientSearch />}
      account={
        <Menu
          label="Account"
          width={240}
          triggerClassName="flex size-[34px] items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30"
          trigger={<span aria-hidden>{email.charAt(0).toUpperCase() || '?'}</span>}
        >
          <MenuNote>Signed in as <span className="block truncate text-ink">{email}</span></MenuNote>
          <MenuLink to="/cash-flow/settings">Adviser settings</MenuLink>
          <MenuItem onSelect={() => { void signOut(); }}>Sign out</MenuItem>
        </Menu>
      }
    />
  );
}
