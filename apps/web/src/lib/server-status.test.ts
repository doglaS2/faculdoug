// S1.3 (change add-server-status, design §5 e §10): os textos da seção "Servidor" de Configurações.
import type { ServerStatus } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { deployText, serverRows } from './server-status';

type Enabled = Extract<ServerStatus, { enabled: true }>;
const SHA = '89abcdef0123456789abcdef0123456789abcdef';
const GB = 1024 ** 3;

const HEALTHY: Enabled = {
  enabled: true,
  deploy: { state: 'ok', failedSha: null, step: null, at: '2026-12-04T14:00:00.000Z' },
  // 04:00 UTC é 01:00 em São Paulo.
  resources: { cpuPercent: 25, cores: 2, memUsed: 600 * 1024 * 1024, memTotal: GB, diskUsed: 10.5 * GB, diskTotal: 29 * GB },
  app: { restarts: 0, startedAt: '2026-12-04T10:00:00.000Z' },
};

describe('deployText', () => {
  it('o texto de cada deploy.state', () => {
    expect(deployText({ state: 'ok', failedSha: null, step: null, at: '2026-12-04T14:00:00.000Z' })).toBe('Em dia');
    expect(deployText({ state: 'deploying', failedSha: null, step: null, at: '2026-12-04T14:00:00.000Z' })).toBe('Implantando');
    expect(deployText({ state: 'unknown', failedSha: null, step: null, at: null })).toBe('Sem registro ainda');
    expect(deployText({ state: 'failed', failedSha: SHA, step: 'build', at: '2026-12-04T14:07:00.000Z' })).toBe('Falhou em build no commit 89abcde, 04/12 às 11:07.');
  });
});

describe('deployText: campos ausentes', () => {
  it('failed sem sha, passo ou data omite o que falta', () => {
    expect(deployText({ state: 'failed', failedSha: null, step: null, at: null })).toBe('Falhou em um passo desconhecido.');
  });
});

describe('serverRows', () => {
  it('modo local: nenhuma linha', () => {
    expect(serverRows({ enabled: false })).toEqual([]);
  });

  it('VPS saudável: as cinco linhas na ordem, sem alerta', () => {
    expect(serverRows(HEALTHY)).toEqual([
      { key: 'deploy', label: 'Atualização automática', value: 'Em dia', alert: false },
      { key: 'cpu', label: 'Carga', value: '25% de 2 núcleos', alert: false },
      { key: 'ram', label: 'RAM', value: '600 MB de 1 GB', alert: false },
      { key: 'disk', label: 'Disco', value: '10,5 GB de 29 GB', alert: false },
      { key: 'restarts', label: 'Reinícios automáticos', value: 'Nenhum desde o último início manual', alert: false },
    ]);
  });

  it('só as partes não nulas', () => {
    expect(serverRows({ ...HEALTHY, deploy: null, app: null }).map((r) => r.key)).toEqual(['cpu', 'ram', 'disk']);
    expect(serverRows({ ...HEALTHY, resources: null }).map((r) => r.key)).toEqual(['deploy', 'restarts']);
  });

  it('deploy failed: o texto da falha com tom de alerta', () => {
    const row = serverRows({ ...HEALTHY, deploy: { state: 'failed', failedSha: SHA, step: 'health', at: '2026-12-04T14:07:00.000Z' } })[0];
    expect(row).toEqual({ key: 'deploy', label: 'Atualização automática', value: 'Falhou em health no commit 89abcde, 04/12 às 11:07.', alert: true });
  });

  it('disco: tom de alerta a partir de 90%', () => {
    const disk = (diskUsed: number) => serverRows({ ...HEALTHY, resources: { ...HEALTHY.resources!, diskUsed, diskTotal: 100 * GB } }).find((r) => r.key === 'disk');
    expect(disk(89.9 * GB)?.alert).toBe(false);
    expect(disk(90 * GB)?.alert).toBe(true);
    expect(disk(95 * GB)).toEqual({ key: 'disk', label: 'Disco', value: '95 GB de 100 GB', alert: true });
  });

  it('carga com um núcleo, no singular', () => {
    expect(serverRows({ ...HEALTHY, resources: { ...HEALTHY.resources!, cores: 1, cpuPercent: 100 } }).find((r) => r.key === 'cpu')?.value).toBe('100% de 1 núcleo');
  });

  it('reinícios: "Nenhum" com 0; a contagem e o tom de alerta com n > 0', () => {
    const restarts = (n: number) => serverRows({ ...HEALTHY, app: { restarts: n, startedAt: '2026-12-04T10:00:00.000Z' } }).find((r) => r.key === 'restarts');
    expect(restarts(0)).toEqual({ key: 'restarts', label: 'Reinícios automáticos', value: 'Nenhum desde o último início manual', alert: false });
    expect(restarts(2)).toEqual({ key: 'restarts', label: 'Reinícios automáticos', value: '2 desde o último início manual', alert: true });
  });
});
