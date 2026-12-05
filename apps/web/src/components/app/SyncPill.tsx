import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, CircleDashed, Loader2, RefreshCw } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSyncStatus } from '@/lib/queries';

export type SyncState = 'running' | 'error' | 'ok' | 'never';

/** Estado e texto da sincronização (design.md §8.4), usados pela pill e pela identidade da sidebar. */
export function useSyncLabel(): { state: SyncState; label: string; errorCode: string | null } {
  const { data } = useSyncStatus();
  const runs = [data?.lastRun.moodle, data?.lastRun.guri].filter((r) => r !== undefined);
  const failed = runs.find((r) => r.ok === false);
  const lastOk = runs
    .filter((r) => r.ok && r.finishedAt)
    .map((r) => new Date(r.finishedAt!))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (data?.running) return { state: 'running', label: 'Sincronizando…', errorCode: null };
  if (failed) return { state: 'error', label: 'Erro ao sincronizar', errorCode: failed.errorCode ?? 'erro desconhecido' };
  if (lastOk)
    return { state: 'ok', label: `Atualizado há ${formatDistanceToNowStrict(lastOk, { locale: ptBR })}`, errorCode: null };
  return { state: 'never', label: 'Ainda não sincronizado', errorCode: null };
}

export const SYNC_PILL_COLOR: Record<SyncState, string> = {
  ok: 'var(--success)',
  running: 'var(--accent-2)',
  error: 'var(--danger)',
  never: 'var(--text-muted)',
};

const ICONS = { running: Loader2, error: AlertTriangle, ok: RefreshCw, never: CircleDashed } as const;

/**
 * Pill de sincronização da topbar (§8.4). Os `.html` não têm a pill: ela usa o vidro `.meta-glass-control` dos
 * botões vizinhos. Abaixo de 640 px, só o ícone fica visível.
 */
export function SyncPill({ variant }: { variant?: 'inicio' }) {
  const { state, label, errorCode } = useSyncLabel();
  const Icon = ICONS[state];
  const pill =
    variant === 'inicio' ? (
      // inicio-v2/inicio.html: o botão "Sync ativo" (`.glass-surface`, ponto e texto na cor do estado), aqui com o
      // texto e os três estados de §8.4; o ponto gira no lugar do ícone enquanto sincroniza.
      <span
        data-sync-pill={state}
        role="status"
        tabIndex={state === 'error' ? 0 : undefined}
        className="glass-surface focus-ring hidden sm:inline-flex h-10 items-center gap-2 rounded-[999px] px-4 text-[12px] font-semibold"
        style={{ color: SYNC_PILL_COLOR[state] }}
      >
        <span
          aria-hidden
          className={`h-2 w-2 rounded-[999px] ${state === 'running' ? 'animate-pulse' : ''}`}
          style={{ backgroundColor: SYNC_PILL_COLOR[state] }}
        />
        <span>{label}</span>
      </span>
    ) : (
    <span
      data-sync-pill={state}
      role="status"
      tabIndex={state === 'error' ? 0 : undefined}
      className="meta-glass-control focus-ring hidden sm:inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[999px] px-3 text-[12px] font-semibold"
      style={{ color: 'var(--text-muted)' }}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${state === 'running' ? 'animate-spin' : ''} `}
        style={state === 'error' ? { color: 'var(--danger)' } : undefined}
        aria-hidden
      />
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
    );
  if (state !== 'error') return pill;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{pill}</TooltipTrigger>
      <TooltipContent>{errorCode}</TooltipContent>
    </Tooltip>
  );
}
