// `pnpm smoke:live` (modo Fase 1): só auditoria, manual. Lê a credencial do chaveiro e roda o core
// contra o Moodle e o GURI reais, SOMENTE LEITURA. Imprime apenas contagens, booleanos e chaves de
// rótulo (allowlist em smoke-output.ts). Sai com código ≠ 0 se uma asserção da fase falhar.
import { fileURLToPath } from 'node:url';
import {
  firstNameFrom,
  GuriClient,
  isSameTerm,
  MoodleClient,
  parseActionEvents,
  parseAssignView,
  parseCourses,
  parseCourseState,
  parseNotifications,
  parseProfileName,
  termFromDate,
  termFromMoodle,
  type HttpClient,
} from '@faculdoug/core';
import { loadConfig, userAgent } from '../src/config';
import { CredentialStore, type Credential } from '../src/credentials';
import { ASSIGN_FIELDS, formatSmokeLine, type SmokeKey, type SmokeValue } from './smoke-output';

export const NO_CREDENTIAL_MESSAGE = 'Sem credencial no chaveiro. Faça login no app primeiro.';
const MAX_ASSIGN_READS = 30;

export interface SmokeOptions {
  credential: Credential | null;
  moodleBaseUrl: string;
  guriBaseUrl: string;
  print?: (line: string) => void;
  http?: { moodle?: HttpClient; guri?: HttpClient };
  /** Instante usado para o termo atual (padrão: agora). */
  now?: Date;
}

interface MoodleCounts {
  coursesAll: number;
  coursesCurrent: number;
  deadlines: number;
  notifications: number;
  contentsWithSections: number;
  assignRead: number;
  assignWithStatus: number;
  matched: Record<(typeof ASSIGN_FIELDS)[number], number>;
  firstNameFound: boolean;
}

/** Só leituras: AJAX de consulta e GET de páginas. Nenhum POST além do login. */
async function readMoodle(moodle: MoodleClient, now: Date): Promise<MoodleCounts> {
  const call = <T>(fn: () => Promise<T>) => moodle.withSession(fn);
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
  const term = termFromDate(now);
  const current = courses.filter((c) => isSameTerm(termFromMoodle(c), term));
  const nowSec = Math.floor(now.getTime() / 1000);
  const deadlines = parseActionEvents(
    await call(() => moodle.ajax('core_calendar_get_action_events_by_timesort', { timesortfrom: nowSec - 7 * 86400, limitnum: 50 })),
  );
  const notifications = parseNotifications(
    await call(() =>
      moodle.ajax('message_popup_get_popup_notifications', { useridto: moodle.currentSession?.userId ?? 0, limit: 50, offset: 0 }),
    ),
  );
  let contentsWithSections = 0;
  const assignCmids: number[] = [];
  for (const c of current) {
    const state = parseCourseState(await call(() => moodle.ajax<string>('core_courseformat_get_state', { courseid: c.id })));
    if (state.sections.length > 0) contentsWithSections++;
    for (const a of state.activities) if (a.modname === 'assign') assignCmids.push(a.cmid);
  }
  const matched = Object.fromEntries(ASSIGN_FIELDS.map((f) => [f, 0])) as MoodleCounts['matched'];
  let assignRead = 0;
  let assignWithStatus = 0;
  for (const cmid of assignCmids.slice(0, MAX_ASSIGN_READS)) {
    const page = await call(() => moodle.page(`/mod/assign/view.php?id=${cmid}`));
    const view = await parseAssignView(page.text()).catch(() => null);
    if (!view) continue;
    assignRead++;
    if (view.submissionStatus !== null) assignWithStatus++;
    for (const f of view.matchedLabels) matched[f]++;
  }
  const profile = await call(() => moodle.page('/user/profile.php'));
  const full = parseProfileName(profile.text());
  return {
    coursesAll: courses.length,
    coursesCurrent: current.length,
    deadlines: deadlines.length,
    notifications: notifications.length,
    contentsWithSections,
    assignRead,
    assignWithStatus,
    matched,
    firstNameFound: full !== null && firstNameFrom(full) !== null,
  };
}

/** Devolve o código de saída: 0 se as asserções da fase passarem, 1 se alguma falhar, 2 sem credencial. */
export async function runSmoke(opts: SmokeOptions): Promise<number> {
  const print = opts.print ?? ((line: string) => console.log(line));
  if (!opts.credential) {
    print(NO_CREDENTIAL_MESSAGE);
    return 2;
  }
  const { username, password } = opts.credential;
  const emit = (key: SmokeKey, value: SmokeValue) => print(formatSmokeLine(key, value));

  const moodle = new MoodleClient({ baseUrl: opts.moodleBaseUrl, userAgent: userAgent(), http: opts.http?.moodle });
  const guri = new GuriClient({ baseUrl: opts.guriBaseUrl, userAgent: userAgent(), http: opts.http?.guri });

  const moodleOk = await moodle.login(username, password).then(
    () => true,
    () => false,
  );
  emit('moodle.login', moodleOk ? 'ok' : 'fail');

  let counts: MoodleCounts | null = null;
  if (moodleOk) {
    counts = await readMoodle(moodle, opts.now ?? new Date()).catch(() => null);
    if (counts) {
      emit('moodle.courses.all', counts.coursesAll);
      emit('moodle.courses.current', counts.coursesCurrent);
      emit('moodle.deadlines', counts.deadlines);
      emit('moodle.notifications', counts.notifications);
      emit('moodle.contents.current_with_sections', counts.contentsWithSections);
      emit('moodle.assign.read', counts.assignRead);
      emit('moodle.assign.with_submission_status', counts.assignWithStatus);
      for (const f of ASSIGN_FIELDS) emit(`moodle.assign.matchedLabels.${f}`, counts.matched[f]);
      emit('moodle.firstName.found', counts.firstNameFound);
    }
  }

  const guriOk = await guri.login(username, password).then(
    () => true,
    () => false,
  );
  emit('guri.login', guriOk ? 'ok' : 'fail');

  const phaseOk =
    counts !== null &&
    counts.coursesCurrent >= 1 &&
    counts.coursesAll >= counts.coursesCurrent &&
    counts.contentsWithSections === counts.coursesCurrent &&
    (counts.assignRead === 0 || counts.assignWithStatus >= 1) &&
    counts.firstNameFound;
  // Fase 1: o código de saída vem só das asserções de AC1.1; guri.login é informativo.
  return moodleOk && phaseOk ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const config = loadConfig();
  const store = new CredentialStore('keyring');
  const credential = store.keyring === 'available' ? store.load() : null;
  process.exit(await runSmoke({ credential, moodleBaseUrl: config.moodleBaseUrl, guriBaseUrl: config.guriBaseUrl }));
}
