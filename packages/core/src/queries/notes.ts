import type { Note, NoteInput } from '../api-types';
import type { DbAdapter } from '../db/adapter';
import { getCourse } from '../db/repositories/courses';
import { deleteNote, getNote, insertNote, listNotes, updateNote, type NoteFields, type NoteRow } from '../db/repositories/notes';
import { unixToIso } from '../domain/time';
import type { Reader } from './common';

export function toNote(r: NoteRow): Note {
  return {
    id: r.id,
    text: r.text,
    color: r.color,
    x: r.x,
    y: r.y,
    z: r.z,
    courseId: r.course_id,
    dueDate: r.due_date,
    pinned: r.pinned === 1,
    done: r.done === 1,
    createdAt: unixToIso(r.created_at),
    updatedAt: unixToIso(r.updated_at),
  };
}

/** `GET /api/notes`: todas as notas, de baixo para cima na pilha. */
export async function notesQuery(db: Reader): Promise<Note[]> {
  return (await listNotes(db)).map(toNote);
}

export type NoteWriteError = 'not_found' | 'invalid_course';

/** Entrada já validada pela rota (§7.4): no POST, `text`, `color`, `x` e `y` estão presentes. */
export type NewNoteInput = NoteInput & Required<Pick<NoteInput, 'text' | 'color' | 'x' | 'y'>>;

async function courseExists(db: Reader, courseId: number | null | undefined): Promise<boolean> {
  return courseId === null || courseId === undefined || (await getCourse(db, courseId)) !== undefined;
}

export async function createNote(db: DbAdapter, input: NewNoteInput, now: number): Promise<Note | NoteWriteError> {
  return db.transaction(async (tx) => {
    if (!(await courseExists(tx, input.courseId))) return 'invalid_course';
    const id = await insertNote(
      tx,
      {
        text: input.text,
        color: input.color,
        x: input.x,
        y: input.y,
        course_id: input.courseId ?? null,
        due_date: input.dueDate ?? null,
        pinned: input.pinned ? 1 : 0,
        done: input.done ? 1 : 0,
      },
      now,
    );
    return toNote((await getNote(tx, id))!);
  });
}

/** PATCH parcial. Mudar `x` ou `y` leva a nota ao topo (`z = max(z) + 1`, design.md §11). */
export async function patchNote(db: DbAdapter, id: number, input: NoteInput, now: number): Promise<Note | NoteWriteError> {
  return db.transaction(async (tx) => {
    const row = await getNote(tx, id);
    if (!row) return 'not_found';
    if (Object.keys(input).length === 0) return toNote(row);
    if (!(await courseExists(tx, input.courseId))) return 'invalid_course';
    const fields: NoteFields = {
      text: input.text ?? row.text,
      color: input.color ?? row.color,
      x: input.x ?? row.x,
      y: input.y ?? row.y,
      course_id: input.courseId !== undefined ? input.courseId : row.course_id,
      due_date: input.dueDate !== undefined ? input.dueDate : row.due_date,
      pinned: input.pinned !== undefined ? (input.pinned ? 1 : 0) : row.pinned,
      done: input.done !== undefined ? (input.done ? 1 : 0) : row.done,
    };
    await updateNote(tx, id, fields, input.x !== undefined || input.y !== undefined, now);
    return toNote((await getNote(tx, id))!);
  });
}

export async function removeNote(db: Reader, id: number): Promise<boolean> {
  return deleteNote(db, id);
}
