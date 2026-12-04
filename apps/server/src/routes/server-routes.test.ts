// S1.1 (change add-server-status, design §3 e §10): GET /api/server/status com pastas temporárias, no padrão de app.test.ts.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countNotifications, type ServerStatus } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import { createContext, type AppContext } from '../context';
import type { KeyringEntry } from '../credentials';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const SHA = 'c'.repeat(40);

let root: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;

function fakeEntries(): (name: string) => KeyringEntry {
  const stored = new Map<string, string>();
  return (name) => ({
    getPassword: () => stored.get(name) ?? null,
    setPassword: (p: string) => void stored.set(name, p),
    deletePassword: () => stored.delete(name),
  });
}

async function build(over: Partial<Config> = {}) {
  const config: Config = {
    ...loadConfig({}),
    port: PORT,
    dataDir: join(root, 'dados'),
    credentials: 'memory',
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
  ctx = await createContext({ config, logger: createLogger(), googleEntryFactory: fakeEntries(), syncRunner: () => Promise.resolve() });
  app = createApp(ctx);
}

const status = async () => {
  const res = await app.request(`${ORIGIN}/api/server/status`, { headers: API });
  expect(res.status).toBe(200);
  return { text: await res.clone().text(), body: (await res.json()) as ServerStatus };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'faculdoug-server-status-'));
});
afterEach(async () => {
  await ctx.scheduler.stop();
  ctx.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('GET /api/server/status', () => {
  it('sem X-Faculdoug: 403', async () => {
    await build();
    const res = await app.request(`${ORIGIN}/api/server/status`, { headers: { Host: API.Host } });
    expect(res.status).toBe(403);
  });

  it('estado inativo (modo local): { enabled: false }', async () => {
    await build();
    expect((await status()).body).toEqual({ enabled: false });
  });

  it('com pastas temporárias: o JSON do §2.5, deploy failed, sem caminho de arquivo, e nenhuma notificação criada', async () => {
    const deployDir = join(root, 'deploy');
    const backupDir = join(root, 'backup');
    mkdirSync(deployDir);
    mkdirSync(backupDir);
    const at = '2026-12-04T14:00:00.000Z';
    writeFileSync(join(deployDir, 'state.json'), JSON.stringify({ failedSha: SHA, step: 'build', at, inProgress: null }));
    const backupAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 2 * 3_600_000);
    const backupFile = join(backupDir, `faculdoug-${backupAt.toISOString().slice(0, 10)}.db`);
    writeFileSync(backupFile, '');
    utimesSync(backupFile, backupAt, backupAt);
    await build({ deployStateFile: join(deployDir, 'state.json'), backupDir });

    const before = await countNotifications(ctx.db);
    const { text, body } = await status();
    if (!body.enabled) throw new Error('esperava enabled: true');
    expect(Object.keys(body).sort()).toEqual(['app', 'backup', 'deploy', 'enabled', 'resources']);
    expect(body.deploy).toEqual({ state: 'failed', failedSha: SHA, step: 'build', at });
    expect(body.backup).toEqual({ lastAt: backupAt.toISOString(), stale: false });
    // Sem FACULDOUG_SYSTEMD_UNIT: nenhum systemctl roda.
    expect(body.app).toBeNull();
    // statfs da pasta de dados temporária: números reais, positivos e coerentes.
    expect(body.resources).not.toBeNull();
    const r = body.resources!;
    expect(Object.keys(r).sort()).toEqual(['cores', 'cpuPercent', 'diskTotal', 'diskUsed', 'memTotal', 'memUsed']);
    expect(r.cores).toBeGreaterThan(0);
    expect(r.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(r.cpuPercent).toBeLessThanOrEqual(100);
    expect(r.diskTotal).toBeGreaterThan(0);
    expect(r.diskUsed).toBeLessThanOrEqual(r.diskTotal);
    expect(r.memUsed).toBeLessThanOrEqual(r.memTotal);
    // Nenhum caminho de arquivo na resposta.
    expect(text).not.toContain(root);
    expect(text).not.toContain(root.replace(/\\/g, '\\\\'));
    expect(text).not.toMatch(/state\.json|faculdoug-\d{4}|backup[\\/]|deploy[\\/]/);
    // A rota só lê: duas leituras e nenhuma notificação.
    await status();
    expect(await countNotifications(ctx.db)).toBe(before);
  });

  it('state.json ilegível e pasta de backup ausente: unknown e stale, sem mensagem de erro do sistema', async () => {
    writeFileSync(join(root, 'state.json'), '{corrompido');
    await build({ deployStateFile: join(root, 'state.json'), backupDir: join(root, 'nao-existe') });
    const { text, body } = await status();
    expect(body).toMatchObject({ enabled: true, deploy: { state: 'unknown', failedSha: null, step: null, at: null }, backup: { lastAt: null, stale: true } });
    expect(text).not.toMatch(/ENOENT|SyntaxError|nao-existe/);
  });
});
