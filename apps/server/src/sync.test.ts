// F1.5: agendador, rotas de sincronização, pausa por fonte e Sair durante uma sincronização.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, getMeta, MoodleClient, setMeta, type SyncStatus } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { performSync, type AppContext } from './context';
import { findUserById } from './registry/users';
import { createTestApp, type TestApp } from './test-support/context';
import { FIRST_RUN_DELAY_MS, Scheduler, SYNC_INTERVAL_MS, type SyncRunner } from './scheduler';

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
let app: TestApp['app'];
let t: TestApp;

function testConfig(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

async function build(over: Partial<Config> = {}, masterKey?: Buffer) {
  const config = testConfig(over);
  t = await createTestApp({
    config,
    masterKey,
    // sem throttle, para o teste não esperar 400 ms por requisição
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx = t.ctx;
  app = t.app;
}

/** Reinício sobre o mesmo `dataDir` e a mesma chave mestra (design §16.2). */
async function restart(over: Partial<Config> = {}) {
  const masterKey = t.masterKey;
  await t.close();
  await build(over, masterKey);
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
  await t.close();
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
    await restart({ manualSyncMinIntervalMs: loadConfig({ FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS: '0' }).manualSyncMinIntervalMs });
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

  it('POST /api/sync/resume responde 404', async () => {
    const res = await req('/api/sync/resume', { method: 'POST', headers: MUT, body: '{"source":"guri"}' });
    expect(res.status).toBe(404);
  });
});

describe('vagas globais de sincronização (design §6.6 da change add-multi-user-sessions)', () => {
  const runs = async () => (await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sync_runs'))!.n;

  it('com as duas vagas ocupadas, a sincronização espera uma liberação', async () => {
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    const before = await runs();
    const held = [await t.server.unipampaSlots.acquire(), await t.server.unipampaSlots.acquire()];
    const pending = performSync(ctx, { signal: new AbortController().signal });
    await new Promise((r) => setTimeout(r, 300));
    expect(await runs()).toBe(before);
    held[0]!();
    await pending;
    expect(await runs()).toBeGreaterThan(before);
    held[1]!();
  });

  it('abortada na fila, não sincroniza nem consome vaga', async () => {
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    const before = await runs();
    const held = [await t.server.unipampaSlots.acquire(), await t.server.unipampaSlots.acquire()];
    const controller = new AbortController();
    const pending = performSync(ctx, { signal: controller.signal });
    controller.abort();
    await pending;
    expect(await runs()).toBe(before);
    held.forEach((release) => release!());
    expect(await t.server.unipampaSlots.acquire()).toBeTypeOf('function');
  });
});

describe('pausa por fonte', () => {
  async function pauseMoodle() {
    await restart({ manualSyncMinIntervalMs: 0 });
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    await scenario('expired-session');
    expect((await manualSync()).status).toBe(202);
    await ctx.scheduler.idle();
  }

  it('sessão expirada: aviso sync_error e nenhuma tentativa de login nos 3 ciclos seguintes', async () => {
    await pauseMoodle();
    const s = await status();
    expect(s.authProblem.moodle).toBe('session_expired');
    expect(s.lastRun.moodle).toMatchObject({ ok: false, errorCode: 'session_expired' });
    expect(await ctx.db.all("SELECT * FROM notifications WHERE kind = 'sync_error' AND dedupe_key LIKE 'err:moodle:%'")).toHaveLength(1);
    expect(await getMeta(ctx.db, 'auth_problem_moodle')).toBe('session_expired');
    expect(s.authProblem.guri).toBe('session_expired');

    const before = { ...loginPosts() };
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    ctx.scheduler.start();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS + 3 * SYNC_INTERVAL_MS);
    vi.useRealTimers();
    await ctx.scheduler.idle();
    expect(loginPosts()).toEqual(before);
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

  it('novo POST de sessão limpa a pausa session_expired e dispara uma execução', async () => {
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

  it('login durante uma execução: a execução é abortada e não regrava a pausa nem as sessões', async () => {
    await restart({ manualSyncMinIntervalMs: 0 });
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    await scenario('slow');
    expect((await manualSync()).status).toBe(202);
    await new Promise((r) => setTimeout(r, 300));
    expect(ctx.scheduler.running).toBe(true);
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    const t = Math.floor(Date.now() / 1000);
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: null });
    expect(await getMeta(ctx.db, 'auth_problem_moodle')).toBe('');
    expect(await ctx.db.all("SELECT * FROM notifications WHERE kind = 'sync_error'")).toHaveLength(0);
    expect(ctx.sessions.load()?.savedAt).toBeGreaterThanOrEqual(t);
  });

  it('pausa persistida: session_expired em meta.auth_problem_guri sobrevive ao reinício sem login no GURI', async () => {
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    await setMeta(ctx.db, 'auth_problem_guri', 'session_expired');
    await restart();
    expect(ctx.authProblem.guri).toBe('session_expired');
    expect(ctx.sessions.load()).not.toBeNull();
    const guriBefore = loginPosts().guriLoginPosts;
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    ctx.scheduler.start();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    vi.useRealTimers();
    await ctx.scheduler.idle();
    expect(loginPosts().guriLoginPosts).toBe(guriBefore);
    const s = await status();
    expect(s.authProblem.guri).toBe('session_expired');
    expect(s.lastRun.moodle?.ok).toBe(true);
  });

  it('reinício do contexto com sessões salvas sincroniza as duas fontes sem POST de login', async () => {
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    const moodleBefore = loginPosts().moodleLoginPosts;
    const guriBefore = loginPosts().guriLoginPosts;
    await restart();
    expect(ctx.scheduler.trigger('auto')).toBe(true);
    await ctx.scheduler.idle();
    expect(loginPosts().moodleLoginPosts).toBe(moodleBefore);
    expect(loginPosts().guriLoginPosts).toBe(guriBefore);
    const s = await status();
    expect(s.lastRun.moodle?.ok).toBe(true);
    expect(s.lastRun.guri?.ok).toBe(true);
  });

  it('persistSessions grava null para a fonte que pausou com session_expired', async () => {
    await pauseMoodle();
    expect(ctx.sessions.load()?.moodle).toBeNull();
  });
});

describe('Sair durante uma sincronização', () => {
  it('DELETE /api/session no cenário slow aborta sem gravar, apaga a conta e fecha o contexto', async () => {
    await restart({ manualSyncMinIntervalMs: 0 });
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    await scenario('slow');
    await ctx.db.run('DELETE FROM courses');
    expect((await manualSync()).status).toBe(202);
    await new Promise((r) => setTimeout(r, 300)); // a execução está esperando o mock lento
    expect(ctx.scheduler.running).toBe(true);
    expect(existsSync(join(ctx.dataDir, 'faculdoug.db-wal'))).toBe(true);

    const del = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(del.status).toBe(204);
    expect(ctx.scheduler.running).toBe(false);
    // a conta e o diretório do aluno sumiram, e o contexto antigo foi fechado
    expect(t.server.students.open()).toHaveLength(0);
    expect(await findUserById(t.server.registry, ctx.userId)).toBeNull();
    expect(existsSync(ctx.dataDir)).toBe(false);
    expect((await (await req('/api/session', { headers: API })).json()) as { authenticated: boolean }).toMatchObject({
      authenticated: false,
    });
  }, 30000);
});
