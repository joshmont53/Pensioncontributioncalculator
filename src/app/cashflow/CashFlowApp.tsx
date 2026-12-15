import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { CASH_FLOW_HOME } from './auth/safeNext';
import { RepositoryProvider } from './data/RepositoryProvider';
import CashFlowLoginPage from './pages/CashFlowLoginPage';
import ClientListPage from './pages/ClientListPage';
import SettingsPage from './pages/SettingsPage';
import WorkspacePage from './workspace/WorkspacePage';

/** Routes under /cash-flow/*. Everything except login needs a signed-in user. */
export function CashFlowRoutes() {
  return (
    <Routes>
      <Route path="login" element={<CashFlowLoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<ClientListPage />} />
        {/* the client workspace (FAT-153): see WorkspacePage for what each address shows */}
        <Route path="clients/:clientId" element={<WorkspacePage />} />
        <Route path="clients/:clientId/people" element={<WorkspacePage view="people" />} />
        <Route path="cases/:caseId" element={<WorkspacePage />} />
        <Route path="cases/:caseId/scenarios/:scenarioId" element={<WorkspacePage view="timeline" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/assumptions" element={<WorkspacePage view="assumptions" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/years/:year" element={<WorkspacePage view="year" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/people" element={<WorkspacePage view="people" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/income" element={<WorkspacePage view="income" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/pensions" element={<WorkspacePage view="pensions" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/contributions" element={<WorkspacePage view="contributions" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/assets" element={<WorkspacePage view="assets" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/assets/new" element={<WorkspacePage view="add-asset" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/transfers" element={<WorkspacePage view="transfers" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/draw-order" element={<WorkspacePage view="draw-order" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/liabilities" element={<WorkspacePage view="liabilities" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/protection" element={<WorkspacePage view="protection" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/spending" element={<WorkspacePage view="spending" />} />
        <Route path="cases/:caseId/scenarios/:scenarioId/spending/new" element={<WorkspacePage view="add-spending" />} />
        {/* sections from later phases ("Arrives in …"); anything else here is Page not found (FAT-185) */}
        <Route path="cases/:caseId/scenarios/:scenarioId/:section" element={<WorkspacePage view="section" />} />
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
