// S1.2 (change add-server-status, design §4 e §10): os textos e as chaves de dedupe dos avisos server_alert.
import { describe, expect, it } from 'vitest';
import type { ServerStatus } from '../api-types';
import {
  appRestartNotification,
  backupStaleNotification,
  deployFailedNotification,
  diskFullNotification,
  serverAlertNotifications,
  syncErrorNotification,
} from './notification-rules';

const SHA = '0123456789abcdef0123456789abcdef01234567';
/** 04/12/2026 15:00 em UTC, 12:00 em São Paulo. */
const NOW = Date.parse('2026-12-04T15:00:00Z') / 1000;
const GB = 1024 ** 3;

const COMMON = { kind: 'server_alert', url: '/app/configuracoes', course_id: null, created_at: NOW } as const;

describe('deploy falhou', () => {
  it('passo comum: título, corpo com o sha curto e a chave deploy:<sha>', () => {
    expect(deployFailedNotification({ failedSha: SHA, step: 'build' }, NOW)).toEqual({
      ...COMMON,
      title: 'Atualização automática falhou',
      body: 'O commit 0123456 falhou em build. O servidor tentou voltar para a versão anterior.',
      dedupe_key: `deploy:${SHA}`,
    });
  });

  it('passo interrupted: o corpo da implantação interrompida', () => {
    expect(deployFailedNotification({ failedSha: SHA, step: 'interrupted' }, NOW)).toEqual({
      ...COMMON,
      title: 'Atualização automática falhou',
      body: 'A atualização para o commit 0123456 foi interrompida. O servidor tentou voltar para a versão anterior.',
      dedupe_key: `deploy:${SHA}`,
    });
  });
});

describe('deploy falhou: casos fora do design', () => {
  it('step nulo: o corpo cita um passo desconhecido', () => {
    expect(deployFailedNotification({ failedSha: SHA, step: null }, NOW).body).toBe(
      'O commit 0123456 falhou em um passo desconhecido. O servidor tentou voltar para a versão anterior.',
    );
  });
});

describe('backup atrasado', () => {
  it('com a data do último backup, no fuso de São Paulo, e a chave do dia', () => {
    expect(backupStaleNotification('2026-12-02T07:00:00.000Z', NOW)).toEqual({
      ...COMMON,
      title: 'Backup do banco atrasado',
      body: 'O último backup é de 02/12 às 04:00.',
      dedupe_key: 'backup:2026-12-04',
    });
  });

  it('sem nenhum backup', () => {
    expect(backupStaleNotification(null, NOW)).toEqual({
      ...COMMON,
      title: 'Backup do banco atrasado',
      body: 'Nenhum backup encontrado.',
      dedupe_key: 'backup:2026-12-04',
    });
  });

  it('a chave usa o dia de São Paulo: 01:00 UTC ainda é o dia anterior', () => {
    expect(backupStaleNotification(null, Date.parse('2026-12-05T01:00:00Z') / 1000).dedupe_key).toBe('backup:2026-12-04');
  });
});

describe('disco quase cheio', () => {
  it('com 91%: texto com o percentual arredondado, usado e total, e a chave do dia', () => {
    expect(diskFullNotification({ diskUsed: 27.3 * GB, diskTotal: 30 * GB }, NOW)).toEqual({
      ...COMMON,
      title: 'Disco do servidor quase cheio',
      body: 'O disco está com 91% usados (27,3 GB de 30 GB).',
      dedupe_key: 'disk:2026-12-04',
    });
  });

  it('com 89%, nenhum aviso; com exatamente 90%, aviso', () => {
    expect(diskFullNotification({ diskUsed: 26.7 * GB, diskTotal: 30 * GB }, NOW)).toBeNull();
    expect(diskFullNotification({ diskUsed: 27 * GB, diskTotal: 30 * GB }, NOW)?.body).toBe('O disco está com 90% usados (27 GB de 30 GB).');
  });
});

describe('app reiniciou sozinho', () => {
  const STARTED = '2026-12-04T13:05:42.250Z';

  it('uma vez: texto com a hora do início do processo e a chave restart:<segundos>', () => {
    expect(appRestartNotification({ restarts: 1, startedAt: STARTED }, NOW)).toEqual({
      ...COMMON,
      title: 'O app reiniciou sozinho',
      body:
        'O faculdoug parou e o servidor o reiniciou sozinho às 04/12 às 10:05. Isso já aconteceu 1 vez desde o último início manual. ' +
        'Uma causa comum é falta de memória.',
      dedupe_key: `restart:${Math.floor(Date.parse(STARTED) / 1000)}`,
    });
    expect(appRestartNotification({ restarts: 1, startedAt: STARTED }, NOW)?.dedupe_key).toBe('restart:1796389542');
  });

  it('mais de uma vez: a contagem no plural', () => {
    expect(appRestartNotification({ restarts: 3, startedAt: STARTED }, NOW)?.body).toContain('Isso já aconteceu 3 vezes desde o último início manual.');
  });

  it('com restarts 0, nenhum aviso', () => {
    expect(appRestartNotification({ restarts: 0, startedAt: STARTED }, NOW)).toBeNull();
  });
});

describe('serverAlertNotifications', () => {
  const healthy: Extract<ServerStatus, { enabled: true }> = {
    enabled: true,
    deploy: { state: 'ok', failedSha: null, step: null, at: '2026-12-04T14:00:00.000Z' },
    backup: { lastAt: '2026-12-04T04:00:00.000Z', stale: false },
    resources: { cpuPercent: 10, cores: 2, memUsed: GB, memTotal: 2 * GB, diskUsed: 10 * GB, diskTotal: 30 * GB },
    app: { restarts: 0, startedAt: '2026-12-04T10:00:00.000Z' },
  };

  it('modo local e servidor saudável: nenhum aviso', () => {
    expect(serverAlertNotifications({ enabled: false }, NOW)).toEqual([]);
    expect(serverAlertNotifications(healthy, NOW)).toEqual([]);
  });

  it('partes nulas não geram aviso', () => {
    expect(serverAlertNotifications({ enabled: true, deploy: null, backup: null, resources: null, app: null }, NOW)).toEqual([]);
  });

  it('failed sem failedSha não avisa', () => {
    expect(serverAlertNotifications({ ...healthy, deploy: { state: 'failed', failedSha: null, step: 'build', at: null } }, NOW)).toEqual([]);
  });

  it('deploying e unknown não avisam; só failed', () => {
    for (const state of ['deploying', 'unknown'] as const) {
      expect(serverAlertNotifications({ ...healthy, deploy: { state, failedSha: null, step: null, at: null } }, NOW)).toEqual([]);
    }
  });

  it('tudo errado: as quatro chaves de dedupe, na ordem deploy, backup, disco, reinício', () => {
    const keys = serverAlertNotifications(
      {
        enabled: true,
        deploy: { state: 'failed', failedSha: SHA, step: 'health', at: '2026-12-04T14:00:00.000Z' },
        backup: { lastAt: null, stale: true },
        resources: { ...healthy.resources!, diskUsed: 29 * GB },
        app: { restarts: 2, startedAt: '2026-12-04T10:00:00.000Z' },
      },
      NOW,
    ).map((n) => n.dedupe_key);
    expect(keys).toEqual([`deploy:${SHA}`, 'backup:2026-12-04', 'disk:2026-12-04', `restart:${Date.parse('2026-12-04T10:00:00.000Z') / 1000}`]);
  });
});

describe('syncErrorNotification', () => {
  it('gera título e corpo corretos para session_expired, captcha_required e invalid_credentials', () => {
    expect(syncErrorNotification('moodle', 'session_expired', NOW)).toMatchObject({
      kind: 'sync_error',
      title: 'Sessão do Moodle expirou',
      body: 'Entre de novo no faculdoug para voltar a sincronizar.',
      dedupe_key: 'err:moodle:2026-12-04',
    });
    expect(syncErrorNotification('guri', 'session_expired', NOW)).toMatchObject({
      title: 'Sessão do GURI expirou',
      body: 'Entre de novo no faculdoug para voltar a sincronizar.',
      dedupe_key: 'err:guri:2026-12-04',
    });
    expect(syncErrorNotification('guri', 'captcha_required', NOW)).toMatchObject({
      title: 'GURI pediu captcha',
      body: 'Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo no faculdoug.',
    });
    expect(syncErrorNotification('moodle', 'invalid_credentials', NOW)).toMatchObject({
      title: 'O Moodle recusou a senha',
      body: 'Entre de novo no faculdoug com a senha atual.',
    });
    expect(syncErrorNotification('guri', 'invalid_credentials', NOW)).toMatchObject({
      title: 'O GURI recusou a senha',
      body: 'Entre de novo no faculdoug com a senha atual.',
    });
  });
});
