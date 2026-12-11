// Migração da instalação de um aluno só (design §13.5 e §16.3 da change add-multi-user-sessions).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMeta, insertNotification, setMeta } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { openDatabase } from './context';
import { migrateLegacy } from './legacy';
import { openRegistry } from './registry/db';
import { insertUser, listUsers } from './registry/users';
import { createLogger } from './security';

let dataDir: string;
let logs: Record<string, unknown>[];
const masterKey = randomBytes(32);

const config = () => ({ ...loadConfig({}), dataDir });
const logger = () => createLogger({ write: (s: string) => void logs.push(JSON.parse(s) as Record<string, unknown>) });

/** Base da fase S com a matrícula, um aviso do servidor e as chaves Google; fecha antes de migrar. */
async function legacyDb(username: string | null) {
  const db = await openDatabase(dataDir);
  if (username !== null) await setMeta(db, 'username', username);
  await setMeta(db, 'google_email', 'aluno.teste@unipampa.edu.br');
  await setMeta(db, 'google_sub', '1');
  await setMeta(db, 'google_auth_problem', 'reconnect_required');
  await setMeta(db, 'first_name', 'Aluno');
  await insertNotification(db, { kind: 'server_alert', title: 'Aviso', body: 'b', url: null, course_id: null, dedupe_key: 'deploy:x', created_at: 1 });
  await insertNotification(db, { kind: 'sync_error', title: 'Sessão', body: 'b', url: null, course_id: null, dedupe_key: 'sync:x', created_at: 1 });
  await db.closeQueued();
}

async function users() {
  const registry = await openRegistry(dataDir);
  try {
    return await listUsers(registry);
  } finally {
    registry.close();
  }
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-legacy-'));
  logs = [];
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe('migrateLegacy', () => {
  it('faculdoug.db com meta.username e credentials/ viram users/<id>/, conta sem termos e as duas pausas session_expired', async () => {
    await legacyDb('0000000000');
    mkdirSync(join(dataDir, 'credentials'));
    writeFileSync(join(dataDir, 'credentials', 'unipampa-sessions.enc'), 'v1:antigo');
    await migrateLegacy(config(), masterKey, logger());

    const [user, ...rest] = await users();
    expect(rest).toEqual([]);
    expect(user).toMatchObject({ matricula: '0000000000', termsVersion: null, termsAcceptedAt: null });
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(false);
    expect(existsSync(join(dataDir, 'credentials'))).toBe(false);
    expect(existsSync(join(dataDir, 'legacy-migration.json'))).toBe(false);
    const db = await openDatabase(join(dataDir, 'users', user!.id));
    expect(await getMeta(db, 'auth_problem_moodle')).toBe('session_expired');
    expect(await getMeta(db, 'auth_problem_guri')).toBe('session_expired');
    expect(await getMeta(db, 'first_name')).toBe('Aluno');
    for (const key of ['google_email', 'google_sub', 'google_auth_problem']) expect(await getMeta(db, key)).toBeNull();
    expect((await db.all<{ kind: string }>('SELECT kind FROM notifications')).map((n) => n.kind)).toEqual(['sync_error']);
    await db.closeQueued();
    expect(logs).toContainEqual(expect.objectContaining({ event: 'legacy_migrated' }));
    expect(JSON.stringify(logs)).not.toContain('0000000000');
  });

  it('retomada com legacy-migration.json e só o .db movido (o -wal ainda na origem)', async () => {
    await legacyDb('0000000000');
    const id = 'e'.repeat(32);
    writeFileSync(join(dataDir, 'legacy-migration.json'), JSON.stringify({ id, matricula: '0000000000' }));
    mkdirSync(join(dataDir, 'users', id), { recursive: true });
    renameSync(join(dataDir, 'faculdoug.db'), join(dataDir, 'users', id, 'faculdoug.db'));
    writeFileSync(join(dataDir, 'faculdoug.db-wal'), '');
    await migrateLegacy(config(), masterKey, logger());

    expect((await users()).map((u) => u.id)).toEqual([id]);
    expect(existsSync(join(dataDir, 'faculdoug.db-wal'))).toBe(false);
    expect(existsSync(join(dataDir, 'legacy-migration.json'))).toBe(false);
    const db = await openDatabase(join(dataDir, 'users', id));
    expect(await getMeta(db, 'auth_problem_guri')).toBe('session_expired');
    await db.closeQueued();
  });

  it('base sem meta.username é apagada com empty:true', async () => {
    await legacyDb(null);
    await migrateLegacy(config(), masterKey, logger());
    expect(await users()).toEqual([]);
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(false);
    expect(existsSync(join(dataDir, 'users'))).toBe(false);
    expect(logs).toContainEqual(expect.objectContaining({ event: 'legacy_migrated', empty: true }));
  });

  it('base ilegível aborta sem apagar nada', async () => {
    writeFileSync(join(dataDir, 'faculdoug.db'), 'isto não é um banco sqlite');
    await expect(migrateLegacy(config(), masterKey, logger())).rejects.toThrow();
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(true);
    expect(await users()).toEqual([]);
  });

  it('registro com usuários não migra nada', async () => {
    await legacyDb('0000000000');
    const registry = await openRegistry(dataDir);
    await insertUser(registry, { id: 'a'.repeat(32), matricula: '0000000009', now: 1 });
    registry.close();
    await migrateLegacy(config(), masterKey, logger());
    expect((await users()).map((u) => u.matricula)).toEqual(['0000000009']);
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(true);
    expect(logs.filter((l) => l.event === 'legacy_migrated')).toEqual([]);
  });
});
