// Cartão fechado do quadro (add-task-board design §8.1, §8.2): título em até 2 linhas, prazo, disciplina e selos.
import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { BoardCard, BoardColumn } from '@faculdoug/core';
import { ArrowRightLeft, CalendarClock, Check, Clock, EyeOff } from 'lucide-react';
import { DropdownMenu as DM } from 'radix-ui';
import { memo, useCallback, type ReactNode } from 'react';
import { columnLabel, dueLabel } from '@/lib/board';
import { courseDot } from './board-ui';

export interface CardDragData {
  card: BoardCard;
}

export interface CardDropData {
  column: BoardColumn;
  cardId: number | null;
}

/** Menu "Mover para…" com os destinos permitidos (§8.2); no desktop, ao lado do botão que o abriu. */
export function MoveDropdown({ card, onMove, trigger }: { card: BoardCard; onMove: (col: BoardColumn) => void; trigger: ReactNode }) {
  return (
    <DM.Root modal={false}>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content
          data-board-move={card.id}
          side="right"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="board-move-menu z-[70] min-w-[180px] rounded-[14px] p-1.5"
        >
          <DM.Label className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Mover para…
          </DM.Label>
          {card.allowedMoves.map((col) => (
            <DM.Item key={col} data-move-to={col} onSelect={() => onMove(col)} className="board-move-option focus-ring">
              {columnLabel(col)}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export const BoardCardView = memo(function BoardCardView({
  card,
  mobile,
  past,
  dragEnabled,
  dropEnabled,
  onOpen,
  onMove,
  onMoveSheet,
}: {
  card: BoardCard;
  mobile: boolean;
  /** Semestres anteriores: tudo só leitura. */
  past: boolean;
  dragEnabled: boolean;
  dropEnabled: boolean;
  onOpen: (id: number) => void;
  onMove: (card: BoardCard, col: BoardColumn) => void;
  /** Celular: "Mover para…" abre em bandeja. */
  onMoveSheet: (card: BoardCard) => void;
}) {
  const drag = useDraggable({ id: `card-${card.id}`, data: { card } satisfies CardDragData, disabled: !dragEnabled });
  const drop = useDroppable({ id: `over-${card.id}`, data: { column: card.column, cardId: card.id } satisfies CardDropData, disabled: !dropEnabled });
  const { setNodeRef: setDragRef } = drag;
  const { setNodeRef: setDropRef } = drop;
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      setDragRef(el);
      setDropRef(el);
    },
    [setDragRef, setDropRef],
  );
  const canMove = !past && card.allowedMoves.length > 0;
  const { badges } = card;
  const moveButton = (
    <button
      type="button"
      data-card-move={card.id}
      aria-label={`Mover ${card.title}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (mobile) onMoveSheet(card);
      }}
      className="board-card-move focus-ring relative z-[1] inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium"
    >
      <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
      <span>Mover</span>
    </button>
  );
  return (
    // O cartão não é um controle: o título é o botão que abre o detalhe e cobre o cartão (::after), e "Mover" fica
    // ao lado dele, sem controle dentro de controle. O arrasto usa só os ouvintes de ponteiro do dnd-kit.
    <article
      ref={setRef}
      {...drag.listeners}
      data-board-card={card.id}
      data-origin={card.origin}
      data-hidden={card.hidden ? 'true' : 'false'}
      data-dragging={drag.isDragging ? 'true' : undefined}
      data-drop-over={drop.isOver ? 'true' : undefined}
      className="board-card group relative min-w-0 rounded-[16px] px-3 py-2.5"
    >
      <div className="flex min-w-0 items-start justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span data-badge="origin" className={`board-pill shrink-0 ${card.origin === 'moodle' ? 'board-pill-moodle' : 'board-pill-own'}`}>
            {card.origin === 'moodle' ? 'Moodle' : 'Minha'}
          </span>
          {card.courseName ? (
            <span data-card-course className="flex min-w-0 max-w-full items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: courseDot(card.courseColor) }} />
              <span className="truncate">{card.courseName}</span>
              {past && card.term ? <span className="shrink-0 tabular-nums">· {card.term}</span> : null}
            </span>
          ) : past && card.term ? (
            <span className="text-[11.5px] font-medium tabular-nums" style={{ color: 'var(--board-text-muted)' }}>
              {card.term}
            </span>
          ) : null}
        </div>
        {canMove ? (mobile ? moveButton : <MoveDropdown card={card} onMove={(col) => onMove(card, col)} trigger={moveButton} />) : null}
      </div>
      <h3 className="mt-1.5">
        <button type="button" data-card-open onClick={() => onOpen(card.id)} className="board-card-open focus-ring rounded-[6px] text-left">
          <span data-card-title className="board-card-title text-[13.5px] font-semibold leading-[1.35] tracking-[-0.01em]">
            {card.title}
          </span>
        </button>
      </h3>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
        {card.dueAt ? (
          <span data-card-due className="inline-flex items-center gap-1 text-[11.5px] font-medium tabular-nums" style={{ color: card.column === 'expired' ? 'var(--board-urgent-fg)' : 'var(--board-text-muted)' }}>
            {card.column === 'delivered' ? <Check className="h-3 w-3 shrink-0" aria-hidden="true" /> : <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />}
            {dueLabel(card.dueAt)}
          </span>
        ) : null}
        {badges.dueToday ? (
          <span data-badge="dueToday" className="board-pill board-pill-urgent">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Hoje
          </span>
        ) : null}
        {badges.dueTomorrow ? (
          <span data-badge="dueTomorrow" className="board-pill board-pill-urgent">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Amanhã
          </span>
        ) : null}
        {badges.noDue ? (
          <span data-badge="noDue" className="board-pill board-pill-neutral">
            sem prazo
          </span>
        ) : null}
        {badges.late ? (
          <span data-badge="late" className="board-pill board-pill-warn">
            entregue com atraso
          </span>
        ) : null}
        {badges.graded ? (
          <span data-badge="graded" className="board-pill board-pill-ok">
            Nota saiu
          </span>
        ) : null}
        {badges.acceptsLate ? (
          <span data-badge="acceptsLate" className="board-pill board-pill-warn">
            ainda aceita envios
          </span>
        ) : null}
        {badges.removed ? (
          <span data-badge="removed" className="board-pill board-pill-urgent">
            removida do Moodle
          </span>
        ) : null}
        {card.hidden ? (
          <span className="board-pill board-pill-neutral">
            <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
            oculta
          </span>
        ) : null}
      </div>
    </article>
  );
});
