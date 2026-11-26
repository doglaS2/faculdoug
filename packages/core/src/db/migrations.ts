import type { DbAdapter } from './adapter';
import { getMeta, metaTableExists, setMeta } from './repositories/meta';

/** Migrations em ordem. O índice + 1 é a versão gravada em `meta.schema_version`. */
export const MIGRATIONS: readonly string[] = [
  // M1 (Fase 0)
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);`,
  // M2 (Fase 1)
  `CREATE TABLE courses (id INTEGER PRIMARY KEY, shortname TEXT NOT NULL, fullname TEXT NOT NULL, category TEXT, term_year INTEGER, term_period INTEGER, view_url TEXT NOT NULL, contents_synced_at INTEGER, updated_at INTEGER NOT NULL);
CREATE TABLE sections (id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, number INTEGER NOT NULL, title TEXT NOT NULL);
CREATE TABLE activities (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, section_id INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, url TEXT, visible INTEGER NOT NULL, first_seen_at INTEGER NOT NULL);
CREATE TABLE deadlines (event_id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, cmid INTEGER, instance INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, event_type TEXT NOT NULL, due_at INTEGER NOT NULL, overdue INTEGER NOT NULL, action_name TEXT, actionable INTEGER NOT NULL, url TEXT NOT NULL, synced_at INTEGER NOT NULL);
CREATE TABLE assignment_status (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, submission_status TEXT, grading_status TEXT, due_text TEXT, time_remaining_text TEXT, files_json TEXT NOT NULL DEFAULT '[]', grade TEXT, feedback_text TEXT, feedback_hash TEXT, submitted INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL);
CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, course_id INTEGER, dedupe_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, read_at INTEGER, whatsapp_sent_at INTEGER);
CREATE INDEX idx_deadlines_due ON deadlines(due_at);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);`,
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
