// Status relido do Moodle depois de uma entrega (design.md §12): grava em assignment_status e
// devolve no formato da API.
import type { AssignmentStatus } from '../api-types';
import type { DbTx } from '../db/adapter';
import { getAssignmentStatus, upsertAssignmentStatus, type AssignmentStatusRow } from '../db/repositories/assignment-status';
import type { AssignView } from '../moodle/types';
import { toAssignment } from './courses';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** O `cmid` está nas atividades ou nos prazos sincronizados deste aluno (design §8.2 da change harden-pentest-findings). */
export async function isKnownCmid(db: Exec, cmid: number): Promise<boolean> {
  const row = await db.get<{ one: number }>('SELECT 1 AS one FROM activities WHERE cmid = ? UNION ALL SELECT 1 FROM deadlines WHERE cmid = ? LIMIT 1', [cmid, cmid]);
  return row !== undefined;
}

export async function saveAssignmentView(db: Exec, cmid: number, view: AssignView, now: number): Promise<AssignmentStatus> {
  const previous = await getAssignmentStatus(db, cmid);
  const ref = await db.get<{ course_id: number }>(
    `SELECT course_id FROM activities WHERE cmid = ? UNION ALL SELECT course_id FROM deadlines WHERE cmid = ? LIMIT 1`,
    [cmid, cmid],
  );
  const row: AssignmentStatusRow = {
    cmid,
    course_id: previous?.course_id ?? ref?.course_id ?? 0,
    submission_status: view.submissionStatus,
    grading_status: view.gradingStatus,
    due_text: view.dueText,
    time_remaining_text: view.timeRemainingText,
    files_json: JSON.stringify(view.files),
    grade: view.grade,
    feedback_text: view.feedbackText,
    // O hash do feedback fica com a sincronização, que é quem gera a notificação de feedback novo:
    // sem linha anterior, fica nulo para a próxima sincronização ainda notificar um feedback existente.
    feedback_hash: previous ? previous.feedback_hash : null,
    submitted: view.submitted ? 1 : 0,
    checked_at: now,
  };
  await upsertAssignmentStatus(db, row);
  const name = await db.get<{ name: string | null }>(
    `SELECT COALESCE((SELECT a.name FROM activities a WHERE a.cmid = ?), (SELECT d.name FROM deadlines d WHERE d.cmid = ? LIMIT 1)) AS name`,
    [cmid, cmid],
  );
  return toAssignment({ ...row, name: name?.name ?? null });
}
