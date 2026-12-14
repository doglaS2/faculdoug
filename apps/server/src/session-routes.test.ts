// Conta do aluno no login (design §8 e §16.3 da change add-multi-user-sessions): termos, cookie, limite de tentativas,
// "Sair" e "Sair e apagar dados", contra o mock.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_STUDENT, TEST_STUDENT_2 } from '../../../packages/mock-unipampa/src/scenarios';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { findAppSession } from './registry/app-sessions';
import { findUserByMatricula } from './registry/users';
import { createTestApp, type TestApp } from './test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const PUBLIC = 'https://faculdoug.exemplo.ts.net';

let mock: RunningMock;
let dataDir: string;
let t: TestApp;

function config(over: Partial<Config> = {}): Config {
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

async function build(over: Partial<Config> = {}) {
  const c = config(over);
  t = await createTestApp({
    config: c,
    syncRunner: () => Promise.resolve(),
    // sem throttle, para o teste não esperar 400 ms por requisição
    createMoodleClient: () => new MoodleClient({ baseUrl: c.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: c.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
}

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
/** Login sem cookie (não usa nem altera o pote), com cabeçalhos extras opcionais. */
const loginRaw = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  t.app.request(`${ORIGIN}/api/session`, { method: 'POST', headers: { ...MUT, cookie: '', ...headers }, body: JSON.stringify(body) });
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const counters = () => ({ moodle: mock.state.counters.moodleLoginPosts, guri: mock.state.counters.guriLoginPosts });
const sessionCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_session=')) ?? null;
const tokenOf = (setCookie: string) => setCookie.split(';')[0]!.slice('faculdoug_session='.length);
const attempts = async (kind: string) => (await t.server.registry.get<{ n: number }>('SELECT COUNT(*) AS n FROM login_attempts WHERE kind = ?', [kind]))!.n;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-session-'));
  await build();
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('termos no login', () => {
  it('matrícula nova sem acceptTerms responde 409 terms_required sem contatar o mock e sem linha em users', async () => {
    const before = counters();
    const res = await loginRaw({ username: TEST_STUDENT_2.username, password: TEST_STUDENT_2.password });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'terms_required', termsVersion: '1' });
    expect(counters()).toEqual(before);
    expect(await findUserByMatricula(t.server.registry, TEST_STUDENT_2.username)).toBeNull();
    expect(await attempts('matricula')).toBe(0);
  });

  it("com acceptTerms '1' responde 200 com o cookie HttpOnly, SameSite=Lax e Max-Age=2592000, sem Secure no host local", async () => {
    const res = await loginRaw({ ...TEST_STUDENT_2, acceptTerms: '1' });
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res)!;
    expect(cookie).toMatch(/^faculdoug_session=[A-Za-z0-9_-]{43}; /);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).not.toContain('Secure');
    const user = await findUserByMatricula(t.server.registry, TEST_STUDENT_2.username);
    expect(user?.termsVersion).toBe('1');
  });

  it('Secure aparece com Host igual ao de publicOrigin', async () => {
    await t.close();
    await build({ publicOrigin: PUBLIC });
    const res = await loginRaw({ ...TEST_STUDENT_2, acceptTerms: '1' }, { Host: 'faculdoug.exemplo.ts.net', Origin: PUBLIC });
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toMatch(/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  });

  it('Secure aparece com publicOrigin mesmo com Host local', async () => {
    await t.close();
    await build({ publicOrigin: PUBLIC });
    const res = await loginRaw({ ...TEST_STUDENT_2, acceptTerms: '1' }, { Host: `127.0.0.1:${PORT}`, Origin: PUBLIC });
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toMatch(/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  });

  it("conta com termos desatualizados e acceptTerms '1' grava terms_version = '1', e o GET /api/courses seguinte não responde 403", async () => {
    await t.server.registry.run("UPDATE users SET terms_version = '0'");
    expect((await req('/api/courses', { headers: API })).status).toBe(403);
    const res = await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify({ ...TEST_STUDENT, acceptTerms: '1' }) });
    expect(res.status).toBe(200);
    expect((await findUserByMatricula(t.server.registry, TEST_STUDENT.username))?.termsVersion).toBe('1');
    expect((await req('/api/courses', { headers: API })).status).toBe(200);
  });
});

describe('desfechos por fonte da fase S', () => {
  it('ok/ok, guri-down, moodle-down e invalid-credentials', async () => {
    const login = () => req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify(TEST_STUDENT) });
    const ok = await login();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ authenticated: true, sources: { moodle: 'ok', guri: 'ok' } });
    for (const [name, sources] of [
      ['guri-down', { moodle: 'ok', guri: 'unavailable' }],
      ['moodle-down', { moodle: 'unavailable', guri: 'ok' }],
    ] as const) {
      await scenario(name);
      const res = await login();
      expect(res.status, name).toBe(200);
      expect(await res.json()).toMatchObject({ authenticated: true, sources });
    }
    await scenario('invalid-credentials');
    const bad = await login();
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: 'invalid_credentials' });
  });
});

describe('limite de tentativas', () => {
  const wrong = { username: TEST_STUDENT.username, password: 'errada' };

  it('a 6ª tentativa com senha errada responde 429 sem contatar o mock', async () => {
    for (let i = 0; i < 5; i++) expect((await loginRaw(wrong)).status).toBe(401);
    const before = counters();
    const res = await loginRaw(wrong);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'too_many_attempts' });
    expect(counters()).toEqual(before);
  });

  it('10 logins simultâneos com senha errada para a mesma matrícula contatam o mock no máximo 5 vezes', async () => {
    const before = counters();
    const statuses = (await Promise.all(Array.from({ length: 10 }, () => loginRaw(wrong)))).map((r) => r.status);
    expect(counters().moodle - before.moodle).toBeLessThanOrEqual(5);
    expect(counters().guri - before.guri).toBeLessThanOrEqual(5);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(5);
    expect(statuses.every((s) => s === 401 || s === 429)).toBe(true);
  });

  it('com trustedProxyHops 1, a chave de IP é o último valor de X-Forwarded-For', async () => {
    await t.close();
    await build({ trustedProxyHops: 1 });
    const xff = { 'x-forwarded-for': '203.0.113.9, 100.64.0.7' };
    for (let i = 0; i < 20; i++) {
      const res = await loginRaw({ username: String(1_000_000_000 + i), password: 'errada', acceptTerms: '1' }, xff);
      expect(res.status, `tentativa ${i + 1}`).toBe(401);
    }
    expect((await loginRaw({ username: '1000000099', password: 'errada', acceptTerms: '1' }, xff)).status).toBe(429);
    // Outro IP de tailnet passa, mesmo com o mesmo primeiro valor da lista.
    expect((await loginRaw({ username: '1000000099', password: 'errada', acceptTerms: '1' }, { 'x-forwarded-for': '203.0.113.9, 100.64.0.8' })).status).toBe(401);
  });

  it('com trustedProxyHops 0, X-Forwarded-For diferente em cada tentativa não escapa do limite por IP', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await loginRaw({ username: String(1_000_000_000 + i), password: 'errada', acceptTerms: '1' }, { 'x-forwarded-for': `203.0.113.${i}` });
      expect(res.status, `tentativa ${i + 1}`).toBe(401);
    }
    expect((await loginRaw({ username: '1000000099', password: 'errada', acceptTerms: '1' }, { 'x-forwarded-for': '203.0.113.99' })).status).toBe(429);
  });

  it('login aceito limpa as reservas da matrícula e solta a do IP', async () => {
    for (let i = 0; i < 2; i++) expect((await loginRaw(wrong)).status).toBe(401);
    expect(await attempts('matricula')).toBe(2);
    expect((await loginRaw(TEST_STUDENT)).status).toBe(200);
    expect(await attempts('matricula')).toBe(0);
    expect(await attempts('ip')).toBe(2);
  });

  it('captcha e 502 liberam as reservas', async () => {
    await t.close();
    await build({ moodleBaseUrl: 'http://127.0.0.1:1/moodle' });
    await scenario('captcha');
    const captcha = await loginRaw(TEST_STUDENT);
    expect(captcha.status).toBe(401);
    expect(await captcha.json()).toEqual({ error: 'captcha_required' });
    expect(await attempts('matricula')).toBe(0);
    expect(await attempts('ip')).toBe(0);
    await t.close();
    await build({ moodleBaseUrl: 'http://127.0.0.1:1/moodle', guriBaseUrl: 'http://127.0.0.1:1/guri/' });
    expect((await loginRaw(TEST_STUDENT)).status).toBe(502);
    expect(await attempts('matricula')).toBe(0);
    expect(await attempts('ip')).toBe(0);
  }, 60000);
});

describe('balde próprio dos termos por IP (design §4.2 da change harden-pentest-findings)', () => {
  it('100 respostas 409 do mesmo IP; a 101ª dá 429 sem contatar o mock; a senha errada com aceite ainda dá 401', async () => {
    for (let i = 0; i < 100; i++) {
      const res = await loginRaw({ username: String(2_000_000_000 + i), password: 'qualquer' });
      expect(res.status, `resposta ${i + 1}`).toBe(409);
    }
    const before = counters();
    const blocked = await loginRaw({ username: '2000000999', password: 'qualquer' });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'too_many_attempts' });
    expect(counters()).toEqual(before);
    expect((await loginRaw({ username: '2000000998', password: 'errada', acceptTerms: '1' })).status).toBe(401);
  });

  it('20 senhas erradas com matrículas diferentes do mesmo IP dão 429 na 21ª', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await loginRaw({ username: String(1_000_000_000 + i), password: 'errada', acceptTerms: '1' });
      expect(res.status, `tentativa ${i + 1}`).toBe(401);
    }
    expect((await loginRaw({ username: '1000000099', password: 'errada', acceptTerms: '1' })).status).toBe(429);
  });

  it('depois de 5 respostas 409 para a mesma matrícula, o login com aceite dela responde 200', async () => {
    for (let i = 0; i < 5; i++) expect((await loginRaw({ username: TEST_STUDENT_2.username, password: TEST_STUDENT_2.password })).status).toBe(409);
    expect((await loginRaw({ ...TEST_STUDENT_2, acceptTerms: '1' })).status).toBe(200);
  });

  it('turma: 30 primeiros acessos do mesmo IP não gastam o limite de senha', async () => {
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    for (let i = 0; i < 30; i++) {
      expect((await loginRaw({ username: TEST_STUDENT.username, password: TEST_STUDENT.password })).status, `ciclo ${i + 1}`).toBe(409);
      const login = await loginRaw({ ...TEST_STUDENT, acceptTerms: '1' });
      expect(login.status, `ciclo ${i + 1}`).toBe(200);
      const token = tokenOf(sessionCookie(login)!);
      expect((await req('/api/session', { method: 'DELETE', headers: { ...MUT, cookie: `faculdoug_session=${token}` } })).status).toBe(204);
    }
    for (let i = 0; i < 20; i++) {
      const res = await loginRaw({ username: String(1_000_000_000 + i), password: 'errada', acceptTerms: '1' });
      expect(res.status, `tentativa ${i + 1}`).toBe(401);
    }
    expect((await loginRaw({ username: '1000000099', password: 'errada', acceptTerms: '1' })).status).toBe(429);
  }, 120000);
});

describe('Sair e apagar', () => {
  it('POST /api/session/logout: 204, os dois logouts, cookie expirado; o cookie antigo dá 401 e um novo login vê os mesmos dados', async () => {
    expect((await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify(TEST_STUDENT) })).status).toBe(200);
    const note = await req('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ text: 'fica comigo', color: 'amarelo', x: 1, y: 1 }) });
    expect(note.status).toBe(200);
    const oldCookie = t.cookie()!;
    const res = await req('/api/session/logout', { method: 'POST', headers: MUT });
    expect(res.status).toBe(204);
    expect(mock.state.counters.moodleLogouts).toBe(1);
    expect(mock.state.counters.guriLogouts).toBe(1);
    expect(sessionCookie(res)).toMatch(/^faculdoug_session=; .*Max-Age=0/);
    expect(t.cookie()).toBeNull();
    expect((await req('/api/courses', { headers: { ...API, cookie: `faculdoug_session=${oldCookie}` } })).status).toBe(401);
    expect((await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify(TEST_STUDENT) })).status).toBe(200);
    const notes = (await (await req('/api/notes', { headers: API })).json()) as { text: string }[];
    expect(notes.map((n) => n.text)).toEqual(['fica comigo']);
  });

  it('DELETE /api/session apaga users/<id>/ e a linha em users', async () => {
    const dir = t.ctx.dataDir;
    expect(existsSync(dir)).toBe(true);
    const res = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/Max-Age=0/);
    expect(existsSync(dir)).toBe(false);
    expect(await findUserByMatricula(t.server.registry, TEST_STUDENT.username)).toBeNull();
  });

  it('conta excluída durante o login responde 401 e não recria users/<id>/', async () => {
    const dir = t.ctx.dataDir;
    await scenario('slow'); // o login fica esperando o mock
    const login = loginRaw(TEST_STUDENT);
    await new Promise((r) => setTimeout(r, 300));
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    const res = await login;
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated' });
    expect(existsSync(dir)).toBe(false);
    expect(t.server.students.open()).toHaveLength(0);
  }, 30000);

  it('DELETE /api/session apaga a conta mesmo com a base do aluno ilegível', async () => {
    const { userId, dataDir: dir } = t.ctx;
    await t.server.students.withLock(userId, () => t.server.students.closeLocked(userId));
    rmSync(join(dir, 'faculdoug.db-wal'), { force: true });
    rmSync(join(dir, 'faculdoug.db-shm'), { force: true });
    writeFileSync(join(dir, 'faculdoug.db'), 'isto não é um banco sqlite');
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(existsSync(dir)).toBe(false);
    expect(await findUserByMatricula(t.server.registry, TEST_STUDENT.username)).toBeNull();
  });

  it('as duas rotas exigem aluno autenticado', async () => {
    t.setCookie(null);
    expect((await req('/api/session/logout', { method: 'POST', headers: MUT })).status).toBe(401);
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(401);
  });

  it('POST /api/session/logout-all: 204, cookie expirado, as duas sessões do aluno dão 401 e a de outro aluno continua', async () => {
    const first = t.cookie()!;
    const second = await loginRaw(TEST_STUDENT);
    expect(second.status).toBe(200);
    const secondToken = tokenOf(sessionCookie(second)!);
    const other = await t.addStudent('0000000001');
    const res = await req('/api/session/logout-all', { method: 'POST', headers: MUT });
    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/^faculdoug_session=; .*Max-Age=0/);
    for (const token of [first, secondToken]) {
      expect((await req('/api/courses', { headers: { ...API, cookie: `faculdoug_session=${token}` } })).status).toBe(401);
    }
    expect((await req('/api/courses', { headers: { ...API, cookie: `faculdoug_session=${other.cookie}` } })).status).toBe(200);
  });

  it('POST /api/session/logout-all sem cookie responde 401', async () => {
    t.setCookie(null);
    expect((await req('/api/session/logout-all', { method: 'POST', headers: MUT })).status).toBe(401);
  });

  it('re-login com cookie válido apaga a sessão antiga do app', async () => {
    const old = t.cookie()!;
    expect((await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify(TEST_STUDENT) })).status).toBe(200);
    expect(t.cookie()).not.toBe(old);
    expect(await findAppSession(t.server.registry, old, Math.floor(Date.now() / 1000))).toBeNull();
    expect(await findAppSession(t.server.registry, t.cookie()!, Math.floor(Date.now() / 1000))).not.toBeNull();
  });

  it('login sem cookie de uma conta com last_seen_at antigo grava last_seen_at de agora', async () => {
    await t.server.registry.run('UPDATE users SET last_seen_at = 0');
    const before = Math.floor(Date.now() / 1000);
    const res = await loginRaw(TEST_STUDENT);
    expect(res.status).toBe(200);
    expect(tokenOf(sessionCookie(res)!)).not.toBe(t.cookie());
    expect((await findUserByMatricula(t.server.registry, TEST_STUDENT.username))!.lastSeenAt).toBeGreaterThanOrEqual(before);
  });
});
