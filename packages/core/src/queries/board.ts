// Leitura e escrita do quadro de tarefas (add-task-board design §6).
import type {
  BoardCard,
  BoardCardCreate,
  BoardCardDetail,
  BoardCardPatch,
  BoardColumn,
  BoardDue,
  BoardIntroBlock,
  BoardLink,
  BoardResponse,
  BoardStep,
} from '../api-types';
import type { DbAdapter, DbTx } from '../db/adapter';
import {
  columnCards,
  deleteBoardCard,
  deleteBoardItem,
  getBoardJoin,
  insertOwnCard,
  listBoardJoin,
  renumberColumn,
  topPosition,
  updateCardExtras,
  updateCardState,
  updateOwnFields,
  type BoardJoinRow,
  type BoardListRow,
  type OwnFields,
} from '../db/repositories/board';
import { getMeta } from '../db/repositories/meta';
import { allowedMoves, badges, BOARD_OWN_TASK_LIMIT, manualMove, reconcile, sameState, type CardState, type MoodleFacts } from '../domain/board';
import { isSameTerm, toTerm, type TermValue } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { localTimeToUnix, unixToIso } from '../domain/time';
import { courseColor, loadCurrentTerm, type Reader } from './common';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** "2026/2" (termo do quadro, design §6). */
export const boardTermLabel = (t: TermValue): string => `${t.year}/${t.period}`;

const cardTerm = (r: BoardListRow): TermValue | null => toTerm(r.c_term_year, r.c_term_period);

/** Cartão de termo anterior (D10): a cadeira tem termo conhecido e ele não é o atual. */
const isPast = (r: BoardListRow, current: TermValue) => {
  const t = cardTerm(r);
  return t !== null && !isSameTerm(t, current);
};

export function toCardState(r: BoardListRow, current: TermValue): CardState {
  return {
    origin: r.origin,
    col: r.col,
    prevCol: r.prev_col,
    deliveredManually: r.delivered_manually === 1,
    deliveredAt: r.delivered_at,
    deliveredLate: r.delivered_late === 1,
    dueAt: r.origin === 'moodle' ? r.i_due_at : r.due_at,
    frozen: r.i_removed_at !== null || isPast(r, current),
  };
}

export function toFacts(r: BoardListRow, firstObservation = false): MoodleFacts | null {
  if (r.origin !== 'moodle' || r.i_modname === null) return null;
  return {
    modname: r.i_modname,
    submitted: r.i_submitted === 1,
    offline: r.i_submission_kind === 'offline',
    graded: r.i_graded === 1,
    late: r.i_late === 1,
    firstObservation,
    deliveryUnknown: r.i_modname === 'quiz' && r.i_submitted !== 1 && r.i_page_read_at === null,
  };
}

/** Grava o estado novo; mudança de coluna vai para o topo do destino (D14). */
async function saveState(tx: Exec, r: BoardListRow, next: CardState, now: number, position?: number): Promise<void> {
  const pos = position ?? (next.col !== r.col ? await topPosition(tx, next.col, r.id) : r.position);
  await updateCardState(
    tx,
    r.id,
    {
      col: next.col,
      position: pos,
      prev_col: next.prevCol,
      delivered_at: next.deliveredAt,
      delivered_manually: next.deliveredManually ? 1 : 0,
      delivered_late: next.deliveredLate ? 1 : 0,
    },
    now,
  );
}

/**
 * `reconcile` em todo cartão não congelado (§4.2 passo 5, §6); grava só o que mudou. Roda dentro de
 * uma transação, sem I/O. `firstObservation` = itens criados nesta sincronização (D15).
 */
export async function reconcileBoard(tx: Exec, now: number, current: TermValue, firstObservation: ReadonlySet<number> = new Set()): Promise<number> {
  let changed = 0;
  for (const r of await listBoardJoin(tx)) {
    const state = toCardState(r, current);
    if (state.frozen) continue;
    const next = reconcile(state, toFacts(r, r.cmid !== null && firstObservation.has(r.cmid)), now);
    if (sameState(next, state)) continue;
    await saveState(tx, r, next, now);
    changed++;
  }
  return changed;
}

const parseJson = <T>(text: string | null, fallback: T): T => {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

const iso = (s: number | null) => (s === null ? null : unixToIso(s));

export function toBoardCard(r: BoardListRow, current: TermValue, now: number): BoardCard {
  const state = toCardState(r, current);
  const facts = toFacts(r);
  const term = cardTerm(r);
  const courseId = r.c_id;
  return {
    id: r.id,
    origin: r.origin,
    column: r.col,
    position: r.position,
    hidden: r.hidden === 1,
    title: r.origin === 'moodle' ? (r.i_name ?? '') : (r.title ?? ''),
    courseId,
    courseName: courseId !== null ? displayCourseName(r.c_shortname ?? '', r.c_fullname ?? '') : null,
    courseColor: courseId !== null ? courseColor(courseId) : null,
    dueAt: iso(state.dueAt),
    deliveredAt: iso(r.delivered_at),
    deliveredManually: r.delivered_manually === 1,
    badges: badges(
      state,
      r.origin === 'moodle' && r.i_modname !== null
        ? { modname: r.i_modname, graded: r.i_graded === 1, accepts_submission: r.i_accepts_submission, removed_at: r.i_removed_at }
        : null,
      now,
    ),
    allowedMoves: allowedMoves(state, facts),
    cmid: r.cmid,
    kind: r.i_modname,
    readOnly: isPast(r, current),
    term: term !== null ? boardTermLabel(term) : null,
  };
}

export function toBoardDetail(r: BoardJoinRow, current: TermValue, now: number): BoardCardDetail {
  return {
    ...toBoardCard(r, current, now),
    moodle:
      r.origin === 'moodle'
        ? {
            url: r.i_url ?? '',
            openedAt: iso(r.i_opened_at),
            offline: r.i_submission_kind === 'offline',
            acceptsSubmission: r.i_accepts_submission === null ? null : r.i_accepts_submission === 1,
            intro: parseJson<BoardIntroBlock[] | null>(r.i_intro_json, null),
            introTruncated: r.i_intro_truncated === 1,
            attachments: parseJson<{ name: string; url: string }[]>(r.i_attachments_json, []),
            pageReadAt: iso(r.i_page_read_at),
            notes: r.notes,
          }
        : null,
    own:
      r.origin === 'own'
        ? {
            description: r.description,
            steps: parseJson<BoardStep[]>(r.steps_json, []),
            links: parseJson<BoardLink[]>(r.links_json, []),
            observations: r.observations,
          }
        : null,
  };
}

const COLUMN_INDEX: Record<BoardColumn, number> = { todo: 0, doing: 1, blocked: 2, ready: 3, delivered: 4, expired: 5 };

/** `GET /api/board` e `GET /api/board?semestres=anteriores`. */
export async function boardQuery(db: DbAdapter, now: number, view: 'current' | 'past'): Promise<BoardResponse> {
  return db.transaction(async (tx) => {
    const current = await loadCurrentTerm(tx, now);
    await reconcileBoard(tx, now, current);
    const rows = (await listBoardJoin(tx)).filter((r) => isPast(r, current) === (view === 'past'));
    const cards = rows.map((r) => toBoardCard(r, current, now));
    if (view === 'past') {
      // Ordem cronológica: 1º semestre, Inverno (3) e 2º semestre.
      const termOrder = (c: BoardCard) => {
        const [y, p] = (c.term ?? '0/0').split('/').map(Number) as [number, number];
        return y * 10 + ({ 1: 1, 3: 2, 2: 3 }[p] ?? 0);
      };
      cards.sort((a, b) => termOrder(b) - termOrder(a) || COLUMN_INDEX[a.column] - COLUMN_INDEX[b.column] || a.position - b.position || a.id - b.id);
    }
    const courses = (await tx.all<{ id: number; shortname: string; fullname: string; term_year: number | null; term_period: number | null }>(
      'SELECT id, shortname, fullname, term_year, term_period FROM courses ORDER BY fullname, id',
    ))
      .filter((c) => {
        const t = toTerm(c.term_year, c.term_period);
        return t === null || isSameTerm(t, current);
      })
      .map((c) => ({ id: c.id, name: displayCourseName(c.shortname, c.fullname), color: courseColor(c.id) }));
    const synced = Number(await getMeta(tx, 'last_moodle_sync_at')) || null;
    return { cards, courses, moodleSyncedAt: iso(synced), term: boardTermLabel(current), view };
  });
}

/** `GET /api/board/cards/:id`. */
export async function boardCardQuery(db: DbAdapter, id: number, now: number): Promise<BoardCardDetail | 'not_found'> {
  return db.transaction(async (tx) => {
    const current = await loadCurrentTerm(tx, now);
    await reconcileBoard(tx, now, current);
    const row = await getBoardJoin(tx, id);
    return row ? toBoardDetail(row, current, now) : 'not_found';
  });
}

export type BoardWriteError = 'not_found' | 'invalid_body' | 'move_not_allowed' | 'read_only' | 'not_own' | 'card_limit';

const dueToUnix = (due: BoardDue | null | undefined): number | null => {
  if (!due) return null;
  const [h, m] = due.time.split(':').map(Number) as [number, number];
  return localTimeToUnix(due.date, h * 60 + m);
};

/** Cadeira do termo atual ou sem termo conhecido (§6); `null` sempre vale. */
async function validCourse(tx: Reader, courseId: number | null | undefined, current: TermValue): Promise<boolean> {
  if (courseId === null || courseId === undefined) return true;
  const c = await tx.get<{ term_year: number | null; term_period: number | null }>('SELECT term_year, term_period FROM courses WHERE id = ?', [courseId]);
  if (!c) return false;
  const t = toTerm(c.term_year, c.term_period);
  return t === null || isSameTerm(t, current);
}

/** `POST /api/board/cards`: entrada já validada pela rota. */
export async function createBoardCard(db: DbAdapter, input: BoardCardCreate, now: number): Promise<BoardCardDetail | BoardWriteError> {
  return db.transaction(async (tx) => {
    const current = await loadCurrentTerm(tx, now);
    if (!(await validCourse(tx, input.courseId, current))) return 'invalid_body';
    // Teto na mesma transação da inserção (harden-delta-review-findings, D-1): conta toda tarefa própria que não é de
    // semestre anterior. Cartão do Moodle e tarefa própria antiga (só leitura, não se apaga) ficam de fora.
    const countable = (await listBoardJoin(tx)).filter((r) => r.origin === 'own' && !isPast(r, current)).length;
    if (countable >= BOARD_OWN_TASK_LIMIT) return 'card_limit';
    const col = input.column ?? 'todo';
    const fields: OwnFields = {
      title: input.title.trim(),
      due_at: dueToUnix(input.due),
      course_id: input.courseId ?? null,
      description: input.description ?? '',
      steps_json: JSON.stringify(input.steps ?? []),
      links_json: JSON.stringify(input.links ?? []),
      observations: input.observations ?? '',
    };
    const id = await insertOwnCard(tx, fields, col, await topPosition(tx, col), now);
    await reconcileBoard(tx, now, current);
    return toBoardDetail((await getBoardJoin(tx, id))!, current, now);
  });
}

const MOODLE_FIELDS = new Set<keyof BoardCardPatch>(['column', 'afterId', 'hidden', 'notes']);
const OWN_FIELDS = new Set<keyof BoardCardPatch>(['column', 'afterId', 'hidden', 'title', 'due', 'courseId', 'description', 'steps', 'links', 'observations']);
const REMOVED_FIELDS = new Set<keyof BoardCardPatch>(['hidden', 'notes']);

/** Posição logo depois de `afterId` na coluna (média das vizinhas), renumerando se ficar apertado. */
async function positionAfter(tx: Exec, col: BoardColumn, afterId: number | null, moving: number): Promise<number | null> {
  if (afterId === null) return topPosition(tx, col, moving);
  for (let attempt = 0; attempt < 2; attempt++) {
    const cards = await columnCards(tx, col, moving);
    const i = cards.findIndex((c) => c.id === afterId);
    if (i < 0) return null;
    const prev = cards[i]!;
    const next = cards[i + 1];
    if (!next) return prev.position + 1;
    if (next.position - prev.position >= 1e-6) return (prev.position + next.position) / 2;
    await renumberColumn(tx, col, moving);
  }
  return null;
}

/** `PATCH /api/board/cards/:id` (§6): entrada já validada pela rota. */
export async function patchBoardCard(db: DbAdapter, id: number, input: BoardCardPatch, now: number): Promise<BoardCardDetail | BoardWriteError> {
  return db.transaction(async (tx) => {
    const current = await loadCurrentTerm(tx, now);
    await reconcileBoard(tx, now, current);
    let row = await getBoardJoin(tx, id);
    if (!row) return 'not_found';
    // Cartão de termo anterior: só leitura, antes de qualquer outra regra (inclusive movimento).
    if (isPast(row, current)) return 'read_only';
    const keys = (Object.keys(input) as (keyof BoardCardPatch)[]).filter((k) => input[k] !== undefined);
    const allowed = row.origin === 'moodle' ? MOODLE_FIELDS : OWN_FIELDS;
    if (keys.some((k) => !allowed.has(k))) return 'invalid_body';
    const removed = row.i_removed_at !== null;
    if (removed && keys.some((k) => !REMOVED_FIELDS.has(k))) return 'move_not_allowed';
    if (input.courseId !== undefined && !(await validCourse(tx, input.courseId, current))) return 'invalid_body';

    // Movimento: valida contra os fatos da hora, antes de gravar qualquer campo.
    const state = toCardState(row, current);
    const target = input.column ?? row.col;
    const moving = target !== row.col;
    if (moving && !allowedMoves(state, toFacts(row)).includes(target)) return 'move_not_allowed';
    if (input.afterId !== undefined && input.afterId !== null) {
      if (input.afterId === id) return 'invalid_body';
      const after = await getBoardJoin(tx, input.afterId);
      if (!after || after.col !== target || isPast(after, current)) return 'invalid_body';
    }

    if (row.origin === 'own') {
      const own: OwnFields = {
        title: input.title !== undefined ? input.title.trim() : row.title!,
        due_at: input.due !== undefined ? dueToUnix(input.due) : row.due_at,
        course_id: input.courseId !== undefined ? input.courseId : row.course_id,
        description: input.description ?? row.description,
        steps_json: input.steps !== undefined ? JSON.stringify(input.steps) : row.steps_json,
        links_json: input.links !== undefined ? JSON.stringify(input.links) : row.links_json,
        observations: input.observations ?? row.observations,
      };
      if (keys.some((k) => k !== 'column' && k !== 'afterId' && k !== 'hidden')) await updateOwnFields(tx, id, own, now);
    }
    if (input.hidden !== undefined || input.notes !== undefined) {
      await updateCardExtras(tx, id, { hidden: input.hidden !== undefined ? (input.hidden ? 1 : 0) : row.hidden, notes: input.notes ?? row.notes }, now);
    }

    if (moving || input.afterId !== undefined) {
      row = (await getBoardJoin(tx, id))!;
      const next = moving ? manualMove(toCardState(row, current), target, now) : toCardState(row, current);
      const position = await positionAfter(tx, target, input.afterId ?? null, id);
      await saveState(tx, row, next, now, position ?? (await topPosition(tx, target, id)));
    }
    // Prazo novo da própria e qualquer fato da hora (D14 para a mudança automática).
    row = (await getBoardJoin(tx, id))!;
    const before = toCardState(row, current);
    const after = reconcile(before, toFacts(row), now);
    if (!sameState(after, before)) await saveState(tx, row, after, now);
    return toBoardDetail((await getBoardJoin(tx, id))!, current, now);
  });
}

/** `DELETE /api/board/cards/:id` (§6). */
export async function removeBoardCard(db: DbAdapter, id: number, now: number): Promise<'deleted' | BoardWriteError> {
  return db.transaction(async (tx) => {
    const current = await loadCurrentTerm(tx, now);
    const row = await getBoardJoin(tx, id);
    if (!row) return 'not_found';
    if (isPast(row, current)) return 'read_only';
    if (row.origin === 'own') await deleteBoardCard(tx, id);
    else if (row.i_removed_at !== null && row.cmid !== null) await deleteBoardItem(tx, row.cmid);
    else return 'not_own';
    return 'deleted';
  });
}
