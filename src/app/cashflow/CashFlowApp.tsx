import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { CASH_FLOW_HOME } from './auth/safeNext';
import { RepositoryProvider } from './data/RepositoryProvider';
import CasePage from './pages/CasePage';
import CashFlowLoginPage from './pages/CashFlowLoginPage';
import ClientListPage from './pages/ClientListPage';
import ClientPage from './pages/ClientPage';
import ScenarioPage from './pages/ScenarioPage';
import SettingsPage from './pages/SettingsPage';

/** Routes under /cash-flow/*. Everything except login needs a signed-in user. */
export function CashFlowRoutes() {
  return (
    <Routes>
      <Route path="login" element={<CashFlowLoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<ClientListPage />} />
        <Route path="clients/:clientId" element={<ClientPage />} />
        <Route path="cases/:caseId" element={<CasePage />} />
        <Route path="cases/:caseId/scenarios/:scenarioId" element={<ScenarioPage view="timeline" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/assumptions" element={<ScenarioPage view="assumptions" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/years/:year" element={<ScenarioPage view="year" />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to={CASH_FLOW_HOME} replace />} />
    </Routes>
  );
}

// Loaded lazily, so the public calculators don't download Supabase.
export default function CashFlowApp() {
  return (
    <AuthProvider>
      <RepositoryProvider>
        <CashFlowRoutes />
      </RepositoryProvider>
    </AuthProvider>
  );
}
