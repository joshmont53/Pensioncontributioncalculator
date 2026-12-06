import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import AppShell from './layout/AppShell';
import { PensionCalculatorLayout } from './context/CalculatorContext';
import { StudentLoanCalculatorLayout } from './context/StudentLoanContext';
import HomePage from './pages/HomePage';
import { hasStoredSession } from './layout/TopBar';
import StudentLoanCalculator from './pages/StudentLoanCalculator';
import PensionCalculator from './pages/PensionCalculator';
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
          { path: '/student-loan-calculator', element: <StudentLoanCalculator /> },
          // One page since FAT-157; old links to the results page land on it.
          { path: '/student-loan-calculator/results', element: <Navigate to="/student-loan-calculator" replace /> },
        ],
      },
      {
        element: <PensionCalculatorLayout />,
        children: [
          { path: '/pension-calculator', element: <PensionCalculator /> },
          { path: '/pension-calculator/results', element: <Navigate to="/pension-calculator" replace /> },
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
