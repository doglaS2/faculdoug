import { Navigate, Outlet } from 'react-router';
import { useSession } from '@/lib/queries';

/** Toda rota `/app/*` sem sessão redireciona para `/login` (design.md §8.1). */
export function RequireSession() {
  const { data, isPending, isError } = useSession();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  if (isError || !data.authenticated) return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** `/`: antes da Fase 5, autenticado vai para `/app` e visitante para `/login`. */
export function RootRedirect() {
  const { data, isPending } = useSession();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  return <Navigate to={data?.authenticated ? '/app' : '/login'} replace />;
}
