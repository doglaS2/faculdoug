import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openNodeDb } from '../../../../apps/server/src/db-node';
import { createLock } from './adapter';
import { getSchemaVersion, MIGRATIONS, runMigrations } from './migrations';
import { getMeta } from './repositories/meta';

describe('migrations', () => {
  it('aplica M1 a M5 e grava schema_version = 5', async () => {
    const db = openNodeDb(':memory:');
    expect(await getSchemaVersion(db)).toBe(0);
    expect(await runMigrations(db)).toBe(5);
    expect(MIGRATIONS).toHaveLength(5);
    expect(await getMeta(db, 'schema_version')).toBe('5');
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['meta', 'sync_runs', 'courses', 'sections', 'activities', 'deadlines', 'assignment_status', 'notifications', 'guri_classes', 'guri_attendance', 'course_links', 'hour_groups', 'hour_requests', 'notes']));
    db.close();
  });

  it('rodar de novo não reaplica', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', 1)");
    expect(await runMigrations(db)).toBe(5);
    expect(await db.all('SELECT * FROM sync_runs')).toHaveLength(1);
    db.close();
  });

  it('aplica só as pendentes e reverte migration com erro', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const extra = [...MIGRATIONS, 'CREATE TABLE x (a INTEGER);\nCREATE TABLE x (a INTEGER);'];
    await expect(runMigrations(db, extra)).rejects.toThrow();
    expect(await getSchemaVersion(db)).toBe(5);
    expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'x'")).toBeUndefined();
    db.close();
  });

  it('M1 sozinha num banco da Fase 0 é atualizada até M5 sem perder dados', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 1));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    expect(await runMigrations(db)).toBe(5);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    db.close();
  });

  it('aplica o CHECK de sync_runs.source', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await expect(db.run("INSERT INTO sync_runs (source, started_at) VALUES ('outro', 1)")).rejects.toThrow();
    db.close();
  });

  it('M4: CHECK de texto e cor em notes, e excluir a cadeira zera course_id', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await db.run("INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (9001, 'C', 'Cadeira Fictícia', 'u', 1)");
    const ins = (text: string, color: string, courseId: number | null) =>
      db.run('INSERT INTO notes (text, color, x, y, z, course_id, created_at, updated_at) VALUES (?, ?, 0, 0, 1, ?, 1, 1)', [text, color, courseId]);
    await ins('x'.repeat(2000), 'amarelo', 9001);
    await expect(ins('x'.repeat(2001), 'amarelo', null)).rejects.toThrow();
    await expect(ins('a', 'vermelho', null)).rejects.toThrow();
    await db.run('DELETE FROM courses WHERE id = 9001');
    expect(await db.get('SELECT course_id, pinned FROM notes')).toEqual({ course_id: null, pinned: 0 });
    db.close();
  });

  it('banco da Fase 2 (M3) ganha a tabela notes sem perder dados', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    expect(await runMigrations(db)).toBe(5);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    expect(await db.all('SELECT * FROM notes')).toEqual([]);
    db.close();
  });
  it('banco da Fase 3 (M4) com post-its sobe para M5 com done = 0 em todos', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 4));
    for (const text of ['a', 'b'])
      await db.run("INSERT INTO notes (text, color, x, y, z, created_at, updated_at) VALUES (?, 'amarelo', 0, 0, 1, 1, 1)", [text]);
    expect(await runMigrations(db)).toBe(5);
    expect(await db.all('SELECT text, done FROM notes ORDER BY id')).toEqual([
      { text: 'a', done: 0 },
      { text: 'b', done: 0 },
    ]);
    db.close();
  });
});

describe('adaptador better-sqlite3', () => {
  it('liga foreign_keys e usa WAL em arquivo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faculdoug-pragma-'));
    const db = openNodeDb(join(dir, 'faculdoug.db'));
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    expect(await db.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('em memória também liga foreign_keys', async () => {
    const db = openNodeDb(':memory:');
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    db.close();
  });
});

describe('fila do adaptador', () => {
  it('transação lenta e get externo não se intercalam; o get só roda depois do commit', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const log: string[] = [];
    const tx = db.transaction(async (t) => {
      log.push('tx:start');
      await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
      // espera só para provar a fila; código de produção não aguarda timer dentro da transação
      await new Promise((r) => setTimeout(r, 50));
      log.push('tx:end');
    });
    const outside = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'k'").then((row) => {
      log.push(`get:${row?.value ?? 'none'}`);
    });
    await Promise.all([tx, outside]);
    expect(log).toEqual(['tx:start', 'tx:end', 'get:v']);
    db.close();
  });

  it('closeQueued fecha pela fila: espera a transação em curso e só então fecha', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const log: string[] = [];
    const tx = db.transaction(async (t) => {
      await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
      await new Promise((r) => setTimeout(r, 50));
      log.push('tx:commit');
    });
    const closing = db.closeQueued().then(() => log.push('closed'));
    await Promise.all([tx, closing]);
    expect(log).toEqual(['tx:commit', 'closed']);
    await expect(db.get('SELECT 1')).rejects.toThrow();
  });

  it('libera o lock depois de rollback', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await expect(
      db.transaction(async (t) => {
        await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(await db.get("SELECT value FROM meta WHERE key = 'k'")).toBeUndefined();
    db.close();
  });

  it('createLock serializa e segue depois de erro', async () => {
    const lock = createLock();
    const order: number[] = [];
    const a = lock(async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push(1);
    });
    const b = lock(() => Promise.reject(new Error('x')));
    const c = lock(async () => {
      order.push(3);
    });
    await a;
    await expect(b).rejects.toThrow('x');
    await c;
    expect(order).toEqual([1, 3]);
  });
});
