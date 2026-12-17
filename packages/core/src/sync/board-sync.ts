// Passo 8 da sincronização do Moodle (add-task-board design §4): itens, índices por cadeira,
// páginas por gatilho (teto de 10) e reconcile. Toda a rede acontece fora das transações.
import type { DbAdapter, DbTx } from '../db/adapter';
import { getAssignmentStatus, upsertAssignmentStatus, type AssignmentStatusRow } from '../db/repositories/assignment-status';
import { listBoardItems, updateItemFacts, upsertBoardItem, type BoardItemRow, type ItemFacts } from '../db/repositories/board';
import type { CourseRow } from '../db/repositories/courses';
import type { DeadlineRow } from '../db/repositories/deadlines';
import { insertNotification } from '../db/repositories/notifications';
import { insertPushEvent } from '../db/repositories/push';
import { parseMoodleDate } from '../domain/moodle-date';
import { feedbackNotification } from '../domain/notification-rules';
import type { TermValue } from '../domain/semester';
import { ParseError } from '../errors';
import type { MoodleClient } from '../moodle/client';
import { parseAssignOverview } from '../moodle/parsers/assign-overview';
import { parseAssignView } from '../moodle/parsers/assign-view';
import { isQuizGrade, parseQuizIndex } from '../moodle/parsers/quiz-index';
import { parseQuizView } from '../moodle/parsers/quiz-view';
import type { AssignOverviewRow, AssignView, QuizIndexRow, QuizView } from '../moodle/types';
import { reconcileBoard } from '../queries/board';

/** Teto de páginas de atividade lidas por sincronização (§4.2 passo 4). */
export const MAX_PAGE_READS = 10;
/** Áreas de `core_course_get_updates_since` que pedem a releitura da página (§4.2 passo 3). */
export const PAGE_UPDATES = new Set(['configuration', 'grades', 'gradeitems', 'feedbacks', 'comments', 'outcomes']);
const DAY = 86400;
const BOARD_MODS = new Set(['assign', 'quiz']);

export interface BoardSyncContext {
  db: DbAdapter;
  moodle: MoodleClient;
  now: number;
  call: <T>(fn: () => Promise<T>) => Promise<T>;
  check: () => void;
  names: Map<number, string>;
  pushActive: boolean;
}

/** O que o `get_state` de uma cadeira trouxe nesta sincronização (§4.2 passo 1). */
export interface CoursePresence {
  sections: number;
  activities: { cmid: number; modname: string; name: string; url: string | null }[];
}

export interface BoardSyncInput {
  /** Cadeiras do termo desta execução. */
  courses: CourseRow[];
  term: TermValue;
  /** Só as cadeiras cujo `get_state` foi lido nesta execução. */
  presence: Map<number, CoursePresence>;
  deadlines: DeadlineRow[];
  /** `cmid` → áreas de `updates_since`. */
  updates: Map<number, string[]>;
  /** `cmid` apagados de `activities` nesta execução: só filtram prazos e páginas. */
  removedCmids: Set<number>;
}

type Item = BoardItemRow;
type Page = { cmid: number; kind: 'assign'; view: AssignView } | { cmid: number; kind: 'quiz'; view: QuizView };

/** Devolve a página com `ParseError` parcial (a última), ou `null`. */
export async function syncBoard(ctx: BoardSyncContext, input: BoardSyncInput): Promise<string | null> {
  const { db, moodle, now, call, check } = ctx;
  const currentIds = new Set(input.courses.map((c) => c.id));

  // 1. Itens: cria os novos com o cartão, zera a ausência dos presentes e conta a dos ausentes.
  const created = await db.transaction((tx) => syncItems(tx, input, currentIds, now, (cmid, mod) => moodle.url(`/mod/${mod}/view.php?id=${cmid}`)));

  const items = new Map((await listBoardItems(db)).map((i) => [i.cmid, i]));
  const original = new Map([...items].map(([k, v]) => [k, { ...v }]));
  const cards = new Map((await db.all<{ cmid: number; col: string }>('SELECT cmid, col FROM board_cards WHERE cmid IS NOT NULL')).map((c) => [c.cmid, c.col]));
  const active = [...items.values()].filter((i) => currentIds.has(i.course_id) && i.removed_at === null && i.missing_count === 0);
  // Só itens ativos usam fatos de índice (D10: ausente nesta execução ou removido fica parado).
  const activeItems = new Map(active.map((i) => [i.cmid, items.get(i.cmid)!]));
  const events = new Map(
    input.deadlines
      .filter((d) => d.cmid !== null && !input.removedCmids.has(d.cmid) && BOARD_MODS.has(d.modname))
      .map((d) => [d.cmid!, d.due_at]),
  );
  /** `cmid` com linha no índice desta execução. */
  const indexed = new Set<number>();
  /** `cmid` cujo texto de prazo no índice não foi reconhecido: a página ainda pode dar o prazo (§4.4 passo 3). */
  const undatedIndex = new Set<number>();
  let partialParseError: string | null = null;

  // 2. Índices por cadeira, em sequência, só para quem tem o tipo de atividade.
  for (const course of input.courses) {
    const mine = active.filter((i) => i.course_id === course.id);
    for (const mod of ['assign', 'quiz'] as const) {
      const list = mine.filter((i) => i.modname === mod);
      if (list.length === 0) continue;
      const page = await call(() => moodle.page(`/mod/${mod}/index.php?id=${course.id}`));
      try {
        if (mod === 'assign') applyAssignIndex(parseAssignOverview(page.text(), page.url), activeItems, events, indexed, undatedIndex);
        else applyQuizIndex(parseQuizIndex(page.text(), page.url), activeItems, events, indexed, undatedIndex);
      } catch (err) {
        if (!(err instanceof ParseError)) throw err;
        partialParseError = err.page;
        // Fatos anteriores ficam; prazos próximos ganham a leitura da página.
        for (const i of list) if (i.due_at !== null && i.due_at >= now && i.due_at <= now + 7 * DAY) items.get(i.cmid)!.page_needed = 1;
      }
    }
  }
  check();

  // 3. Gatilhos de página.
  for (const a of active) {
    const i = items.get(a.cmid)!;
    const areas = input.updates.get(i.cmid) ?? [];
    const stale = i.page_read_at === null || i.page_read_at < now - DAY;
    const due = i.due_at;
    if (
      areas.some((u) => PAGE_UPDATES.has(u)) ||
      (i.modname === 'assign' && i.submitted === 0 && due !== null && due <= now && cards.get(i.cmid) !== 'delivered' && stale) ||
      (i.modname === 'quiz' && i.submitted === 0 && (due === null || (due > now && due <= now + 7 * DAY)) && stale) ||
      (i.modname === 'quiz' && i.submitted === 0 && due !== null && due <= now && (i.page_read_at === null || i.page_read_at < due))
    ) {
      i.page_needed = 1;
    }
  }

  // 4. Páginas: no máximo MAX_PAGE_READS, prazos futuros primeiro.
  const toRead = active
    .map((a) => items.get(a.cmid)!)
    .filter((i) => i.page_needed === 1 && !input.removedCmids.has(i.cmid) && !(i.page_error === 1 && i.page_read_at !== null && i.page_read_at > now - DAY))
    .sort((a, b) => pageOrder(a, now) - pageOrder(b, now) || pageTie(a, b, now) || a.cmid - b.cmid)
    .slice(0, MAX_PAGE_READS);
  const pages: Page[] = [];
  for (const i of toRead) {
    const res = await call(() => moodle.page(`/mod/${i.modname}/view.php?id=${i.cmid}`));
    try {
      pages.push(
        i.modname === 'assign'
          ? { cmid: i.cmid, kind: 'assign', view: await parseAssignView(res.text(), res.url) }
          : { cmid: i.cmid, kind: 'quiz', view: parseQuizView(res.text(), res.url) },
      );
    } catch (err) {
      if (!(err instanceof ParseError)) throw err;
      partialParseError = err.page;
      Object.assign(i, { page_read_at: now, page_error: 1, page_needed: 1 });
    }
  }
  check();

  for (const p of pages) {
    const i = items.get(p.cmid)!;
    const fromIndex = indexed.has(i.cmid) && !undatedIndex.has(i.cmid);
    const pageDue = (text: string | null) => (events.has(i.cmid) || fromIndex || text === null ? i.due_at : (parseMoodleDate(text) ?? i.due_at));
    const opened = p.view.openedText === null ? null : parseMoodleDate(p.view.openedText);
    const intro = p.view.intro;
    const common = {
      opened_at: opened,
      intro_json: intro ? JSON.stringify(intro.blocks) : null,
      intro_truncated: intro?.truncated ? 1 : 0,
      page_read_at: now,
      page_needed: 0,
      page_error: 0,
    };
    if (p.kind === 'assign') {
      Object.assign(i, common, {
        submission_kind: p.view.offline ? 'offline' : 'online',
        submitted: p.view.submitted ? 1 : 0,
        late: p.view.late ? 1 : 0,
        accepts_submission: p.view.acceptsSubmission ? 1 : 0,
        attachments_json: JSON.stringify(p.view.attachments),
        due_at: pageDue(p.view.dueText),
      });
    } else {
      Object.assign(i, common, {
        submitted: p.view.finished || isQuizGrade(i.index_grade_text) ? 1 : 0,
        due_at: pageDue(p.view.closeText),
      });
    }
  }

  // 5. Grava fatos e status das tarefas e reconcilia o quadro, numa transação sem rede.
  await db.transaction(async (tx) => {
    for (const [cmid, i] of items) {
      const before = original.get(cmid)!;
      const changed: ItemFacts = {};
      for (const k of FACT_KEYS) if (i[k] !== before[k]) (changed as Record<string, unknown>)[k] = i[k];
      await updateItemFacts(tx, cmid, changed);
    }
    for (const p of pages) if (p.kind === 'assign') await saveAssignPage(tx, ctx, items.get(p.cmid)!, p.view);
    for (const cmid of indexed) {
      const i = items.get(cmid)!;
      if (i.modname !== 'assign' || i.index_status_text === null) continue;
      if (pages.some((p) => p.cmid === cmid)) continue;
      await tx.run('UPDATE assignment_status SET submitted = ?, submission_status = ? WHERE cmid = ? AND (submitted <> ? OR submission_status IS NOT ?)', [
        i.submitted,
        i.index_status_text,
        cmid,
        i.submitted,
        i.index_status_text,
      ]);
    }
    // Primeira leitura da página também é primeira observação da entrega (D15): o quiz finalizado só aparece nela.
    const observed = new Set(created);
    for (const p of pages) if (original.get(p.cmid)!.page_read_at === null) observed.add(p.cmid);
    await reconcileBoard(tx, now, input.term, observed);
  });
  return partialParseError;
}

const FACT_KEYS = [
  'due_at',
  'opened_at',
  'submission_kind',
  'submitted',
  'late',
  'accepts_submission',
  'graded',
  'index_status_text',
  'index_grade_text',
  'intro_json',
  'intro_truncated',
  'attachments_json',
  'page_needed',
  'page_read_at',
  'page_error',
] as const satisfies readonly (keyof Item)[];

/** Passo 1 de §4.2. Devolve os `cmid` criados nesta execução (D15). */
async function syncItems(
  tx: DbTx,
  input: BoardSyncInput,
  currentIds: Set<number>,
  now: number,
  urlOf: (cmid: number, mod: string) => string,
): Promise<Set<number>> {
  const created = new Set<number>();
  const existing = await listBoardItems(tx);
  const byCmid = new Map(existing.map((i) => [i.cmid, i]));
  for (const [courseId, presence] of input.presence) {
    if (!currentIds.has(courseId)) continue;
    const present = new Set<number>();
    for (const a of presence.activities) {
      if (a.modname !== 'assign' && a.modname !== 'quiz') continue;
      present.add(a.cmid);
      if (await upsertBoardItem(tx, { cmid: a.cmid, course_id: courseId, modname: a.modname, name: a.name, url: a.url ?? urlOf(a.cmid, a.modname) }, now, byCmid.get(a.cmid) ?? null)) {
        created.add(a.cmid);
      }
    }
    // Leitura ruim (sem seção): não soma nem zera a ausência (D10).
    if (presence.sections === 0) continue;
    for (const i of existing) {
      if (i.course_id !== courseId) continue;
      if (present.has(i.cmid)) {
        if (i.removed_at !== null) await updateItemFacts(tx, i.cmid, { missing_count: 0, removed_at: null, page_needed: 1 });
        else if (i.missing_count !== 0) await updateItemFacts(tx, i.cmid, { missing_count: 0 });
      } else if (i.removed_at === null) {
        // Ausente numa leitura boa (D10): só a segunda seguida marca "removida do Moodle".
        const missing = i.missing_count + 1;
        await updateItemFacts(tx, i.cmid, missing >= 2 ? { missing_count: missing, removed_at: now } : { missing_count: missing });
      }
    }
  }
  return created;
}

/** Prazo do item (§4.4): evento, senão o texto do índice; `-`/vazio sem evento = sem prazo. Texto não reconhecido mantém o anterior. */
function indexDue(cmid: number, text: string | null, prev: number | null, events: Map<number, number>, undated: Set<number>): number | null {
  const event = events.get(cmid);
  if (event !== undefined) return event;
  if (text === null) return null;
  const parsed = parseMoodleDate(text);
  if (parsed === null) undated.add(cmid);
  return parsed ?? prev;
}

function markIndexText(i: Item, status: string | null, grade: string | null): void {
  if (i.index_status_text !== status || i.index_grade_text !== grade) {
    i.page_needed = 1;
    i.index_status_text = status;
    i.index_grade_text = grade;
  }
}

function applyAssignIndex(rows: AssignOverviewRow[], items: Map<number, Item>, events: Map<number, number>, indexed: Set<number>, undated: Set<number>): void {
  for (const r of rows) {
    const i = items.get(r.cmid);
    if (!i || i.modname !== 'assign') continue;
    indexed.add(r.cmid);
    i.submitted = r.submitted ? 1 : 0;
    i.graded = r.gradeText !== null ? 1 : 0;
    i.due_at = indexDue(r.cmid, r.dueText, i.due_at, events, undated);
    markIndexText(i, r.statusText, r.gradeText);
  }
}

function applyQuizIndex(rows: QuizIndexRow[], items: Map<number, Item>, events: Map<number, number>, indexed: Set<number>, undated: Set<number>): void {
  for (const r of rows) {
    const i = items.get(r.cmid);
    if (!i || i.modname !== 'quiz') continue;
    indexed.add(r.cmid);
    const graded = isQuizGrade(r.gradeText);
    i.graded = graded ? 1 : 0;
    // Nota no índice é entrega; senão vale o que a página já disse (tentativa "Finalizada").
    if (graded) i.submitted = 1;
    i.due_at = indexDue(r.cmid, r.closeText, i.due_at, events, undated);
    markIndexText(i, null, r.gradeText);
  }
}

/** 0 = prazo futuro, 1 = sem prazo, 2 = prazo passado (§4.2 passo 4). */
const pageOrder = (i: Item, now: number) => (i.due_at === null ? 1 : i.due_at > now ? 0 : 2);

function pageTie(a: Item, b: Item, now: number): number {
  const group = pageOrder(a, now);
  if (group === 0) return a.due_at! - b.due_at!;
  if (group === 2) return b.due_at! - a.due_at!;
  // Sem prazo: nunca lidos antes dos já lidos.
  return (a.page_read_at === null ? 0 : 1) - (b.page_read_at === null ? 0 : 1);
}

/** Status da tarefa como antes (`moodle-sync.ts`), com o push de nota e a notificação de feedback. */
async function saveAssignPage(tx: DbTx, ctx: BoardSyncContext, item: Item, view: AssignView): Promise<void> {
  const { now, names, pushActive } = ctx;
  const cmid = item.cmid;
  const courseId = item.course_id;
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
      data_json: JSON.stringify({ source: 'moodle', cmid, courseId, name: item.name }),
      created_at: now,
    });
  }
  if (previous && view.feedbackHash !== null && view.feedbackHash !== previous.feedback_hash) {
    await insertNotification(
      tx,
      feedbackNotification({ cmid, name: item.name, url: item.url, course_id: courseId, grade: view.grade, hash: view.feedbackHash }, names.get(courseId) ?? '', now),
    );
  }
}
