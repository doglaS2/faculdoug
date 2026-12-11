// Contextos abertos na inicialização (design §6.4 da change add-multi-user-sessions).
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TERMS_VERSION } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, REPO_ROOT } from './config';
import { SESSIONS_ENTRY, SessionStore } from './credentials';
import { createVault } from './file-vault';
import { deriveKey } from './master-key';
import { openRegistry } from './registry/db';
import { acceptTerms, insertUser } from './registry/users';
import { createLogger } from './security';
import { closeServerContext, createServerContext, type ServerContext } from './server-context';

let dataDir: string;
let server: ServerContext | null = null;
const masterKey = randomBytes(32);

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-students-'));
});
afterEach(async () => {
  if (server) await closeServerContext(server);
  server = null;
  rmSync(dataDir, { recursive: true, force: true });
});

describe('Students.openAllAtStartup', () => {
  it('abre os alunos com termos atuais por created_at e espalha a primeira sincronização em 20 s', async () => {
    const registry = await openRegistry(dataDir);
    const users = [
      { id: 'a'.repeat(32), matricula: '0000000000', createdAt: 1, terms: true },
      { id: 'b'.repeat(32), matricula: '0000000001', createdAt: 2, terms: true },
      { id: 'c'.repeat(32), matricula: '0000000002', createdAt: 3, terms: false },
    ];
    for (const u of users) {
      await insertUser(registry, { id: u.id, matricula: u.matricula, now: u.createdAt });
      if (u.terms) await acceptTerms(registry, u.id, TERMS_VERSION, u.createdAt);
      // Com sessão salva: `Scheduler.start` só usa o atraso da primeira execução quando há credencial.
      new SessionStore(createVault({ dir: join(dataDir, 'users', u.id, 'vault'), key: deriveKey(masterKey, `user:${u.id}`) })(SESSIONS_ENTRY)).save({
        username: u.matricula,
        moodle: null,
        guri: null,
        savedAt: 0,
      });
    }
    registry.close();

    server = await createServerContext({
      config: { ...loadConfig({}), dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
      logger: createLogger({ write: () => undefined }),
      masterKey,
      startSchedulers: true,
      syncRunner: () => Promise.resolve(),
    });
    await server.students.openAllAtStartup();
    const open = server.students.open();
    expect(open.map((c) => c.userId)).toEqual([users[0]!.id, users[1]!.id]);
    const [first, second] = open.map((c) => c.scheduler.nextRunAt!);
    expect(second! - first!).toBeGreaterThanOrEqual(19000);
    expect(second! - first!).toBeLessThanOrEqual(21000);
  });

  it('um aluno com base ilegível não impede a abertura dos outros', async () => {
    const registry = await openRegistry(dataDir);
    const bad = 'd'.repeat(32);
    const good = 'e'.repeat(32);
    for (const [id, matricula, at] of [[bad, '0000000003', 1], [good, '0000000004', 2]] as const) {
      await insertUser(registry, { id, matricula, now: at });
      await acceptTerms(registry, id, TERMS_VERSION, at);
    }
    registry.close();
    mkdirSync(join(dataDir, 'users', bad), { recursive: true });
    writeFileSync(join(dataDir, 'users', bad, 'faculdoug.db'), 'isto não é um banco sqlite');
    const logs: string[] = [];
    server = await createServerContext({
      config: { ...loadConfig({}), dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
      logger: createLogger({ write: (l: string) => void logs.push(l) }),
      masterKey,
      startSchedulers: false,
      syncRunner: () => Promise.resolve(),
    });
    await server.students.openAllAtStartup();
    expect(server.students.open().map((c) => c.userId)).toEqual([good]);
    expect(logs.join('')).toContain('"event":"student_open_failed"');
    expect(logs.join('')).not.toContain(bad);
  });
});
