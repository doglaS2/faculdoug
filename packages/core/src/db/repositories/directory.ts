// E-mail dos docentes pelo diretório do Google (design §6.1 de add-class-schedule). Nome e e-mail nunca vão para log.
import type { DbTx } from '../adapter';
import { normalizeName } from '../../domain/text';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type DirectoryStatus = 'found' | 'not_found' | 'ambiguous';

export interface DirectoryEmailRow {
  name_key: string;
  status: DirectoryStatus;
  email: string | null;
  fetched_at: number;
}

/** Validade de uma consulta ao diretório, em segundos. */
const DIRECTORY_TTL = 30 * 86_400;

/** Docentes das tentativas em "Matrícula", na ordem, sem repetidos pela chave `normalizeName` (fica a primeira grafia). */
export async function teacherNames(db: Exec): Promise<string[]> {
  const rows = await db.all<{ teachers_json: string }>("SELECT teachers_json FROM academic_attempts WHERE situation = 'Matrícula' ORDER BY position");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    for (const name of JSON.parse(row.teachers_json) as string[]) {
      const key = normalizeName(name);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

/** Nomes sem consulta ou com consulta de mais de 30 dias, na ordem de `teacherNames`, no máximo `limit`. */
export async function directoryCandidates(db: Exec, now: number, limit: number): Promise<string[]> {
  const fetched = new Map((await listDirectoryEmails(db)).map((r) => [r.name_key, r.fetched_at]));
  return (await teacherNames(db))
    .filter((name) => {
      const at = fetched.get(normalizeName(name));
      return at === undefined || at < now - DIRECTORY_TTL;
    })
    .slice(0, limit);
}

export async function upsertDirectoryEmail(
  db: Exec,
  row: { nameKey: string; status: DirectoryStatus; email: string | null; fetchedAt: number },
): Promise<void> {
  await db.run(
    `INSERT INTO google_directory_emails (name_key, status, email, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(name_key) DO UPDATE SET status = excluded.status, email = excluded.email, fetched_at = excluded.fetched_at`,
    [row.nameKey, row.status, row.email, row.fetchedAt],
  );
}

export function listDirectoryEmails(db: Exec): Promise<DirectoryEmailRow[]> {
  return db.all<DirectoryEmailRow>('SELECT * FROM google_directory_emails');
}

export async function deleteDirectoryEmails(db: Exec): Promise<void> {
  await db.run('DELETE FROM google_directory_emails');
}
