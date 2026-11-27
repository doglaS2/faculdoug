import { lazy, Suspense } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/app/AppShell';
import { PageMain } from '@/components/app/PageMain';
import { RequireSession, RootGate, RootRedirect } from '@/components/app/RequireSession';
import CalendarPage from '@/routes/app/CalendarPage';
import CourseDetailPage from '@/routes/app/CourseDetailPage';
import CoursesPage from '@/routes/app/CoursesPage';
import HomePage from '@/routes/app/HomePage';
import HoursPage from '@/routes/app/HoursPage';
import NotesPage from '@/routes/app/NotesPage';
import NotificationsPage from '@/routes/app/NotificationsPage';
import SettingsPage from '@/routes/app/SettingsPage';

// Landing e login em chunks próprios, carregados por React.lazy (design.md §13.4 item 7).
const LandingPage = lazy(() => import('@/routes/landing/LandingPage'));
const LoginPage = lazy(() => import('@/routes/login/LoginPage'));

const fallback = <div className="min-h-svh bg-bg" aria-busy="true" />;

export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <RootGate>
        <Suspense fallback={fallback}>
          <LandingPage />
        </Suspense>
      </RootGate>
    ),
  },
  {
    path: '/sobre',
    element: (
      <Suspense fallback={fallback}>
        <LandingPage />
      </Suspense>
    ),
  },
  {
    path: '/login',
    element: (
      <Suspense fallback={fallback}>
        <LoginPage />
      </Suspense>
    ),
  },
  {
    path: '/app',
    element: <RequireSession />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'cadeiras', element: <CoursesPage /> },
          { path: 'cadeiras/:id', element: <PageMain><CourseDetailPage /></PageMain> },
          { path: 'calendario', element: <CalendarPage /> },
          { path: 'horas', element: <HoursPage /> },
          { path: 'anotacoes', element: <NotesPage /> },
          { path: 'notificacoes', element: <PageMain><NotificationsPage /></PageMain> },
          { path: 'configuracoes', element: <PageMain><SettingsPage /></PageMain> },
        ],
      },
    ],
  },
  { path: '*', element: <RootRedirect /> },
]);
