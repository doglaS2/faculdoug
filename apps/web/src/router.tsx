import { lazy, Suspense } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/app/AppShell';
import { RequireSession, RootGate, RootRedirect } from '@/components/app/RequireSession';
import CalendarPage from '@/routes/app/CalendarPage';
import CourseDetailPage from '@/routes/app/CourseDetailPage';
import CoursesPage from '@/routes/app/CoursesPage';
import HomePage from '@/routes/app/HomePage';
import HoursPage from '@/routes/app/HoursPage';
import InboxPage from '@/routes/app/InboxPage';
import ChatTab from '@/routes/app/ChatTab';
import MailTab from '@/routes/app/MailTab';
import LibraryPage from '@/routes/app/LibraryPage';
import NotesPage from '@/routes/app/NotesPage';
import GradePage from '@/routes/app/grade/GradePage';
import NotificationsPage from '@/routes/app/NotificationsPage';
import SettingsPage from '@/routes/app/SettingsPage';

// Landing e login em chunks próprios, carregados por React.lazy (design.md §13.4 item 7).
const LandingPage = lazy(() => import('@/routes/landing/LandingPage'));
const LoginPage = lazy(() => import('@/routes/login/LoginPage'));
const TermsPage = lazy(() => import('@/routes/terms/TermsPage'));
const AdminPage = lazy(() => import('@/routes/admin/AdminPage'));
// Avisos no celular (change add-push-notifications, design §4.4).
const PushPage = lazy(() => import('@/routes/app/PushPage'));
// Quadro de tarefas (change add-task-board, design §8), em chunk próprio com o dnd e o CSS dele.
const TasksPage = lazy(() => import('@/routes/app/TasksPage'));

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
    path: '/termos',
    element: (
      <Suspense fallback={fallback}>
        <TermsPage />
      </Suspense>
    ),
  },
  {
    path: '/admin',
    element: (
      <Suspense fallback={fallback}>
        <AdminPage />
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
          {
            path: 'tarefas',
            element: (
              <Suspense fallback={fallback}>
                <TasksPage />
              </Suspense>
            ),
          },
          { path: 'cadeiras', element: <CoursesPage /> },
          { path: 'cadeiras/:id', element: <CourseDetailPage /> },
          { path: 'grade', element: <GradePage /> },
          { path: 'calendario', element: <CalendarPage /> },
          {
            path: 'caixa',
            element: <InboxPage />,
            // `/app/caixa` sem aba: o próprio InboxPage redireciona (design §12.1)
            children: [
              { path: 'email', element: <MailTab /> },
              { path: 'chat', element: <ChatTab /> },
            ],
          },
          { path: 'horas', element: <HoursPage /> },
          { path: 'anotacoes', element: <NotesPage /> },
          { path: 'biblioteca', element: <LibraryPage /> },
          { path: 'notificacoes', element: <NotificationsPage /> },
          { path: 'configuracoes', element: <SettingsPage /> },
          {
            path: 'push',
            element: (
              <Suspense fallback={fallback}>
                <PushPage />
              </Suspense>
            ),
          },
        ],
      },
    ],
  },
  { path: '*', element: <RootRedirect /> },
]);
