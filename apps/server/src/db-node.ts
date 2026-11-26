import Database from 'better-sqlite3';
import { createSerializedAdapter, type DbAdapter } from '@faculdoug/core';

export interface NodeDb extends DbAdapter {
  close(): void;
}

/** Abre o SQLite com better-sqlite3 (`:memory:` para testes) e devolve um `DbAdapter` serializado. */
export function openNodeDb(path: string): NodeDb {
  const db = new Database(path);
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const adapter = createSerializedAdapter({
    all: <T>(sql: string, params: unknown[] = []) => Promise.resolve(db.prepare(sql).all(...params) as T[]),
    get: <T>(sql: string, params: unknown[] = []) => Promise.resolve(db.prepare(sql).get(...params) as T | undefined),
    run: (sql: string, params: unknown[] = []) => {
      const r = db.prepare(sql).run(...params);
      return Promise.resolve({ changes: r.changes, lastInsertRowid: Number(r.lastInsertRowid) });
    },
    exec: (sql: string) => {
      db.exec(sql);
      return Promise.resolve();
    },
  });

  return { ...adapter, close: () => db.close() };
}
