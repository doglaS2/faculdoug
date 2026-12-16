// Trabalho diário do registro com relógio injetado (design §8.7 e §16.3 da change add-multi-user-sessions).
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64UrlEncode, createFetchHttpClient, getMeta, GuriClient, MoodleClient, vapidKeysFromJwk, type VapidJwk } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { listSubscriptions, markSubscriptionSuccess, upsertSubscription } from '../push/subscriptions';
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

describe('runDailyJob: inscrições de push paradas (add-push-notifications §17)', () => {
  it('apaga a inscrição sem envio há 91 dias e tira o aluno que perdeu a última do conjunto ativo', async () => {
    await t.close();
    const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }) as VapidJwk;
    t = await createTestApp({
      config: { ...loadConfig({}), dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'), publicOrigin: 'https://faculdoug.exemplo.ts.net' },
      syncRunner: () => Promise.resolve(),
      vapid: await vapidKeysFromJwk(jwk),
    });
    const now = Date.now();
    const keys = { p256dh: base64UrlEncode(new Uint8Array([4, ...new Array<number>(64).fill(1)])), auth: base64UrlEncode(new Uint8Array(16)) };
    const old = await upsertSubscription(t.server.registry, t.ctx.userId, { endpoint: 'https://fcm.googleapis.com/fcm/send/velho', ...keys, label: 'N' }, seconds(now - 120 * DAY));
    await markSubscriptionSuccess(t.server.registry, old.id, seconds(now - 91 * DAY));
    await t.server.push!.refreshActive(t.ctx.userId);
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(true);
    await runDailyJob(t.server, now);
    expect(await listSubscriptions(t.server.registry, t.ctx.userId)).toEqual([]);
    // A reavaliação sai desacoplada (refreshLater): o job não espera nem propaga erro dela.
    await vi.waitFor(async () => expect(await getMeta(t.ctx.db, 'push_active')).toBe('0'));
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
  });
});
