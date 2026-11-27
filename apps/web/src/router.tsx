import { lazy, Suspense } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/app/AppShell';
import { PageMain } from '@/components/app/PageMain';
import { RequireSession, RootRedirect } from '@/components/app/RequireSession';
import CalendarPage from '@/routes/app/CalendarPage';
import CourseDetailPage from '@/routes/app/CourseDetailPage';
import CoursesPage from '@/routes/app/CoursesPage';
import HomePage from '@/routes/app/HomePage';
import HoursPage from '@/routes/app/HoursPage';
import NotesPage from '@/routes/app/NotesPage';
import NotificationsPage from '@/routes/app/NotificationsPage';
import SettingsPage from '@/routes/app/SettingsPage';

// Login (e, na Fase 5, a landing) em chunk próprio: GSAP e Paper Shaders só entram por elas.
const LoginPage = lazy(() => import('@/routes/login/LoginPage'));

const fallback = <div className="min-h-svh bg-bg" aria-busy="true" />;

export const router = createBrowserRouter([
  { path: '/', element: <RootRedirect /> },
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
          { index: true, element: <PageMain><HomePage /></PageMain> },
          { path: 'cadeiras', element: <PageMain><CoursesPage /></PageMain> },
          { path: 'cadeiras/:id', element: <PageMain><CourseDetailPage /></PageMain> },
          { path: 'calendario', element: <PageMain><CalendarPage /></PageMain> },
          { path: 'horas', element: <PageMain><HoursPage /></PageMain> },
          { path: 'anotacoes', element: <PageMain><NotesPage /></PageMain> },
          { path: 'notificacoes', element: <PageMain><NotificationsPage /></PageMain> },
          { path: 'configuracoes', element: <PageMain><SettingsPage /></PageMain> },
        ],
      },
    ],
  },
  { path: '*', element: <RootRedirect /> },
]);
