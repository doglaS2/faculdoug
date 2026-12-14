// Despacho das rotas de aluno pelo cookie (design §7.3, §8.1 e §16.3 da change add-multi-user-sessions).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, REPO_ROOT } from './config';
import * as guard from './request-guard';
import { NotAuthenticated } from './students';
import { createTestApp, type TestApp } from './test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let dataDir: string;
let t: TestApp;

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-dispatch-'));
  t = await createTestApp({
    config: { ...loadConfig({}), port: PORT, dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
    syncRunner: () => Promise.resolve(),
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('despacho das rotas de aluno', () => {
  it('401 not_authenticated sem cookie e com cookie desconhecido', async () => {
    t.setCookie(null);
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated' });
    expect((await req('/api/courses', { headers: { ...API, cookie: 'faculdoug_session=desconhecido' } })).status).toBe(401);
  });

  it('com cookie válido e termos atuais, a rota de aluno responde', async () => {
    expect((await req('/api/courses', { headers: API })).status).toBe(200);
  });

  it('403 terms_required com termos desatualizados, enquanto logout e DELETE continuam funcionando', async () => {
    await t.server.registry.run("UPDATE users SET terms_version = '0'");
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'terms_required' });
    expect((await req('/api/session/logout', { method: 'POST', headers: MUT })).status).toBe(204);
    // A sessão do app foi apagada pelo logout: entra uma nova para o DELETE.
    const { cookie: fresh } = await t.addStudent('0000000001');
    await t.server.registry.run("UPDATE users SET terms_version = '0' WHERE matricula = '0000000001'");
    expect((await req('/api/session', { method: 'DELETE', headers: { ...MUT, cookie: `faculdoug_session=${fresh}` } })).status).toBe(204);
  });

  it('a renovação reenvia o cookie quando last_used_at tem mais de 1 h', async () => {
    const first = await req('/api/courses', { headers: API });
    expect(first.headers.getSetCookie()).toEqual([]);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    const later = await req('/api/courses', { headers: API });
    expect(later.status).toBe(200);
    const cookie = later.headers.getSetCookie().find((c) => c.startsWith('faculdoug_session='));
    expect(cookie).toContain(`faculdoug_session=${t.cookie()}`);
    expect(cookie).toContain('Max-Age=2592000');
    // Logo depois da renovação, nada é reenviado.
    expect((await req('/api/courses', { headers: API })).headers.getSetCookie()).toEqual([]);
  });

  it('sessão com created_at de 90 dias atrás dá 401 e a linha some de app_sessions', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now());
    const now = Math.floor(Date.now() / 1000);
    await t.server.registry.run('UPDATE app_sessions SET created_at = ?', [now - 7_776_000]);
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated' });
    expect(await t.server.registry.get('SELECT 1 AS one FROM app_sessions WHERE user_id = ?', [t.ctx.userId])).toBeUndefined();
  });

  it('sessão com 89 dias e 23 h, sem uso há 2 h, renova com o mesmo token e Max-Age=3600', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now());
    const now = Math.floor(Date.now() / 1000);
    await t.server.registry.run('UPDATE app_sessions SET created_at = ?, last_used_at = ?', [now - (7_776_000 - 3600), now - 7200]);
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_session='));
    expect(cookie).toContain(`faculdoug_session=${t.cookie()}`);
    expect(cookie).toContain('Max-Age=3600');
  });

  describe('releaseBodyDeadline (design §5.1 da change harden-pentest-findings)', () => {
    const UPLOAD = '/api/chat/spaces/x/attachments';
    const upload = (headers: Record<string, string> = {}) =>
      req(UPLOAD, { method: 'POST', headers: { ...MUT, 'content-type': 'application/octet-stream', ...headers }, body: 'x' });

    beforeEach(() => {
      // App do aluno em memória: a rota de upload não sai para o Google.
      vi.spyOn(t.server.students, 'app').mockResolvedValue(new Hono().all('*', (c) => c.text('ok')));
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('é chamado numa rota de upload com aluno autenticado', async () => {
      const spy = vi.spyOn(guard, 'releaseBodyDeadline');
      expect((await upload()).status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('não é chamado sem cookie', async () => {
      const spy = vi.spyOn(guard, 'releaseBodyDeadline');
      t.setCookie(null);
      expect((await upload()).status).toBe(401);
      expect(spy).not.toHaveBeenCalled();
    });

    it('não é chamado com termos desatualizados', async () => {
      const spy = vi.spyOn(guard, 'releaseBodyDeadline');
      await t.server.registry.run("UPDATE users SET terms_version = '0'");
      expect((await upload()).status).toBe(403);
      expect(spy).not.toHaveBeenCalled();
    });

    it('não é chamado com o balde do aluno vazio', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now());
      for (let i = 0; i < 300; i++) await req('/api/notes', { headers: API });
      const spy = vi.spyOn(guard, 'releaseBodyDeadline');
      expect((await upload()).status).toBe(429);
      expect(spy).not.toHaveBeenCalled();
    });

    it('não é chamado numa rota que não é de upload', async () => {
      const spy = vi.spyOn(guard, 'releaseBodyDeadline');
      expect((await req('/api/notes', { method: 'POST', headers: MUT, body: '{}' })).status).toBe(200);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it('301 requisições seguidas dão 429 rate_limited com Retry-After: 1; com o relógio 1 s à frente, passam mais 5', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    vi.setSystemTime(start);
    for (let i = 0; i < 300; i++) expect((await req('/api/courses', { headers: API })).status, `requisição ${i + 1}`).toBe(200);
    const limited = await req('/api/courses', { headers: API });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: 'rate_limited' });
    expect(limited.headers.get('retry-after')).toBe('1');
    vi.setSystemTime(start + 1000);
    for (let i = 0; i < 5; i++) expect((await req('/api/courses', { headers: API })).status).toBe(200);
    expect((await req('/api/courses', { headers: API })).status).toBe(429);
  });

  it('conta apagada responde 401 sem recriar users/<id>/', async () => {
    const { ctx } = t;
    const cookie = t.cookie()!;
    await t.server.students.withLock(ctx.userId, () => t.server.students.closeLocked(ctx.userId));
    await t.server.registry.run('DELETE FROM users WHERE id = ?', [ctx.userId]);
    rmSync(ctx.dataDir, { recursive: true, force: true });
    expect((await req('/api/courses', { headers: { ...API, cookie: `faculdoug_session=${cookie}` } })).status).toBe(401);
    expect(existsSync(ctx.dataDir)).toBe(false);
  });

  it('NotAuthenticated ao abrir o app do aluno responde 401', async () => {
    vi.spyOn(t.server.students, 'app').mockRejectedValueOnce(new NotAuthenticated());
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated' });
  });

  it("rota de aluno que lança devolve 500 {error:'internal'} em JSON", async () => {
    t.ctx.db.close();
    const res = await req('/api/courses', { headers: API });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal' });
  });
});
