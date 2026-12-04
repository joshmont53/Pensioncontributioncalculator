import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { CASH_FLOW_LOGIN } from './safeNext';

/** Renders the nested routes only when signed in; otherwise sends to login. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <p className="p-10 text-sm text-[#8a8a84]">Checking sign-in…</p>;
  }
  if (status !== 'signed-in') {
    return <Navigate to={CASH_FLOW_LOGIN} replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
}
