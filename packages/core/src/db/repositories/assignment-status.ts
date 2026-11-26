import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface AssignmentStatusRow {
  cmid: number;
  course_id: number;
  submission_status: string | null;
  grading_status: string | null;
  due_text: string | null;
  time_remaining_text: string | null;
  files_json: string;
  grade: string | null;
  feedback_text: string | null;
  feedback_hash: string | null;
  submitted: number;
  checked_at: number;
}

export function getAssignmentStatus(db: Exec, cmid: number): Promise<AssignmentStatusRow | undefined> {
  return db.get<AssignmentStatusRow>('SELECT * FROM assignment_status WHERE cmid = ?', [cmid]);
}

export function listAssignmentStatus(db: Exec): Promise<AssignmentStatusRow[]> {
  return db.all<AssignmentStatusRow>('SELECT * FROM assignment_status');
}

export async function upsertAssignmentStatus(db: Exec, s: AssignmentStatusRow): Promise<void> {
  await db.run(
    `INSERT INTO assignment_status (cmid, course_id, submission_status, grading_status, due_text, time_remaining_text,
       files_json, grade, feedback_text, feedback_hash, submitted, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cmid) DO UPDATE SET course_id = excluded.course_id, submission_status = excluded.submission_status,
       grading_status = excluded.grading_status, due_text = excluded.due_text,
       time_remaining_text = excluded.time_remaining_text, files_json = excluded.files_json, grade = excluded.grade,
       feedback_text = excluded.feedback_text, feedback_hash = excluded.feedback_hash, submitted = excluded.submitted,
       checked_at = excluded.checked_at`,
    [
      s.cmid,
      s.course_id,
      s.submission_status,
      s.grading_status,
      s.due_text,
      s.time_remaining_text,
      s.files_json,
      s.grade,
      s.feedback_text,
      s.feedback_hash,
      s.submitted,
      s.checked_at,
    ],
  );
}
