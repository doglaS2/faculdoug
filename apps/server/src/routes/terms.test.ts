// Aceite dos termos de uso (design §8.3 da change add-multi-user-sessions): POST /api/terms/accept.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TERMS_VERSION } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT } from '../config';
import { STUDENT_COOKIE } from '../cookies';
import { SESSIONS_ENTRY, SessionStore } from '../credentials';
import { STUDENT_SESSION_TTL } from '../dispatch';
import { createVault } from '../file-vault';
import { deriveKey } from '../master-key';
import { createAppSession } from '../registry/app-sessions';
import { acceptTerms, findUserById, insertUser } from '../registry/users';
import { createLogger } from '../security';
import { closeServerContext, createServerContext, type ServerContext } from '../server-context';
import { createTestApp, type TestApp } from '../test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };
const nowSeconds = () => Math.floor(Date.now() / 1000);

let dataDir: string;
let t: TestApp | null = null;
let server: ServerContext | null = null;
let logs: string[];

const config = () => ({ ...loadConfig({}), port: PORT, dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') });
const accept = (version: string, headers: Record<string, string> = {}) =>
  t!.app.request(`${ORIGIN}/api/terms/accept`, { method: 'POST', headers: { ...MUT, ...headers }, body: JSON.stringify({ version }) });

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-terms-'));
  logs = [];
});
afterEach(async () => {
  if (t) await t.close();
  if (server) await closeServerContext(server);
  t = null;
  server = null;
  rmSync(dataDir, { recursive: true, force: true });
});

describe('POST /api/terms/accept', () => {
  beforeEach(async () => {
    t = await createTestApp({ config: config(), syncRunner: () => Promise.resolve(), logger: createLogger({ write: (l: string) => void logs.push(l) }) });
    await acceptTerms(t.server.registry, t.ctx.userId, '0', 0);
  });

  it('responde 401 sem sessão', async () => {
    const res = await accept(TERMS_VERSION, { cookie: '' });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'not_authenticated' });
    expect((await findUserById(t!.server.registry, t!.ctx.userId))!.termsVersion).toBe('0');
  });

  it('responde 400 invalid_body com uma versão diferente da atual', async () => {
    const res = await accept(`${TERMS_VERSION}-x`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_body' });
    expect((await findUserById(t!.server.registry, t!.ctx.userId))!.termsVersion).toBe('0');
    expect(logs.join('')).not.toContain('"event":"terms_accepted"');
  });

  it('responde 204, grava a versão e registra terms_accepted', async () => {
    const before = nowSeconds();
    const res = await accept(TERMS_VERSION);
    expect(res.status).toBe(204);
    const user = (await findUserById(t!.server.registry, t!.ctx.userId))!;
    expect(user.termsVersion).toBe(TERMS_VERSION);
    expect(user.termsAcceptedAt).toBeGreaterThanOrEqual(before);
    expect(logs.join('')).toContain('"event":"terms_accepted"');
  });
});

describe('POST /api/terms/accept com agendadores ligados', () => {
  it('o agendador do aluno só ganha nextRunAt depois do aceite', async () => {
    server = await createServerContext({
      config: config(),
      logger: createLogger({ write: () => undefined }),
      masterKey: randomBytes(32),
      startSchedulers: true,
      syncRunner: () => Promise.resolve(),
    });
    const id = 'a'.repeat(32);
    await insertUser(server.registry, { id, matricula: '0000000000', now: nowSeconds() });
    // Com sessão salva: `Scheduler.start` só agenda a primeira execução quando há credencial.
    new SessionStore(createVault({ dir: join(dataDir, 'users', id, 'vault'), key: deriveKey(server.masterKey, `user:${id}`) })(SESSIONS_ENTRY)).save({
      username: '0000000000',
      moodle: null,
      guri: null,
      savedAt: 0,
    });
    const cookie = await createAppSession(server.registry, { userId: id }, nowSeconds(), STUDENT_SESSION_TTL);
    const ctx = await server.students.get(id);
    expect(ctx.scheduler.nextRunAt).toBeNull();

    const res = await createApp(server).request(`${ORIGIN}/api/terms/accept`, {
      method: 'POST',
      headers: { ...MUT, cookie: `${STUDENT_COOKIE}=${cookie}` },
      body: JSON.stringify({ version: TERMS_VERSION }),
    });
    expect(res.status).toBe(204);
    expect(ctx.scheduler.nextRunAt).toEqual(expect.any(Number));
  });
});
