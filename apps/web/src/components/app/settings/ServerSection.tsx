import { AlertTriangle, Cpu, DatabaseBackup, GitCommitHorizontal, HardDrive, MemoryStick, RotateCcw, Server, type LucideIcon } from 'lucide-react';
import { useServerStatus } from '@/lib/queries';
import { serverRows, type ServerRowKey } from '@/lib/server-status';

// Seção "Servidor" de Configurações (design §5 da change add-server-status), com o padrão visual das outras seções.
// Só aparece na VPS: no modo local a API responde `{ enabled: false }` e nada é renderizado.

const ROW_ICON: Record<ServerRowKey, LucideIcon> = {
  deploy: GitCommitHorizontal,
  backup: DatabaseBackup,
  cpu: Cpu,
  ram: MemoryStick,
  disk: HardDrive,
  restarts: RotateCcw,
};

export function ServerSection() {
  const { data: status } = useServerStatus();
  if (!status?.enabled) return null;
  const rows = serverRows(status);

  return (
    <section aria-labelledby="sec-server" data-settings-section="server" className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
          <Server className="h-4 w-4" />
        </span>
        <h2 id="sec-server" className="text-[18px] font-semibold tracking-[-0.015em]">
          Servidor
        </h2>
      </div>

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
              <dd className="mt-1.5 text-[15px] font-semibold tabular-nums">
                {row.value}
                {row.note ? (
                  <span
                    data-server-note
                    className="ml-2 inline-flex items-center rounded-[999px] px-2 py-0.5 align-middle text-[12px] font-semibold"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                  >
                    {row.note}
                  </span>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
