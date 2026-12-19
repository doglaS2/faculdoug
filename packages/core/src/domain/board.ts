// Máquina de estados do quadro de tarefas (add-task-board design §3): funções puras, sem I/O.
import { TZDate } from '@date-fns/tz';
import type { BoardColumn } from '../api-types';
import { TZ } from './time';

export const BOARD_COLUMNS: readonly BoardColumn[] = ['todo', 'doing', 'blocked', 'ready', 'delivered', 'expired'];
export const WORK_COLUMNS = ['todo', 'doing', 'blocked', 'ready'] as const;
export type WorkColumn = (typeof WORK_COLUMNS)[number];

/** Teto de tarefas próprias contáveis por aluno no semestre atual (harden-delta-review-findings, D-1). */
export const BOARD_OWN_TASK_LIMIT = 200;

export const isWorkColumn = (col: string): col is WorkColumn => (WORK_COLUMNS as readonly string[]).includes(col);
export const isBoardColumn = (col: unknown): col is BoardColumn => typeof col === 'string' && (BOARD_COLUMNS as readonly string[]).includes(col);

export interface CardState {
  origin: 'moodle' | 'own';
  col: BoardColumn;
  prevCol: WorkColumn | null;
  deliveredManually: boolean;
  deliveredAt: number | null;
  deliveredLate: boolean;
  /** Do item para o cartão do Moodle, do próprio cartão para a tarefa própria. */
  dueAt: number | null;
  /** D10: item com `removed_at`, ou termo do cartão diferente do atual; preenchido pelo repositório. */
  frozen: boolean;
}

export interface MoodleFacts {
  modname: 'assign' | 'quiz';
  submitted: boolean;
  /** `submission_kind = 'offline'`. */
  offline: boolean;
  graded: boolean;
  /** `latesubmission` na página. */
  late: boolean;
  /** Item criado nesta sincronização, ou com a página lida pela primeira vez nela (D15). */
  firstObservation: boolean;
  /**
   * Entrega ainda desconhecida: questionário sem nota no índice e com a página nunca lida (a tentativa finalizada só
   * aparece na página). Enquanto isso o cartão não expira, para não ganhar um "entregue com atraso" falso.
   */
  deliveryUnknown?: boolean;
}

const MOVES: Record<WorkColumn, WorkColumn[]> = {
  todo: ['doing', 'blocked'],
  doing: ['todo', 'blocked', 'ready'],
  blocked: ['todo', 'doing'],
  ready: ['doing'],
};

/** Tarefa própria, ou tarefa do Moodle sem envio online ainda sem nota (design D4, D5). */
export function acceptsManualDelivery(card: Pick<CardState, 'origin'>, facts: MoodleFacts | null): boolean {
  return card.origin === 'own' || (facts !== null && facts.modname === 'assign' && facts.offline && !facts.graded);
}

/** Destinos manuais permitidos (design D4). Nunca inclui a coluna atual. */
export function allowedMoves(card: CardState, facts: MoodleFacts | null): BoardColumn[] {
  if (card.frozen) return [];
  const manual = acceptsManualDelivery(card, facts);
  switch (card.col) {
    case 'ready':
      return manual ? ['doing', 'delivered'] : ['doing'];
    case 'expired':
      return manual ? ['delivered'] : [];
    case 'delivered':
      return card.deliveredManually ? ['ready'] : [];
    default:
      return [...MOVES[card.col]];
  }
}

const leaveDelivered = (c: CardState, to: BoardColumn): CardState => ({
  ...c,
  col: to,
  deliveredAt: null,
  deliveredLate: false,
  deliveredManually: false,
});

const expire = (c: CardState): CardState => (isWorkColumn(c.col) ? { ...c, col: 'expired', prevCol: c.col } : c);

/** Estado depois de um fato novo ou da passagem do tempo (design §3.3). Idempotente. */
export function reconcile(card: CardState, facts: MoodleFacts | null, now: number): CardState {
  if (card.frozen) return card;
  const due = card.dueAt;
  const pastDue = due !== null && due <= now;

  if (card.origin === 'own') {
    if (card.col === 'delivered') return card;
    if (pastDue && card.col !== 'ready' && card.col !== 'expired') return expire(card);
    if (card.col === 'expired' && !pastDue) return { ...card, col: card.prevCol ?? 'todo' };
    return card;
  }

  const deliveredAuto = facts !== null && (facts.submitted || (facts.offline && facts.graded));
  if (deliveredAuto) {
    if (card.col === 'delivered') {
      const next = { ...card, deliveredManually: false, deliveredLate: card.deliveredLate || facts.late };
      return sameState(next, card) ? card : next;
    }
    return {
      ...card,
      col: 'delivered',
      prevCol: isWorkColumn(card.col) ? card.col : card.prevCol,
      deliveredManually: false,
      deliveredAt: facts.firstObservation ? Math.min(now, due ?? now) : now,
      deliveredLate: facts.late || card.col === 'expired',
    };
  }
  let c = card;
  if (c.col === 'delivered') {
    if (c.deliveredManually) return c;
    c = leaveDelivered(c, c.prevCol ?? 'todo');
  }
  if (pastDue && isWorkColumn(c.col)) return facts?.deliveryUnknown ? c : expire(c);
  if (c.col === 'expired' && !pastDue) return { ...c, col: c.prevCol ?? 'todo' };
  return c;
}

/** Movimento manual já validado contra `allowedMoves` (design §3.3, último parágrafo). */
export function manualMove(card: CardState, to: BoardColumn, now: number): CardState {
  const prevCol = isWorkColumn(card.col) ? card.col : card.prevCol;
  if (to === 'delivered') {
    return { ...card, col: to, prevCol, deliveredManually: true, deliveredAt: now, deliveredLate: card.dueAt !== null && now > card.dueAt };
  }
  if (card.col === 'delivered') return { ...leaveDelivered(card, to), prevCol };
  return { ...card, col: to, prevCol };
}

export function sameState(a: CardState, b: CardState): boolean {
  return (
    a.col === b.col &&
    a.prevCol === b.prevCol &&
    a.deliveredManually === b.deliveredManually &&
    a.deliveredAt === b.deliveredAt &&
    a.deliveredLate === b.deliveredLate
  );
}

export interface BoardBadgeFlags {
  noDue: boolean;
  late: boolean;
  graded: boolean;
  acceptsLate: boolean;
  removed: boolean;
  dueToday: boolean;
  dueTomorrow: boolean;
}

/** Fatos do item que os selos usam. */
export interface BadgeItem {
  modname: 'assign' | 'quiz';
  graded: boolean;
  accepts_submission: number | null;
  removed_at: number | null;
}

const dayKey = (sec: number) => {
  const d = new TZDate(sec * 1000, TZ);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};

/** Selos do cartão (design §3.4). */
export function badges(card: CardState, item: BadgeItem | null, now: number): BoardBadgeFlags {
  const work = isWorkColumn(card.col);
  const due = card.dueAt;
  const today = dayKey(now);
  const tomorrow = dayKey(new TZDate(now * 1000, TZ).setDate(new TZDate(now * 1000, TZ).getDate() + 1) / 1000);
  return {
    noDue: due === null,
    late: card.col === 'delivered' && card.deliveredLate,
    graded: item?.graded === true,
    acceptsLate: card.col === 'expired' && item?.modname === 'assign' && item.accepts_submission === 1,
    removed: item?.removed_at != null,
    dueToday: work && due !== null && due > now && dayKey(due) === today,
    dueTomorrow: work && due !== null && dayKey(due) === tomorrow,
  };
}
