// `pnpm smoke:live -- --user <matrícula> [--key-stdin]`: só auditoria, manual. Lê as sessões salvas do aluno
// (`users/<id>/vault/unipampa-sessions.enc`, design §15 da change add-multi-user-sessions) e roda o core contra o Moodle
// e o GURI reais, SOMENTE LEITURA, sem senha. Com `--key-stdin`, a chave mestra vem da entrada padrão; senão de
// `FACULDOUG_MASTER_KEY_FILE`. Imprime apenas contagens, booleanos e chaves de rótulo (allowlist em smoke-output.ts).
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  autoLinks,
  createFetchHttpClient,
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
  parseCurrentTerm,
  parseDiary,
  parseDiaryList,
  parseHours,
  termFromDate,
  termFromMoodle,
  withThrottle,
  type HttpClient,
  type TermValue,
} from '@faculdoug/core';
import { loadConfig, userAgent } from '../src/config';
import { SESSIONS_ENTRY, SessionStore, type UnipampaSessions } from '../src/credentials';
import { createVault } from '../src/file-vault';
import { deriveKey, readMasterKeyForCli } from '../src/master-key';
import { proxiedFetch } from '../src/moodle-proxy';
import { openRegistry } from '../src/registry/db';
import { findUserByMatricula } from '../src/registry/users';
import {
  ASSIGN_FIELDS,
  formatSmokeLine,
  formatSubmissionFormLine,
  type SmokeKey,
  type SmokeValue,
  type SubmissionFormKey,
} from './smoke-output';
import { probeStatusPage, probeSubmissionForm } from './submission-form-probe';

export const NO_SESSION_MESSAGE = 'Sem sessão salva. Entre no app primeiro.';
const MAX_ASSIGN_READS = 30;

export interface SmokeOptions {
  sessions: UnipampaSessions | null;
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
  current: { id: number; shortname: string; fullname: string }[];
}

/** Cada página é lida à parte: `null` quando a leitura dela falhou, e só as chaves dela somem. */
interface GuriCounts {
  term: TermValue | null;
  list: {
    classesAll: number;
    current: { planoId: number; name: string }[];
    diaryParsed: number;
    countMismatch: number;
  } | null;
  hoursGroups: number | null;
}

/** Só GETs de leitura no GURI (o login é o único POST). */
async function readGuri(guri: GuriClient, now: Date): Promise<GuriCounts> {
  const term = await guri
    .page('/pta/painel/meusHorarios/')
    .then((p) => parseCurrentTerm(p.html))
    .catch(() => null);
  const ref = term ?? termFromDate(now);
  let list: GuriCounts['list'] = null;
  try {
    const all = parseDiaryList((await guri.page('/pta/diario/')).html);
    const current = all.filter((c) => isSameTerm(c.term, ref));
    let diaryParsed = 0;
    let countMismatch = 0;
    for (const c of current) {
      try {
        const d = parseDiary((await guri.page(`/pta/diario/visualizar/${c.planoId}`)).html);
        diaryParsed++;
        if (d.warnings.includes('count_mismatch')) countMismatch++;
      } catch {
        // estrutura não reconhecida: não conta como lido
      }
    }
    list = { classesAll: all.length, current: current.map((c) => ({ planoId: c.planoId, name: c.name })), diaryParsed, countMismatch };
  } catch {
    list = null;
  }
  const hoursGroups = await guri
    .page('/pta/aproveitamento')
    .then((p) => parseHours(p.html).groups.length)
    .catch(() => null);
  return { term, list, hoursGroups };
}

/** Só leituras: AJAX de consulta e GET de páginas. Nenhum POST além do login. */
async function readMoodle(moodle: MoodleClient, now: Date, term: TermValue): Promise<MoodleCounts> {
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
    current: current.map((c) => ({ id: c.id, shortname: c.shortname, fullname: c.fullname })),
  };
}

/** Devolve o código de saída: 0 se as asserções da fase passarem, 1 se alguma falhar, 2 sem sessão salva. */
export async function runSmoke(opts: SmokeOptions): Promise<number> {
  const print = opts.print ?? ((line: string) => console.log(line));
  if (!opts.sessions) {
    print(NO_SESSION_MESSAGE);
    return 2;
  }
  const emit = (key: SmokeKey, value: SmokeValue) => print(formatSmokeLine(key, value));

  const moodle = new MoodleClient({ baseUrl: opts.moodleBaseUrl, userAgent: userAgent(), http: opts.http?.moodle });
  const guri = new GuriClient({ baseUrl: opts.guriBaseUrl, userAgent: userAgent(), http: opts.http?.guri });

  // O GURI vem primeiro: o termo atual dele define as cadeiras atuais do Moodle (Fase 2).
  const now = opts.now ?? new Date();
  let guriOk = false;
  if (opts.sessions.guri !== null) {
    guriOk = await guri.restore(opts.sessions.guri).then(
      () => true,
      () => false,
    );
  }
  let guriCounts: GuriCounts | null = null;
  if (guriOk) {
    try {
      guriCounts = await readGuri(guri, now);
    } catch {
      guriCounts = null;
      guriOk = false;
    }
  }
  const term = guriCounts?.term ?? termFromDate(now);

  const moodleOk =
    opts.sessions.moodle !== null &&
    (await moodle.http
      .importCookies(opts.sessions.moodle)
      .then(() => moodle.restore())
      .then(
        () => true,
        () => false,
      ));
  emit('moodle.session', moodleOk ? 'ok' : 'fail');

  let counts: MoodleCounts | null = null;
  if (moodleOk) {
    counts = await readMoodle(moodle, now, term).catch(() => null);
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

  emit('guri.session', guriOk ? 'ok' : 'fail');
  if (guriCounts) {
    emit('guri.term.found', guriCounts.term !== null);
    if (guriCounts.list) {
      emit('guri.classes.all', guriCounts.list.classesAll);
      emit('guri.classes.current', guriCounts.list.current.length);
      emit('guri.diary.parsed', guriCounts.list.diaryParsed);
      emit('guri.diary.count_mismatch', guriCounts.list.countMismatch);
    }
    if (guriCounts.hoursGroups !== null) emit('guri.hours.groups', guriCounts.hoursGroups);
  }
  const guriList = guriCounts?.list ?? null;
  if (guriList && counts) {
    const linksAuto = autoLinks(guriList.current, counts.current, []).length;
    emit('links.auto', linksAuto);
    emit('links.pending', guriList.current.length - linksAuto);
  }

  const phaseOk =
    counts !== null &&
    counts.coursesCurrent >= 1 &&
    counts.coursesAll >= counts.coursesCurrent &&
    counts.contentsWithSections === counts.coursesCurrent &&
    (counts.assignRead === 0 || counts.assignWithStatus >= 1) &&
    counts.firstNameFound;
  // Fase 2: AC1.1 e AC2.1.
  const guriPhaseOk =
    guriCounts?.term != null &&
    guriList !== null &&
    guriList.current.length >= 1 &&
    guriList.diaryParsed === guriList.current.length &&
    (guriCounts.hoursGroups ?? 0) >= 1;
  return moodleOk && phaseOk && guriPhaseOk ? 0 : 1;
}

export const USAGE_MESSAGE = 'Uso: pnpm smoke:live -- --user <matrícula> [--key-stdin] [--submission-form <cmid>]';

export type SmokeArgs =
  | { mode: 'phase'; user: string; keyStdin: boolean }
  | { mode: 'submission-form'; user: string; keyStdin: boolean; cmid: number }
  | { mode: 'usage' };

/** Opções em qualquer ordem; repetida, desconhecida, sem valor ou sem `--user`: uso. */
export function parseSmokeArgs(argv: string[]): SmokeArgs {
  const usage = { mode: 'usage' } as const;
  let user: string | null = null;
  let keyStdin = false;
  let cmid: number | null = null;
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const opt = argv[i]!;
    if (seen.has(opt)) return usage;
    seen.add(opt);
    if (opt === '--key-stdin') {
      keyStdin = true;
    } else if (opt === '--user' || opt === '--submission-form') {
      const value = argv[++i];
      if (value === undefined) return usage;
      if (opt === '--user') {
        if (!/^\d{6,12}$/.test(value)) return usage;
        user = value;
      } else {
        if (!/^[1-9]\d{0,9}$/.test(value)) return usage;
        cmid = Number(value);
      }
    } else {
      return usage;
    }
  }
  if (user === null) return usage;
  return cmid === null ? { mode: 'phase', user, keyStdin } : { mode: 'submission-form', user, keyStdin, cmid };
}

export interface SubmissionFormSmokeOptions {
  sessions: UnipampaSessions | null;
  moodleBaseUrl: string;
  cmid: number;
  print?: (line: string) => void;
  http?: HttpClient;
}

/**
 * Spike F4.1 (§12), SOMENTE LEITURA: restaura a sessão pelos cookies e faz GETs (formulário
 * `editsubmission` e página de status). Imprime só a estrutura (allowlist em smoke-output.ts).
 * Devolve 0 com o formulário encontrado, 1 se a sessão ou a leitura falhar, 2 sem sessões.
 */
export async function runSubmissionFormSmoke(opts: SubmissionFormSmokeOptions): Promise<number> {
  const print = opts.print ?? ((line: string) => console.log(line));
  if (!opts.sessions) {
    print(NO_SESSION_MESSAGE);
    return 2;
  }
  const emit = (key: SubmissionFormKey, value: unknown) => print(formatSubmissionFormLine(key, value));
  const moodle = new MoodleClient({ baseUrl: opts.moodleBaseUrl, userAgent: userAgent(), http: opts.http });
  const sessionOk =
    opts.sessions.moodle !== null &&
    (await moodle.http
      .importCookies(opts.sessions.moodle)
      .then(() => moodle.restore())
      .then(
        () => true,
        () => false,
      ));
  emit('moodle.session', sessionOk ? 'ok' : 'fail');
  if (!sessionOk) return 1;

  const read = (path: string) =>
    moodle
      .withSession(() => moodle.page(path))
      .then((res) => (res.status === 200 ? res.text() : null))
      .catch(() => null);

  const editHtml = await read(`/mod/assign/view.php?id=${opts.cmid}&action=editsubmission`);
  emit('submission_form.page.read', editHtml !== null);
  const form = probeSubmissionForm(editHtml ?? '');
  emit('submission_form.form.found', form.formFound);
  if (form.formFound) {
    emit('submission_form.form.hidden_fields', form.hiddenFields);
    emit('submission_form.form.hidden_fields.unrecognized', form.hiddenFieldsUnrecognized);
    emit('submission_form.form.action_is_savesubmission', form.actionIsSavesubmission);
    emit('submission_form.form.files_filemanager', form.filesFilemanager);
    emit('submission_form.form.onlinetext', form.onlineText);
    emit('submission_form.form.submissionstatement', form.submissionStatement);
    emit('submission_form.form.submitbutton', form.submitButton);
    emit('submission_form.filemanager_init.count', form.filemanagerInitCount);
    if (form.filemanagerInitCount > 0) {
      emit('submission_form.options.client_id', form.clientId);
      emit('submission_form.options.itemid', form.itemId);
      if (form.maxFiles !== null) emit('submission_form.options.maxfiles', form.maxFiles);
      if (form.maxBytes !== null) emit('submission_form.options.maxbytes', form.maxBytes);
      if (form.areaMaxBytes !== null) emit('submission_form.options.areamaxbytes', form.areaMaxBytes);
      emit('submission_form.options.accepted_types', form.acceptedTypes);
      emit('submission_form.options.accepted_types.unrecognized', form.acceptedTypesUnrecognized);
      emit('submission_form.options.ctx_id', form.ctxId);
      emit('submission_form.options.repositories', form.repositories);
      emit('submission_form.options.repository.upload', form.uploadRepository);
      if (form.draftFiles !== null) emit('submission_form.options.draft_files', form.draftFiles);
    }
  }

  const statusHtml = await read(`/mod/assign/view.php?id=${opts.cmid}`);
  emit('submission_form.status.read', statusHtml !== null);
  if (statusHtml !== null) {
    const status = probeStatusPage(statusHtml);
    emit('submission_form.status.submit.link', status.submitLink);
    emit('submission_form.status.submit.form_get', status.submitFormGet);
    emit('submission_form.status.submit.form_post', status.submitFormPost);
  }
  return form.formFound ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Os argumentos são validados antes de tocar na chave e no cofre.
  const args = parseSmokeArgs(process.argv.slice(2));
  if (args.mode === 'usage') {
    console.error(USAGE_MESSAGE);
    process.exit(3);
  }
  const config = loadConfig();
  const masterKey = await readMasterKeyForCli(args.keyStdin ? ['--key-stdin'] : [], process.env);
  const registry = await openRegistry(config.dataDir);
  const user = await findUserByMatricula(registry, args.user);
  registry.close();
  if (user === null) {
    console.log(NO_SESSION_MESSAGE);
    process.exit(2);
  }
  const store = new SessionStore(
    createVault({ dir: join(config.dataDir, 'users', user.id, 'vault'), key: deriveKey(masterKey, `user:${user.id}`) })(SESSIONS_ENTRY),
  );
  const sessions = store.load();
  const moodleHttp =
    config.moodleProxyUrl !== null
      ? withThrottle(createFetchHttpClient({ userAgent: userAgent(), fetch: proxiedFetch(config.moodleProxyUrl) }), { minIntervalMs: 400 })
      : undefined;
  process.exit(
    args.mode === 'submission-form'
      ? await runSubmissionFormSmoke({ sessions, moodleBaseUrl: config.moodleBaseUrl, cmid: args.cmid, http: moodleHttp })
      : await runSmoke({
          sessions,
          moodleBaseUrl: config.moodleBaseUrl,
          guriBaseUrl: config.guriBaseUrl,
          ...(moodleHttp ? { http: { moodle: moodleHttp } } : {}),
        }),
  );
}
