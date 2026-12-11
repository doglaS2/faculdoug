// S1.1 (change add-server-status, design §2 e §10): a leitura do estado do servidor, com dependências falsas.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countNotifications, type ServerStatus } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config';
import { openRegistry } from './registry/db';
import { listServerAlerts } from './registry/server-alerts';
import { insertUser } from './registry/users';
import { createLogger } from './security';
import { closeServerContext, createServerContext } from './server-context';
import {
  checkServerAlerts,
  createServerWatch,
  isServerStatusActive,
  readServerStatus,
  serverWatchActive,
  type ServerStatusConfig,
  type ServerStatusDeps,
} from './server-status';

const SHA = 'a'.repeat(40);
const SHA256 = 'b'.repeat(64);
const NOW = Date.parse('2026-12-04T15:00:00Z');
const STARTED = Date.parse('2026-12-04T10:00:00Z');
const GB = 1024 ** 3;

const CONFIG: ServerStatusConfig = {
  dataDir: '/dados',
  deployStateFile: '/deploy/state.json',
  systemdUnit: 'faculdoug',
};

function enoent(): Error {
  return Object.assign(new Error('ENOENT: no such file or directory, open /deploy/state.json'), { code: 'ENOENT' });
}

/** Dependências falsas: sem arquivo de estado, máquina de 2 núcleos e `systemctl` com `NRestarts=0`. */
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
  it('sem as duas variáveis: { enabled: false }, sem tocar em disco nem em systemctl', async () => {
    const readFile = vi.fn();
    const exec = vi.fn();
    const statfs = vi.fn();
    const off = { dataDir: '/dados', deployStateFile: null, systemdUnit: null };
    expect(isServerStatusActive(off)).toBe(false);
    expect(await readServerStatus(off, deps({ readFile, exec, statfs }))).toEqual({ enabled: false });
    expect(readFile).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(statfs).not.toHaveBeenCalled();
  });

  it('qualquer uma das duas ativa, e as partes sem variável ficam null', async () => {
    for (const key of ['deployStateFile', 'systemdUnit'] as const) {
      const config = { dataDir: '/dados', deployStateFile: null, systemdUnit: null, [key]: CONFIG[key] };
      expect(isServerStatusActive(config)).toBe(true);
      const status = await read({}, config);
      expect(status.deploy === null).toBe(key !== 'deployStateFile');
      expect('backup' in status).toBe(false);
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
    expect(json).not.toMatch(/deploy\/state|\/dados|EACCES|permission/);
    expect(status).toEqual({ enabled: true, deploy: { state: 'unknown', failedSha: null, step: null, at: null }, resources: null, app: null });
  });
});

// ---------- Avisos do servidor no registro (design §13.1 da change add-multi-user-sessions) ----------

describe('checkServerAlerts', () => {
  const FAILED: ServerStatus = {
    enabled: true,
    deploy: { state: 'failed', failedSha: SHA, step: 'build', at: '2026-12-04T14:00:00.000Z' },
    resources: null,
    app: null,
  };
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'faculdoug-alerts-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('dois ciclos com o mesmo failedSha geram uma linha em server_alerts', async () => {
    const registry = await openRegistry(dir);
    const day1 = Date.parse('2026-12-04T15:00:00Z') / 1000;
    await checkServerAlerts(registry, FAILED, day1);
    await checkServerAlerts(registry, FAILED, day1 + 86_400);
    const alerts = await listServerAlerts(registry, 50);
    expect(alerts.map((a) => [a.title, a.createdAt])).toEqual([['Atualização automática falhou', day1]]);
    expect(alerts[0]!.body).toContain('aaaaaaa');
    await checkServerAlerts(registry, { enabled: false }, day1);
    expect(await listServerAlerts(registry, 50)).toHaveLength(1);
    registry.close();
  });

  it('deploy falho gera linha em server_alerts e nenhuma notificação em base de aluno; status sem backup', async () => {
    const config = { ...loadConfig({}), dataDir: dir, deployStateFile: '/deploy/state.json', systemdUnit: null };
    const failedState = stateFile({ at: '2026-12-04T14:00:00.000Z', inProgress: null, failedSha: SHA, step: 'build' });
    const server = await createServerContext({
      config,
      logger: createLogger({ write: () => undefined }),
      masterKey: randomBytes(32),
      startSchedulers: false,
      serverStatusDeps: deps(failedState),
    });
    await insertUser(server.registry, { id: 'a'.repeat(32), matricula: '0000000000', now: 1 });
    const ctx = await server.students.get('a'.repeat(32));
    server.serverWatch.start();
    await server.serverWatch.stop();
    expect((await listServerAlerts(server.registry, 50)).map((a) => a.title)).toEqual(['Atualização automática falhou']);
    expect(await countNotifications(ctx.db)).toBe(0);
    const status = await readServerStatus(config, server.serverStatusDeps);
    expect(status.enabled && 'backup' in status).toBe(false);
    await closeServerContext(server);
  });
});

describe('vigia (createServerWatch)', () => {
  const INTERVAL = 5 * 60_000;

  function logger() {
    const lines: unknown[][] = [];
    return { lines, log: { error: (...args: unknown[]) => void lines.push(args) } };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('estado inativo: start() não cria timer nem roda checagem', () => {
    const check = vi.fn(() => Promise.resolve());
    const watch = createServerWatch({ active: false, check, logger: logger().log });
    watch.start();
    expect(vi.getTimerCount()).toBe(0);
    expect(check).not.toHaveBeenCalled();
  });

  it('serverWatchActive: só com o estado ativo e serverWatch ligado', () => {
    const base = { dataDir: '/dados', deployStateFile: null, systemdUnit: null, serverWatch: true };
    expect(serverWatchActive(base)).toBe(false);
    expect(serverWatchActive({ ...base, deployStateFile: '/deploy/state.json' })).toBe(true);
    // FACULDOUG_SERVER_WATCH=off: nenhum timer, mesmo com o estado ativo.
    expect(serverWatchActive({ ...base, deployStateFile: '/deploy/state.json', serverWatch: false })).toBe(false);
    const check = vi.fn(() => Promise.resolve());
    createServerWatch({ active: serverWatchActive({ ...base, deployStateFile: '/deploy/state.json', serverWatch: false }), check, logger: logger().log }).start();
    expect(vi.getTimerCount()).toBe(0);
    expect(check).not.toHaveBeenCalled();
  });

  it('ativo: a primeira checagem roda na inicialização e as seguintes a cada 5 minutos', async () => {
    const check = vi.fn(() => Promise.resolve());
    const watch = createServerWatch({ active: true, check, logger: logger().log });
    watch.start();
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(check).toHaveBeenCalledTimes(3);
    await watch.stop();
  });

  it('uma checagem que lança não derruba o processo, loga só server_watch_error com o nome do erro, e a seguinte roda', async () => {
    const { lines, log } = logger();
    const check = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(Object.assign(new Error('EACCES: permission denied, open /var/lib/faculdoug-deploy/state.json'), { name: 'Error' }))
      .mockResolvedValue(undefined);
    const watch = createServerWatch({ active: true, check, logger: log });
    watch.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual([{ event: 'server_watch_error', error: 'Error' }, 'server_watch_error']);
    expect(JSON.stringify(lines)).not.toMatch(/faculdoug-deploy|state\.json|EACCES|permission/);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(check).toHaveBeenCalledTimes(2);
    expect(lines).toHaveLength(1);
    await watch.stop();
  });

  it('um valor lançado que não é Error loga o nome genérico', async () => {
    const { lines, log } = logger();
    // O caso testado é justamente uma rejeição que não é Error.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const watch = createServerWatch({ active: true, check: () => Promise.reject('texto /caminho'), logger: log });
    watch.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(lines[0]).toEqual([{ event: 'server_watch_error', error: 'Error' }, 'server_watch_error']);
    await watch.stop();
  });

  it('duas checagens não se sobrepõem', async () => {
    let release!: () => void;
    const check = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const watch = createServerWatch({ active: true, check, logger: logger().log });
    watch.start();
    await vi.advanceTimersByTimeAsync(2 * INTERVAL);
    expect(check).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(check).toHaveBeenCalledTimes(2);
    release();
    await watch.stop();
  });

  it('stop() limpa os timers e espera a checagem em curso', async () => {
    let release!: () => void;
    let done = false;
    const check = vi.fn(() => new Promise<void>((resolve) => (release = resolve)).then(() => void (done = true)));
    const watch = createServerWatch({ active: true, check, logger: logger().log });
    watch.start();
    expect(vi.getTimerCount()).toBe(1);
    const stopped = watch.stop();
    expect(vi.getTimerCount()).toBe(0);
    release();
    await stopped;
    expect(done).toBe(true);
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('start() repetido não cria um segundo timer', async () => {
    const watch = createServerWatch({ active: true, check: () => Promise.resolve(), logger: logger().log });
    watch.start();
    watch.start();
    expect(vi.getTimerCount()).toBe(1);
    await watch.stop();
  });
});

describe('vigia: check que lança de forma síncrona', () => {
  it('vira server_watch_error, sem estourar no start()', async () => {
    const lines: unknown[][] = [];
    const watch = createServerWatch({
      active: true,
      check: () => {
        throw new TypeError('síncrono');
      },
      logger: { error: (...args: unknown[]) => void lines.push(args) },
    });
    expect(() => watch.start()).not.toThrow();
    await watch.stop();
    expect(lines).toEqual([[{ event: 'server_watch_error', error: 'TypeError' }, 'server_watch_error']]);
  });
});
