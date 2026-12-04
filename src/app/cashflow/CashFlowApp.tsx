import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { CASH_FLOW_HOME } from './auth/safeNext';
import CashFlowLoginPage from './pages/CashFlowLoginPage';
import CashFlowHomePage from './pages/CashFlowHomePage';

/** Routes under /cash-flow/*. Everything except login needs a signed-in user. */
export function CashFlowRoutes() {
  return (
    <Routes>
      <Route path="login" element={<CashFlowLoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<CashFlowHomePage />} />
      </Route>
      <Route path="*" element={<Navigate to={CASH_FLOW_HOME} replace />} />
    </Routes>
  );
}

// Loaded lazily, so the public calculators don't download Supabase.
export default function CashFlowApp() {
  return (
    <AuthProvider>
      <CashFlowRoutes />
    </AuthProvider>
  );
}
