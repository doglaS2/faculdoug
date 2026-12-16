// Sincronização do Moodle, na ordem exata de design.md §6.11.
import type { DbAdapter } from '../db/adapter';
import { getMeta, setMeta } from '../db/repositories/meta';
import { listCourses, setContentsSyncedAt, upsertCourse, type CourseRow } from '../db/repositories/courses';
import {
  deleteContentsNotIn,
  listActivities,
  upsertActivity,
  upsertSection,
  type ActivityRow,
} from '../db/repositories/contents';
import { listDeadlines, replaceDeadlines, type DeadlineRow } from '../db/repositories/deadlines';
import {
  getAssignmentStatus,
  listAssignmentStatus,
  upsertAssignmentStatus,
  type AssignmentStatusRow,
} from '../db/repositories/assignment-status';
import { insertNotification } from '../db/repositories/notifications';
import { getPushActive, insertPushEvent } from '../db/repositories/push';
import {
  deadlineNotification,
  deadlineReminderKind,
  feedbackNotification,
  isIgnoredMoodleNotification,
  moodleNotification,
  newActivityNotification,
} from '../domain/notification-rules';
import { currentTerm, isSameTerm, termFromMoodle, toTerm, type TermValue } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { ParseError } from '../errors';
import type { MoodleClient } from '../moodle/client';
import { parseActionEvents } from '../moodle/parsers/action-events';
import { parseAssignView } from '../moodle/parsers/assign-view';
import { parseCourseState } from '../moodle/parsers/course-state';
import { parseCourses } from '../moodle/parsers/courses';
import { parseNotifications } from '../moodle/parsers/notifications';
import { firstNameFrom, parseProfileName } from '../moodle/parsers/profile';
import { parseUpdatesSince } from '../moodle/parsers/updates-since';
import type { AssignView } from '../moodle/types';

export const MAX_ASSIGN_READS = 30;
const FEEDBACK_UPDATES = new Set(['grades', 'gradeitems', 'feedbacks', 'comments', 'outcomes']);
const DAY = 86400;

/** Sincronização abortada (ex.: `DELETE /api/session`): para sem gravar mais nada. */
export class SyncAborted extends Error {
  constructor() {
    super('sync_aborted');
    this.name = 'SyncAborted';
  }
}

export interface MoodleSyncOptions {
  db: DbAdapter;
  moodle: MoodleClient;
  /** Segundos Unix UTC. */
  now: number;
  signal?: AbortSignal;
}

export interface MoodleSyncResult {
  /** Página cuja estrutura não foi reconhecida numa tarefa (o resto da sincronização seguiu). */
  partialParseError: string | null;
  /** Termo usado nos passos 6 a 8 desta execução. */
  term: TermValue;
}

export async function courseNameMap(db: Pick<DbAdapter, 'all'>): Promise<Map<number, string>> {
  const rows = await db.all<Pick<CourseRow, 'id' | 'shortname' | 'fullname'>>('SELECT id, shortname, fullname FROM courses');
  return new Map(rows.map((r) => [r.id, displayCourseName(r.shortname, r.fullname)]));
}

export async function syncMoodle(opts: MoodleSyncOptions): Promise<MoodleSyncResult> {
  const { db, moodle, now, signal } = opts;
  const check = () => {
    if (signal?.aborted) throw new SyncAborted();
  };
  const call = async <T>(fn: () => Promise<T>): Promise<T> => {
    check();
    const result = await moodle.withSession(fn);
    check();
    return result;
  };

  // 1. Sessão.
  check();
  if (!moodle.currentSession) await moodle.restore();
  check();

  // 2. Cursos (upsert; nunca apagados).
  const courses = parseCourses(
    await call(() =>
      moodle.ajax('core_course_get_enrolled_courses_by_timeline_classification', {
        classification: 'all',
        limit: 0,
        offset: 0,
        sort: 'fullname',
      }),
    ),
  );
  await db.transaction(async (tx) => {
    for (const c of courses) {
      const term = termFromMoodle(c);
      await upsertCourse(tx, {
        id: c.id,
        shortname: c.shortname,
        fullname: c.fullname,
        category: c.category,
        term_year: term?.year ?? null,
        term_period: term?.period ?? null,
        view_url: c.viewUrl,
        updated_at: now,
      });
    }
  });

  // 3. Primeiro nome.
  if (!(await getMeta(db, 'first_name'))) {
    const page = await call(() => moodle.page('/user/profile.php'));
    const full = parseProfileName(page.text());
    const first = full ? firstNameFrom(full) : null;
    check();
    if (first) await setMeta(db, 'first_name', first);
  }

  // 4. Prazos: substitui o retrato.
  const events = parseActionEvents(
    await call(() => moodle.ajax('core_calendar_get_action_events_by_timesort', { timesortfrom: now - 7 * DAY, limitnum: 50 })),
  );
  const deadlines: DeadlineRow[] = events.map((e) => ({
    event_id: e.eventId,
    course_id: e.courseId,
    cmid: e.cmid,
    instance: e.instance,
    name: e.name,
    modname: e.modname,
    event_type: e.eventType,
    due_at: e.dueAt,
    overdue: e.overdue ? 1 : 0,
    action_name: e.actionName,
    actionable: e.actionable ? 1 : 0,
    url: e.url,
    synced_at: now,
  }));
  await db.transaction((tx) => replaceDeadlines(tx, deadlines));

  // 5. Notificações do Moodle.
  const userId = moodle.currentSession?.userId ?? 0;
  const popups = parseNotifications(
    await call(() => moodle.ajax('message_popup_get_popup_notifications', { useridto: userId, limit: 50, offset: 0 })),
  );
  await db.transaction(async (tx) => {
    for (const n of popups) if (!isIgnoredMoodleNotification(n)) await insertNotification(tx, moodleNotification(n, now));
  });

  // 6. Conteúdo das cadeiras atuais.
  const term = currentTerm(
    { currentTerm: await getMeta(db, 'current_term'), source: await getMeta(db, 'current_term_source') },
    now * 1000,
  );
  const current = (await listCourses(db)).filter((c) => isSameTerm(toTerm(c.term_year, c.term_period), term));
  const names = await courseNameMap(db);
  const ctx: StepContext = { db, moodle, now, call, check, names, pushActive: await getPushActive(db) };
  const removedCmids = await syncContents(ctx, current);

  // 7. Novidades desde a última sincronização.
  const lastSync = Number(await getMeta(db, 'last_moodle_sync_at')) || null;
  const since = lastSync ?? now - 30 * DAY;
  const updatedAssigns = new Set<number>();
  const assigns = await assignsOf(db, current);
  const assignIds = new Set(assigns.map((a) => a.cmid));
  for (const course of current) {
    const updates = parseUpdatesSince(await call(() => moodle.ajax('core_course_get_updates_since', { courseid: course.id, since })));
    for (const [cmid, list] of updates) {
      if (assignIds.has(cmid) && list.some((u) => FEEDBACK_UPDATES.has(u))) updatedAssigns.add(cmid);
    }
  }

  // 8. Tarefas a ler: prazos primeiro, depois o menor checked_at; no máximo 30.
  const partialParseError = await readAssignments(ctx, { deadlines, assigns, updatedAssigns, removedCmids });

  // 9. Lembretes de prazo para tarefas não enviadas.
  const submitted = new Set((await listAssignmentStatus(db)).filter((s) => s.submitted === 1).map((s) => s.cmid));
  check();
  await db.transaction(async (tx) => {
    for (const d of await listDeadlines(tx)) {
      if (d.cmid !== null && submitted.has(d.cmid)) continue;
      const kind = deadlineReminderKind(d.due_at, now);
      if (kind) await insertNotification(tx, deadlineNotification(d, kind, names.get(d.course_id) ?? '', now));
    }
    // 10. Carimbo da sincronização.
    await setMeta(tx, 'last_moodle_sync_at', String(now));
  });

  return { partialParseError, term };
}

/**
 * Passo 8 do GURI em §6.11 (F2.7): quando o GURI trouxe um termo diferente do que o Moodle usou nesta
 * execução, roda de novo os passos 6 e 8 do Moodle só para as cadeiras do novo termo. Sem login: usa a
 * sessão do Moodle já aberta nesta execução.
 */
export async function resyncMoodleContents(opts: Omit<MoodleSyncOptions, 'credentials'>, term: TermValue): Promise<MoodleSyncResult> {
  const { db, moodle, now, signal } = opts;
  const check = () => {
    if (signal?.aborted) throw new SyncAborted();
  };
  const call = async <T>(fn: () => Promise<T>): Promise<T> => {
    check();
    const result = await moodle.withSession(fn);
    check();
    return result;
  };
  const courses = (await listCourses(db)).filter((c) => isSameTerm(toTerm(c.term_year, c.term_period), term));
  const ctx: StepContext = { db, moodle, now, call, check, names: await courseNameMap(db), pushActive: await getPushActive(db) };
  const removedCmids = await syncContents(ctx, courses);
  const ids = new Set(courses.map((c) => c.id));
  const deadlines = (await listDeadlines(db)).filter((d) => ids.has(d.course_id));
  const assigns = await assignsOf(db, courses);
  const partialParseError = await readAssignments(ctx, { deadlines, assigns, updatedAssigns: new Set(), removedCmids });
  return { partialParseError, term };
}

/** Atividades `assign` das cadeiras dadas. */
async function assignsOf(db: DbAdapter, courses: CourseRow[]): Promise<ActivityRow[]> {
  const ids = new Set(courses.map((c) => c.id));
  return (await db.all<ActivityRow>("SELECT * FROM activities WHERE modname = 'assign' ORDER BY cmid")).filter((a) => ids.has(a.course_id));
}

interface StepContext {
  db: DbAdapter;
  moodle: MoodleClient;
  now: number;
  call: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Lança `SyncAborted` se o sinal foi abortado. */
  check: () => void;
  names: Map<number, string>;
  /** `meta.push_active = '1'`, lida uma vez por execução: sem ela, nenhum evento de push é gravado (add-push-notifications §6.1). */
  pushActive: boolean;
}

/** Passo 6 de §6.11 para as cadeiras dadas. Devolve os `cmid` apagados. */
async function syncContents(ctx: StepContext, courses: CourseRow[]): Promise<Set<number>> {
  const { db, moodle, now, call, names, pushActive } = ctx;
  const removedCmids = new Set<number>();
  for (const course of courses) {
    const state = parseCourseState(await call(() => moodle.ajax<string>('core_courseformat_get_state', { courseid: course.id })));
    await db.transaction(async (tx) => {
      const wasSynced = course.contents_synced_at !== null;
      const known = new Set((await listActivities(tx, course.id)).map((a) => a.cmid));
      for (const s of state.sections) await upsertSection(tx, { id: s.id, course_id: course.id, number: s.number, title: s.title });
      for (const a of state.activities) {
        const row: ActivityRow = {
          cmid: a.cmid,
          course_id: course.id,
          section_id: a.sectionId,
          name: a.name,
          modname: a.modname,
          url: a.url,
          visible: a.visible ? 1 : 0,
          first_seen_at: now,
        };
        await upsertActivity(tx, row);
        if (wasSynced && !known.has(a.cmid)) {
          await insertNotification(tx, newActivityNotification(row, names.get(course.id) ?? '', now));
          if (pushActive && (a.modname === 'assign' || a.modname === 'quiz')) {
            await insertPushEvent(tx, {
              kind: 'new_activity',
              dedupe_key: `new:${a.cmid}`,
              data_json: JSON.stringify({ cmid: a.cmid, courseId: course.id, name: a.name, modname: a.modname }),
              created_at: now,
            });
          }
        }
      }
      const removed = await deleteContentsNotIn(
        tx,
        course.id,
        state.activities.map((a) => a.cmid),
        state.sections.map((s) => s.id),
      );
      for (const cmid of removed) removedCmids.add(cmid);
      await setContentsSyncedAt(tx, course.id, now);
    });
  }
  return removedCmids;
}

/** Passo 8 de §6.11: lê até 30 tarefas (prazos primeiro) e grava o status. Devolve a página com erro, se houver. */
async function readAssignments(
  ctx: StepContext,
  input: { deadlines: DeadlineRow[]; assigns: ActivityRow[]; updatedAssigns: Set<number>; removedCmids: Set<number> },
): Promise<string | null> {
  const { db, moodle, now, call, check, names, pushActive } = ctx;
  const { deadlines, assigns, updatedAssigns, removedCmids } = input;
  const statusByCmid = new Map((await listAssignmentStatus(db)).map((s) => [s.cmid, s]));
  const fromDeadlines = deadlines
    .filter((d) => d.modname === 'assign' && d.cmid !== null && !removedCmids.has(d.cmid))
    .map((d) => d.cmid!);
  const others = [
    ...updatedAssigns,
    ...assigns
      .filter((a) => {
        const s = statusByCmid.get(a.cmid);
        return !s || s.checked_at < now - DAY;
      })
      .map((a) => a.cmid),
  ].filter((cmid) => !removedCmids.has(cmid));
  const ordered = [...new Set(fromDeadlines)];
  const rest = [...new Set(others)]
    .filter((cmid) => !ordered.includes(cmid))
    .sort((a, b) => (statusByCmid.get(a)?.checked_at ?? -1) - (statusByCmid.get(b)?.checked_at ?? -1) || a - b);
  const toRead = [...ordered, ...rest].slice(0, MAX_ASSIGN_READS);

  const reads: { cmid: number; view: AssignView }[] = [];
  let partialParseError: string | null = null;
  for (const cmid of toRead) {
    const page = await call(() => moodle.page(`/mod/assign/view.php?id=${cmid}`));
    try {
      reads.push({ cmid, view: await parseAssignView(page.text()) });
    } catch (err) {
      if (!(err instanceof ParseError)) throw err;
      partialParseError = err.page;
    }
  }
  check();
  const activityByCmid = new Map(assigns.map((a) => [a.cmid, a]));
  const deadlineByCmid = new Map(deadlines.filter((d) => d.cmid !== null).map((d) => [d.cmid!, d]));
  await db.transaction(async (tx) => {
    for (const { cmid, view } of reads) {
      const activity = activityByCmid.get(cmid);
      const deadline = deadlineByCmid.get(cmid);
      const courseId = activity?.course_id ?? deadline?.course_id ?? 0;
      const previous = await getAssignmentStatus(tx, cmid);
      const row: AssignmentStatusRow = {
        cmid,
        course_id: courseId,
        submission_status: view.submissionStatus,
        grading_status: view.gradingStatus,
        due_text: view.dueText,
        time_remaining_text: view.timeRemainingText,
        files_json: JSON.stringify(view.files),
        grade: view.grade,
        feedback_text: view.feedbackText,
        feedback_hash: view.feedbackHash,
        submitted: view.submitted ? 1 : 0,
        checked_at: now,
      };
      await upsertAssignmentStatus(tx, row);
      // Nota nova (add-push-notifications §6.3): o valor nunca entra no evento nem na chave.
      if (pushActive && previous && view.grade !== null && view.grade.trim() !== '' && view.grade !== previous.grade) {
        await insertPushEvent(tx, {
          kind: 'grade',
          dedupe_key: `grade:m:${cmid}:${now}`,
          data_json: JSON.stringify({ source: 'moodle', cmid, courseId, name: activity?.name ?? deadline?.name ?? '' }),
          created_at: now,
        });
      }
      if (previous && view.feedbackHash !== null && view.feedbackHash !== previous.feedback_hash) {
        await insertNotification(
          tx,
          feedbackNotification(
            {
              cmid,
              name: activity?.name ?? deadline?.name ?? '',
              url: activity?.url ?? deadline?.url ?? null,
              course_id: courseId,
              grade: view.grade,
              hash: view.feedbackHash,
            },
            names.get(courseId) ?? '',
            now,
          ),
        );
      }
    }
  });

  return partialParseError;
}
