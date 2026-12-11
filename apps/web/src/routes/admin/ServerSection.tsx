import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Cpu, GitCommitHorizontal, HardDrive, MemoryStick, RotateCcw, Server, type LucideIcon } from 'lucide-react';
import { formatTz } from '@faculdoug/core';
import { getAdminServerStatus, listServerAlerts } from '@/lib/admin-api';
import { serverRows, type ServerRowKey } from '@/lib/server-status';

// Seção "Servidor" da área do admin (design §5 da change add-server-status e §12.4 da change add-multi-user-sessions):
// o estado da VPS (só quando a API responde `enabled: true`) e a lista dos avisos do servidor.

const ROW_ICON: Record<ServerRowKey, LucideIcon> = {
  deploy: GitCommitHorizontal,
  cpu: Cpu,
  ram: MemoryStick,
  disk: HardDrive,
  restarts: RotateCcw,
};

const when = (iso: string) => formatTz(Date.parse(iso), "dd/MM/yyyy 'às' HH:mm");

/** `wrap` deixa a área do admin voltar ao login quando a sessão dele vence (401). */
export function ServerSection({ wrap }: { wrap: <T>(fn: () => Promise<T>) => () => Promise<T> }) {
  const { data: status, isError: statusError } = useQuery({ queryKey: ['admin', 'server-status'], queryFn: wrap(getAdminServerStatus), refetchInterval: 60_000 });
  const { data: alerts, isError: alertsError } = useQuery({ queryKey: ['admin', 'alerts'], queryFn: wrap(listServerAlerts), refetchInterval: 60_000 });
  const rows = status?.enabled ? serverRows(status) : [];

  return (
    <section aria-labelledby="sec-server" data-admin-section="server" className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
          <Server className="h-4 w-4" />
        </span>
        <h2 id="sec-server" className="text-[18px] font-semibold tracking-[-0.015em]">
          Servidor
        </h2>
      </div>

      {statusError || alertsError ? (
        <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
          Não consegui ler o estado do servidor.
        </p>
      ) : null}

      {rows.length > 0 ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => {
            const Icon = row.alert ? AlertTriangle : ROW_ICON[row.key];
            return (
              <div
                key={row.key}
                data-server-row={row.key}
                data-server-alert={row.alert ? '' : undefined}
                className="rounded-[12px] p-4"
                style={{ backgroundColor: 'var(--surface-2)', boxShadow: row.alert ? 'inset 3px 0 0 var(--warning)' : undefined }}
              >
                <dt className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: row.alert ? 'var(--warning)' : 'var(--primary)' }} aria-hidden />
                  <span>{row.label}</span>
                  {row.alert ? <span className="sr-only">(alerta)</span> : null}
                </dt>
                <dd className="mt-1.5 text-[15px] font-semibold tabular-nums">{row.value}</dd>
              </div>
            );
          })}
        </dl>
      ) : null}

      <div className="space-y-3">
        <h3 className="text-[14px] font-semibold">Avisos</h3>
        <ul data-admin-alerts className="space-y-3">
          {alerts !== undefined && alerts.length === 0 ? (
            <li className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Nenhum aviso.
            </li>
          ) : (
            (alerts ?? []).map((a, i) => (
              <li key={`${i}-${a.createdAt}`} className="rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                <p className="text-[14px] font-semibold">{a.title}</p>
                <p className="mt-0.5 text-[13px]">{a.body}</p>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {when(a.createdAt)}
                </p>
              </li>
            ))
          )}
        </ul>
      </div>
    </section>
  );
}
