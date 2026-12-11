// Trabalho diário do registro com relógio injetado (design §8.7 e §16.3 da change add-multi-user-sessions).
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { createLogger } from '../security';
import { createTestApp, type TestApp } from '../test-support/context';
import { createAppSession } from './app-sessions';
import { runDailyJob } from './daily';
import { reserveAttempts } from './login-attempts';
import { insertServerAlert, listServerAlerts } from './server-alerts';
import { findUserById, findUserByMatricula, touchUser } from './users';

const DAY = 86_400_000;
const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
let mock: RunningMock;
let dataDir: string;
let t: TestApp;
let logs: Record<string, unknown>[];

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-daily-'));
  logs = [];
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    logger: createLogger({ write: (s: string) => void logs.push(JSON.parse(s) as Record<string, unknown>) }),
    syncRunner: () => Promise.resolve(),
  });
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const seconds = (ms: number) => Math.floor(ms / 1000);

describe('runDailyJob', () => {
  it("conta com last_seen_at de 181 dias é apagada com student_deleted e reason 'inactive'", async () => {
    const now = Date.now();
    const old = await t.addStudent('0000000001');
    await touchUser(t.server.registry, old.ctx.userId, seconds(now - 181 * DAY));
    await runDailyJob(t.server, now);
    expect(await findUserById(t.server.registry, old.ctx.userId)).toBeNull();
    expect(existsSync(old.ctx.dataDir)).toBe(false);
    expect(await findUserById(t.server.registry, t.ctx.userId)).not.toBeNull();
    const deleted = logs.filter((l) => l.event === 'student_deleted');
    expect(deleted).toEqual([expect.objectContaining({ event: 'student_deleted', reason: 'inactive' })]);
    expect(JSON.stringify(deleted)).not.toContain('0000000001');
    expect(JSON.stringify(deleted)).not.toContain(old.ctx.userId);
  });

  it('conta de 179 dias que faz login sobrevive ao trabalho do dia seguinte', async () => {
    const now = Date.now();
    const id = t.ctx.userId;
    await touchUser(t.server.registry, id, seconds(now - 179 * DAY));
    const login = await t.app.request(`${ORIGIN}/api/session`, {
      method: 'POST',
      headers: { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }),
    });
    expect(login.status).toBe(200);
    await runDailyJob(t.server, now + DAY);
    expect(await findUserByMatricula(t.server.registry, '0000000000')).not.toBeNull();
  });

  it('um diretório órfão em users/ é apagado e o do aluno fica', async () => {
    const orphan = join(dataDir, 'users', 'f'.repeat(32));
    mkdirSync(join(orphan, 'vault'), { recursive: true });
    writeFileSync(join(orphan, 'faculdoug.db'), 'restos');
    await runDailyJob(t.server, Date.now());
    expect(existsSync(orphan)).toBe(false);
    expect(existsSync(t.ctx.dataDir)).toBe(true);
  });

  it("com a tabela users vazia e um subdiretório em users/, nada é apagado e o log tem daily_job_error orphans registry_empty", async () => {
    const dir = t.ctx.dataDir;
    await t.server.registry.run('DELETE FROM users');
    await runDailyJob(t.server, Date.now());
    expect(existsSync(dir)).toBe(true);
    expect(logs).toContainEqual(expect.objectContaining({ event: 'daily_job_error', step: 'orphans', reason: 'registry_empty' }));
  });

  it('sessões vencidas, tentativas antigas e avisos antigos são apagados', async () => {
    const now = Date.now();
    const registry = t.server.registry;
    await createAppSession(registry, { userId: t.ctx.userId }, seconds(now - 40 * DAY), 30 * 86400);
    await reserveAttempts(registry, [{ kind: 'matricula', key: 'velha', limit: 5 }], seconds(now - 2 * DAY));
    await reserveAttempts(registry, [{ kind: 'matricula', key: 'nova', limit: 5 }], seconds(now - 3_600_000));
    await insertServerAlert(registry, { dedupeKey: 'velho', title: 'velho', body: 'b', createdAt: seconds(now - 31 * DAY) });
    await insertServerAlert(registry, { dedupeKey: 'novo', title: 'novo', body: 'b', createdAt: seconds(now - DAY) });
    await runDailyJob(t.server, now);
    const sessions = await registry.all<{ expires_at: number }>('SELECT expires_at FROM app_sessions');
    expect(sessions.every((s) => s.expires_at > seconds(now))).toBe(true);
    expect(sessions).toHaveLength(1); // a do helper
    expect((await registry.all<{ key: string }>('SELECT key FROM login_attempts')).map((r) => r.key)).toEqual(['nova']);
    expect((await listServerAlerts(registry, 50)).map((a) => a.title)).toEqual(['novo']);
  });
});
