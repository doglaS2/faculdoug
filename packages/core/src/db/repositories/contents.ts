import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface SectionRow {
  id: number;
  course_id: number;
  number: number;
  title: string;
}

export interface ActivityRow {
  cmid: number;
  course_id: number;
  section_id: number | null;
  name: string;
  modname: string;
  url: string | null;
  visible: number;
  first_seen_at: number;
}

export function listSections(db: Exec, courseId: number): Promise<SectionRow[]> {
  return db.all<SectionRow>('SELECT * FROM sections WHERE course_id = ? ORDER BY number, id', [courseId]);
}

export function listActivities(db: Exec, courseId: number): Promise<ActivityRow[]> {
  return db.all<ActivityRow>('SELECT * FROM activities WHERE course_id = ? ORDER BY cmid', [courseId]);
}

export function getActivity(db: Exec, cmid: number): Promise<ActivityRow | undefined> {
  return db.get<ActivityRow>('SELECT * FROM activities WHERE cmid = ?', [cmid]);
}

export async function upsertSection(db: Exec, s: SectionRow): Promise<void> {
  await db.run(
    `INSERT INTO sections (id, course_id, number, title) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET course_id = excluded.course_id, number = excluded.number, title = excluded.title`,
    [s.id, s.course_id, s.number, s.title],
  );
}

/** Upsert que preserva `first_seen_at` de uma atividade já conhecida. */
export async function upsertActivity(db: Exec, a: ActivityRow): Promise<void> {
  await db.run(
    `INSERT INTO activities (cmid, course_id, section_id, name, modname, url, visible, first_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cmid) DO UPDATE SET course_id = excluded.course_id, section_id = excluded.section_id,
       name = excluded.name, modname = excluded.modname, url = excluded.url, visible = excluded.visible`,
    [a.cmid, a.course_id, a.section_id, a.name, a.modname, a.url, a.visible, a.first_seen_at],
  );
}

/** Apaga as atividades (e o status de tarefa delas) e as seções da cadeira fora do retrato atual. */
export async function deleteContentsNotIn(
  db: Exec,
  courseId: number,
  keepCmids: number[],
  keepSectionIds: number[],
): Promise<number[]> {
  const current = await listActivities(db, courseId);
  const keep = new Set(keepCmids);
  const removed = current.filter((a) => !keep.has(a.cmid)).map((a) => a.cmid);
  for (const cmid of removed) {
    await db.run('DELETE FROM assignment_status WHERE cmid = ?', [cmid]);
    await db.run('DELETE FROM activities WHERE cmid = ?', [cmid]);
  }
  const keepSections = new Set(keepSectionIds);
  for (const s of await listSections(db, courseId)) {
    if (!keepSections.has(s.id)) await db.run('DELETE FROM sections WHERE id = ?', [s.id]);
  }
  return removed;
}
