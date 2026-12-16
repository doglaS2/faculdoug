// Login no Meu Pergamum junto do login do app (design §16.2 e §16.3 da change add-push-notifications), contra o mock.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFetchHttpClient,
  getMeta,
  GuriClient,
  MoodleClient,
  PergamumAccountClient,
  setMeta,
  type PergamumTokens,
} from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_STUDENT } from '../../../../packages/mock-unipampa/src/scenarios';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import { performSync } from '../context';
import { createLogger } from '../security';
import { createTestApp, type TestApp } from '../test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = {
  'X-Faculdoug': '1',
  Host: `127.0.0.1:${PORT}`,
  Origin: ORIGIN,
  'content-type': 'application/json',
};

let mock: RunningMock;
let dataDir: string;
let t: TestApp;
let logs: Record<string, unknown>[];

function config(): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    pergamumBaseUrl: `${mock.url}/pergamum/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
}

const mockAccount = () =>
  new PergamumAccountClient({
    http: createFetchHttpClient({ userAgent: 't' }),
    baseUrl: `${mock.url}/pergamum/`,
  });

async function build(account: () => PergamumAccountClient = mockAccount) {
  const c = config();
  logs = [];
  t = await createTestApp({
    config: c,
    logger: createLogger({ write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>) }),
    syncRunner: () => Promise.resolve(),
    createMoodleClient: () =>
      new MoodleClient({ baseUrl: c.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () =>
      new GuriClient({ baseUrl: c.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createPergamumAccountClient: account,
  });
}

const login = () =>
  t.app.request(`${ORIGIN}/api/session`, {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ username: TEST_STUDENT.username, password: TEST_STUDENT.password }),
  });
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
const vaultFiles = () => readdirSync(join(t.ctx.dataDir, 'vault'));

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-pergamum-login-'));
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('login do app e o Meu Pergamum', () => {
  it('guarda só o refresh token, cifrado, e limpa o problema anterior', async () => {
    await build();
    await setMeta(t.ctx.db, 'pergamum_auth_problem', 'reconnect_required');
    const res = await login();
    expect(res.status).toBe(200);
    const saved = t.ctx.pergamumTokens.load();
    expect(saved?.refresh).toBe(mock.state.pergamumAccount.refreshToken);
    expect(vaultFiles()).toContain('pergamum-token.enc');
    const raw = readFileSync(join(t.ctx.dataDir, 'vault', 'pergamum-token.enc'), 'utf8');
    expect(raw).not.toContain(TEST_STUDENT.password);
    expect(raw).not.toContain(saved!.refresh);
    expect(await getMeta(t.ctx.db, 'pergamum_auth_problem')).toBeNull();
    expect(JSON.stringify(logs)).not.toContain(TEST_STUDENT.password);
  });

  it('Pergamum fora do ar não muda o aceite e não guarda token', async () => {
    await build();
    await scenario('pergamum-down');
    const res = await login();
    expect(res.status).toBe(200);
    expect(t.ctx.pergamumTokens.load()).toBeNull();
    expect(logs.find((l) => l.event === 'pergamum_login_failed')).toMatchObject({ status: 503 });
  });

  it('senha não aceita pelo Pergamum: login aceito, só o log', async () => {
    await build(() => {
      const c = mockAccount();
      c.login = () => mockAccount().login('0000000000', 'errada');
      return c;
    });
    expect((await login()).status).toBe(200);
    expect(t.ctx.pergamumTokens.load()).toBeNull();
    expect(logs.find((l) => l.event === 'pergamum_login_failed')).toMatchObject({ status: 401 });
  });

  it('Pergamum que não responde: o login segue depois do teto de 5 s', async () => {
    await build(() => {
      const c = mockAccount();
      c.login = () => new Promise<PergamumTokens>(() => undefined);
      return c;
    });
    const started = Date.now();
    expect((await login()).status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(4900);
    expect(Date.now() - started).toBeLessThan(9000);
    expect(logs.find((l) => l.event === 'pergamum_login_failed')).toMatchObject({ status: 'timeout' });
  });

  it('leitura segurando a trava: o login é aceito em até ~5 s e o token novo é descartado', async () => {
    await build();
    let release!: () => void;
    const held = t.ctx.pergamumLock(() => new Promise<void>((r) => (release = r)));
    const started = Date.now();
    expect((await login()).status).toBe(200);
    expect(Date.now() - started).toBeLessThan(9000);
    release();
    await held;
    expect(t.ctx.pergamumTokens.load()).toBeNull();
    expect(logs.find((l) => l.event === 'pergamum_login_failed')).toMatchObject({ status: 'timeout' });
  });

  it('"Sair" apaga o token e as metas de problema', async () => {
    await build();
    expect((await login()).status).toBe(200);
    await setMeta(t.ctx.db, 'pergamum_fail_streak', '2');
    const res = await t.app.request(`${ORIGIN}/api/session/logout`, { method: 'POST', headers: MUT });
    expect(res.status).toBe(204);
    expect(t.ctx.pergamumTokens.load()).toBeNull();
    expect(vaultFiles()).not.toContain('pergamum-token.enc');
    expect(await getMeta(t.ctx.db, 'pergamum_fail_streak')).toBeNull();
  });
});

describe('carona na sincronização da Unipampa', () => {
  it('lê os empréstimos depois da sincronização; sem sessões ou com a vaga abortada, não lê', async () => {
    await build();
    t.ctx.pergamumTokens.save({
      refresh: (await mockAccount().login('0000000000', 'senha-teste')).refreshToken,
      savedAt: 0,
    });
    const reads = () =>
      mock.state.pergamumRequests.filter((r) => r.path.endsWith('titulos-pendentes')).length;

    // sem sessões (depois de "Sair"): não roda
    await performSync(t.ctx, { signal: new AbortController().signal });
    expect(reads()).toBe(0);

    t.ctx.sessions.save({ username: TEST_STUDENT.username, moodle: null, guri: null, savedAt: 0 });
    const aborted = new AbortController();
    aborted.abort();
    await performSync(t.ctx, { signal: aborted.signal });
    expect(reads()).toBe(0);

    t.ctx.authProblem = { moodle: 'session_expired', guri: 'session_expired' }; // as fontes são puladas
    await performSync(t.ctx, { signal: new AbortController().signal });
    expect(reads()).toBe(1);
    expect(await getMeta(t.ctx.db, 'pergamum_loans_synced_at')).not.toBeNull();
  });
});

describe('falha ao gravar o token da biblioteca', () => {
  it('não muda o aceite do login', async () => {
    await build();
    t.ctx.pergamumLoans.storeLoginToken = () => Promise.reject(new Error('cofre'));
    expect((await login()).status).toBe(200);
    expect(logs.find((l) => l.event === 'pergamum_login_failed')).toMatchObject({ status: 'error' });
  });
});
