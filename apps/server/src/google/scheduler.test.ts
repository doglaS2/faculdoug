// G1.4: agendador Google (design §7 da change add-google-workspace-integration).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMeta, type SyncStatus } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectMockGoogle } from '../../../../packages/mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp, type TestServerOptions } from '../test-support/context';
import { FIRST_RUN_DELAY_MS } from '../scheduler';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let t: TestApp;

function config(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    googleBaseUrl: `${mock.url}/google`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

/** Executor Google simulado: conta as execuções e dura `ms` (ou até o abort). */
function slowRunner(runs: number[], ms = 1000) {
  return (signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      runs.push(Date.now());
      const t = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => {
        clearTimeout(t);
        resolve();
      });
    });
}

async function build(google?: TestServerOptions['google'], over: Partial<Config> = {}) {
  t = await createTestApp({ config: config(over), logger: createLogger({ write: () => true }), syncRunner: () => Promise.resolve(), google });
  ctx = t.ctx;
}

async function connectToken() {
  const token = await connectMockGoogle(mock.url);
  t.server.googleClient.save(CLIENT);
  ctx.google.token.save({ refreshToken: token.refreshToken, scopes: token.scopes, email: 'aluno.teste@unipampa.edu.br', sub: '100000000000000000001' });
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-google-sched-'));
});
afterEach(async () => {
  vi.useRealTimers();
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('agendador Google (executor simulado)', () => {
  it('sem token não roda, nem em 5 s nem no intervalo', async () => {
    vi.useFakeTimers();
    const runs: number[] = [];
    await build({ syncRunner: slowRunner(runs) }, { googleSyncIntervalMs: 300000 });
    t.server.googleClient.save(CLIENT);
    ctx.google.scheduler.start();
    await vi.advanceTimersByTimeAsync(300000 * 2);
    expect(runs).toEqual([]);
    expect(ctx.google.scheduler.trigger('manual')).toBe(false);
  });

  it('com token: primeira execução 5 s depois do início e depois a cada FACULDOUG_GOOGLE_SYNC_INTERVAL_MS', async () => {
    vi.useFakeTimers();
    const runs: number[] = [];
    await build({ syncRunner: slowRunner(runs, 10) }, { googleSyncIntervalMs: 60000 });
    await connectToken();
    const t0 = Date.now();
    ctx.google.scheduler.start();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    expect(runs).toEqual([t0 + FIRST_RUN_DELAY_MS]);
    await vi.advanceTimersByTimeAsync(60000 - FIRST_RUN_DELAY_MS);
    expect(runs).toEqual([t0 + FIRST_RUN_DELAY_MS, t0 + 60000]);
    expect(loadConfig({}).googleSyncIntervalMs).toBe(300000);
    expect(loadConfig({ FACULDOUG_GOOGLE_SYNC_INTERVAL_MS: '1234' }).googleSyncIntervalMs).toBe(1234);
    expect(loadConfig({ FACULDOUG_GOOGLE_SYNC_INTERVAL_MS: 'x' }).googleSyncIntervalMs).toBe(300000);
  });

  it('single-flight: uma execução por vez', async () => {
    vi.useFakeTimers();
    const runs: number[] = [];
    await build({ syncRunner: slowRunner(runs, 5000) });
    await connectToken();
    expect(ctx.google.scheduler.trigger('manual')).toBe(true);
    expect(ctx.google.scheduler.trigger('manual')).toBe(false);
    expect(ctx.google.scheduler.running).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ctx.google.scheduler.running).toBe(false);
    expect(ctx.google.scheduler.trigger('manual')).toBe(true);
    expect(runs).toHaveLength(2);
  });

  it('pausado (reconnect_required) não roda', async () => {
    vi.useFakeTimers();
    const runs: number[] = [];
    await build({ syncRunner: slowRunner(runs, 10) }, { googleSyncIntervalMs: 60000 });
    await connectToken();
    ctx.google.problem = 'reconnect_required';
    ctx.google.scheduler.start();
    await vi.advanceTimersByTimeAsync(120000);
    expect(runs).toEqual([]);
  });

  it('POST /api/sync dispara o Google sem mudar a resposta da Unipampa', async () => {
    const runs: number[] = [];
    await build({ syncRunner: slowRunner(runs, 10) });
    const app = t.app;
    const res1 = await app.request(`${ORIGIN}/api/sync`, { method: 'POST', headers: MUT });
    // sem credencial da Unipampa, a resposta é a de sempre (409); o Google não muda isso
    expect(res1.status).toBe(409);
    expect(runs).toHaveLength(0); // sem conta Google, nada
    await ctx.google.scheduler.idle();
    await connectToken();
    const res2 = await app.request(`${ORIGIN}/api/sync`, { method: 'POST', headers: MUT });
    expect(res2.status).toBe(409);
    expect(runs).toHaveLength(1);
  });
});

describe('agendador Google contra o mock', () => {
  it('com as duas vagas Google ocupadas, a sincronização espera uma liberação', async () => {
    await build();
    await connectToken();
    const google = async () => (await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_runs WHERE source = 'google'"))!.n;
    const held = [await t.server.googleSlots.acquire(), await t.server.googleSlots.acquire()];
    const pending = ctx.google.sync(new AbortController().signal);
    await new Promise((r) => setTimeout(r, 300));
    expect(await google()).toBe(0);
    held[0]!();
    await pending;
    expect(await google()).toBe(1);
    held[1]!();
  });

  it('execução real grava lastRun.google em /api/sync/status', async () => {
    await build();
    await connectToken();
    expect(ctx.google.scheduler.trigger('manual')).toBe(true);
    await ctx.google.scheduler.idle();
    const status = (await (await t.app.request(`${ORIGIN}/api/sync/status`, { headers: { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` } })).json()) as SyncStatus;
    expect(status.lastRun.google).toMatchObject({ ok: true, errorCode: null });
    expect(status.lastRun.google!.finishedAt).not.toBeNull();
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM google_events'))!.n).toBe(4);
  });

  it('google-revoked: pausa, grava google_auth_problem e o agendador para de tentar', async () => {
    await build();
    await connectToken();
    ctx.google.scheduler.trigger('manual');
    await ctx.google.scheduler.idle();
    await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-revoked' }) });
    ctx.google.scheduler.trigger('manual');
    await ctx.google.scheduler.idle();
    expect(ctx.google.problem).toBe('reconnect_required');
    expect(await getMeta(ctx.db, 'google_auth_problem')).toBe('reconnect_required');
    expect(ctx.google.scheduler.trigger('manual')).toBe(false);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM google_events'))!.n).toBe(4);
    // a pausa sobrevive a um reinício do servidor
    await t.close();
    await build();
    expect(ctx.google.problem).toBe('reconnect_required');
  });
});
