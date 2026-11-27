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
interface EventFixture {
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
  const events = json<EventFixture[]>('action-events.json')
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
