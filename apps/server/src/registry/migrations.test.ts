// Migração R2 do registro (design §9.1 da change add-push-notifications).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMeta, runMigrations } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../db-node';
import { openRegistry } from './db';
import { REGISTRY_MIGRATIONS } from './migrations';
import { deleteUser, insertUser } from './users';

let dir: string;
let db: NodeDb;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-registry-r2-'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('R2', () => {
  it('um registro em R1 sobe para R2 com push_subscriptions e o índice por aluno', async () => {
    db = openNodeDb(join(dir, 'registry.db'));
    await runMigrations(db, REGISTRY_MIGRATIONS.slice(0, 1));
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 1 });
    expect(await runMigrations(db, REGISTRY_MIGRATIONS)).toBe(2);
    expect(await getMeta(db, 'schema_version')).toBe('2');
    const names = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE name LIKE 'push_subscriptions%' ORDER BY name")).map((r) => r.name);
    expect(names).toEqual(['push_subscriptions', 'push_subscriptions_user']);
  });

  it('apagar o aluno apaga as inscrições (cascata) e endpoint é único', async () => {
    db = await openRegistry(join(dir, 'data'));
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 1 });
    const row = (id: string, endpoint: string) =>
      db.run("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, label, created_at) VALUES (?, 'u1', ?, 'k', 'a', 'Navegador', 1)", [id, endpoint]);
    await row('a', 'https://fcm.googleapis.com/fcm/send/a');
    await expect(row('b', 'https://fcm.googleapis.com/fcm/send/a')).rejects.toThrow();
    await deleteUser(db, 'u1');
    expect(await db.all('SELECT * FROM push_subscriptions')).toEqual([]);
  });
});
