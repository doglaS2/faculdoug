import type { AssignmentStatus, AttendanceSummary, CourseCard, CourseDetail } from '../api-types';
import { listCourses, getCourse, type CourseRow } from '../db/repositories/courses';
import { listSections } from '../db/repositories/contents';
import type { AssignmentStatusRow } from '../db/repositories/assignment-status';
import { getGuriClass, listAttendance, listCourseLinks, listGuriClasses, type GuriClassRow } from '../db/repositories/guri';
import { listNotesByCourse } from '../db/repositories/notes';
import { attendanceStatus, computeFrequencia } from '../domain/attendance';
import { isSameTerm, toTerm, type TermValue } from '../domain/semester';
import { displayCourseName, normalizeName } from '../domain/text';
import { unixToIso } from '../domain/time';
import { activitiesWithIsNew } from './activities';
import { courseColor, loadCurrentTerm, toApiTerm, type Reader } from './common';
import { toNote } from './notes';

/** Prazos da cadeira cuja tarefa não está `submitted = 1` nem com o cartão em Entregue (design.md §7.4, add-task-board §7). */
async function pendingCounts(db: Reader): Promise<Map<number, number>> {
  const rows = await db.all<{ course_id: number; n: number }>(
    `SELECT d.course_id, COUNT(*) AS n FROM deadlines d
     LEFT JOIN assignment_status s ON s.cmid = d.cmid
     LEFT JOIN board_cards bc ON bc.cmid = d.cmid
     WHERE d.cmid IS NULL OR ((s.submitted IS NULL OR s.submitted <> 1) AND (bc.col IS NULL OR bc.col <> 'delivered'))
     GROUP BY d.course_id`,
  );
  return new Map(rows.map((r) => [r.course_id, r.n]));
}

const guriTerm = (g: GuriClassRow): TermValue | null => toTerm(g.term_year, g.term_period);
const moodleTerm = (c: CourseRow): TermValue | null => toTerm(c.term_year, c.term_period);

/** Resumo de frequência (design.md §6.8); `null` enquanto a turma não teve o diário lido. */
export function toAttendanceSummary(g: GuriClassRow, courseName: string): AttendanceSummary | null {
  if (g.aulas_lancadas === null || g.presencas_mais_justificadas === null || g.faltas === null) return null;
  const frequencia = computeFrequencia(g.aulas_lancadas, g.presencas_mais_justificadas);
  return {
    guriPlanoId: g.plano_id,
    courseName,
    aulasLancadas: g.aulas_lancadas,
    presencas: g.presencas,
    justificadas: g.justificadas,
    faltas: g.faltas,
    frequencia,
    status: attendanceStatus(frequencia),
  };
}

/** Turmas do GURI, vínculos e termo atual: o que as consultas de cadeira precisam. */
async function loadGuri(db: Reader, now: number) {
  const term = await loadCurrentTerm(db, now);
  const classes = await listGuriClasses(db);
  const links = await listCourseLinks(db);
  const byPlano = new Map(classes.map((g) => [g.plano_id, g]));
  /** Cadeira do Moodle → turma vinculada (`auto` ou `manual`). */
  const classOfCourse = new Map<number, GuriClassRow>();
  const linkedPlanos = new Set<number>();
  for (const l of links) {
    if (l.guri_plano_id === null) continue;
    linkedPlanos.add(l.guri_plano_id);
    const g = byPlano.get(l.guri_plano_id);
    if (g) classOfCourse.set(l.moodle_course_id, g);
  }
  return { term, classes, classOfCourse, linkedPlanos };
}

function moodleCard(c: CourseRow, pending: Map<number, number>, linked: GuriClassRow | undefined, current: boolean): CourseCard {
  const name = displayCourseName(c.shortname, c.fullname);
  return {
    id: `m${c.id}`,
    moodleCourseId: c.id,
    guriPlanoId: linked?.plano_id ?? null,
    name,
    color: courseColor(c.id),
    term: toApiTerm(moodleTerm(c)),
    moodleUrl: c.view_url,
    pendingCount: pending.get(c.id) ?? 0,
    // Frequência só no termo atual: em Anteriores a cadeira aparece sem frequência.
    attendance: linked && current ? toAttendanceSummary(linked, name) : null,
    badges: [],
  };
}

/** Turma só do GURI: no termo atual leva o selo "Sem Moodle" e a frequência; antes, nenhum dos dois. */
function guriCard(g: GuriClassRow, current: boolean): CourseCard {
  const name = displayCourseName(g.name);
  return {
    id: `g${g.plano_id}`,
    moodleCourseId: null,
    guriPlanoId: g.plano_id,
    name,
    color: courseColor(g.plano_id),
    term: toApiTerm(guriTerm(g)),
    moodleUrl: null,
    pendingCount: 0,
    attendance: current ? toAttendanceSummary(g, name) : null,
    badges: current ? ['sem-moodle'] : [],
  };
}

/** Posição cronológica do período no ano: 1º semestre, Inverno (3) e 2º semestre (§7.4). */
const PERIOD_RANK: Record<number, number> = { 1: 1, 3: 2, 2: 3 };
const termOrder = (c: CourseCard) => (c.term ? c.term.year * 10 + (PERIOD_RANK[c.term.period] ?? 0) : -1);

/** `scope=current`: só o termo atual. `past`: o resto, termo decrescente, termo nulo por último. */
export async function coursesQuery(db: Reader, scope: 'current' | 'past', now: number): Promise<CourseCard[]> {
  const { term, classes, classOfCourse, linkedPlanos } = await loadGuri(db, now);
  const pending = await pendingCounts(db);
  const rows = await listCourses(db);
  const isCurrent = scope === 'current';
  const moodleInScope = rows.filter((c) => isSameTerm(moodleTerm(c), term) === isCurrent);
  const cards = moodleInScope.map((c) => moodleCard(c, pending, classOfCourse.get(c.id), isCurrent));

  for (const g of classes) {
    if (isSameTerm(guriTerm(g), term) !== isCurrent) continue;
    // Turma vinculada (`auto` ou `manual`, de qualquer termo) já aparece pela cadeira do Moodle.
    if (linkedPlanos.has(g.plano_id)) continue;
    if (!isCurrent) {
      // Anteriores: omite a turma com homônima no Moodle do mesmo termo, para não duplicar.
      const key = normalizeName(g.name);
      const twin = rows.some(
        (c) => isSameTerm(moodleTerm(c), guriTerm(g)) && (normalizeName(c.shortname) === key || normalizeName(c.fullname) === key),
      );
      if (twin) continue;
    }
    cards.push(guriCard(g, isCurrent));
  }
  return cards.sort((a, b) => termOrder(b) - termOrder(a) || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Frequência das turmas do termo atual com diário lido, para o Início. */
export async function currentAttendance(db: Reader, now: number): Promise<AttendanceSummary[]> {
  const { term, classes, linkedPlanos } = await loadGuri(db, now);
  const links = await listCourseLinks(db);
  const courses = new Map((await listCourses(db)).map((c) => [c.id, c]));
  const courseOfPlano = new Map(
    links.filter((l) => l.guri_plano_id !== null).map((l) => [l.guri_plano_id!, courses.get(l.moodle_course_id)]),
  );
  const list: AttendanceSummary[] = [];
  for (const g of classes) {
    if (!isSameTerm(guriTerm(g), term)) continue;
    const course = linkedPlanos.has(g.plano_id) ? courseOfPlano.get(g.plano_id) : undefined;
    const name = course ? displayCourseName(course.shortname, course.fullname) : displayCourseName(g.name);
    const summary = toAttendanceSummary(g, name);
    if (summary) list.push(summary);
  }
  return list.sort((a, b) => a.courseName.localeCompare(b.courseName, 'pt-BR'));
}

export function toAssignment(s: AssignmentStatusRow & { name: string | null }): AssignmentStatus {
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

async function attendanceDetail(db: Reader, card: CourseCard): Promise<CourseDetail['attendance']> {
  if (!card.attendance) return null;
  const records = (await listAttendance(db, card.attendance.guriPlanoId)).map((r) => ({
    date: r.date,
    modalidade: r.modalidade,
    tipo: r.tipo,
    conteudo: r.conteudo,
    status: r.status,
  }));
  return { summary: card.attendance, records };
}

/** `GET /api/courses/:id`: `m<moodleId>` ou `g<planoId>`; outro id devolve `null` (404). */
export async function courseDetailQuery(db: Reader, id: string, now: number): Promise<CourseDetail | null> {
  const g = /^g(\d+)$/.exec(id);
  if (g) {
    const row = await getGuriClass(db, Number(g[1]));
    if (!row) return null;
    // Turma já vinculada: o detalhe é o da cadeira do Moodle (links antigos, como os de notificação).
    const link = (await listCourseLinks(db)).find((l) => l.guri_plano_id === row.plano_id);
    if (link) return courseDetailQuery(db, `m${link.moodle_course_id}`, now);
    const term = await loadCurrentTerm(db, now);
    const card = guriCard(row, isSameTerm(guriTerm(row), term));
    // Anotação só se liga a cadeira do Moodle: a turma só do GURI não tem seções, tarefas nem notas.
    return { course: card, sections: [], assignments: [], attendance: await attendanceDetail(db, card), notes: [] };
  }
  const m = /^m(\d+)$/.exec(id);
  if (!m) return null;
  const row = await getCourse(db, Number(m[1]));
  if (!row) return null;
  const { term, classOfCourse } = await loadGuri(db, now);
  const card = moodleCard(row, await pendingCounts(db), classOfCourse.get(row.id), isSameTerm(moodleTerm(row), term));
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
    course: card,
    sections,
    assignments: assignments.map(toAssignment),
    attendance: await attendanceDetail(db, card),
    notes: (await listNotesByCourse(db, row.id)).map(toNote),
  };
}
