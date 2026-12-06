import { lazy, Suspense } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import AppShell from './layout/AppShell';
import { PensionCalculatorLayout } from './context/CalculatorContext';
import { StudentLoanCalculatorLayout } from './context/StudentLoanContext';
import HomePage from './pages/HomePage';
import { hasStoredSession } from './layout/TopBar';
import StudentLoanInput from './pages/StudentLoanInput';
import StudentLoanResults from './pages/StudentLoanResults';
import PensionCalculatorInput from './Home';
import PensionCalculatorResults from './App';
import PensionCalculatorAdmin from './Admin';

// Loaded on demand so the public calculators don't download the Supabase client.
const CashFlowApp = lazy(() => import('./cashflow/CashFlowApp'));
const HomeRoute = lazy(() => import('./cashflow/home/HomeRoute'));

/**
 * `/`: the public calculator page, or Home for someone signed in (FAT-156). Only a browser with a stored
 * session loads the signed-in part, the same check as the top bar, so visitors don't download Supabase.
 */
function RootPage() {
  if (!hasStoredSession()) return <HomePage />;
  return (
    <Suspense fallback={<p className="p-10 text-sm text-[#8a8a84]">Loading…</p>}>
      <HomeRoute signedOut={<HomePage />} />
    </Suspense>
  );
}

/** Every page sits under AppShell, the one top bar (FAT-151). */
export const appRoutes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <RootPage /> },
      {
        element: <StudentLoanCalculatorLayout />,
        children: [
          { path: '/student-loan-calculator', element: <StudentLoanInput /> },
          { path: '/student-loan-calculator/results', element: <StudentLoanResults /> },
        ],
      },
      {
        element: <PensionCalculatorLayout />,
        children: [
          { path: '/pension-calculator', element: <PensionCalculatorInput /> },
          { path: '/pension-calculator/results', element: <PensionCalculatorResults /> },
          { path: '/admin', element: <PensionCalculatorAdmin /> },
        ],
      },
      {
        path: '/cash-flow/*',
        element: (
          <Suspense fallback={<p className="p-10 text-sm text-[#8a8a84]">Loading…</p>}>
            <CashFlowApp />
          </Suspense>
        ),
      },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
