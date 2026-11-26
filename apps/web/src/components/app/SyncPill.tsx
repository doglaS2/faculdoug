import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, CircleDashed, Loader2, RefreshCw } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSyncStatus } from '@/lib/queries';

/** Pill de sincronização da topbar (design.md §8.4). */
export function SyncPill() {
  const { data } = useSyncStatus();
  const runs = [data?.lastRun.moodle, data?.lastRun.guri].filter((r) => r !== undefined);
  const failed = runs.find((r) => r.ok === false);
  const lastOk = runs
    .filter((r) => r.ok && r.finishedAt)
    .map((r) => new Date(r.finishedAt!))
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const base =
    'inline-flex h-8 shrink-0 items-center gap-2 rounded-pill border border-border bg-surface px-3 text-xs text-text-muted sm:text-sm';

  if (data?.running) {
    return (
      <span className={base} data-sync-pill="running" role="status">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Sincronizando…
      </span>
    );
  }
  if (failed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={base} data-sync-pill="error" role="status" tabIndex={0}>
            <AlertTriangle className="size-3.5 text-danger" aria-hidden />
            Erro ao sincronizar
          </span>
        </TooltipTrigger>
        <TooltipContent>{failed.errorCode ?? 'erro desconhecido'}</TooltipContent>
      </Tooltip>
    );
  }
  if (lastOk) {
    return (
      <span className={base} data-sync-pill="ok" role="status">
        <RefreshCw className="size-3.5" aria-hidden />
        Atualizado há {formatDistanceToNowStrict(lastOk, { locale: ptBR })}
      </span>
    );
  }
  return (
    <span className={base} data-sync-pill="never" role="status">
      <CircleDashed className="size-3.5" aria-hidden />
      Ainda não sincronizado
    </span>
  );
}
