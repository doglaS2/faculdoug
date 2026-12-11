import Database from 'better-sqlite3';
import { createSerializedAdapter, type DbAdapter } from '@faculdoug/core';

export interface NodeDb extends DbAdapter {
  close(): void;
  /** Fecha pela fila do adaptador: espera as operações já enfileiradas terminarem. */
  closeQueued(): Promise<void>;
}

/** Leitura avulsa de um banco existente, em modo somente leitura (smoke da auditoria); `close` ao terminar. */
export function openReadonlyDb(path: string): { all<T>(sql: string, params?: unknown[]): T[]; close(): void } {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  return { all: <T>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...params) as T[], close: () => db.close() };
}

/** Abre o SQLite com better-sqlite3 (`:memory:` para testes) e devolve um `DbAdapter` serializado. */
export function openNodeDb(path: string): NodeDb {
  const db = new Database(path);
  try {
    if (path !== ':memory:') db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  } catch (err) {
    // Arquivo que não é SQLite: a conexão fecha em vez de ficar presa ao arquivo.
    db.close();
    throw err;
  }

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

  const { exclusive, ...rest } = adapter;
  return {
    ...rest,
    close: () => db.close(),
    closeQueued: () =>
      exclusive(() => {
        db.close();
        return Promise.resolve();
      }),
  };
}
