import type { Deadline, SyncRun, Term } from '../api-types';
import type { DbAdapter } from '../db/adapter';
import { getMeta } from '../db/repositories/meta';
import type { SyncRunRow } from '../db/repositories/sync-runs';
import { currentTerm, termLabel, type TermValue } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { unixToIso } from '../domain/time';

export type Reader = Pick<DbAdapter, 'all' | 'get' | 'run'>;

export const toApiTerm = (t: TermValue | null): Term | null => (t ? { ...t, label: termLabel(t) } : null);

export const courseColor = (id: number): number => id % 8;

/** Termo atual (design.md §6.2): `meta.current_term` do GURI ou a data. */
export async function loadCurrentTerm(db: Reader, now: number): Promise<TermValue> {
  return currentTerm(
    { currentTerm: await getMeta(db, 'current_term'), source: await getMeta(db, 'current_term_source') },
    now * 1000,
  );
}

export interface DeadlineJoinRow {
  event_id: number;
  course_id: number;
  cmid: number | null;
  name: string;
  modname: string;
  due_at: number;
  overdue: number;
  url: string;
  shortname: string | null;
  fullname: string | null;
  submitted: number | null;
}

/** `submitted` também é 1 quando o cartão do `cmid` está em Entregue (add-task-board §7). */
export const DEADLINE_SELECT = `SELECT d.event_id, d.course_id, d.cmid, d.name, d.modname, d.due_at, d.overdue, d.url,
  c.shortname, c.fullname, CASE WHEN bc.col = 'delivered' THEN 1 ELSE s.submitted END AS submitted
  FROM deadlines d
  LEFT JOIN courses c ON c.id = d.course_id
  LEFT JOIN assignment_status s ON s.cmid = d.cmid
  LEFT JOIN board_cards bc ON bc.cmid = d.cmid`;

export function toDeadline(r: DeadlineJoinRow): Deadline {
  return {
    eventId: r.event_id,
    cmid: r.cmid,
    courseId: r.course_id,
    courseName: r.shortname !== null ? displayCourseName(r.shortname, r.fullname ?? '') : '',
    courseColor: courseColor(r.course_id),
    name: r.name,
    modname: r.modname,
    dueAt: unixToIso(r.due_at),
    overdue: r.overdue === 1,
    submitted: r.submitted === null ? null : r.submitted === 1,
    url: r.url,
  };
}


/** Linha de `sync_runs` para a API (`SyncRun`). */
export function toSyncRun(row: SyncRunRow): SyncRun {
  return {
    startedAt: unixToIso(row.started_at),
    finishedAt: row.finished_at === null ? null : unixToIso(row.finished_at),
    ok: row.ok === null ? null : row.ok === 1,
    errorCode: row.error_code,
  };
}
