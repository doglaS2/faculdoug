// Garantia de que nenhuma senha vai para o disco (design §9.2 de add-session-only-auth e §16.2 de
// add-multi-user-sessions), com dois alunos.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_STUDENT, TEST_STUDENT_2 } from '../../../packages/mock-unipampa/src/scenarios';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from './config';
import { createTestApp, type TestApp } from './test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let root: string;
let dataDir: string;
let t: TestApp | undefined;

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  root = mkdtempSync(join(tmpdir(), 'faculdoug-nopw-'));
  dataDir = join(root, 'data');
});
afterEach(async () => {
  await t?.close();
  t = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe('sem senha em disco', () => {
  it('dois alunos: login, sync, logout e novo login não gravam nenhuma das senhas em nenhum arquivo de dataDir', async () => {
    const config = {
      ...loadConfig({}),
      port: PORT,
      dataDir,
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      manualSyncMinIntervalMs: 0,
      webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    };
    t = await createTestApp({
      config,
      createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
      createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    });
    const { app, ctx } = t;
    const login = (user: { username: string; password: string }, init: { cookie?: string } = {}) =>
      app.request(`${ORIGIN}/api/session`, {
        method: 'POST',
        headers: { ...MUT, ...(init.cookie ? { cookie: `faculdoug_session=${init.cookie}` } : {}) },
        body: JSON.stringify({ username: user.username, password: user.password }),
      });

    expect((await login(TEST_STUDENT)).status).toBe(200);
    await ctx.scheduler.idle();
    expect(ctx.scheduler.trigger('auto')).toBe(true);
    await ctx.scheduler.idle();
    expect((await app.request(`${ORIGIN}/api/session/logout`, { method: 'POST', headers: MUT })).status).toBe(204);
    expect((await login(TEST_STUDENT)).status).toBe(200);
    await ctx.scheduler.idle();

    // O segundo aluno entra pela rota com a própria senha e sincroniza.
    const second = await t.addStudent(TEST_STUDENT_2.username);
    expect((await login(TEST_STUDENT_2, { cookie: second.cookie })).status).toBe(200);
    await second.ctx.scheduler.idle();
    expect(second.ctx.scheduler.trigger('auto')).toBe(true);
    await second.ctx.scheduler.idle();

    const files = listFilesRecursive(dataDir);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => f.endsWith('unipampa-sessions.enc'))).toHaveLength(2);

    const needles = [TEST_STUDENT.password, TEST_STUDENT_2.password].flatMap((password) => [
      Buffer.from(password, 'utf8'),
      Buffer.from(password, 'latin1'),
      Buffer.from(Buffer.from(password).toString('base64'), 'ascii'),
    ]);
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const needle of needles) {
        expect(bytes.includes(needle), `senha encontrada em ${file}`).toBe(false);
      }
    }
  });
});
