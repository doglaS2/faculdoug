import { lazy, Suspense } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/app/AppShell';
import { RequireSession, RootRedirect } from '@/components/app/RequireSession';
import { EmptyPage } from '@/routes/app/EmptyPage';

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
          { index: true, element: <EmptyPage name="Início" /> },
          { path: 'cadeiras', element: <EmptyPage name="Cadeiras" /> },
          { path: 'calendario', element: <EmptyPage name="Calendário" /> },
          { path: 'notificacoes', element: <EmptyPage name="Notificações" /> },
          { path: 'configuracoes', element: <EmptyPage name="Configurações" /> },
        ],
      },
    ],
  },
  { path: '*', element: <RootRedirect /> },
]);
