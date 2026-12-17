// Respostas do Moodle do mock, montadas a partir das fixtures fictícias de fixtures/moodle/.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MockState } from './scenarios';
import { savedFiles, statusActionsHtml, submissionStatusOverride } from './submission-data';

const dir = fileURLToPath(new URL('../fixtures/moodle/', import.meta.url));
const read = (name: string) => readFileSync(dir + name, 'utf8');
const json = <T>(name: string): T => JSON.parse(read(name)) as T;
const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface CourseFixture {
  id: number;
  shortname: string;
  fullname: string;
  coursecategory: string;
  startdate: number;
  enddate: number;
}
export interface EventFixture {
  id: number;
  courseid: number;
  cmid: number;
  instance: number;
  name: string;
  modulename: string;
  offsetSeconds: number;
}
interface NotificationFixture {
  id: number;
  subject: string;
  smallmessage: string;
  contexturl: string;
  component: string;
  eventtype: string;
  ageSeconds: number;
  read: boolean;
}
interface SectionFixture {
  id: string;
  section: number;
  number: number;
  title: string;
  visible: boolean;
}
interface CmFixture {
  id: string;
  name: string;
  sectionid: string;
  module: string;
  uservisible: boolean;
}
interface AssignFixture {
  submissionStatus: string;
  gradingStatus: string;
  dueText?: string;
  dueOffsetSeconds?: number;
  files: string[];
  grade: string | null;
  feedback: string | null;
}

/** Tarefa nova do cenário `new-activity` (Cálculo Numérico, seção Interpolação). */
export const NEW_ACTIVITY_CM: CmFixture = {
  id: '5029',
  name: 'Trabalho Final',
  sectionid: '1202',
  module: 'assign',
  uservisible: true,
};
export const NEW_ACTIVITY_COURSE = 102;
/** Tarefa que ganha feedback no cenário `feedback`. */
export const FEEDBACK_CMID = 5013;
export const FEEDBACK_GRADE = '9,0 / 10,0';
export const FEEDBACK_TEXT = 'Relatório bem estruturado.';
/** Cadeira que recebe as tarefas extras de `state.moodle.bulkAssigns`. */
export const BULK_COURSE = 101;
export const BULK_FIRST_CMID = 6000;

const nowSec = (state: MockState) => Math.floor((state.clockNow ?? Date.now()) / 1000);

function formatDue(sec: number): string {
  return new Date(sec * 1000).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function coursesData(wwwroot: string) {
  const courses = json<CourseFixture[]>('courses.json').map((c) => ({
    id: c.id,
    fullname: c.fullname,
    shortname: c.shortname,
    idnumber: '',
    summary: '',
    summaryformat: 1,
    startdate: c.startdate,
    enddate: c.enddate,
    visible: true,
    showactivitydates: true,
    showcompletionconditions: null,
    pdfexportfont: '',
    fullnamedisplay: c.fullname,
    viewurl: `${wwwroot}/course/view.php?id=${c.id}`,
    courseimage: '',
    progress: 0,
    hasprogress: false,
    isfavourite: false,
    hidden: false,
    showshortname: false,
    coursecategory: c.coursecategory,
  }));
  return { courses, nextoffset: courses.length };
}

export function actionEventsData(state: MockState, wwwroot: string, args: { timesortfrom?: number; limitnum?: number }) {
  const now = nowSec(state);
  const courses = new Map(json<CourseFixture[]>('courses.json').map((c) => [c.id, c]));
  const events = [...json<EventFixture[]>('action-events.json'), ...state.moodle.extraEvents]
    .filter((e) => !state.moodle.hiddenEvents.has(e.id))
    .map((e) => {
      const timesort = now + e.offsetSeconds;
      return {
        id: e.id,
        name: e.name,
        description: '',
        location: '',
        component: `mod_${e.modulename}`,
        modulename: e.modulename,
        instance: e.instance,
        eventtype: 'due',
        timestart: timesort,
        timesort,
        timeduration: 0,
        overdue: timesort < now,
        course: { id: e.courseid, shortname: courses.get(e.courseid)?.shortname ?? '' },
        action: { name: 'Adicionar envio', url: `${wwwroot}/mod/${e.modulename}/view.php?id=${e.cmid}&action=editsubmission`, itemcount: 1, actionable: true, showitemcount: false },
        url: `${wwwroot}/mod/${e.modulename}/view.php?id=${e.cmid}`,
      };
    })
    .filter((e) => args.timesortfrom === undefined || e.timesort >= args.timesortfrom)
    .sort((a, b) => a.timesort - b.timesort)
    .slice(0, args.limitnum ?? 50);
  return { events, firstid: events[0]?.id ?? 0, lastid: events.at(-1)?.id ?? 0 };
}

export function popupNotificationsData(state: MockState, wwwroot: string) {
  const now = nowSec(state);
  const notifications = json<NotificationFixture[]>('notifications.json').map((n) => ({
    id: n.id,
    useridfrom: 3,
    useridto: 2,
    subject: n.subject,
    shortenedsubject: n.subject,
    text: n.smallmessage,
    fullmessage: n.smallmessage,
    fullmessageformat: 0,
    fullmessagehtml: n.smallmessage,
    smallmessage: n.smallmessage,
    contexturl: n.contexturl.replace('{{wwwroot}}', wwwroot),
    contexturlname: n.subject,
    timecreated: now - n.ageSeconds,
    timecreatedpretty: '',
    timeread: n.read ? now : null,
    read: n.read,
    deleted: false,
    iconurl: '',
    component: n.component,
    eventtype: n.eventtype,
    customdata: '{}',
  }));
  return { notifications, unreadcount: notifications.filter((n) => !n.read).length };
}

function courseCms(state: MockState, courseid: number): CmFixture[] {
  const all = json<Record<string, { cm: CmFixture[] }>>('course-state.json');
  const cms = [...(all[String(courseid)]?.cm ?? [])];
  if (courseid === NEW_ACTIVITY_COURSE && state.moodle.newActivity) cms.push(NEW_ACTIVITY_CM);
  if (courseid === BOARD_COURSE) cms.push(...boardCms(state));
  if (courseid === BULK_COURSE) {
    for (let i = 0; i < state.moodle.bulkAssigns; i++) {
      cms.push({ id: String(BULK_FIRST_CMID + i), name: `Exercício ${i + 1}`, sectionid: '1103', module: 'assign', uservisible: true });
    }
  }
  return cms.filter((cm) => !state.moodle.removedCms.has(Number(cm.id)));
}

/** `core_courseformat_get_state`: `data` é uma string JSON, como no Moodle real. */
export function courseStateData(state: MockState, wwwroot: string, courseid: number): string | null {
  const all = json<Record<string, { section: SectionFixture[] }>>('course-state.json');
  const sections = all[String(courseid)]?.section;
  if (!sections) return null;
  if (courseid === BOARD_COURSE && state.moodle.boardCourse.emptyState) {
    return JSON.stringify({ course: { id: String(courseid), numsections: 0, editmode: false }, section: [], cm: [] });
  }
  const cms = courseCms(state, courseid);
  return JSON.stringify({
    course: { id: String(courseid), numsections: sections.length - 1, editmode: false },
    section: sections.map((s) => ({ ...s, cmlist: cms.filter((cm) => cm.sectionid === s.id).map((cm) => cm.id) })),
    cm: cms.map((cm) => ({
      ...cm,
      sectionnumber: sections.find((s) => s.id === cm.sectionid)?.number ?? 0,
      url: cm.module === 'label' ? undefined : `${wwwroot}/mod/${cm.module}/view.php?id=${cm.id}`,
      visible: true,
      stealth: false,
    })),
  });
}

export function updatesSinceData(state: MockState, courseid: number) {
  const instances =
    state.moodle.feedback && courseid === BULK_COURSE
      ? [{ contextlevel: 'module', id: FEEDBACK_CMID, updates: [{ name: 'grades', timeupdated: nowSec(state), itemids: [1] }, { name: 'feedbacks', timeupdated: nowSec(state), itemids: [1] }] }]
      : [];
  return { instances, warnings: [] };
}

function assignFixture(state: MockState, cmid: number): (AssignFixture & { name: string }) | null {
  const cm = [...courseCms(state, 101), ...courseCms(state, 102), ...courseCms(state, 103), ...courseCms(state, 104)].find(
    (c) => Number(c.id) === cmid && c.module === 'assign',
  );
  if (!cm) return null;
  const base = json<Record<string, AssignFixture>>('assigns.json')[String(cmid)] ?? {
    submissionStatus: 'Nenhum envio foi feito ainda',
    gradingStatus: 'Não há notas',
    dueText: 'segunda-feira, 14 dez. 2026, 23:59',
    files: [],
    grade: null,
    feedback: null,
  };
  if (cmid === FEEDBACK_CMID && state.moodle.feedback) {
    return { ...base, name: cm.name, gradingStatus: 'Avaliado', grade: FEEDBACK_GRADE, feedback: FEEDBACK_TEXT };
  }
  const files = savedFiles(state, cmid, base.files);
  if (state.moodle.submittedCms.has(cmid)) return { ...base, files, name: cm.name, submissionStatus: 'Enviado para avaliação' };
  return { ...base, files, name: cm.name, submissionStatus: submissionStatusOverride(state, cmid) ?? base.submissionStatus };
}

/** HTML de `/mod/assign/view.php?id=<cmid>`, ou `null` se o cmid não é uma tarefa visível. */
export function assignViewHtml(state: MockState, cmid: number, wwwroot = ''): string | null {
  const board = boardAssign(state, cmid);
  if (board) return state.moodle.boardCourse.removed.has(cmid) ? null : boardAssignViewHtml(state, board, wwwroot);
  const a = assignFixture(state, cmid);
  if (!a) return null;
  const now = nowSec(state);
  const due = a.dueOffsetSeconds !== undefined ? now + a.dueOffsetSeconds : null;
  const remaining =
    due !== null
      ? `${Math.floor((due - now) / 86400)} dias ${Math.floor(((due - now) % 86400) / 3600)} horas`
      : a.submissionStatus.startsWith('Enviado')
        ? 'A tarefa foi enviada antes do prazo'
        : 'O prazo terminou';
  const feedback =
    a.grade !== null || a.feedback !== null
      ? fill(read('assign-feedback.html'), { grade: escapeHtml(a.grade ?? ''), feedbackText: escapeHtml(a.feedback ?? '') })
      : '';
  return fill(read('assign-view.html'), {
    name: escapeHtml(a.name),
    submissionStatus: escapeHtml(a.submissionStatus),
    gradingStatus: escapeHtml(a.gradingStatus),
    dueText: escapeHtml(due !== null ? formatDue(due) : (a.dueText ?? '')),
    timeRemaining: escapeHtml(remaining),
    files: a.files.map((f) => `<div><a target="_blank" href="#">${escapeHtml(f)}</a></div>`).join(''),
    feedback,
    actions: statusActionsHtml(state, wwwroot, cmid),
  });
}

/** Fixture com a data em `activity-dates` e sem linha de data na tabela (como no Moodle real). */
export const ASSIGN_VIEW_DATES_FIXTURE = fileURLToPath(new URL('../fixtures/moodle/assign-view-dates.html', import.meta.url));

/** Fixture com rótulos em inglês, só para o teste do parser. */
export const ASSIGN_VIEW_EN_FIXTURE = fileURLToPath(new URL('../fixtures/moodle/assign-view-en.html', import.meta.url));

// ---------- Quadro de tarefas (add-task-board §9.1) ----------

/** Cadeira do semestre atual que recebe as atividades fictícias do quadro (sem evento de calendário). */
export const BOARD_COURSE = 104;
const BOARD_SECTION = '1401';
/** Questionário que `board-remove` tira do `get_state`. */
export const BOARD_REMOVE_CMID = 5111;
/** Tarefa que `board-hide` deixa com `uservisible: false`. */
export const BOARD_HIDE_CMID = 5108;
/** Tarefa no prazo que `board-submit` marca como entregue. */
export const BOARD_SUBMIT_CMID = 5101;
/** Tarefa vencida que `board-submit` marca como entregue com atraso. */
export const BOARD_LATE_SUBMIT_CMID = 5104;
/** Tarefa entregue que `board-reopen` volta a "Nenhum envio". */
export const BOARD_REOPEN_CMID = 5102;
/** Tarefa vencida e encerrada cujo prazo `board-due-moved` passa para daqui a 7 dias. */
export const BOARD_DUE_MOVED_CMID = 5105;
/** Tarefa sem envio online que `board-grade` avalia. */
export const BOARD_GRADE_CMID = 5106;

export interface BoardAssign {
  cmid: number;
  name: string;
  /** Segundos a partir de agora; `null` = sem prazo. */
  dueOffset: number | null;
  online: boolean;
  submitted: boolean;
  /** `latesubmission` na célula de "Tempo restante". */
  late: boolean;
  /** Botão "Adicionar envio" na página. */
  accepts: boolean;
  grade: string | null;
  opened: boolean;
  /** Texto do professor com link, imagem, tabela e um anexo. */
  intro: boolean;
}

export type QuizAttemptState = 'Finalizada' | 'Nunca enviadas' | 'Em progresso';

export interface BoardQuiz {
  cmid: number;
  name: string;
  closeOffset: number | null;
  attempts: QuizAttemptState[];
  /** Texto da coluna NOTA do índice ('' = vazio). */
  indexGrade: string;
  /** Caixa `#feedback` com a nota final. */
  feedback: boolean;
}

export interface BoardCourseState {
  assigns: BoardAssign[];
  quizzes: BoardQuiz[];
  removed: Set<number>;
  hidden: Set<number>;
  /** `board-empty-state`: o `get_state` da cadeira volta sem seções. */
  emptyState: boolean;
  /** `board-overview-broken`: a visão geral da cadeira vem sem tabela e sem `body#page-course-overview`. */
  overviewBroken: boolean;
}

const DAY_S = 86400;

export function createBoardCourse(): BoardCourseState {
  const a = (cmid: number, name: string, dueOffset: number | null, more: Partial<BoardAssign> = {}): BoardAssign => ({
    cmid,
    name,
    dueOffset,
    online: true,
    submitted: false,
    late: false,
    accepts: true,
    grade: null,
    opened: true,
    intro: false,
    ...more,
  });
  const q = (cmid: number, name: string, closeOffset: number | null, more: Partial<BoardQuiz> = {}): BoardQuiz => ({
    cmid,
    name,
    closeOffset,
    attempts: [],
    indexGrade: '',
    feedback: false,
    ...more,
  });
  return {
    assigns: [
      a(5101, 'Relatório de Sprint', 3 * DAY_S, { intro: true }),
      a(5102, 'Diagrama de Classes', -2 * DAY_S, { submitted: true, accepts: false }),
      a(5103, 'Plano de Testes', -5 * DAY_S, { submitted: true, late: true, accepts: false }),
      a(5104, 'Revisão de Código', -1 * DAY_S),
      a(5105, 'Ata de Reunião', -3 * DAY_S, { accepts: false }),
      a(5106, 'Apresentação Oral', 5 * DAY_S, { online: false, accepts: false, opened: false }),
      a(5107, 'Seminário de Arquitetura', -10 * DAY_S, { online: false, accepts: false, grade: '9,50' }),
      a(5108, 'Diário de Bordo', null),
    ],
    quizzes: [
      q(5111, 'Quiz de Requisitos', 2 * DAY_S),
      q(5112, 'Quiz de UML', -3 * DAY_S, { attempts: ['Finalizada'], indexGrade: '8,50/10,00', feedback: true }),
      q(5113, 'Quiz de Testes', -1 * DAY_S, { attempts: ['Finalizada'], indexGrade: 'Ainda não avaliado', feedback: true }),
      q(5114, 'Quiz de Processos', 4 * DAY_S, { attempts: ['Nunca enviadas'], feedback: true }),
      q(5115, 'Quiz de Métricas', null, { attempts: ['Em progresso'] }),
    ],
    removed: new Set(),
    hidden: new Set(),
    emptyState: false,
    overviewBroken: false,
  };
}

/** Data no formato do Moodle real: "sexta-feira, 11 dez. 2026, 11:40" (hora de São Paulo). */
export function moodleDate(sec: number): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(sec * 1000))
      .map((p) => [p.type, p.value]),
  );
  const month = parts.month!.endsWith('.') ? parts.month : `${parts.month}.`;
  return `${parts.weekday}, ${parts.day} ${month} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

function boardCms(state: MockState): CmFixture[] {
  const b = state.moodle.boardCourse;
  return [
    ...b.assigns.map((x) => ({ id: String(x.cmid), name: x.name, sectionid: BOARD_SECTION, module: 'assign', uservisible: !b.hidden.has(x.cmid) })),
    ...b.quizzes.map((x) => ({ id: String(x.cmid), name: x.name, sectionid: BOARD_SECTION, module: 'quiz', uservisible: !b.hidden.has(x.cmid) })),
  ].filter((cm) => !b.removed.has(Number(cm.id)));
}

const boardAssign = (state: MockState, cmid: number) => state.moodle.boardCourse.assigns.find((a) => a.cmid === cmid) ?? null;
const boardQuiz = (state: MockState, cmid: number) => state.moodle.boardCourse.quizzes.find((q) => q.cmid === cmid) ?? null;

function boardIntroHtml(wwwroot: string): string {
  return `<div id="intro" class="box py-3 generalbox boxaligncenter activity-description"><div class="no-overflow">
<h4>Orientações</h4>
<p>Entregue o relatório seguindo <a href="https://exemplo.invalid/guia">o guia da disciplina</a> e não use <a href="javascript:alert(1)">este atalho</a>.</p>
<ul><li>Capa e sumário</li><li>Resultados da sprint</li></ul>
<p><img src="${wwwroot}/pluginfile.php/1/mod_assign/intro/figura.png" alt="figura"></p>
<table><tr><td>Item</td><td>Peso</td></tr><tr><td>Relatório</td><td>60%</td></tr></table>
</div>
<div id="assign_files_tree_1"><ul><li><div class="fileuploadsubmission"><a href="${wwwroot}/pluginfile.php/1/mod_assign/introattachment/0/modelo-relatorio.pdf?forcedownload=1">modelo-relatorio.pdf</a></div></li></ul></div>
</div>`;
}

function boardAssignViewHtml(state: MockState, a: BoardAssign, wwwroot: string): string {
  const now = nowSec(state);
  const due = a.dueOffset === null ? null : now + a.dueOffset;
  const dates = [
    a.opened ? `<div><strong>Aberto:</strong> ${moodleDate(now - 20 * DAY_S)}</div>` : '',
    due !== null ? `<div><strong>Vencimento:</strong> ${moodleDate(due)}</div>` : '',
  ].join('');
  const header = `<div class="activity-header" data-for="page-activity-header"><div data-region="activity-dates" class="activity-dates">${dates}</div>${
    a.intro ? boardIntroHtml(wwwroot) : ''
  }</div>`;
  let remaining = '-';
  let remainingClass = '';
  if (a.submitted) {
    remainingClass = a.late ? 'latesubmission ' : 'earlysubmission ';
    remaining = a.late ? 'A tarefa foi enviada 1 dia 2 horas atrasado' : 'A tarefa foi enviada 2 dias 3 horas adiantado';
  } else if (a.online && due !== null && due < now) {
    remainingClass = 'overdue ';
    remaining = 'A tarefa está atrasada há: 1 dia 4 horas';
  } else if (due !== null && due >= now) {
    remaining = `${Math.floor((due - now) / DAY_S)} dias ${Math.floor(((due - now) % DAY_S) / 3600)} horas`;
  }
  const status = !a.online ? 'Esta tarefa não requer o envio online' : a.submitted ? 'Enviado para avaliação' : 'Nenhum envio foi feito ainda';
  const addButton =
    a.online && !a.submitted && a.accepts
      ? `<div class="singlebutton"><form method="get" action="${wwwroot}/mod/assign/view.php"><input type="hidden" name="id" value="${a.cmid}"><input type="hidden" name="action" value="editsubmission"><button type="submit" class="btn btn-primary">Adicionar envio</button></form></div>`
      : '';
  return fill(read('assign-view.html'), {
    name: escapeHtml(a.name),
    header,
    submissionStatus: status,
    statusClass: a.submitted ? 'submissionstatussubmitted ' : '',
    gradingStatus: a.grade !== null ? 'Avaliado' : 'Não há notas',
    dueText: '',
    timeRemaining: remaining,
    remainingClass,
    files: '',
    feedback: a.grade !== null ? fill(read('assign-feedback.html'), { grade: escapeHtml(`${a.grade} / 10,00`), feedbackText: '' }) : '',
    actions: '',
    addButton,
  });
}

/** Linha da visão geral de uma tarefa: prazo, status e nota. */
function overviewRow(state: MockState, cmid: number): { name: string; due: string; status: string; grade: string } | null {
  const now = nowSec(state);
  const b = boardAssign(state, cmid);
  if (b) {
    return {
      name: b.name,
      due: b.dueOffset === null ? '-' : moodleDate(now + b.dueOffset),
      status: !b.online ? '-' : b.submitted ? 'Enviado para avaliação' : 'Nenhum envio',
      grade: b.grade ?? '',
    };
  }
  const a = assignFixture(state, cmid);
  if (!a) return null;
  const due = a.dueOffsetSeconds !== undefined ? moodleDate(now + a.dueOffsetSeconds) : (a.dueText ?? '-');
  const status = a.submissionStatus.startsWith('Nenhum') ? 'Nenhum envio' : a.submissionStatus;
  return { name: a.name, due, status, grade: a.grade?.split('/')[0]?.trim() ?? '' };
}

/** `/moodle/course/overview.php?id=<curso>`: "Visão geral das atividades" com a tabela de tarefas. */
export function courseOverviewHtml(state: MockState, courseid: number, wwwroot: string): string {
  const tpl = read('course-overview.html');
  if (courseid === BOARD_COURSE && state.moodle.boardCourse.overviewBroken) return fill(tpl, { bodyId: 'page-site-index', table: '<p>Página nova</p>' });
  const rows = courseCms(state, courseid)
    .filter((cm) => cm.module === 'assign')
    .map((cm) => ({ cmid: Number(cm.id), row: overviewRow(state, Number(cm.id)) }))
    .filter((r): r is { cmid: number; row: NonNullable<ReturnType<typeof overviewRow>> } => r.row !== null);
  if (rows.length === 0) return fill(tpl, { bodyId: 'page-course-overview', table: '' });
  const withGrade = rows.some((r) => r.row.grade !== '');
  const th = (t: string) => `<th class="header text-start" scope="col">${t}</th>`;
  const head = `<tr>${th('Nome')}${th('Data de entrega')}${th('Status de envio')}${withGrade ? th('Nota') : ''}</tr>`;
  const body = rows
    .map(
      ({ cmid, row }) =>
        `<tr><td class="text-start"><a href="${wwwroot}/mod/assign/view.php?id=${cmid}">${escapeHtml(row.name)}</a></td><td class="text-start">${escapeHtml(row.due)}</td><td class="text-start">${escapeHtml(row.status)}</td>${
          withGrade ? `<td>${escapeHtml(row.grade)}</td>` : ''
        }</tr>`,
    )
    .join('\n');
  return fill(tpl, {
    bodyId: 'page-course-overview',
    table: `<table class="course-overview-table boxaligncenter table w-100 d-block d-md-table"><thead>${head}</thead><tbody>${body}</tbody></table>`,
  });
}

const DEFAULT_QUIZ: Omit<BoardQuiz, 'cmid' | 'name'> = { closeOffset: null, attempts: [], indexGrade: '', feedback: false };

function quizOf(state: MockState, cmid: number): BoardQuiz | null {
  const b = boardQuiz(state, cmid);
  if (b) return b;
  for (const id of [101, 102, 103, 104]) {
    const cm = courseCms(state, id).find((c) => Number(c.id) === cmid && c.module === 'quiz');
    if (cm) return { cmid, name: cm.name, ...DEFAULT_QUIZ };
  }
  return null;
}

/** `/moodle/mod/quiz/index.php?id=<curso>`: links relativos, como no Moodle real. */
export function quizIndexHtml(state: MockState, courseid: number): string {
  const now = nowSec(state);
  const rows = courseCms(state, courseid)
    .filter((cm) => cm.module === 'quiz')
    .map((cm) => quizOf(state, Number(cm.id)))
    .filter((q): q is BoardQuiz => q !== null)
    .map(
      (q) =>
        `<tr><td class="cell c0">Tópico 1</td><td class="cell c1"><a href="view.php?id=${q.cmid}">${escapeHtml(q.name)}</a></td><td class="cell c2">${
          q.closeOffset === null ? 'Sem data de fechamento' : moodleDate(now + q.closeOffset)
        }</td><td class="cell c3 lastcol">${escapeHtml(q.indexGrade)}</td></tr>`,
    );
  if (rows.length === 0) {
    return `<!DOCTYPE html><html lang="pt-br"><body id="page-mod-quiz-index"><div id="region-main"><div class="box generalbox"><p>Não há Questionários</p></div></div></body></html>`;
  }
  return fill(read('quiz-index.html'), { rows: rows.join('\n') });
}

/** `/moodle/mod/quiz/view.php?id=<cmid>`, ou `null` se não é um questionário visível. */
export function quizViewHtml(state: MockState, cmid: number, wwwroot: string): string | null {
  const q = quizOf(state, cmid);
  if (!q || (boardQuiz(state, cmid) && state.moodle.boardCourse.removed.has(cmid))) return null;
  const now = nowSec(state);
  const dates =
    q.closeOffset === null
      ? ''
      : q.closeOffset < 0
        ? `<div><strong>Aberto:</strong> ${moodleDate(now - 20 * DAY_S)}</div><div><strong>Fechado:</strong> ${moodleDate(now + q.closeOffset)}</div>`
        : `<div><strong>Abre:</strong> ${moodleDate(now - DAY_S)}</div><div><strong>Fecha:</strong> ${moodleDate(now + q.closeOffset)}</div>`;
  const card = (state: QuizAttemptState, n: number) => `<li class="col"><div class="card h-100">
<div class="card-header py-2 border-bottom-0"><h4 class="card-title my-0">Tentativa ${n}</h4></div>
<table class="generaltable generalbox quizreviewsummary mb-0"><caption class="visually-hidden">Resumo da tentativa ${n}</caption><tbody>
<tr><th class="cell" scope="row">Situação</th><td class="cell">${state}</td></tr>
<tr><th class="cell" scope="row">Iniciado</th><td class="cell">${moodleDate(now - 4 * DAY_S)}</td></tr>
<tr><th class="cell" scope="row">Nota</th><td class="cell">Ainda não avaliado</td></tr>
</tbody></table>
<div class="card-body py-2"><div><a href="#">Revisão</a></div></div>
</div></li>`;
  const attempts =
    q.attempts.length === 0 ? '' : `<h3>Suas tentativas</h3><ul class="list-unstyled row">${q.attempts.map((s, i) => card(s, i + 1)).join('')}</ul>`;
  const grade = /^\d/.test(q.indexGrade) ? q.indexGrade : 'Ainda não avaliado/10,00';
  return fill(read('quiz-view.html'), {
    name: escapeHtml(q.name),
    dates,
    intro: '',
    attempts,
    feedback: q.feedback ? `<div id="feedback" class="box py-3 generalbox"><h3>A sua nota final neste questionário é ${escapeHtml(grade)}.</h3></div>` : '',
    wwwroot,
  });
}

/** Fixture com tabela escrita pelo aluno dentro do "Texto online", só para o teste do parser (§5.3). */
export const ASSIGN_VIEW_NESTED_FIXTURE = fileURLToPath(new URL('../fixtures/moodle/assign-view-nested.html', import.meta.url));
