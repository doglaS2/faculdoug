import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, CircleDashed, CloudOff, Loader2, RefreshCw } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSyncStatus } from '@/lib/queries';
import { syncErrorText } from '@/lib/sync-errors';

/** `warning`: a fonte está fora do ar (o GURI de madrugada); os dados anteriores seguem valendo. */
export type SyncState = 'running' | 'error' | 'warning' | 'ok' | 'never';

/**
 * Estado e texto da sincronização (design.md §8.4), usados pela pill e pela identidade da sidebar. `detail` é a
 * frase humana do erro; o código cru nunca sai daqui. Uma falha de verdade tem prioridade sobre "fora do ar".
 */
export function useSyncLabel(): { state: SyncState; label: string; detail: string | null } {
  const { data } = useSyncStatus();
  const runs = (['moodle', 'guri'] as const).flatMap((source) => {
    const run = data?.lastRun[source];
    return run ? [{ source, run }] : [];
  });
  const failures = runs.filter((r) => r.run.ok === false).map((r) => syncErrorText(r.run.errorCode, r.source));
  const failed = failures.find((f) => f.tone === 'error') ?? failures[0];
  const lastOk = runs
    .filter((r) => r.run.ok && r.run.finishedAt)
    .map((r) => new Date(r.run.finishedAt!))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (data?.running) return { state: 'running', label: 'Sincronizando…', detail: null };
  if (failed) return { state: failed.tone, label: failed.title, detail: failed.detail };
  if (lastOk)
    return { state: 'ok', label: `Atualizado há ${formatDistanceToNowStrict(lastOk, { locale: ptBR })}`, detail: null };
  return { state: 'never', label: 'Ainda não sincronizado', detail: null };
}

export const SYNC_PILL_COLOR: Record<SyncState, string> = {
  ok: 'var(--success)',
  running: 'var(--accent-2)',
  error: 'var(--danger)',
  warning: 'var(--warning)',
  never: 'var(--text-muted)',
};

const ICONS = { running: Loader2, error: AlertTriangle, warning: CloudOff, ok: RefreshCw, never: CircleDashed } as const;

/**
 * Pill de sincronização da topbar (§8.4). Os `.html` não têm a pill: ela usa o vidro `.meta-glass-control` dos
 * botões vizinhos. Abaixo de 640 px, só o ícone fica visível.
 */
export function SyncPill({ variant }: { variant?: 'inicio' }) {
  const { state, label, detail } = useSyncLabel();
  const Icon = ICONS[state];
  const problem = state === 'error' || state === 'warning';
  const pill =
    variant === 'inicio' ? (
      // Início: o botão "Sync ativo" (`.glass-surface`, ponto e texto na cor do estado), aqui com o
      // texto e os três estados de §8.4; o ponto gira no lugar do ícone enquanto sincroniza.
      <span
        data-sync-pill={state}
        role="status"
        tabIndex={problem ? 0 : undefined}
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
      tabIndex={problem ? 0 : undefined}
      className="meta-glass-control focus-ring hidden sm:inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[999px] px-3 text-[12px] font-semibold"
      style={{ color: 'var(--text-muted)' }}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${state === 'running' ? 'animate-spin' : ''} `}
        style={problem ? { color: SYNC_PILL_COLOR[state] } : undefined}
        aria-hidden
      />
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
    );
  if (!problem || !detail) return pill;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{pill}</TooltipTrigger>
      <TooltipContent className="max-w-[280px] text-pretty">{detail}</TooltipContent>
    </Tooltip>
  );
}
