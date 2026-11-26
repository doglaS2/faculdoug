import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface CourseRow {
  id: number;
  shortname: string;
  fullname: string;
  category: string | null;
  term_year: number | null;
  term_period: number | null;
  view_url: string;
  contents_synced_at: number | null;
  updated_at: number;
}

export function listCourses(db: Exec): Promise<CourseRow[]> {
  return db.all<CourseRow>('SELECT * FROM courses ORDER BY id');
}

export function getCourse(db: Exec, id: number): Promise<CourseRow | undefined> {
  return db.get<CourseRow>('SELECT * FROM courses WHERE id = ?', [id]);
}

/** Upsert sem tocar em `contents_synced_at`. Cursos nunca são apagados. */
export async function upsertCourse(
  db: Exec,
  c: Omit<CourseRow, 'contents_synced_at'>,
): Promise<void> {
  await db.run(
    `INSERT INTO courses (id, shortname, fullname, category, term_year, term_period, view_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET shortname = excluded.shortname, fullname = excluded.fullname,
       category = excluded.category, term_year = excluded.term_year, term_period = excluded.term_period,
       view_url = excluded.view_url, updated_at = excluded.updated_at`,
    [c.id, c.shortname, c.fullname, c.category, c.term_year, c.term_period, c.view_url, c.updated_at],
  );
}

export async function setContentsSyncedAt(db: Exec, id: number, at: number): Promise<void> {
  await db.run('UPDATE courses SET contents_synced_at = ? WHERE id = ?', [at, id]);
}
