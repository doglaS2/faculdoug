// S1.1 (change add-server-status, design §2 e §10): a leitura do estado do servidor, com dependências falsas.
import type { ServerStatus } from '@faculdoug/core';
import { describe, expect, it, vi } from 'vitest';
import { isServerStatusActive, readServerStatus, type ServerStatusConfig, type ServerStatusDeps } from './server-status';

const SHA = 'a'.repeat(40);
const SHA256 = 'b'.repeat(64);
const NOW = Date.parse('2026-12-04T15:00:00Z');
const STARTED = Date.parse('2026-12-04T10:00:00Z');
const HOUR = 3_600_000;
const GB = 1024 ** 3;

const CONFIG: ServerStatusConfig = {
  dataDir: '/dados',
  deployStateFile: '/deploy/state.json',
  backupDir: '/backup',
  systemdUnit: 'faculdoug',
};

function enoent(): Error {
  return Object.assign(new Error('ENOENT: no such file or directory, open /deploy/state.json'), { code: 'ENOENT' });
}

/** Dependências falsas: sem arquivo de estado, sem backup, máquina de 2 núcleos e `systemctl` com `NRestarts=0`. */
function deps(over: Partial<ServerStatusDeps> = {}): ServerStatusDeps {
  return {
    readFile: () => Promise.reject(enoent()),
    readdir: () => Promise.resolve([]),
    stat: () => Promise.reject(enoent()),
    statfs: () => Promise.resolve({ blocks: 1000, bfree: 400, bavail: 300, bsize: 4096 }),
    loadavg: () => [0.5, 0.4, 0.3],
    cpus: () => [{}, {}],
    totalmem: () => GB,
    freemem: () => 400 * 1024 * 1024,
    exec: () => Promise.resolve({ stdout: 'NRestarts=0\nLoadState=loaded\n' }),
    now: () => NOW,
    startedAt: STARTED,
    ...over,
  };
}

async function read(over: Partial<ServerStatusDeps> = {}, config: ServerStatusConfig = CONFIG) {
  const status = await readServerStatus(config, deps(over));
  if (!status.enabled) throw new Error('esperava enabled: true');
  return status;
}

const stateFile = (state: unknown) => ({ readFile: () => Promise.resolve(JSON.stringify(state)) });

describe('ativação (design §1)', () => {
  it('sem as três variáveis: { enabled: false }, sem tocar em disco nem em systemctl', async () => {
    const readFile = vi.fn();
    const exec = vi.fn();
    const statfs = vi.fn();
    const off = { dataDir: '/dados', deployStateFile: null, backupDir: null, systemdUnit: null };
    expect(isServerStatusActive(off)).toBe(false);
    expect(await readServerStatus(off, deps({ readFile, exec, statfs }))).toEqual({ enabled: false });
    expect(readFile).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(statfs).not.toHaveBeenCalled();
  });

  it('qualquer uma das três ativa, e as partes sem variável ficam null', async () => {
    for (const key of ['deployStateFile', 'backupDir', 'systemdUnit'] as const) {
      const config = { dataDir: '/dados', deployStateFile: null, backupDir: null, systemdUnit: null, [key]: CONFIG[key] };
      expect(isServerStatusActive(config)).toBe(true);
      const status = await read({}, config);
      expect(status.deploy === null).toBe(key !== 'deployStateFile');
      expect(status.backup === null).toBe(key !== 'backupDir');
      expect(status.app === null).toBe(key !== 'systemdUnit');
      expect(status.resources).not.toBeNull();
    }
  });
});

describe('atualização automática (design §2.1)', () => {
  it('arquivo ausente: unknown', async () => {
    expect((await read()).deploy).toEqual({ state: 'unknown', failedSha: null, step: null, at: null });
  });

  it('arquivo ilegível por permissão: unknown', async () => {
    const eacces = Object.assign(new Error('EACCES'), { code: 'EACCES' });
    expect((await read({ readFile: () => Promise.reject(eacces) })).deploy?.state).toBe('unknown');
  });

  it('JSON corrompido: unknown', async () => {
    expect((await read({ readFile: () => Promise.resolve('{"failedSha":') })).deploy?.state).toBe('unknown');
  });

  it.each([
    ['sem at', { failedSha: SHA, step: 'build', inProgress: null }],
    ['at que não é texto', { failedSha: null, step: null, at: 1733324400, inProgress: null }],
    ['JSON que não é objeto', [1, 2]],
    ['null', null],
  ])('%s: unknown', async (_name, state) => {
    expect((await read(stateFile(state))).deploy).toEqual({ state: 'unknown', failedSha: null, step: null, at: null });
  });

  it('inProgress não nulo: deploying, mesmo com failedSha', async () => {
    const at = '2026-12-04T14:00:00.000Z';
    const deploy = (await read(stateFile({ failedSha: SHA, step: 'build', at, inProgress: { target: SHA, prev: SHA } }))).deploy;
    expect(deploy).toEqual({ state: 'deploying', failedSha: null, step: null, at });
  });

  it('failedSha com 40 ou 64 hex: failed, com failedSha, step e at do arquivo', async () => {
    const at = '2026-12-04T14:00:00.000Z';
    expect((await read(stateFile({ failedSha: SHA, step: 'build', at, inProgress: null }))).deploy).toEqual({
      state: 'failed',
      failedSha: SHA,
      step: 'build',
      at,
    });
    expect((await read(stateFile({ failedSha: SHA256, step: 'interrupted', at, inProgress: null }))).deploy).toEqual({
      state: 'failed',
      failedSha: SHA256,
      step: 'interrupted',
      at,
    });
  });

  it('failed com step que não é texto: step null', async () => {
    const at = '2026-12-04T14:00:00.000Z';
    expect((await read(stateFile({ failedSha: SHA, step: 3, at, inProgress: null }))).deploy).toEqual({ state: 'failed', failedSha: SHA, step: null, at });
  });

  it('o resto: ok, com o at do arquivo; campos a mais são aceitos', async () => {
    const at = '2026-12-04T14:00:00.000Z';
    expect((await read(stateFile({ failedSha: null, step: null, at, inProgress: null, extra: true }))).deploy).toEqual({
      state: 'ok',
      failedSha: null,
      step: null,
      at,
    });
    // failedSha fora do formato não é falha.
    expect((await read(stateFile({ failedSha: 'abc', step: 'build', at }))).deploy?.state).toBe('ok');
  });

  it('lê o caminho da configuração', async () => {
    const readFile = vi.fn(() => Promise.reject(enoent()));
    await read({ readFile });
    expect(readFile).toHaveBeenCalledWith('/deploy/state.json');
  });
});

describe('backup (design §2.2)', () => {
  const files = (mtimes: Record<string, number>) => ({
    readdir: () => Promise.resolve(Object.keys(mtimes)),
    stat: (path: string) => {
      const name = path.replace(/^.*[\\/]/, '');
      return name in mtimes ? Promise.resolve({ mtimeMs: mtimes[name]! }) : Promise.reject(enoent());
    },
  });

  it('pega o mtime mais novo e ignora nomes fora do padrão', async () => {
    const backup = (
      await read(
        files({
          'faculdoug-2026-12-02.db': NOW - 50 * HOUR,
          'faculdoug-2026-12-04.db': NOW - 11 * HOUR,
          'faculdoug-2026-12-03.db': NOW - 35 * HOUR,
          'faculdoug-2026-12-05.db.tmp': NOW - HOUR,
          'outro.db': NOW,
          'faculdoug-hoje.db': NOW,
        }),
      )
    ).backup;
    expect(backup).toEqual({ lastAt: new Date(NOW - 11 * HOUR).toISOString(), stale: false });
  });

  it('stale com 27 h e não com 25 h', async () => {
    expect((await read(files({ 'faculdoug-2026-12-03.db': NOW - 25 * HOUR }))).backup?.stale).toBe(false);
    expect((await read(files({ 'faculdoug-2026-12-03.db': NOW - 27 * HOUR }))).backup).toEqual({
      lastAt: new Date(NOW - 27 * HOUR).toISOString(),
      stale: true,
    });
  });

  it('pasta vazia: lastAt null e stale', async () => {
    expect((await read(files({}))).backup).toEqual({ lastAt: null, stale: true });
  });

  it('pasta ausente ou ilegível: lastAt null e stale', async () => {
    expect((await read({ readdir: () => Promise.reject(enoent()) })).backup).toEqual({ lastAt: null, stale: true });
  });

  it('arquivo que some entre a listagem e o stat: os outros valem; sem nenhum, lastAt null e stale', async () => {
    const pruned = files({ 'faculdoug-2026-12-04.db': NOW - 2 * HOUR });
    const readdir = () => Promise.resolve(['faculdoug-2026-11-27.db', 'faculdoug-2026-12-04.db']);
    expect((await read({ ...pruned, readdir })).backup).toEqual({ lastAt: new Date(NOW - 2 * HOUR).toISOString(), stale: false });
    expect((await read({ readdir: () => Promise.resolve(['faculdoug-2026-12-04.db']) })).backup).toEqual({ lastAt: null, stale: true });
  });

  it('exatamente 26 h ainda não é atraso; um instante depois, é', async () => {
    expect((await read(files({ 'faculdoug-2026-12-03.db': NOW - 26 * HOUR }))).backup?.stale).toBe(false);
    expect((await read(files({ 'faculdoug-2026-12-03.db': NOW - 26 * HOUR - 1 }))).backup?.stale).toBe(true);
  });

  it('lista a pasta da configuração', async () => {
    const readdir = vi.fn(() => Promise.resolve([]));
    await read({ readdir });
    expect(readdir).toHaveBeenCalledWith('/backup');
  });
});

describe('recursos (design §2.3)', () => {
  it('carga 0,5 com 2 núcleos, 1 GB com 400 MB livres e o disco na conta do df', async () => {
    const statfs = vi.fn(() => Promise.resolve({ blocks: 1000, bfree: 400, bavail: 300, bsize: 4096 }));
    expect((await read({ statfs })).resources).toEqual({
      cpuPercent: 25,
      cores: 2,
      memUsed: GB - 400 * 1024 * 1024,
      memTotal: GB,
      // bfree diferente de bavail: os blocos reservados ficam fora do usado e do total.
      diskUsed: (1000 - 400) * 4096,
      diskTotal: (1000 - 400) * 4096 + 300 * 4096,
    });
    expect(statfs).toHaveBeenCalledWith('/dados');
  });

  it('cpuPercent limitado a 100 e arredondado', async () => {
    expect((await read({ loadavg: () => [7.3, 1, 1] })).resources?.cpuPercent).toBe(100);
    expect((await read({ loadavg: () => [0.337, 1, 1] })).resources?.cpuPercent).toBe(17);
  });

  it('statfs que lança: resources null e o resto segue', async () => {
    const status = await read({ statfs: () => Promise.reject(new Error('EIO /dados')) });
    expect(status.resources).toBeNull();
    expect(status.deploy).not.toBeNull();
  });

  it('diskTotal 0: resources null', async () => {
    expect((await read({ statfs: () => Promise.resolve({ blocks: 0, bfree: 0, bavail: 0, bsize: 4096 }) })).resources).toBeNull();
  });

  it('loadavg ou cpus que lançam, ou nenhum núcleo: resources null', async () => {
    expect((await read({ loadavg: () => { throw new Error('x'); } })).resources).toBeNull();
    expect((await read({ cpus: () => [] })).resources).toBeNull();
  });
});

describe('reinícios automáticos (design §2.4)', () => {
  it('NRestarts=0 e NRestarts=2, com startedAt do processo', async () => {
    expect((await read()).app).toEqual({ restarts: 0, startedAt: new Date(STARTED).toISOString() });
    expect((await read({ exec: () => Promise.resolve({ stdout: 'LoadState=loaded\nNRestarts=2\n' }) })).app).toEqual({
      restarts: 2,
      startedAt: new Date(STARTED).toISOString(),
    });
  });

  it('argumentos exatos do systemctl, caminho absoluto, sem shell, timeout de 5 s e 64 KB', async () => {
    const exec = vi.fn<ServerStatusDeps['exec']>(() => Promise.resolve({ stdout: 'NRestarts=0\nLoadState=loaded\n' }));
    await read({ exec });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith('/usr/bin/systemctl', ['show', 'faculdoug', '--property=NRestarts', '--property=LoadState'], {
      timeout: 5000,
      maxBuffer: 64 * 1024,
    });
    expect(exec.mock.calls[0]![2]).not.toHaveProperty('shell');
  });

  it('systemctl que falha ou estoura o tempo: app null', async () => {
    const timeout = Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM' });
    expect((await read({ exec: () => Promise.reject(timeout) })).app).toBeNull();
  });

  it('saída sem NRestarts: app null', async () => {
    expect((await read({ exec: () => Promise.resolve({ stdout: 'LoadState=loaded\n' }) })).app).toBeNull();
  });

  it('LoadState=not-found: app null, mesmo com NRestarts=0', async () => {
    expect((await read({ exec: () => Promise.resolve({ stdout: 'NRestarts=0\nLoadState=not-found\n' }) })).app).toBeNull();
    expect((await read({ exec: () => Promise.resolve({ stdout: 'NRestarts=0\n' }) })).app).toBeNull();
  });

  it('startedAt igual em duas leituras seguidas, mesmo com now avançando', async () => {
    let now = NOW;
    const d = deps({ now: () => (now += 10 * 60_000) });
    const a = (await readServerStatus(CONFIG, d)) as Extract<ServerStatus, { enabled: true }>;
    const b = (await readServerStatus(CONFIG, d)) as Extract<ServerStatus, { enabled: true }>;
    expect(a.app?.startedAt).toBe(new Date(STARTED).toISOString());
    expect(b.app?.startedAt).toBe(a.app?.startedAt);
  });
});

describe('contrato (design §2.5)', () => {
  it('sem caminho de arquivo nem mensagem de erro do sistema na resposta, mesmo com tudo falhando', async () => {
    const fail = () => Promise.reject(Object.assign(new Error('EACCES: permission denied, open /deploy/state.json'), { code: 'EACCES' }));
    const status = await read({ readFile: fail, readdir: fail, statfs: fail, exec: fail });
    const json = JSON.stringify(status);
    expect(json).not.toMatch(/deploy\/state|\/backup|\/dados|EACCES|permission/);
    expect(status).toEqual({ enabled: true, deploy: { state: 'unknown', failedSha: null, step: null, at: null }, backup: { lastAt: null, stale: true }, resources: null, app: null });
  });
});
