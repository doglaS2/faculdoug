import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';
import { useSession } from '@/lib/queries';

/** Toda rota `/app/*` sem sessão vai para `/login` (design.md §8.1); com termos desatualizados, para `/termos`. */
export function RequireSession() {
  const { data, isPending, isError } = useSession();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  if (isError || !data.authenticated) return <Navigate to="/login" replace />;
  if (data.termsAccepted === false) return <Navigate to="/termos" replace />;
  return <Outlet />;
}

/** `/`: autenticado vai para `/app`; visitante vê a landing (design.md §8.1, a partir da Fase 5). */
export function RootGate({ children }: { children: ReactNode }) {
  const { data, isPending } = useSession();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  if (data?.authenticated) return <Navigate to="/app" replace />;
  return children;
}

/** Rotas desconhecidas: `/app` com sessão, a landing sem. */
export function RootRedirect() {
  const { data, isPending } = useSession();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  return <Navigate to={data?.authenticated ? '/app' : '/'} replace />;
}
