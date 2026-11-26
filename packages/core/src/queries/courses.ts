import type { Activity, AssignmentStatus, AttendanceSummary, CourseCard, Note } from '../api-types';
import { listCourses, getCourse, type CourseRow } from '../db/repositories/courses';
import { listSections } from '../db/repositories/contents';
import type { AssignmentStatusRow } from '../db/repositories/assignment-status';
import { isSameTerm, toTerm } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { unixToIso } from '../domain/time';
import { activitiesWithIsNew } from './activities';
import { courseColor, loadCurrentTerm, toApiTerm, type Reader } from './common';

export interface CourseDetail {
  course: CourseCard;
  sections: { id: number; title: string; activities: Activity[] }[];
  assignments: AssignmentStatus[];
  attendance: {
    summary: AttendanceSummary;
    records: { date: string; modalidade: string | null; tipo: string | null; conteudo: string | null; status: string }[];
  } | null;
  notes: Note[];
}

/** Prazos da cadeira cuja tarefa não está `submitted = 1` (design.md §7.4). */
async function pendingCounts(db: Reader): Promise<Map<number, number>> {
  const rows = await db.all<{ course_id: number; n: number }>(
    `SELECT d.course_id, COUNT(*) AS n FROM deadlines d
     LEFT JOIN assignment_status s ON s.cmid = d.cmid
     WHERE d.cmid IS NULL OR s.submitted IS NULL OR s.submitted <> 1
     GROUP BY d.course_id`,
  );
  return new Map(rows.map((r) => [r.course_id, r.n]));
}

function toCard(c: CourseRow, pending: Map<number, number>): CourseCard {
  return {
    id: `m${c.id}`,
    moodleCourseId: c.id,
    guriPlanoId: null,
    name: displayCourseName(c.shortname, c.fullname),
    color: courseColor(c.id),
    term: toApiTerm(toTerm(c.term_year, c.term_period)),
    moodleUrl: c.view_url,
    pendingCount: pending.get(c.id) ?? 0,
    attendance: null,
    badges: [],
  };
}

const termOrder = (c: CourseCard) => (c.term ? c.term.year * 10 + c.term.period : -1);

/** `scope=current`: só o termo atual. `past`: o resto, termo decrescente, termo nulo por último. */
export async function coursesQuery(db: Reader, scope: 'current' | 'past', now: number): Promise<CourseCard[]> {
  const term = await loadCurrentTerm(db, now);
  const pending = await pendingCounts(db);
  const rows = await listCourses(db);
  const inScope = rows.filter((c) => isSameTerm(toTerm(c.term_year, c.term_period), term) === (scope === 'current'));
  const cards = inScope.map((c) => toCard(c, pending));
  return cards.sort((a, b) => termOrder(b) - termOrder(a) || a.name.localeCompare(b.name, 'pt-BR'));
}

function toAssignment(s: AssignmentStatusRow & { name: string | null }): AssignmentStatus {
  let files: string[] = [];
  try {
    const parsed = JSON.parse(s.files_json) as unknown;
    if (Array.isArray(parsed)) files = parsed.filter((f): f is string => typeof f === 'string');
  } catch {
    files = [];
  }
  return {
    cmid: s.cmid,
    name: s.name ?? '',
    submissionStatus: s.submission_status,
    gradingStatus: s.grading_status,
    dueText: s.due_text,
    timeRemainingText: s.time_remaining_text,
    files,
    grade: s.grade,
    feedbackText: s.feedback_text,
    submitted: s.submitted === 1,
    checkedAt: unixToIso(s.checked_at),
  };
}

/** `GET /api/courses/:id`. Na Fase 1 só existe `m<moodleId>`; outro id devolve `null` (404). */
export async function courseDetailQuery(db: Reader, id: string, now: number): Promise<CourseDetail | null> {
  const m = /^m(\d+)$/.exec(id);
  if (!m) return null;
  const row = await getCourse(db, Number(m[1]));
  if (!row) return null;
  const activities = await activitiesWithIsNew(db, row.id, now);
  const sections = (await listSections(db, row.id)).map((s) => ({
    id: s.id,
    title: s.title,
    activities: activities
      .filter((a) => a.section_id === s.id)
      .map((a) => ({ cmid: a.cmid, name: a.name, modname: a.modname, url: a.url, isNew: a.isNew })),
  }));
  const assignments = await db.all<AssignmentStatusRow & { name: string | null }>(
    `SELECT s.*, COALESCE(a.name, (SELECT d.name FROM deadlines d WHERE d.cmid = s.cmid LIMIT 1)) AS name
     FROM assignment_status s LEFT JOIN activities a ON a.cmid = s.cmid
     WHERE s.course_id = ? ORDER BY s.cmid`,
    [row.id],
  );
  return {
    course: toCard(row, await pendingCounts(db)),
    sections,
    assignments: assignments.map(toAssignment),
    attendance: null,
    notes: [],
  };
}
