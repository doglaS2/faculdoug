import type { DbAdapter } from './adapter';
import { getMeta, metaTableExists, setMeta } from './repositories/meta';

/** Migrations em ordem. O índice + 1 é a versão gravada em `meta.schema_version`. */
export const MIGRATIONS: readonly string[] = [
  // M1 (Fase 0)
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);`,
];

function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function getSchemaVersion(db: DbAdapter): Promise<number> {
  if (!(await metaTableExists(db))) return 0;
  return Number((await getMeta(db, 'schema_version')) ?? '0');
}

/** Aplica as migrations pendentes, cada uma na sua transação. Devolve a versão final. */
export async function runMigrations(db: DbAdapter, migrations: readonly string[] = MIGRATIONS): Promise<number> {
  const current = await getSchemaVersion(db);
  for (let i = current; i < migrations.length; i++) {
    const version = i + 1;
    await db.transaction(async (tx) => {
      for (const stmt of splitStatements(migrations[i]!)) await tx.run(stmt);
      await setMeta(tx, 'schema_version', String(version));
    });
  }
  return Math.max(current, migrations.length);
}
