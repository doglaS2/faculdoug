// Funções puras do quadro de tarefas (add-task-board design §8): colunas, textos, janela do Entregue e arrasto.
import type { BoardCard, BoardColumn } from '@faculdoug/core';
import { BOARD_OWN_TASK_LIMIT, formatTz } from '@faculdoug/core';

export const BOARD_COLUMNS: readonly BoardColumn[] = ['todo', 'doing', 'blocked', 'ready', 'delivered', 'expired'];

/** Teto de tarefas próprias atingido (harden-delta-review-findings, D-1). */
export const CARD_LIMIT_TEXT = `Você chegou ao limite de ${BOARD_OWN_TASK_LIMIT} tarefas neste semestre. Apague alguma para criar outra.`;

/** Texto do aviso quando criar a tarefa falha: `card_limit` tem o seu; o resto fica com o de quem chama. */
export const createFailedText = (code: string | null, fallback: string): string => (code === 'card_limit' ? CARD_LIMIT_TEXT : fallback);

const LABELS: Record<BoardColumn, string> = {
  todo: 'A fazer',
  doing: 'Fazendo',
  blocked: 'Travado',
  ready: 'Pronto',
  delivered: 'Entregue',
  expired: 'Expiradas',
};
export const columnLabel = (col: BoardColumn): string => LABELS[col];

/** Filtro do Entregue (§8.4): dias ou o semestre inteiro. */
export type BoardRange = '7' | '14' | '30' | 'semester';
export const BOARD_RANGES: readonly { value: BoardRange; label: string }[] = [
  { value: '7', label: '7 dias' },
  { value: '14', label: '14 dias' },
  { value: '30', label: '30 dias' },
  { value: 'semester', label: 'Semestre' },
];
export const BOARD_RANGE_KEY = 'faculdoug.board.range';
export const readBoardRange = (raw: string | null): BoardRange => (BOARD_RANGES.some((r) => r.value === raw) ? (raw as BoardRange) : '7');

const EMPTY: Record<Exclude<BoardColumn, 'delivered'>, string> = {
  todo: 'Nada para começar.',
  doing: 'Nada em andamento.',
  blocked: 'Nada travado.',
  ready: 'Nada pronto para entregar.',
  expired: 'Nada vencido.',
};
/** Texto de cada coluna vazia (§8.7). */
export function emptyText(col: BoardColumn, range: BoardRange): string {
  if (col !== 'delivered') return EMPTY[col];
  return range === 'semester' ? 'Nenhuma entrega neste semestre.' : `Nenhuma entrega nos últimos ${range} dias.`;
}

/** "até dd/mm, HH:mm" no fuso de São Paulo. */
export const dueLabel = (iso: string): string => `até ${formatTz(new Date(iso), "dd/MM', 'HH:mm")}`;

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "16 dez · Semestre 2026/2" (§8.2). */
export function boardChip(now: Date, term: string): string {
  const [day, month] = formatTz(now, 'd M').split(' ').map(Number) as [number, number];
  return `${day} ${MONTHS[month - 1]} · Semestre ${term}`;
}

/** Cartões em Entregue: os da janela ficam à vista e o resto recolhido atrás de "Ver todas (+n)" (§8.4). */
export function deliveredWindow(cards: BoardCard[], range: BoardRange, expanded: boolean, now: Date): { visible: BoardCard[]; hidden: number } {
  if (expanded || range === 'semester') return { visible: cards, hidden: 0 };
  const since = now.getTime() - Number(range) * 86_400_000;
  const visible = cards.filter((c) => c.deliveredAt === null || new Date(c.deliveredAt).getTime() >= since);
  return { visible, hidden: cards.length - visible.length };
}

/** Dica da coluna durante o arrasto: cadeado nas proibidas, "Soltar" na permitida (ou na própria) sob o cartão. */
export function dropHint(card: Pick<BoardCard, 'column' | 'allowedMoves'>, col: BoardColumn, over: BoardColumn | null): 'lock' | 'drop' | null {
  const allowed = col === card.column || card.allowedMoves.includes(col);
  if (!allowed) return 'lock';
  return over === col ? 'drop' : null;
}

/**
 * Posição ao soltar (§8.2): sobre um cartão = logo depois dele; no vazio da coluna = no fim; coluna vazia = topo.
 * `null` = soltar sobre o próprio cartão (nada muda).
 */
export function dropTarget(columnCards: BoardCard[], movingId: number, overCardId: number | null): { afterId: number | null } | null {
  if (overCardId === movingId) return null;
  if (overCardId !== null) return { afterId: overCardId };
  const others = columnCards.filter((c) => c.id !== movingId);
  return { afterId: others.at(-1)?.id ?? null };
}

/** Movimento otimista: `afterId` nulo = topo da coluna (D14); senão logo depois do cartão. */
export function moveCard(cards: BoardCard[], id: number, column: BoardColumn, afterId: number | null): BoardCard[] {
  const dest = cards.filter((c) => c.column === column && c.id !== id).sort((a, b) => a.position - b.position);
  let position: number;
  if (afterId === null) position = (dest[0]?.position ?? 1) - 1;
  else {
    const i = dest.findIndex((c) => c.id === afterId);
    const prev = dest[i];
    const next = dest[i + 1];
    position = prev === undefined ? (dest.at(-1)?.position ?? 0) + 1 : next === undefined ? prev.position + 1 : (prev.position + next.position) / 2;
  }
  return cards.map((c) => (c.id === id ? { ...c, column, position } : c));
}

/** Cartões de uma coluna em ordem de posição. */
export const columnCards = (cards: BoardCard[], col: BoardColumn): BoardCard[] =>
  cards.filter((c) => c.column === col).sort((a, b) => a.position - b.position || a.id - b.id);
