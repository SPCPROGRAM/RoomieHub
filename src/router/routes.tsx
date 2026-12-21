import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { features } from '@/config/features';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { NotFoundPage } from '@/features/misc/NotFoundPage';
import { FullScreenLoader, RequireApartment, RequireAuth, RequireGuest } from './guards';

// Screens outside the app shell (sign in, join, first apartment): split too, they carry the
// forms (react-hook-form + zod) that the shell itself does not need.
const named = <K extends string>(load: () => Promise<Record<K, () => ReactNode>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const LoginPage = named(() => import('@/features/auth/LoginPage'), 'LoginPage');
const RegisterPage = named(() => import('@/features/auth/RegisterPage'), 'RegisterPage');
const ForgotPasswordPage = named(() => import('@/features/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const ResetPasswordPage = named(() => import('@/features/auth/ResetPasswordPage'), 'ResetPasswordPage');
const JoinPage = named(() => import('@/features/onboarding/JoinPage'), 'JoinPage');
const OnboardingPage = named(() => import('@/features/onboarding/OnboardingPage'), 'OnboardingPage');

const page = (node: ReactNode) => (
  <ErrorBoundary>
    <Suspense fallback={<FullScreenLoader />}>{node}</Suspense>
  </ErrorBoundary>
);

// Feature pages are code-split so the first load on a phone stays light.
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const ChoresPage = lazy(() => import('@/features/chores/ChoresPage'));
const FinancesPage = lazy(() => import('@/features/finances/FinancesPage'));
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'));
const ShoppingPage = lazy(() => import('@/features/shopping/ShoppingPage'));
const StatsPage = lazy(() => import('@/features/stats/StatsPage'));
const HousePage = lazy(() => import('@/features/house/HousePage'));
const MaintenancePage = lazy(() => import('@/features/maintenance/MaintenancePage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const AboutPage = lazy(() => import('@/features/about/AboutPage'));

export const routes: RouteObject[] = [
  {
    element: <RequireGuest />,
    children: [
      { path: '/login', element: page(<LoginPage />) },
      { path: '/register', element: page(<RegisterPage />) },
      { path: '/forgot-password', element: page(<ForgotPasswordPage />) },
    ],
  },
  { path: '/reset-password', element: page(<ResetPasswordPage />) },
  { path: '/join/:code', element: page(<JoinPage />) },
  {
    element: <RequireAuth />,
    children: [
      { path: '/onboarding', element: page(<OnboardingPage />) },
      {
        element: (
          <RequireApartment>
            <AppShell />
          </RequireApartment>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'chores', element: <ChoresPage /> },
          // hidden modules redirect home (see src/config/features.ts)
          { path: 'finances', element: features.finances ? <FinancesPage /> : <Navigate to="/" replace /> },
          { path: 'calendar', element: <CalendarPage /> },
          { path: 'shopping', element: features.shopping ? <ShoppingPage /> : <Navigate to="/" replace /> },
          { path: 'house', element: <HousePage /> },
          { path: 'stats', element: <StatsPage /> },
          { path: 'maintenance', element: <MaintenancePage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'about', element: <AboutPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];
