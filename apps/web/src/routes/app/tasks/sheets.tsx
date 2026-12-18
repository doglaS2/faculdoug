// Bandejas e pop-ups do quadro (add-task-board design D16, §8.3, §8.6): todos no `HtmlDialog`, que vira bandeja
// abaixo de 640 px (arrasto pela alça e pelo cabeçalho, toque fora e Esc, sem X) e painel centrado de 640 a 899 px.
import type { BoardCard, BoardCardCreate, BoardColumn } from '@faculdoug/core';
import { useState } from 'react';
import {
  HtmlAlertAction,
  HtmlAlertCancel,
  HtmlAlertDescription,
  HtmlAlertDialog,
  HtmlAlertTitle,
  HtmlDialog,
  HtmlDialogDescription,
  HtmlDialogTitle,
} from '@/components/app/HtmlDialog';
import { GlassSelect } from '@/components/app/GlassSelect';
import { BOARD_RANGES, columnLabel, type BoardRange } from '@/lib/board';
import { composerCloseAction } from '../composer-close';
import { draftDirty, draftDue, EMPTY_DRAFT, OwnFields, type OwnDraft } from './OwnFields';

export const BACKDROP = 'board-backdrop fixed inset-0 z-50 flex items-center justify-center p-4';
export const BACKDROP_STYLE = { background: 'var(--board-scrim)', backdropFilter: 'blur(8px)' } as const;
export const PANEL = 'board-sheet relative w-full rounded-[20px] p-5';
const OPTION = 'board-sheet-option focus-ring flex h-12 w-full items-center justify-between rounded-[14px] px-4 text-[14px] font-semibold';

/** "Mover para…" no celular (§8.3): só os destinos permitidos; tocar fora fecha sem mover. */
export function MoveSheet({ card, onClose, onMove }: { card: BoardCard | null; onClose: () => void; onMove: (card: BoardCard, col: BoardColumn) => void }) {
  return (
    <HtmlDialog
      open={card !== null}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      backdropClassName={BACKDROP}
      backdropStyle={BACKDROP_STYLE}
      panelClassName={`${PANEL} max-w-[380px] space-y-3`}
      contentProps={{ 'data-board-move': card ? String(card.id) : undefined, 'aria-describedby': undefined }}
    >
      <HtmlDialogTitle data-sheet-drag className="text-[16px] font-semibold" style={{ color: 'var(--board-text)' }}>
        Mover para…
      </HtmlDialogTitle>
      <div className="space-y-2">
        {(card?.allowedMoves ?? []).map((col) => (
          <button
            key={col}
            type="button"
            data-move-to={col}
            onClick={() => {
              if (card) onMove(card, col);
              onClose();
            }}
            className={OPTION}
          >
            {columnLabel(col)}
          </button>
        ))}
      </div>
    </HtmlDialog>
  );
}

/** Filtro do Entregue no celular (§8.4). */
export function RangeSheet({ open, value, onClose, onChange }: { open: boolean; value: BoardRange; onClose: () => void; onChange: (r: BoardRange) => void }) {
  return (
    <HtmlDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      backdropClassName={BACKDROP}
      backdropStyle={BACKDROP_STYLE}
      panelClassName={`${PANEL} max-w-[380px] space-y-3`}
      contentProps={{ 'data-board-range-sheet': '', 'aria-describedby': undefined }}
    >
      <HtmlDialogTitle data-sheet-drag className="text-[16px] font-semibold" style={{ color: 'var(--board-text)' }}>
        Entregue: período
      </HtmlDialogTitle>
      <div className="space-y-2">
        {BOARD_RANGES.map((r) => (
          <button
            key={r.value}
            type="button"
            data-board-range={r.value}
            aria-pressed={r.value === value}
            onClick={() => {
              onChange(r.value);
              onClose();
            }}
            className={OPTION}
          >
            {r.label}
          </button>
        ))}
      </div>
    </HtmlDialog>
  );
}

/** Confirmação "Excluir esta tarefa?" (§8.5). */
export function DeleteConfirm({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void }) {
  return (
    <HtmlAlertDialog
      open={open}
      onOpenChange={onOpenChange}
      backdropClassName="board-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4"
      backdropStyle={BACKDROP_STYLE}
      panelClassName={`${PANEL} max-w-[400px] space-y-5`}
    >
      <div className="space-y-1">
        <HtmlAlertTitle className="text-[16px] font-semibold" style={{ color: 'var(--board-text)' }}>
          Excluir esta tarefa?
        </HtmlAlertTitle>
        <HtmlAlertDescription className="text-[13px]" style={{ color: 'var(--board-text-muted)' }}>
          O cartão sai do quadro e não volta.
        </HtmlAlertDescription>
      </div>
      <div className="flex items-center justify-end gap-2.5">
        <HtmlAlertCancel className="board-btn focus-ring inline-flex h-10 items-center rounded-full px-4 text-[13px] font-semibold">Cancelar</HtmlAlertCancel>
        <HtmlAlertAction data-confirm-delete onClick={onConfirm} className="board-btn-danger focus-ring inline-flex h-10 items-center rounded-full px-4 text-[13px] font-semibold">
          Excluir
        </HtmlAlertAction>
      </div>
    </HtmlAlertDialog>
  );
}

const WORK: BoardColumn[] = ['todo', 'doing', 'blocked', 'ready'];

/** Nova tarefa (§8.6, D16): rascunho preenchido pede "Descartar esta tarefa?"; durante a criação não fecha. */
export function NewTaskDialog({
  open,
  courses,
  onClose,
  onCreate,
}: {
  open: boolean;
  courses: { id: number; name: string }[];
  onClose: () => void;
  onCreate: (input: BoardCardCreate) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<OwnDraft>(EMPTY_DRAFT);
  const [column, setColumn] = useState<BoardColumn>('todo');
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const close = () => {
    setDraft(EMPTY_DRAFT);
    setColumn('todo');
    onClose();
  };
  const requestClose = () => {
    const action = composerCloseAction(draftDirty(draft), creating);
    if (action === 'confirm') setConfirm(true);
    else if (action === 'close') close();
  };
  const submit = async () => {
    if (draft.title.trim() === '' || creating) return;
    setCreating(true);
    const ok = await onCreate({
      title: draft.title.trim(),
      due: draftDue(draft),
      courseId: draft.courseId,
      column: column as BoardCardCreate['column'],
      description: draft.description,
      steps: draft.steps,
      links: draft.links,
      observations: draft.observations,
    });
    setCreating(false);
    if (ok) close();
  };
  return (
    <>
      <HtmlDialog
        open={open}
        onOpenChange={(o) => {
          if (!o) requestClose();
        }}
        backdropClassName={BACKDROP}
        backdropStyle={BACKDROP_STYLE}
        panelClassName={`${PANEL} max-w-[560px] space-y-4`}
        contentProps={{ 'data-board-new-dialog': '' }}
        header={
          <>
            <HtmlDialogTitle data-sheet-drag className="text-[17px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--board-text)' }}>
              Nova tarefa
            </HtmlDialogTitle>
            <HtmlDialogDescription className="sr-only">Só o título é obrigatório.</HtmlDialogDescription>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <OwnFields draft={draft} courses={courses} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
          <div className="space-y-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--board-text)' }}>
            <span>Coluna</span>
            <GlassSelect value={column} options={WORK.map((c) => ({ value: c, label: columnLabel(c) }))} label="Coluna" onChange={setColumn} triggerProps={{ 'data-field': 'column' }} />
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button type="button" onClick={requestClose} className="board-btn focus-ring hidden h-10 items-center rounded-full px-4 text-[13px] font-semibold sm:inline-flex">
              Cancelar
            </button>
            <button type="submit" data-board-create disabled={draft.title.trim() === '' || creating} className="board-btn-primary focus-ring inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-semibold disabled:opacity-50">
              {creating ? 'Criando…' : 'Criar tarefa'}
            </button>
          </div>
        </form>
      </HtmlDialog>
      <HtmlAlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        backdropClassName="board-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4"
        backdropStyle={BACKDROP_STYLE}
        panelClassName={`${PANEL} max-w-[400px] space-y-5`}
      >
        <div className="space-y-1">
          <HtmlAlertTitle className="text-[16px] font-semibold" style={{ color: 'var(--board-text)' }}>
            Descartar esta tarefa?
          </HtmlAlertTitle>
          <HtmlAlertDescription className="text-[13px]" style={{ color: 'var(--board-text-muted)' }}>
            O que você digitou será perdido.
          </HtmlAlertDescription>
        </div>
        <div className="flex items-center justify-end gap-2.5">
          <HtmlAlertCancel data-keep-editing className="board-btn focus-ring inline-flex h-10 items-center rounded-full px-4 text-[13px] font-semibold">
            Continuar editando
          </HtmlAlertCancel>
          <HtmlAlertAction data-confirm-discard onClick={close} className="board-btn-danger focus-ring inline-flex h-10 items-center rounded-full px-4 text-[13px] font-semibold">
            Descartar
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </>
  );
}
