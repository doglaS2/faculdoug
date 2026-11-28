import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type NoteColor = 'amarelo' | 'rosa' | 'lilas' | 'verde' | 'azul' | 'pessego';

export interface NoteRow {
  id: number;
  text: string;
  color: NoteColor;
  x: number;
  y: number;
  z: number;
  course_id: number | null;
  due_date: string | null;
  pinned: number;
  done: number;
  created_at: number;
  updated_at: number;
}

/** Campos graváveis de uma nota; `z` é sempre calculado aqui. */
export interface NoteFields {
  text: string;
  color: NoteColor;
  x: number;
  y: number;
  course_id: number | null;
  due_date: string | null;
  pinned: number;
  done: number;
}

export function listNotes(db: Exec): Promise<NoteRow[]> {
  return db.all<NoteRow>('SELECT * FROM notes ORDER BY z, id');
}

/** Notas com `due_date` entre as datas (inclusive), em ordem de data. */
export function listNotesByDueDate(db: Exec, from: string, to: string): Promise<NoteRow[]> {
  return db.all<NoteRow>('SELECT * FROM notes WHERE due_date >= ? AND due_date <= ? ORDER BY due_date, id', [from, to]);
}

/** Notas ligadas à cadeira: fixadas primeiro, depois as editadas mais recentemente. */
export function listNotesByCourse(db: Exec, courseId: number): Promise<NoteRow[]> {
  return db.all<NoteRow>('SELECT * FROM notes WHERE course_id = ? ORDER BY pinned DESC, updated_at DESC, id DESC', [courseId]);
}

/** Notas fixadas, as editadas mais recentemente primeiro. */
export function listPinnedNotes(db: Exec, limit: number): Promise<NoteRow[]> {
  return db.all<NoteRow>('SELECT * FROM notes WHERE pinned = 1 ORDER BY updated_at DESC, id DESC LIMIT ?', [limit]);
}

export function getNote(db: Exec, id: number): Promise<NoteRow | undefined> {
  return db.get<NoteRow>('SELECT * FROM notes WHERE id = ?', [id]);
}

export async function nextNoteZ(db: Exec): Promise<number> {
  return ((await db.get<{ z: number | null }>('SELECT MAX(z) AS z FROM notes'))?.z ?? 0) + 1;
}

export async function insertNote(db: Exec, f: NoteFields, now: number): Promise<number> {
  const z = await nextNoteZ(db);
  const r = await db.run(
    `INSERT INTO notes (text, color, x, y, z, course_id, due_date, pinned, done, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [f.text, f.color, f.x, f.y, z, f.course_id, f.due_date, f.pinned, f.done, now, now],
  );
  return r.lastInsertRowid;
}

/** Grava a nota inteira; com `raise`, ela vai para o topo (`z = max(z) + 1`). */
export async function updateNote(db: Exec, id: number, f: NoteFields, raise: boolean, now: number): Promise<void> {
  const z = raise ? await nextNoteZ(db) : null;
  await db.run(
    `UPDATE notes SET text = ?, color = ?, x = ?, y = ?, z = COALESCE(?, z), course_id = ?, due_date = ?, pinned = ?, done = ?, updated_at = ?
     WHERE id = ?`,
    [f.text, f.color, f.x, f.y, z, f.course_id, f.due_date, f.pinned, f.done, now, id],
  );
}

export async function deleteNote(db: Exec, id: number): Promise<boolean> {
  return (await db.run('DELETE FROM notes WHERE id = ?', [id])).changes > 0;
}
