// F1.5: agendador, rotas de sincronização, pausa por fonte e Sair durante uma sincronização.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, getMeta, MoodleClient, setMeta, type UnipampaSource, type SyncStatus } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { createApp } from './app';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { createContext, type AppContext } from './context';
import { FIRST_RUN_DELAY_MS, Scheduler, SYNC_INTERVAL_MS, type SyncRunner } from './scheduler';
import { createLogger } from './security';

describe('Scheduler (fake timers, executor simulado)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function make(over: { hasCredential?: boolean; minMs?: number; runMs?: number } = {}) {
    const runs: number[] = [];
    const runner: SyncRunner = async ({ signal }) => {
      runs.push(Date.now());
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, over.runMs ?? 1000);
        signal.addEventListener('abort', () => {
          clearTimeout(t);
          resolve();
        });
      });
    };
    const scheduler = new Scheduler({
      runner,
      hasCredential: () => over.hasCredential ?? true,
      manualMinIntervalMs: over.minMs ?? 60000,
    });
    return { scheduler, runs };
  }

  it('primeira execução 5 s depois do início, depois a cada 30 min', async () => {
    const { scheduler, runs } = make();
    const t0 = Date.now();
    scheduler.start();
    expect(scheduler.nextRunAt).toBe(t0 + FIRST_RUN_DELAY_MS);
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS - 1);
    expect(runs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toEqual([t0 + 5000]);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS - 5000);
    expect(runs).toEqual([t0 + 5000, t0 + SYNC_INTERVAL_MS]);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    expect(runs).toHaveLength(3);
    expect(SYNC_INTERVAL_MS).toBe(1_800_000);
    await scheduler.stop();
    expect(scheduler.nextRunAt).toBeNull();
  });

  it('travas contadas: quem trava solta só a própria trava', async () => {
    const { scheduler } = make({ runMs: 10 });
    await scheduler.lockAndWait();
    await scheduler.lockAndWait();
    scheduler.unlock();
    expect(scheduler.trigger('auto')).toBe(false);
    scheduler.unlock();
    expect(scheduler.trigger('auto')).toBe(true);
    scheduler.unlock(); // unlock sobrando não deixa o contador negativo
    await vi.advanceTimersByTimeAsync(10);
    await scheduler.lockAndWait();
    expect(scheduler.trigger('auto')).toBe(false);
    scheduler.unlock();
    await scheduler.stop();
  });

  it('sem credencial não há execução em 5 s', async () => {
    const { scheduler, runs } = make({ hasCredential: false });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS + 10);
    expect(runs).toHaveLength(0);
    await scheduler.stop();
  });

  it('uma execução por vez; manual: already_running durante a execução e too_soon abaixo de 60 s', async () => {
    const { scheduler, runs } = make({ runMs: 5000 });
    expect(scheduler.manual()).toBe('started');
    expect(scheduler.running).toBe(true);
    expect(scheduler.manual()).toBe('already_running');
    expect(scheduler.trigger('auto')).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scheduler.running).toBe(false);
    await vi.advanceTimersByTimeAsync(15000); // execução manual terminada há ~20 s
    expect(scheduler.manual()).toBe('too_soon');
    await vi.advanceTimersByTimeAsync(40000);
    expect(scheduler.manual()).toBe('started');
    expect(runs).toHaveLength(2);
    await scheduler.stop();
  });

  it('sem credencial, manual não inicia nada e não consome o intervalo', async () => {
    let cred = false;
    const runs: number[] = [];
    const scheduler = new Scheduler({
      runner: () => {
        runs.push(1);
        return Promise.resolve();
      },
      hasCredential: () => cred,
      manualMinIntervalMs: 60000,
    });
    expect(scheduler.manual()).toBe('already_running');
    cred = true;
    expect(scheduler.manual()).toBe('started');
    expect(runs).toHaveLength(1);
    await scheduler.stop();
  });

  it('intervalo mínimo 0 desliga o too_soon', async () => {
    const { scheduler } = make({ minMs: 0, runMs: 10 });
    expect(scheduler.manual()).toBe('started');
    await vi.advanceTimersByTimeAsync(10);
    expect(scheduler.manual()).toBe('started');
    await scheduler.stop();
  });

  it('retomada do GURI durante uma execução fica pendente e roda só o GURI quando ela termina (§7.4)', async () => {
    const calls: (UnipampaSource[] | undefined)[] = [];
    const scheduler = new Scheduler({
      runner: async ({ sources }) => {
        calls.push(sources);
        await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      },
      hasCredential: () => true,
      manualMinIntervalMs: 60000,
    });
    expect(scheduler.trigger('auto')).toBe(true);
    scheduler.triggerOrQueue('resume', ['guri']);
    expect(calls).toEqual([undefined]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([undefined, ['guri']]);
    expect(scheduler.running).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(scheduler.running).toBe(false);
    expect(calls).toHaveLength(2);
    await scheduler.stop();
  });

  it('a pendência é descartada por lockAndWait e por stop', async () => {
    const calls: (UnipampaSource[] | undefined)[] = [];
    const scheduler = new Scheduler({
      runner: async ({ sources, signal }) => {
        calls.push(sources);
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 1000);
          signal.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          });
        });
      },
      hasCredential: () => true,
      manualMinIntervalMs: 60000,
    });
    scheduler.trigger('auto');
    scheduler.triggerOrQueue('resume', ['guri']);
    await scheduler.lockAndWait();
    scheduler.unlock();
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toEqual([undefined]);
    scheduler.trigger('auto');
    scheduler.triggerOrQueue('resume', ['guri']);
    await scheduler.stop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toEqual([undefined, undefined]);
  });

  it('lockAndWait aborta a execução em curso, espera e bloqueia novas até unlock', async () => {
    const { scheduler } = make({ runMs: 60000 });
    scheduler.trigger('auto');
    const locked = scheduler.lockAndWait();
    await vi.advanceTimersByTimeAsync(0);
    await locked;
    expect(scheduler.running).toBe(false);
    expect(scheduler.manual()).toBe('already_running');
    scheduler.unlock();
    expect(scheduler.manual()).toBe('started');
    await scheduler.stop();
  });
});

// ---------- integração com o mock ----------

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;

function testConfig(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    credentials: 'memory',
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

async function build(over: Partial<Config> = {}) {
  const config = testConfig(over);
  ctx = await createContext({
    config,
    logger: createLogger({ write: () => undefined }),
    // sem throttle, para o teste não esperar 400 ms por requisição
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx.moodle = ctx.createMoodleClient();
  app = createApp(ctx);
}

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const login = () =>
  req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }) });
const manualSync = () => req('/api/sync', { method: 'POST', headers: MUT });
const status = async () => (await (await req('/api/sync/status', { headers: API })).json()) as SyncStatus;
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });
const loginPosts = () => mock.state.counters;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-sync-'));
  await build();
});
afterEach(async () => {
  vi.useRealTimers();
  await ctx.scheduler.stop();
  ctx.db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('rotas de sincronização', () => {
  it('login dispara uma execução; status mostra lastRun.moodle ok e a fonte sincronizada', async () => {
    expect((await login()).status).toBe(200);
    expect(ctx.scheduler.running).toBe(true);
    expect((await status()).running).toBe(true);
    await ctx.scheduler.idle();
    const s = await status();
    expect(s.running).toBe(false);
    expect(s.lastRun.moodle).toMatchObject({ ok: true, errorCode: null });
    expect(s.lastRun.moodle!.finishedAt).not.toBeNull();
    expect(s.lastRun.guri).toMatchObject({ ok: true, errorCode: null });
    expect(await getMeta(ctx.db, 'current_term_source')).toBe('guri');
    expect(await getMeta(ctx.db, 'first_name')).toBe('Aluno');
    expect((await ctx.db.all('SELECT * FROM courses')).length).toBe(10);
  });

  it('lastRun ignora a linha aberta de uma execução abortada (2b da auditoria)', async () => {
    await ctx.db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', 100)");
    expect((await status()).lastRun.moodle).toBeUndefined();
    await login();
    await ctx.scheduler.idle();
    const finished = (await status()).lastRun.moodle;
    expect(finished).toMatchObject({ ok: true });
    // execução abortada depois (para sem gravar): fica a linha aberta, que não vira a "última"
    await ctx.db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', ?)", [Math.floor(Date.now() / 1000) + 60]);
    expect((await status()).lastRun.moodle).toEqual(finished);
  });

  it('POST /api/sync: 409 durante execução e 429 abaixo de 60 s', async () => {
    await login();
    expect((await manualSync()).status).toBe(409);
    await ctx.scheduler.idle();
    const first = await manualSync();
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ started: true });
    await ctx.scheduler.idle();
    const again = await manualSync();
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: 'too_soon' });
  });

  it('FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS=0 desliga o 429', async () => {
    ctx.db.close();
    await build({ manualSyncMinIntervalMs: loadConfig({ FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS: '0' }).manualSyncMinIntervalMs });
    await login();
    await ctx.scheduler.idle();
    expect((await manualSync()).status).toBe(202);
    await ctx.scheduler.idle();
    expect((await manualSync()).status).toBe(202);
  });

  it('POST /api/sync exige Origin local', async () => {
    const res = await req('/api/sync', { method: 'POST', headers: { ...API, Origin: 'https://evil.example' } });
    expect(res.status).toBe(403);
    expect(ctx.scheduler.running).toBe(false);
  });

  it('sync/resume: 400 com corpo inválido; limpa a pausa do GURI e responde 202', async () => {
    expect((await req('/api/sync/resume', { method: 'POST', headers: MUT, body: '{"source":"moodle"}' })).status).toBe(400);
    ctx.authProblem = { moodle: null, guri: 'captcha_required' };
    await setMeta(ctx.db, 'auth_problem_guri', 'captcha_required');
    const res = await req('/api/sync/resume', { method: 'POST', headers: MUT, body: '{"source":"guri"}' });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ started: true });
    expect(ctx.authProblem.guri).toBeNull();
    expect(await getMeta(ctx.db, 'auth_problem_guri')).toBe('');
  });
});

describe('pausa por fonte', () => {
  async function pauseMoodle() {
    await login();
    await ctx.scheduler.idle();
    await scenario('invalid-credentials');
    ctx.db.close();
    await build({ manualSyncMinIntervalMs: 0 });
    ctx.credentials.save({ username: '0000000000', password: 'senha-teste' });
    expect((await manualSync()).status).toBe(202);
    await ctx.scheduler.idle();
  }

  it('invalid-credentials: aviso, sync_error e nenhuma nova tentativa de login nos 3 ciclos seguintes', async () => {
    await pauseMoodle();
    const s = await status();
    expect(s.authProblem.moodle).toBe('invalid_credentials');
    expect(s.lastRun.moodle).toMatchObject({ ok: false, errorCode: 'invalid_credentials' });
    expect(await ctx.db.all("SELECT * FROM notifications WHERE kind = 'sync_error' AND dedupe_key LIKE 'err:moodle:%'")).toHaveLength(1);
    expect(await getMeta(ctx.db, 'auth_problem_moodle')).toBe('invalid_credentials');
    // O GURI também recusa a senha no cenário: as duas fontes pausam, cada uma com o seu sync_error.
    expect(s.authProblem.guri).toBe('invalid_credentials');

    const before = { ...loginPosts() };
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    ctx.scheduler.start();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS + 3 * SYNC_INTERVAL_MS);
    vi.useRealTimers();
    await ctx.scheduler.idle();
    expect(loginPosts()).toEqual(before);
    // só a do login e a que caiu na senha inválida: os ciclos pausados não gravam execução
    const runs = await ctx.db.all("SELECT * FROM sync_runs WHERE source = 'moodle'");
    expect(runs).toHaveLength(2);
  });

  it('POST /api/sync manual não tenta login na fonte pausada', async () => {
    await pauseMoodle();
    const before = loginPosts().moodleLoginPosts;
    expect((await manualSync()).status).toBe(202);
    await ctx.scheduler.idle();
    expect(loginPosts().moodleLoginPosts).toBe(before);
  });

  it('novo POST de sessão limpa a pausa do Moodle e dispara uma execução', async () => {
    await pauseMoodle();
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect((await login()).status).toBe(200);
    expect(ctx.authProblem.moodle).toBeNull();
    expect(ctx.scheduler.running).toBe(true);
    await ctx.scheduler.idle();
    const s = await status();
    expect(s.authProblem.moodle).toBeNull();
    expect(s.lastRun.moodle).toMatchObject({ ok: true });
  });

  it('login durante uma execução com a senha velha: a execução é abortada e não regrava a pausa', async () => {
    await login();
    await ctx.scheduler.idle();
    await scenario('slow');
    ctx.db.close();
    await build({ manualSyncMinIntervalMs: 0 });
    ctx.credentials.save({ username: '0000000000', password: 'senha-velha' });
    expect((await manualSync()).status).toBe(202);
    await new Promise((r) => setTimeout(r, 300));
    expect(ctx.scheduler.running).toBe(true);
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    expect(ctx.authProblem.moodle).toBeNull();
    expect(await getMeta(ctx.db, 'auth_problem_moodle')).toBe('');
    expect(await ctx.db.all("SELECT * FROM notifications WHERE kind = 'sync_error'")).toHaveLength(0);
    expect((await status()).lastRun.moodle).toMatchObject({ ok: true });
  });

  it('pausa persistida: captcha_required em meta.auth_problem_guri sobrevive ao reinício sem login no GURI', async () => {
    await login();
    await ctx.scheduler.idle();
    await setMeta(ctx.db, 'auth_problem_guri', 'captcha_required');
    ctx.db.close();
    await build(); // "reinício": novo contexto sobre o mesmo dataDir
    ctx.credentials.save({ username: '0000000000', password: 'senha-teste' });
    expect(ctx.authProblem.guri).toBe('captcha_required');
    const guriBefore = loginPosts().guriLoginPosts;
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    ctx.scheduler.start();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    vi.useRealTimers();
    await ctx.scheduler.idle();
    expect(loginPosts().guriLoginPosts).toBe(guriBefore);
    expect((await status()).authProblem.guri).toBe('captcha_required');
  });
});

describe('captcha do GURI (F2.3)', () => {
  async function pauseGuri() {
    await scenario('captcha');
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    const s = await status();
    expect(s.authProblem).toEqual({ moodle: null, guri: 'captcha_required' });
    expect(s.lastRun.moodle).toMatchObject({ ok: true });
    expect(s.lastRun.guri).toMatchObject({ ok: false, errorCode: 'captcha_required' });
  }

  it('pausa só o GURI; o Moodle segue sincronizando nas execuções seguintes', async () => {
    await pauseGuri();
    ctx.db.close();
    await build({ manualSyncMinIntervalMs: 0 });
    ctx.credentials.save({ username: '0000000000', password: 'senha-teste' });
    const guriBefore = loginPosts().guriLoginPosts;
    const moodleRuns = (await ctx.db.all("SELECT * FROM sync_runs WHERE source = 'moodle'")).length;
    expect((await manualSync()).status).toBe(202);
    await ctx.scheduler.idle();
    expect(loginPosts().guriLoginPosts).toBe(guriBefore);
    expect(await ctx.db.all("SELECT * FROM sync_runs WHERE source = 'moodle'")).toHaveLength(moodleRuns + 1);
    expect(await ctx.db.all("SELECT * FROM notifications WHERE kind = 'sync_error'")).toHaveLength(1);
  });

  it('novo POST de sessão não limpa o captcha', async () => {
    await pauseGuri();
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    expect(ctx.authProblem.guri).toBe('captcha_required');
    expect(await getMeta(ctx.db, 'auth_problem_guri')).toBe('captcha_required');
  });

  it('POST /api/sync/resume {source:"guri"} limpa a pausa e roda só o GURI', async () => {
    await pauseGuri();
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    const moodleRuns = (await ctx.db.all("SELECT * FROM sync_runs WHERE source = 'moodle'")).length;
    const res = await req('/api/sync/resume', { method: 'POST', headers: MUT, body: '{"source":"guri"}' });
    expect(res.status).toBe(202);
    await ctx.scheduler.idle();
    const s = await status();
    expect(s.authProblem.guri).toBeNull();
    expect(s.lastRun.guri).toMatchObject({ ok: true, errorCode: null });
    expect(await ctx.db.all("SELECT * FROM sync_runs WHERE source = 'moodle'")).toHaveLength(moodleRuns);
    expect(loginPosts().guriLoginPosts).toBe(1);
  });
});

describe('Sair durante uma sincronização', () => {
  it('DELETE /api/session no cenário slow aborta sem gravar, apaga db/-wal/-shm e recria o banco', async () => {
    await login();
    await ctx.scheduler.idle();
    await scenario('slow');
    ctx.db.close();
    await build({ manualSyncMinIntervalMs: 0 });
    ctx.credentials.save({ username: '0000000000', password: 'senha-teste' });
    await ctx.db.run('DELETE FROM courses');
    expect((await manualSync()).status).toBe(202);
    await new Promise((r) => setTimeout(r, 300)); // a execução está esperando o mock lento
    expect(ctx.scheduler.running).toBe(true);
    expect(existsSync(join(dataDir, 'faculdoug.db-wal'))).toBe(true);

    const del = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(del.status).toBe(204);
    expect(ctx.scheduler.running).toBe(false);
    // banco recriado vazio, sem nada gravado pela execução abortada
    expect(await getMeta(ctx.db, 'schema_version')).not.toBeNull();
    expect(await ctx.db.all('SELECT * FROM courses')).toHaveLength(0);
    expect(await ctx.db.all('SELECT * FROM sync_runs')).toHaveLength(0);
    expect(await getMeta(ctx.db, 'username')).toBeNull();
    expect((await (await req('/api/session', { headers: API })).json()) as { authenticated: boolean }).toMatchObject({
      authenticated: false,
    });
    // o agendador foi destravado
    expect(ctx.scheduler.manual()).toBe('already_running'); // sem credencial, nada inicia
    ctx.credentials.save({ username: '0000000000', password: 'senha-teste' });
    expect(ctx.scheduler.manual()).toBe('started');
  });
});
