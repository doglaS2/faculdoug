// Garantia de que a senha nunca vai para o disco em modo `file` (design §9.2 de add-session-only-auth).
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { createApp } from './app';
import { loadConfig, REPO_ROOT } from './config';
import { createContext, type AppContext } from './context';
import { createLogger } from './security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };
const PASSWORD = 'senha-teste';

let mock: RunningMock;
let root: string;
let dataDir: string;
let keyFile: string;
let ctx: AppContext | undefined;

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
  keyFile = join(root, 'vault.key');
  writeFileSync(keyFile, `${randomBytes(32).toString('hex')}\n`);
});
afterEach(async () => {
  if (ctx) {
    await ctx.scheduler.stop();
    await ctx.google.scheduler.stop();
    ctx.db.close();
    ctx = undefined;
  }
  rmSync(root, { recursive: true, force: true });
});

describe('sem senha em disco', () => {
  it('login, sync, logout e novo login não gravam a senha em nenhum arquivo de dataDir', async () => {
    const config = {
      ...loadConfig({}),
      port: PORT,
      dataDir,
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      credentials: 'file' as const,
      credentialsKeyFile: keyFile,
      manualSyncMinIntervalMs: 0,
      webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    };
    ctx = await createContext({
      config,
      logger: createLogger({ write: () => undefined }),
      createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
      createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    });
    const app = createApp(ctx);
    const login = () =>
      app.request(`${ORIGIN}/api/session`, {
        method: 'POST',
        headers: MUT,
        body: JSON.stringify({ username: '0000000000', password: PASSWORD }),
      });

    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();
    expect(ctx.scheduler.trigger('auto')).toBe(true);
    await ctx.scheduler.idle();
    expect((await app.request(`${ORIGIN}/api/session/logout`, { method: 'POST', headers: MUT })).status).toBe(204);
    expect((await login()).status).toBe(200);
    await ctx.scheduler.idle();

    const files = listFilesRecursive(dataDir);
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((f) => f.endsWith('unipampa-sessions.enc'))).toBe(true);

    const needles = [
      Buffer.from(PASSWORD, 'utf8'),
      Buffer.from(PASSWORD, 'latin1'),
      Buffer.from(Buffer.from(PASSWORD).toString('base64'), 'ascii'),
    ];
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const needle of needles) {
        expect(bytes.includes(needle), `senha encontrada em ${file}`).toBe(false);
      }
    }
  });
});
