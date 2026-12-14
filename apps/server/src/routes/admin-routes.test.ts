// Área do administrador (design §9 e §16.3 da change add-multi-user-sessions): login com TOTP, lista de alunos,
// exclusão, estado do servidor e cliente Google.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdmin, generateTotpSecret } from '../admin/accounts';
import { totpCode } from '../admin/totp';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import { findUserById } from '../registry/users';
import { createLogger } from '../security';
import type { ServerStatusDeps } from '../server-status';
import { createTestApp, type TestApp } from '../test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const ADMIN = { username: 'operador', password: 'senha-de-admin-longa' };
const PUBLIC = 'https://faculdoug.exemplo.ts.net';
const STEP = 30_000;

let dataDir: string;
let t: TestApp;
let secret: string;

/** Estado do servidor ativo e falso: atualização ok, 2 núcleos, sem systemctl real. */
const fakeDeps: ServerStatusDeps = {
  readFile: () => Promise.resolve(JSON.stringify({ at: '2026-12-04T14:00:00.000Z', inProgress: null })),
  readdir: () => Promise.resolve([]),
  stat: () => Promise.reject(new Error('x')),
  statfs: () => Promise.resolve({ blocks: 1000, bfree: 400, bavail: 300, bsize: 4096 }),
  loadavg: () => [0.5, 0.4, 0.3],
  cpus: () => [{}, {}],
  totalmem: () => 1024 ** 3,
  freemem: () => 400 * 1024 * 1024,
  exec: () => Promise.resolve({ stdout: 'NRestarts=0\nLoadState=loaded\n' }),
  now: () => Date.now(),
  startedAt: Date.now(),
};

async function build(over: Partial<Config> = {}) {
  t = await createTestApp({
    config: { ...loadConfig({}), port: PORT, dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'), deployStateFile: '/deploy/state.json', ...over },
    syncRunner: () => Promise.resolve(),
    serverStatusDeps: fakeDeps,
  });
}

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
/** Requisição só com o cookie de admin (sem o cookie do aluno do pote). */
const asAdmin = (cookie: string, init: RequestInit & { headers?: Record<string, string> } = {}) => ({
  ...init,
  headers: { ...API, ...(init.method && init.method !== 'GET' ? MUT : {}), ...init.headers, cookie: `faculdoug_admin=${cookie}` },
});
const loginRaw = (code: string, password = ADMIN.password) =>
  t.app.request(`${ORIGIN}/api/admin/session`, { method: 'POST', headers: { ...MUT, cookie: '' }, body: JSON.stringify({ username: ADMIN.username, password, code }) });
const adminCookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_admin='));

/** Faz login com o código do passo atual e devolve o valor do cookie. */
async function login(): Promise<string> {
  const res = await loginRaw(totpCode(secret, Date.now()));
  expect(res.status).toBe(204);
  return adminCookieOf(res)!.split(';')[0]!.slice('faculdoug_admin='.length);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 11, 11, 12, 0, 5));
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-admin-routes-'));
  await build();
  secret = generateTotpSecret();
  await createAdmin(t.server.registry, t.masterKey, { ...ADMIN, totpSecret: secret }, Math.floor(Date.now() / 1000));
});
afterEach(async () => {
  vi.useRealTimers();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('login do admin', () => {
  it('código válido responde 204 e cookie faculdoug_admin com Max-Age=28800', async () => {
    const res = await loginRaw(totpCode(secret, Date.now()));
    expect(res.status).toBe(204);
    const cookie = adminCookieOf(res)!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=28800');
    expect(cookie).not.toContain('Secure');
  });

  it('com publicOrigin, o cookie faculdoug_admin sai com Secure mesmo com Host local', async () => {
    await t.close();
    await build({ publicOrigin: PUBLIC });
    await createAdmin(t.server.registry, t.masterKey, { ...ADMIN, username: 'outro-admin', totpSecret: secret }, 1);
    const res = await t.app.request(`${ORIGIN}/api/admin/session`, {
      method: 'POST',
      headers: { ...MUT, cookie: '' },
      body: JSON.stringify({ username: 'outro-admin', password: ADMIN.password, code: totpCode(secret, Date.now()) }),
    });
    expect(res.status).toBe(204);
    expect(adminCookieOf(res)).toMatch(/; Secure$/);
  });

  it('o mesmo código usado de novo responde 401', async () => {
    const code = totpCode(secret, Date.now());
    expect((await loginRaw(code)).status).toBe(204);
    const again = await loginRaw(code);
    expect(again.status).toBe(401);
    expect(await again.json()).toEqual({ error: 'invalid_admin_credentials' });
  });

  it('senha errada responde 401', async () => {
    expect((await loginRaw(totpCode(secret, Date.now()), 'errada')).status).toBe(401);
  });

  it('a 6ª falha responde 429', async () => {
    for (let i = 0; i < 5; i++) expect((await loginRaw('000000', 'errada')).status).toBe(401);
    const res = await loginRaw(totpCode(secret, Date.now()));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'too_many_attempts' });
  });

  it('a sessão vence em 8 h', async () => {
    const cookie = await login();
    expect((await req('/api/admin/students', asAdmin(cookie))).status).toBe(200);
    vi.setSystemTime(Date.now() + 8 * 3_600_000 + STEP);
    expect((await req('/api/admin/students', asAdmin(cookie))).status).toBe(401);
  });

  it('GET /api/admin/session e logout', async () => {
    expect(await (await req('/api/admin/session', { headers: { ...API, cookie: '' } })).json()).toEqual({ authenticated: false });
    const cookie = await login();
    expect(await (await req('/api/admin/session', asAdmin(cookie))).json()).toEqual({ authenticated: true, username: ADMIN.username });
    const out = await req('/api/admin/session/logout', asAdmin(cookie, { method: 'POST' }));
    expect(out.status).toBe(204);
    expect(adminCookieOf(out)).toMatch(/^faculdoug_admin=; .*Max-Age=0/);
    expect((await req('/api/admin/students', asAdmin(cookie))).status).toBe(401);
  });
});

describe('o que o admin vê e faz', () => {
  it('as rotas exigem o cookie de admin; o cookie do aluno não serve', async () => {
    expect((await req('/api/admin/students', { headers: API })).status).toBe(401);
  });

  it('GET /api/admin/students traz só id, matricula, createdAt e lastSeenAt', async () => {
    const cookie = await login();
    const list = (await (await req('/api/admin/students', asAdmin(cookie))).json()) as Record<string, string>[];
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]!).sort()).toEqual(['createdAt', 'id', 'lastSeenAt', 'matricula']);
    expect(list[0]).toMatchObject({ id: t.ctx.userId, matricula: '0000000000' });
    expect(list[0]!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('estado do servidor sem backup', async () => {
    const cookie = await login();
    const status = (await (await req('/api/admin/server/status', asAdmin(cookie))).json()) as Record<string, unknown>;
    expect(status).toMatchObject({ enabled: true, deploy: { state: 'ok' } });
    expect('backup' in status).toBe(false);
    expect(await (await req('/api/admin/server/alerts', asAdmin(cookie))).json()).toEqual([]);
  });

  it('DELETE /api/admin/students/<id> apaga o aluno; id fora do formato 400; inexistente 404', async () => {
    const cookie = await login();
    const { ctx } = t;
    expect((await req('/api/admin/students/xyz', asAdmin(cookie, { method: 'DELETE' }))).status).toBe(400);
    expect((await req(`/api/admin/students/${'0'.repeat(32)}`, asAdmin(cookie, { method: 'DELETE' }))).status).toBe(404);
    expect((await req(`/api/admin/students/${ctx.userId}`, asAdmin(cookie, { method: 'DELETE' }))).status).toBe(204);
    expect(await findUserById(t.server.registry, ctx.userId)).toBeNull();
    expect(existsSync(ctx.dataDir)).toBe(false);
  });

  it('o log de acesso troca o id do aluno por :id', async () => {
    const lines: string[] = [];
    await t.close();
    t = await createTestApp({
      config: { ...loadConfig({}), port: PORT, dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
      logger: createLogger({ write: (s: string) => void lines.push(s) }),
      syncRunner: () => Promise.resolve(),
    });
    const id = t.ctx.userId;
    await req(`/api/admin/students/${id}`, { method: 'DELETE', headers: MUT });
    const all = lines.join('');
    expect(all).toContain('"path":"/api/admin/students/:id"');
    expect(all).not.toContain(id);
  });

  it("PUT /api/admin/google/client com 'installed' responde 400; com 'web' e o redirect_uris certo, 204", async () => {
    await t.close();
    await build({ publicOrigin: PUBLIC });
    await createAdmin(t.server.registry, t.masterKey, { ...ADMIN, username: 'outro-admin', totpSecret: secret }, 1);
    const res = await t.app.request(`${ORIGIN}/api/admin/session`, {
      method: 'POST',
      headers: { ...MUT, cookie: '' },
      body: JSON.stringify({ username: 'outro-admin', password: ADMIN.password, code: totpCode(secret, Date.now()) }),
    });
    const cookie = adminCookieOf(res)!.split(';')[0]!.slice('faculdoug_admin='.length);
    const put = (json: unknown) => req('/api/admin/google/client', asAdmin(cookie, { method: 'PUT', body: JSON.stringify({ json: JSON.stringify(json) }) }));
    const client = { client_id: 'mock-client.apps.googleusercontent.com', client_secret: 'mock-secret' };
    const installed = await put({ installed: { ...client, redirect_uris: [`${PUBLIC}/api/google/callback`] } });
    expect(installed.status).toBe(400);
    expect(await installed.json()).toEqual({ error: 'invalid_client_json' });
    expect((await put({ web: { ...client, redirect_uris: ['https://outro.exemplo.ts.net/api/google/callback'] } })).status).toBe(400);
    expect((await put({ web: { ...client, redirect_uris: [`${PUBLIC}/api/google/callback`] } })).status).toBe(204);
    expect(await (await req('/api/admin/google/client', asAdmin(cookie))).json()).toEqual({ client: 'present' });
    expect(t.server.googleClient.load()).toEqual({ clientId: client.client_id, clientSecret: client.client_secret });
  });

  it('DELETE /api/admin/google/client com um aluno conectado mantém google-token.enc do aluno e deixa canSync falso', async () => {
    const cookie = await login();
    t.server.googleClient.save({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' });
    t.ctx.google.token.save({ refreshToken: 'r', scopes: ['openid'], email: 'aluno.teste@unipampa.edu.br', sub: '1' });
    expect(t.ctx.google.canSync).toBe(true);
    expect((await req('/api/admin/google/client', asAdmin(cookie, { method: 'DELETE' }))).status).toBe(204);
    expect(existsSync(join(t.ctx.dataDir, 'vault', 'google-token.enc'))).toBe(true);
    expect(t.ctx.google.canSync).toBe(false);
    expect(await (await req('/api/admin/google/client', asAdmin(cookie))).json()).toEqual({ client: 'missing' });
  });
});
