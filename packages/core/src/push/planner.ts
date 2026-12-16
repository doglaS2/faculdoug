// Planejamento dos avisos (design §6.5 a §6.7 e §8 da change add-push-notifications): lê a base do aluno e
// devolve, por tipo, o aviso a enviar, as marcas a gravar e os eventos a dar como tratados. Sem rede.
import { TZDate } from '@date-fns/tz';
import type { DbAdapter, DbTx } from '../db/adapter';
import { isRenewable, listLibraryLoans } from '../db/repositories/library-loans';
import { getMeta } from '../db/repositories/meta';
import { insertPushMark, markPushEventsHandled, pendingPushEvents } from '../db/repositories/push';
import { TZ, formatTz } from '../domain/time';
import type { AuthProblems } from '../sync/engine';
import { chatPreviewText } from '../google/chat';
import { classesByDay } from '../queries/calendar';
import { courseNameMap } from '../sync/moodle-sync';
import {
  addDaysIso,
  chatDmMessage,
  connectionMessage,
  deadline24hMessage,
  deadline2hMessage,
  gradeMessage,
  libraryMessage,
  localDate,
  morningMessage,
  newActivityMessage,
  type ChatDmItem,
  type ConnectionProblem,
  type ConnectionSource,
  type DeadlineItem,
  type GradeItem,
  type NewActivityItem,
} from './messages';
import type { PushEventKind, PushMessage, PushPrefs, PushQuietHours, PushTypeKey } from './types';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

const DAY = 86400;
const WEEK = 7 * DAY;
const MORNING_MINUTES = 7 * 60;
const MORNING_CUTOFF_MINUTES = 12 * 60;
/** Presença de menos de 150 s suprime a mensagem direta (design §8.5). */
export const PRESENCE_WINDOW_SECONDS = 150;
const DM_MAX_AGE_SECONDS = 12 * 3600;
const CONNECTION_MAX_NOTICES = 3;
const CREDENTIAL_CODES = ['invalid_credentials', 'captcha_required', 'session_expired'];

/** Entrada de uma rodada. Um objeto novo por rodada: frescor e candidatos a prazo ficam guardados por objeto. */
export interface PlanInput {
  /** Segundos Unix. */
  now: number;
  prefs: PushPrefs;
  /** `ctx.sessions.load() !== null`: sem sessões ("Sair"), não há aviso de conexão da Unipampa nem da biblioteca. */
  hasSession: boolean;
  /** Cópia de `ctx.authProblem` (a memória do contexto, não as metas). */
  authProblem: AuthProblems;
}

/** Um aviso planejado: `message` nulo grava só as marcas e os eventos tratados (sem envio). */
export interface PushPlan {
  message: PushMessage | null;
  marks: string[];
  eventIds: number[];
  /** `TTL` próprio (prazo de 2 h: segundos até o prazo). */
  ttl?: number;
}

// ---------- horário local ----------

function minutesOf(at: number): number {
  const [h, m] = formatTz(at * 1000, 'HH:mm')
    .split(':')
    .map(Number) as [number, number];
  return h * 60 + m;
}

function parseClock(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

function minutesInQuiet(quiet: PushQuietHours, t: number): boolean {
  if (!quiet.enabled) return false;
  const s = parseClock(quiet.start);
  const e = parseClock(quiet.end);
  return s < e ? t >= s && t < e : t >= s || t < e;
}

/** Dentro do horário de silêncio (design §8.3). */
export function inQuietHours(quiet: PushQuietHours, at: number): boolean {
  return minutesInQuiet(quiet, minutesOf(at));
}

/** Instante do dia local `date` (`AAAA-MM-DD`) às `minutes` minutos, em São Paulo. */
export function localTimeToUnix(date: string, minutes: number): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, TZ).getTime() / 1000;
}

/** Hora do resumo `S` de `date`: 07:00, ou o fim do silêncio quando ele está ligado e contém 07:00 (§6.6). */
export function morningTime(quiet: PushQuietHours, date: string): number {
  return localTimeToUnix(
    date,
    minutesInQuiet(quiet, MORNING_MINUTES) ? parseClock(quiet.end) : MORNING_MINUTES,
  );
}

/** Dia local em que termina a janela de silêncio que contém `at`. */
function quietEndDate(quiet: PushQuietHours, at: number): string {
  const date = localDate(at);
  return minutesOf(at) < parseClock(quiet.end) ? date : addDaysIso(date, 1);
}

// ---------- prazos (§6.5) ----------

interface Candidate extends DeadlineItem {
  date: string;
}

/** Último sync bem-sucedido do Moodle nas últimas 24 h. */
async function moodleFresh(db: Exec, now: number): Promise<boolean> {
  const row = await db.get<{ finished_at: number | null }>(
    "SELECT finished_at FROM sync_runs WHERE source = 'moodle' AND ok = 1 ORDER BY id DESC LIMIT 1",
  );
  return row?.finished_at != null && row.finished_at >= now - DAY;
}

/** `assign` futuros e não entregues, por prazo. */
async function deadlineCandidates(db: Exec, now: number): Promise<Candidate[]> {
  const rows = await db.all<{
    event_id: number;
    course_id: number;
    name: string;
    due_at: number;
    activity_name: string | null;
  }>(
    `SELECT d.event_id, d.course_id, d.name, d.due_at, a.name AS activity_name
       FROM deadlines d LEFT JOIN activities a ON a.cmid = d.cmid
      WHERE d.modname = 'assign' AND d.due_at > ?
        AND (d.cmid IS NULL OR NOT EXISTS (SELECT 1 FROM assignment_status s WHERE s.cmid = d.cmid AND s.submitted = 1))
      ORDER BY d.due_at, d.event_id`,
    [now],
  );
  if (rows.length === 0) return [];
  const names = await courseNameMap(db);
  return rows.map((r) => ({
    eventId: r.event_id,
    courseId: r.course_id,
    course: names.get(r.course_id) ?? '',
    task: r.activity_name ?? r.name,
    dueAt: r.due_at,
    date: localDate(r.due_at),
  }));
}

/** Marcas que começam com algum dos prefixos, por faixa da chave primária (`LIKE` não usaria o índice). */
async function marksWithPrefix(db: Exec, ...prefixes: string[]): Promise<Set<string>> {
  const upper = (p: string) => p.slice(0, -1) + String.fromCharCode(p.charCodeAt(p.length - 1) + 1);
  const rows = await db.all<{ key: string }>(
    `SELECT key FROM push_marks WHERE ${prefixes.map(() => '(key >= ? AND key < ?)').join(' OR ')}`,
    prefixes.flatMap((p) => [p, upper(p)]),
  );
  return new Set(rows.map((r) => r.key));
}

const p24Key = (c: Candidate) => `p24:${c.eventId}:${c.dueAt}`;
const p2Key = (c: Candidate) => `p2:${c.eventId}:${c.dueAt}`;

/** Regra da madrugada (só com o silêncio ligado): o momento de 24 h cai na janela; devolve o dia em que ela termina. */
function heldMorning(prefs: PushPrefs, c: Candidate): string | null {
  const moment = c.dueAt - DAY;
  return inQuietHours(prefs.quiet, moment) ? quietEndDate(prefs.quiet, moment) : null;
}

interface DeadlineState {
  fresh: boolean;
  candidates: Candidate[];
  marks: Set<string>;
}

/** Frescor e candidatos valem a rodada inteira (o `PlanInput` da rodada); as marcas são relidas a cada chamada. */
const roundDeadlines = new WeakMap<PlanInput, Promise<{ fresh: boolean; candidates: Candidate[] }>>();

async function deadlineState(db: Exec, input: PlanInput): Promise<DeadlineState> {
  const { now } = input;
  let base = roundDeadlines.get(input);
  if (!base) {
    base = (async () => {
      const fresh = await moodleFresh(db, now);
      return { fresh, candidates: fresh ? await deadlineCandidates(db, now) : [] };
    })();
    roundDeadlines.set(input, base);
    // Falha não fica guardada: o tipo seguinte tenta de novo, e o erro não se repete em cascata.
    base.catch(() => roundDeadlines.delete(input));
  }
  const { fresh, candidates } = await base;
  if (!fresh) return { fresh, candidates: [], marks: new Set() };
  const marks = candidates.some((c) => c.dueAt - now <= DAY)
    ? await marksWithPrefix(db, 'p24:', 'p2:')
    : new Set<string>();
  return { fresh, candidates, marks };
}

export async function planDeadlines2h(db: Exec, input: PlanInput): Promise<PushPlan[]> {
  const { now } = input;
  const { candidates, marks } = await deadlineState(db, input);
  return candidates
    .filter((c) => c.dueAt - now <= 7200 && !marks.has(p2Key(c)))
    .map((c) => ({
      message: deadline2hMessage({ ...c, now }),
      marks: [p2Key(c), p24Key(c)],
      eventIds: [],
      ttl: Math.max(60, c.dueAt - now),
    }));
}

export async function planDeadlines24h(db: Exec, input: PlanInput): Promise<PushPlan[]> {
  const { now, prefs } = input;
  const { candidates, marks } = await deadlineState(db, input);
  const within = candidates.filter((c) => c.dueAt - now <= DAY);
  const due = new Set<string>();
  for (const c of within) {
    if (marks.has(p24Key(c))) continue;
    const morning = heldMorning(prefs, c);
    if (morning !== null && now < morningTime(prefs.quiet, morning)) continue;
    due.add(c.date);
  }
  return [...due].map((date) => {
    const items = within.filter((c) => c.date === date);
    return { message: deadline24hMessage({ date, items, now }), marks: items.map(p24Key), eventIds: [] };
  });
}

// ---------- resumo da manhã (§6.6) ----------

export async function planMorning(db: Exec, input: PlanInput): Promise<PushPlan | null> {
  const { now, prefs } = input;
  const date = localDate(now);
  const mark = `resumo:${date}`;
  if (await hasMark(db, mark)) return null;
  if (now < morningTime(prefs.quiet, date)) return null;
  if (now >= localTimeToUnix(date, MORNING_CUTOFF_MINUTES))
    return { message: null, marks: [mark], eventIds: [] };

  const classes = [...((await classesByDay(db, [date])).get(date) ?? [])].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  const { fresh, candidates, marks } = await deadlineState(db, input);
  const week = fresh ? candidates.filter((c) => c.dueAt <= now + WEEK) : null;
  if (classes.length === 0 && (week === null || week.length === 0))
    return { message: null, marks: [mark], eventIds: [] };
  const held = fresh
    ? candidates.filter(
        (c) => c.dueAt - now <= DAY && !marks.has(p24Key(c)) && heldMorning(prefs, c) === date,
      )
    : [];
  return {
    message: morningMessage({
      date,
      classes: classes.map((c) => ({ name: c.name, start: c.start })),
      deadlines: week && week.map((c) => c.dueAt),
      now,
    }),
    marks: [mark, ...held.map(p24Key)],
    eventIds: [],
  };
}

async function hasMark(db: Exec, key: string): Promise<boolean> {
  return (await db.get('SELECT 1 FROM push_marks WHERE key = ?', [key])) !== undefined;
}

// ---------- biblioteca (§16.5) ----------

/** Aviso "Livro vence amanhã": uma vez por dia, a partir da hora do resumo, só com o retrato de menos de 24 h. */
export async function planLibrary(db: Exec, input: PlanInput): Promise<PushPlan | null> {
  const { now, prefs } = input;
  const date = localDate(now);
  const mark = `biblio:${date}`;
  if ((await hasMark(db, mark)) || now < morningTime(prefs.quiet, date)) return null;
  const markOnly: PushPlan = { message: null, marks: [mark], eventIds: [] };
  const syncedAt = Number(await getMeta(db, 'pergamum_loans_synced_at')) || 0;
  if (syncedAt < now - DAY) return now >= localTimeToUnix(date, MORNING_CUTOFF_MINUTES) ? markOnly : null;
  const dueDate = addDaysIso(date, 1);
  const loans = (await listLibraryLoans(db)).filter((l) => l.dueDate === dueDate);
  if (loans.length === 0) return markOnly;
  const renewable = loans.filter((l) => isRenewable(l, date)).length;
  return {
    message: libraryMessage({ dueDate, count: loans.length, renewable }),
    marks: [mark],
    eventIds: [],
  };
}

// ---------- conexão (§6.7) ----------

type ProblemKind = ConnectionProblem['problem'];

async function markCreatedAt(db: Exec, key: string): Promise<number | null> {
  return (
    (await db.get<{ created_at: number }>('SELECT created_at FROM push_marks WHERE key = ?', [key]))
      ?.created_at ?? null
  );
}

/** As 3 últimas linhas terminadas falharam sem credencial; `since` = início do trecho contínuo de falhas. */
async function failingSince(db: Exec, source: 'moodle' | 'guri' | 'google'): Promise<number | null> {
  const last = await db.all<{ ok: number; error_code: string | null }>(
    'SELECT ok, error_code FROM sync_runs WHERE source = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 3',
    [source],
  );
  const credential = source === 'google' ? [...CREDENTIAL_CODES, 'reconnect_required'] : CREDENTIAL_CODES;
  if (
    last.length < 3 ||
    last.some((r) => r.ok !== 0 || (r.error_code !== null && credential.includes(r.error_code)))
  )
    return null;
  // Do fim para trás até a última linha que não falhou; o trecho contínuo começa logo depois dela.
  const lastGood = await db.get<{ id: number }>(
    'SELECT id FROM sync_runs WHERE source = ? AND finished_at IS NOT NULL AND ok <> 0 ORDER BY id DESC LIMIT 1',
    [source],
  );
  const row = await db.get<{ started_at: number }>(
    'SELECT started_at FROM sync_runs WHERE source = ? AND finished_at IS NOT NULL AND id > ? ORDER BY id LIMIT 1',
    [source, lastGood?.id ?? 0],
  );
  return row?.started_at ?? null;
}

async function lastErrorAt(
  db: Exec,
  source: 'moodle' | 'guri' | 'google',
  codes: string[],
): Promise<number | null> {
  const row = await db.get<{ finished_at: number }>(
    `SELECT finished_at FROM sync_runs WHERE source = ? AND finished_at IS NOT NULL AND error_code IN (${codes.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`,
    [source, ...codes],
  );
  return row?.finished_at ?? null;
}

/** Problema presente; `since` nulo = usar o `created_at` da marca `cxs:`. */
interface Present {
  source: ConnectionSource;
  problem: ProblemKind;
  since: number | null;
}

async function presentProblems(db: Exec, input: PlanInput): Promise<Present[]> {
  const out: Present[] = [];
  if ((await getMeta(db, 'google_auth_problem')) === 'reconnect_required') {
    out.push({
      source: 'google',
      problem: 'auth',
      since: await lastErrorAt(db, 'google', ['reconnect_required']),
    });
  }
  for (const source of ['moodle', 'guri'] as const) {
    if (input.authProblem[source] !== null && input.hasSession)
      out.push({ source, problem: 'auth', since: await lastErrorAt(db, source, CREDENTIAL_CODES) });
  }
  for (const source of ['google', 'moodle', 'guri'] as const) {
    const since = await failingSince(db, source);
    if (since !== null) out.push({ source, problem: 'failing', since });
  }
  // Biblioteca (§16.3): só com sessão, como a Unipampa ("Sair" apaga o token e o estado).
  if (input.hasSession) {
    const meta = async (key: string) => Number(await getMeta(db, key)) || null;
    if ((await getMeta(db, 'pergamum_auth_problem')) === 'reconnect_required') {
      out.push({ source: 'pergamum', problem: 'auth', since: await meta('pergamum_auth_since') });
    }
    if ((Number(await getMeta(db, 'pergamum_fail_streak')) || 0) >= 3) {
      out.push({ source: 'pergamum', problem: 'failing', since: await meta('pergamum_fail_since') });
    }
  }
  return out;
}

const cxsKey = (p: { source: string; problem: string }) => `cxs:${p.source}:${p.problem}`;
const cxPrefix = (p: { source: string; problem: string }) => `cx:${p.source}:${p.problem}:`;

/**
 * Aviso de conexão. Grava `cxs:` na primeira rodada de cada problema e apaga `cxs:` e `cx:` dos que se
 * resolveram (essa limpeza roda mesmo com o tipo desligado). No máximo um aviso por problema por dia e três
 * por problema contínuo.
 */
export async function planConnection(db: Exec, input: PlanInput): Promise<PushPlan | null> {
  const { now } = input;
  const present = await presentProblems(db, input);
  const presentKeys = new Set(present.map(cxsKey));
  for (const key of await marksWithPrefix(db, 'cxs:')) {
    if (presentKeys.has(key)) continue;
    const [, source, problem] = key.split(':') as [string, string, string];
    await db.run('DELETE FROM push_marks WHERE key = ? OR key LIKE ?', [
      key,
      `${cxPrefix({ source, problem })}%`,
    ]);
  }
  if (!input.prefs.types.connection || present.length === 0) return null;

  const today = localDate(now);
  const listed: ConnectionProblem[] = [];
  const marks: string[] = [];
  let anyNew = false;
  for (const p of present) {
    await insertPushMark(db, cxsKey(p), now);
    const days = await marksWithPrefix(db, cxPrefix(p));
    if (days.size >= CONNECTION_MAX_NOTICES) continue;
    const todayKey = `${cxPrefix(p)}${today}`;
    if (!days.has(todayKey)) anyNew = true;
    listed.push({
      source: p.source,
      problem: p.problem,
      since: p.since ?? (await markCreatedAt(db, cxsKey(p))) ?? now,
    });
    marks.push(todayKey);
  }
  if (!anyNew) return null;
  return { message: connectionMessage(listed, now), marks, eventIds: [] };
}

// ---------- eventos da sincronização (§6.2 a §6.4, §8.4, §8.5) ----------

interface ParsedEvent<T> {
  id: number;
  created_at: number;
  data: T;
}

async function pending<T>(
  db: Exec,
  kind: PushEventKind,
): Promise<{ ids: number[]; events: ParsedEvent<T>[] }> {
  const rows = await pendingPushEvents(db, kind);
  const events: ParsedEvent<T>[] = [];
  for (const r of rows) {
    try {
      events.push({ id: r.id, created_at: r.created_at, data: JSON.parse(r.data_json) as T });
    } catch {
      // evento ilegível: só é dado como tratado
    }
  }
  return { ids: rows.map((r) => r.id), events };
}

function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(',');
}

export async function planNewActivity(db: Exec, input: PlanInput): Promise<PushPlan | null> {
  const { ids, events } = await pending<{ cmid: number; courseId: number; name: string; modname: string }>(
    db,
    'new_activity',
  );
  if (ids.length === 0) return null;
  const valid = events.filter((e) => e.data.modname === 'assign' || e.data.modname === 'quiz');
  if (!input.prefs.types.new_activity || valid.length === 0)
    return { message: null, marks: [], eventIds: ids };
  const cmids = valid.map((e) => e.data.cmid);
  const names = new Map(
    (
      await db.all<{ cmid: number; name: string }>(
        `SELECT cmid, name FROM activities WHERE cmid IN (${placeholders(cmids.length)})`,
        cmids,
      )
    ).map((r) => [r.cmid, r.name]),
  );
  const dues = new Map(
    (
      await db.all<{ cmid: number; due: number }>(
        `SELECT cmid, MIN(due_at) AS due FROM deadlines WHERE due_at > ? AND cmid IN (${placeholders(cmids.length)}) GROUP BY cmid`,
        [input.now, ...cmids],
      )
    ).map((r) => [r.cmid, r.due]),
  );
  const courses = await courseNameMap(db);
  const items: NewActivityItem[] = valid.map(({ data }) => ({
    cmid: data.cmid,
    courseId: data.courseId,
    course: courses.get(data.courseId) ?? '',
    name: names.get(data.cmid) ?? data.name,
    modname: data.modname as 'assign' | 'quiz',
    dueAt: dues.get(data.cmid) ?? null,
  }));
  return { message: newActivityMessage(items), marks: [], eventIds: ids };
}

type GradeEventData =
  | { source: 'moodle'; cmid: number; courseId: number; name: string }
  | { source: 'guri'; code: string; name: string };

export async function planGrades(db: Exec, input: PlanInput): Promise<PushPlan | null> {
  const { ids, events } = await pending<GradeEventData>(db, 'grade');
  if (ids.length === 0) return null;
  if (!input.prefs.types.grade || events.length === 0) return { message: null, marks: [], eventIds: ids };
  const courses = await courseNameMap(db);
  const items: GradeItem[] = events.map(({ data }) =>
    data.source === 'moodle'
      ? {
          source: 'moodle',
          cmid: data.cmid,
          courseId: data.courseId,
          course: courses.get(data.courseId) ?? '',
          name: data.name,
        }
      : { source: 'guri', code: data.code, name: data.name },
  );
  return { message: gradeMessage(items), marks: [], eventIds: ids };
}

interface DmEventData {
  space: string;
  sender: string;
  count: number;
  lastCreateTime: number;
  lastMessage: string;
}

/** `presenceAt`: último sinal de presença do app do aluno (segundos), ou `null`. */
export async function planChatDm(
  db: Exec,
  input: PlanInput,
  presenceAt: number | null,
): Promise<PushPlan | null> {
  const { now, prefs } = input;
  const { ids, events } = await pending<DmEventData>(db, 'chat_dm');
  if (ids.length === 0) return null;
  const handledOnly: PushPlan = { message: null, marks: [], eventIds: ids };
  if (!prefs.types.chat_dm || (presenceAt !== null && now - presenceAt < PRESENCE_WINDOW_SECONDS))
    return handledOnly;
  const spaces = [...new Set(events.map((e) => `spaces/${e.data.space}`))];
  const seen = new Map(
    (
      await db.all<{ name: string; seen_at: number | null }>(
        `SELECT name, seen_at FROM chat_spaces WHERE name IN (${placeholders(spaces.length)})`,
        spaces,
      )
    ).map((r) => [r.name, r.seen_at]),
  );
  const groups = new Map<string, { item: ChatDmItem; lastMessage: string }>();
  for (const { data, created_at } of events) {
    const seenAt = seen.get(`spaces/${data.space}`) ?? null;
    if (created_at < now - DM_MAX_AGE_SECONDS || (seenAt !== null && seenAt >= data.lastCreateTime)) continue;
    const g = groups.get(data.space);
    if (g) {
      g.item.count += data.count;
      g.item.sender = data.sender;
      g.lastMessage = data.lastMessage;
    } else {
      groups.set(data.space, {
        item: { space: data.space, sender: data.sender, count: data.count, excerpt: null },
        lastMessage: data.lastMessage,
      });
    }
  }
  if (groups.size === 0) return handledOnly;
  const list = [...groups.values()];
  const only = list[0]!;
  if (prefs.chatExcerpt && list.length === 1 && only.item.count === 1) {
    const m = await db.get<{ text: string; attachments_json: string }>(
      'SELECT text, attachments_json FROM chat_messages WHERE name = ?',
      [only.lastMessage],
    );
    if (m) only.item.excerpt = chatPreviewText(m.text, m.attachments_json);
  }
  return { message: chatDmMessage(list.map((g) => g.item)), marks: [], eventIds: ids };
}

// ---------- rodada (§8.1 passos 5 a 7) ----------

/** Grava as marcas e dá os eventos como tratados numa transação (antes do envio). */
export async function recordPlan(db: DbAdapter, plan: PushPlan, now: number): Promise<void> {
  if (plan.marks.length === 0 && plan.eventIds.length === 0) return;
  await db.transaction(async (tx) => {
    for (const key of plan.marks) await insertPushMark(tx, key, now);
    await markPushEventsHandled(tx, plan.eventIds, now);
  });
}

/** Chave de preferência de cada aviso. */
export function pushTypeOf(kind: PushMessage['kind']): PushTypeKey | null {
  switch (kind) {
    case 'deadline_24h':
    case 'deadline_2h':
      return 'deadline';
    case 'test':
      return null;
    default:
      return kind;
  }
}

/**
 * Compõe a rodada na ordem de design §8.1 (conexão, resumo, biblioteca, prazo de 2 h, prazo de 24 h, tarefa nova, nota,
 * mensagem direta), gravando as marcas e os eventos tratados de cada aviso antes de compor o seguinte (o resumo
 * absorve os prazos de 24 h em espera). Devolve os avisos a enviar, na ordem, e os erros de cada tipo (o despachante
 * loga). O silêncio é conferido antes.
 */
export async function planRound(
  db: DbAdapter,
  input: PlanInput,
  presenceAt: number | null,
): Promise<{ plans: PushPlan[]; errors: unknown[] }> {
  const { prefs, now } = input;
  const plans: PushPlan[] = [];
  const errors: unknown[] = [];
  // Cada tipo isolado: o erro de um não perde os avisos já gravados dos anteriores nem impede os seguintes.
  const take = async (compose: () => Promise<PushPlan | PushPlan[] | null>) => {
    try {
      const result = await compose();
      for (const p of result === null ? [] : Array.isArray(result) ? result : [result]) {
        await recordPlan(db, p, now);
        if (p.message) plans.push(p);
      }
    } catch (err) {
      errors.push(err);
    }
  };
  await take(() => planConnection(db, input));
  if (prefs.types.morning) await take(() => planMorning(db, input));
  if (prefs.types.library) await take(() => planLibrary(db, input));
  if (prefs.types.deadline) {
    await take(() => planDeadlines2h(db, input));
    await take(() => planDeadlines24h(db, input));
  }
  await take(() => planNewActivity(db, input));
  await take(() => planGrades(db, input));
  await take(() => planChatDm(db, input, presenceAt));
  return { plans, errors };
}
