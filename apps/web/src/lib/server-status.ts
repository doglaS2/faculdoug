// Textos da seção "Servidor" de Configurações (design §5 da change add-server-status). Puros, para teste.
import { formatBytes, formatTz, type DeployState, type ServerStatus } from '@faculdoug/core';

type Enabled = Extract<ServerStatus, { enabled: true }>;
type Deploy = NonNullable<Enabled['deploy']>;

export type ServerRowKey = 'deploy' | 'backup' | 'cpu' | 'ram' | 'disk' | 'restarts';

export interface ServerRow {
  key: ServerRowKey;
  label: string;
  value: string;
  /** Tom de alerta da linha. */
  alert: boolean;
  /** Complemento ao lado do valor ("atrasado"). */
  note: string | null;
}

const when = (iso: string) => formatTz(Date.parse(iso), "dd/MM 'às' HH:mm");
const used = (usedBytes: number, total: number) => `${formatBytes(usedBytes)} de ${formatBytes(total)}`;

const DEPLOY_TEXT: Record<Exclude<DeployState, 'failed'>, string> = {
  ok: 'Em dia',
  deploying: 'Implantando',
  unknown: 'Sem registro ainda',
};

/** Linha da atualização automática. */
export function deployText(d: Deploy): string {
  if (d.state !== 'failed') return DEPLOY_TEXT[d.state];
  const step = d.step ?? 'um passo desconhecido';
  const commit = d.failedSha ? ` no commit ${d.failedSha.slice(0, 7)}` : '';
  return `Falhou em ${step}${commit}${d.at ? `, ${when(d.at)}` : ''}.`;
}

/** Linhas da seção, só das partes não nulas, na ordem da tela. Modo local: nenhuma. */
export function serverRows(status: ServerStatus): ServerRow[] {
  if (!status.enabled) return [];
  const rows: ServerRow[] = [];
  const row = (key: ServerRowKey, label: string, value: string, alert = false, note: string | null = null) =>
    rows.push({ key, label, value, alert, note });
  const { deploy, backup, resources, app } = status;
  if (deploy) row('deploy', 'Atualização automática', deployText(deploy), deploy.state === 'failed');
  if (backup) row('backup', 'Último backup', backup.lastAt ? when(backup.lastAt) : 'Nenhum', backup.stale, backup.stale ? 'atrasado' : null);
  if (resources) {
    const { cpuPercent, cores, memUsed, memTotal, diskUsed, diskTotal } = resources;
    row('cpu', 'Carga', `${cpuPercent}% de ${cores} ${cores === 1 ? 'núcleo' : 'núcleos'}`);
    row('ram', 'RAM', used(memUsed, memTotal));
    row('disk', 'Disco', used(diskUsed, diskTotal), diskTotal > 0 && diskUsed / diskTotal >= 0.9);
  }
  if (app) {
    const n = app.restarts;
    row('restarts', 'Reinícios automáticos', `${n === 0 ? 'Nenhum' : n} desde o último início manual`, n > 0);
  }
  return rows;
}
