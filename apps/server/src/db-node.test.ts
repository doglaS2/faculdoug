// Modos dos arquivos de dados (design §10 da change harden-pentest-findings). No Windows o `chmod` não faz sentido:
// os casos rodam no CI (ubuntu).
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { TERMS_VERSION } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, REPO_ROOT } from './config';
import { openDatabase } from './context';
import { openNodeDb } from './db-node';
import { openRegistry } from './registry/db';
import { acceptTerms, insertUser } from './registry/users';
import { createLogger } from './security';
import { closeServerContext, createServerContext, type ServerContext } from './server-context';

const WIN = process.platform === 'win32';
const modeOf = (path: string) => statSync(path).mode & 0o777;

let dir: string;
let server: ServerContext | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-modes-'));
});
afterEach(async () => {
  if (server) await closeServerContext(server);
  server = null;
  rmSync(dir, { recursive: true, force: true });
});

describe('modos dos arquivos de dados', () => {
  it.skipIf(WIN)('banco novo: arquivo, -wal e -shm em 0600 depois de uma escrita', async () => {
    const path = join(dir, 'novo.db');
    const db = openNodeDb(path);
    try {
      await db.run('CREATE TABLE t (x INTEGER)');
      await db.run('INSERT INTO t (x) VALUES (1)');
      for (const f of [path, `${path}-wal`, `${path}-shm`]) {
        expect(existsSync(f), f).toBe(true);
        expect(modeOf(f), f).toBe(0o600);
      }
    } finally {
      db.close();
    }
  });

  it.skipIf(WIN)('banco existente em 0644, com -wal em 0644: os dois ficam em 0600 ao abrir', () => {
    const path = join(dir, 'velho.db');
    const raw = new Database(path);
    raw.exec('CREATE TABLE t (x INTEGER)');
    raw.close();
    writeFileSync(`${path}-wal`, '');
    chmodSync(path, 0o644);
    chmodSync(`${path}-wal`, 0o644);
    const db = openNodeDb(path);
    try {
      expect(modeOf(path)).toBe(0o600);
      expect(modeOf(`${path}-wal`)).toBe(0o600);
    } finally {
      db.close();
    }
  });

  it.skipIf(WIN)('openStudentContext deixa users/ e users/<id>/ em 0700, mesmo quando já existiam em 0755', async () => {
    const id = 'a'.repeat(32);
    const registry = await openRegistry(dir);
    await insertUser(registry, { id, matricula: '0000000000', now: 1 });
    await acceptTerms(registry, id, TERMS_VERSION, 1);
    registry.close();
    mkdirSync(join(dir, 'users', id), { recursive: true });
    chmodSync(join(dir, 'users'), 0o755);
    chmodSync(join(dir, 'users', id), 0o755);
    server = await createServerContext({
      config: { ...loadConfig({}), dataDir: dir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
      logger: createLogger({ write: () => undefined }),
      masterKey: randomBytes(32),
      startSchedulers: false,
      syncRunner: () => Promise.resolve(),
    });
    await server.students.withLock(id, async (ctx) => {
      expect(ctx).not.toBeNull();
    });
    expect(modeOf(join(dir, 'users'))).toBe(0o700);
    expect(modeOf(join(dir, 'users', id))).toBe(0o700);
  });

  it.skipIf(WIN)('openDatabase numa pasta aninhada não muda o modo do pai', async () => {
    chmodSync(dir, 0o755);
    const db = await openDatabase(join(dir, 'filho'));
    db.close();
    expect(modeOf(dir)).toBe(0o755);
    expect(modeOf(join(dir, 'filho'))).toBe(0o700);
  });
});
