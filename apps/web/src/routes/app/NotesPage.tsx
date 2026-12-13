import { DndContext, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { Note } from '@faculdoug/core';
import { BookOpen, Calendar as CalendarIcon, Check, ChevronRight, GripHorizontal, MoreHorizontal, Pin, Plus, Trash2 } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { DropdownMenu as DM } from 'radix-ui';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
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
import { DatePicker } from '@/components/app/DatePicker';
import { useCourseNames, useNoteActions } from '@/components/app/useNoteActions';
import { BOARD, clampPosition, keyboardStep, narrowOrder, noteAriaLabel, noteDateLabel, noteRotation, raiseZ } from '@/lib/notes';
import { useCourses, useNotes } from '@/lib/queries';
import type { NoteColor } from '@/styles/tokens';

// Anotações copiado de docs/designs/anotacoes/anotacoes.html (design.md §13.4, emenda F5.6), com o arrastar do
// @dnd-kit e as regras de §11 (§13.4 item 5): área de 2400 × 1600 px rolando dentro do mural, rotação
// ((id*37)%7)-3, setas de 16/64 px, "Nova anotação" pela pilha (clique, sem arrastar dela), persistência, coluna
// abaixo de 1024 px. A moldura fica no AppShell.

const COLORS: { id: NoteColor; label: string; swatch: string }[] = [
  { id: 'amarelo', label: 'Amarelo', swatch: '#FDE047' },
  { id: 'rosa', label: 'Rosa', swatch: '#F9A8D4' },
  { id: 'lilas', label: 'Lilás', swatch: '#C4B5FD' },
  { id: 'verde', label: 'Verde', swatch: '#86EFAC' },
  { id: 'azul', label: 'Azul', swatch: '#7DD3FC' },
  { id: 'pessego', label: 'Pêssego', swatch: '#FDBA74' },
];

const paper = (color: NoteColor): CSSProperties => ({ background: `var(--note-${color}-bg)`, color: `var(--note-${color}-fg)` });

const WIDE_QUERY = '(min-width: 1024px)';
const subscribeWide = (cb: () => void) => {
  const mql = window.matchMedia(WIDE_QUERY);
  mql.addEventListener('change', cb);
  return () => mql.removeEventListener('change', cb);
};
/** ≥ 1024 px: mural com arraste; abaixo disso, coluna sem arrastar (design.md §11). */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => true);

type MenuAction = 'date' | 'delete' | 'pin' | { color: NoteColor } | { courseId: number | null };

interface NoteProps {
  note: Note;
  courseName: string | null;
  courseOptions: { id: number; name: string }[];
  editing: boolean;
  onEdit: () => void;
  onSave: (text: string) => void;
  onMove?: (dx: number, dy: number) => void;
  onMenu: (action: MenuAction) => void;
}

// Menu do post-it (#note-menu do .html): mesma superfície e itens; "Ligar a uma cadeira" abre um submenu.
const MENU_CLASS = 'z-50 w-56 rounded-[14px] p-1.5 shadow-2xl outline-none';
const MENU_STYLE: CSSProperties = {
  backgroundColor: 'var(--surface)',
  color: 'var(--text)',
  boxShadow: '0 20px 50px -12px rgba(0,0,0,0.38), 0 0 0 1px var(--border)',
};
const ITEM_CLASS =
  'flex w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium outline-none hover:opacity-80 data-[highlighted]:opacity-80';
const SEP = <DM.Separator className="my-1.5 h-px" style={{ backgroundColor: 'var(--border)' }} />;

function NoteMenu({ note, courseOptions, onMenu }: Pick<NoteProps, 'note' | 'courseOptions' | 'onMenu'>) {
  // Abre o diálogo depois que o menu fecha, para o foco não brigar com o dropdown.
  const later = (action: 'date' | 'delete') => () => setTimeout(() => onMenu(action), 0);
  const stop = { onPointerDown: (e: { stopPropagation: () => void }) => e.stopPropagation(), onDoubleClick: (e: { stopPropagation: () => void }) => e.stopPropagation() };
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button
          type="button"
          data-note-menu={note.id}
          aria-label="Opções do post-it"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="note-menu-btn focus-ring -mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] hover:bg-black/10 sm:m-0 sm:h-7 sm:w-7 sm:rounded-[8px]"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DM.Trigger>
      <DM.Portal>
        {/* O portal propaga eventos pela árvore React: sem isso, o post-it receberia o arraste e o duplo clique. */}
        <DM.Content align="end" sideOffset={6} className={MENU_CLASS} style={MENU_STYLE} {...stop}>
          <DM.Label className="px-2.5 py-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Cor
          </DM.Label>
          {COLORS.map((c) => (
            <DM.Item key={c.id} data-note-color-option={c.id} onSelect={() => onMenu({ color: c.id })} className={ITEM_CLASS}>
              <span className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: c.swatch }} />
                <span>{c.label}</span>
              </span>
              {note.color === c.id ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} /> : null}
            </DM.Item>
          ))}
          {SEP}
          <DM.Sub>
            <DM.SubTrigger data-note-action="course" className={ITEM_CLASS}>
              <span>Ligar a uma cadeira</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </DM.SubTrigger>
            <DM.Portal>
              <DM.SubContent sideOffset={6} className={MENU_CLASS} style={MENU_STYLE} {...stop}>
                {courseOptions.map((c) => (
                  <DM.Item key={c.id} data-note-course-option={c.id} onSelect={() => onMenu({ courseId: c.id })} className={`${ITEM_CLASS} gap-3`}>
                    <span>{c.name}</span>
                    {note.courseId === c.id ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} /> : null}
                  </DM.Item>
                ))}
                <DM.Item data-note-course-option="none" onSelect={() => onMenu({ courseId: null })} className={`${ITEM_CLASS} gap-3`}>
                  <span>Nenhuma</span>
                  {note.courseId === null ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} /> : null}
                </DM.Item>
              </DM.SubContent>
            </DM.Portal>
          </DM.Sub>
          <DM.Item data-note-action="date" onSelect={later('date')} className={ITEM_CLASS}>
            <span>Definir data</span>
          </DM.Item>
          <DM.Item data-note-action="pin" onSelect={() => onMenu('pin')} className={ITEM_CLASS}>
            <span>{note.pinned ? 'Desafixar' : 'Fixar'}</span>
          </DM.Item>
          {SEP}
          <DM.Item
            data-note-action="delete"
            onSelect={later('delete')}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] font-semibold outline-none hover:opacity-80 data-[highlighted]:opacity-80"
            style={{ color: 'var(--danger)' }}
          >
            <span>Excluir</span>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

/** Conteúdo do post-it do .html: selos, menu e texto (ou o editor). */
function NoteBody({ note, courseName, courseOptions, editing, onSave, onMenu }: NoteProps) {
  return (
    <>
      <div className="mb-2 flex items-start justify-between gap-1">
        <div className="flex flex-wrap items-center gap-1" data-note-seals>
          {note.pinned ? (
            <span data-note-pinned className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/10">
              <Pin className="h-3 w-3" />
              <span className="sr-only">Fixada</span>
            </span>
          ) : null}
          {courseName ? (
            <span className="max-w-[130px] truncate rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-semibold">{courseName}</span>
          ) : null}
          {note.dueDate ? (
            <span className="rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums">{noteDateLabel(note.dueDate)}</span>
          ) : null}
        </div>
        <NoteMenu note={note} courseOptions={courseOptions} onMenu={onMenu} />
      </div>
      {editing ? (
        <textarea
          data-note-editor
          aria-label="Texto da anotação"
          autoFocus
          maxLength={2000}
          defaultValue={note.text}
          onBlur={(e) => onSave(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          placeholder="Escreva sua anotação..."
          className="note-textarea h-28 w-full resize-none rounded-[8px] bg-black/10 p-2 text-[14px] leading-relaxed focus:outline-none"
        />
      ) : (
        <p className={`text-[14px] leading-relaxed ${note.text ? 'font-medium' : 'italic opacity-70'}`}>
          {note.text || 'Anotação vazia. Clique duas vezes para escrever.'}
        </p>
      )}
    </>
  );
}

function noteKeyDown(props: NoteProps) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || props.editing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      props.onEdit();
      return;
    }
    const step = props.onMove ? keyboardStep(e.key, e.shiftKey) : null;
    if (step) {
      e.preventDefault();
      props.onMove!(step.dx, step.dy);
    }
  };
}

function BoardNote(props: NoteProps) {
  const { note, editing } = props;
  const reduced = useReducedMotion() ?? false;
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: note.id, disabled: editing });
  const rot = noteRotation(note.id);
  // "stick onto wall" do .html (.just-stuck), por 330 ms depois de soltar
  const [stuck, setStuck] = useState(false);
  const wasDragging = useRef(false);
  useEffect(() => {
    if (wasDragging.current && !isDragging && !reduced) {
      setStuck(true);
      const id = setTimeout(() => setStuck(false), 330);
      wasDragging.current = false;
      return () => clearTimeout(id);
    }
    wasDragging.current = isDragging;
  }, [isDragging, reduced]);
  const dx = transform?.x ?? 0;
  const dy = transform?.y ?? 0;
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      role="group"
      tabIndex={0}
      aria-label={noteAriaLabel(note.text)}
      data-note-id={note.id}
      data-note-color={note.color}
      data-dragging={isDragging || undefined}
      onKeyDown={noteKeyDown(props)}
      onDoubleClick={() => !editing && props.onEdit()}
      className={`sticky-note focus-ring${isDragging ? ' is-dragging' : ''}${stuck ? ' just-stuck' : ''}`}
      style={
        {
          ...paper(note.color),
          // A posição fica em left/top (offsetLeft/offsetTop = x/y de §11); o transform do .html só leva o arraste e a rotação.
          left: note.x,
          top: note.y,
          zIndex: isDragging ? 100000 : note.z,
          cursor: editing ? 'auto' : undefined,
          // sem a transição de transform do .html: ao soltar, left/top já têm a posição nova
          transition: 'box-shadow 0.22s ease',
          '--nx': '0px',
          '--ny': '0px',
          '--nrot': `${rot}deg`,
          transform: isDragging
            ? `translate3d(${dx}px, ${dy}px, 0) rotate(${rot}deg) scale(${reduced ? 1 : 1.04})`
            : `translate3d(0px, 0px, 0) rotate(${rot}deg)`,
        } as CSSProperties
      }
    >
      <NoteBody {...props} />
    </div>
  );
}

/** Rotação orgânica suave para o mural mobile (até ±2.2°, respeitando movimento reduzido). */
const mobileRotation = (id: number): number => Number((noteRotation(id) * 0.72).toFixed(2));

function ListNote(props: NoteProps & { staggered: boolean }) {
  const { note, courseName, courseOptions, editing, onEdit, onMenu, staggered } = props;
  const reduced = useReducedMotion() ?? false;
  const rot = reduced ? 0 : mobileRotation(note.id);
  const hasSeals = Boolean(courseName || note.dueDate);
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={noteAriaLabel(note.text)}
      data-note-id={note.id}
      data-note-color={note.color}
      onKeyDown={noteKeyDown(props)}
      onClick={() => !editing && onEdit()}
      onDoubleClick={() => !editing && onEdit()}
      className={`sticky-note mobile-sticky-note focus-ring flex flex-col${staggered ? ' mt-2.5' : ''}`}
      style={{
        ...paper(note.color),
        transform: `rotate(${rot}deg)`,
      }}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1" data-note-seals>
          {note.pinned ? (
            <span
              data-note-pinned
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/12"
            >
              <Pin className="h-3 w-3" />
              <span className="sr-only">Fixada</span>
            </span>
          ) : null}
        </div>
        <div onClick={(e) => e.stopPropagation()}>
          <NoteMenu note={note} courseOptions={courseOptions} onMenu={onMenu} />
        </div>
      </div>

      <p
        className={`flex-1 break-words text-[13.5px] leading-[1.42] line-clamp-5 ${
          note.text ? 'font-medium' : 'italic opacity-70'
        }`}
      >
        {note.text || 'Toque para escrever...'}
      </p>

      {hasSeals ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1 pt-1">
          {courseName ? (
            <span className="max-w-full truncate rounded-full bg-black/10 px-2 py-0.5 text-[10.5px] font-semibold">
              {courseName}
            </span>
          ) : null}
          {note.dueDate ? (
            <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums">
              {noteDateLabel(note.dueDate)}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Editor focado em papel de post-it no mobile: evita teclado esmagando o quadrinho no mural. */
function MobileNoteEditor({
  note,
  courseName,
  courseOptions,
  onSave,
  onMenu,
}: {
  note: Note;
  courseName: string | null;
  courseOptions: { id: number; name: string }[];
  onSave: (text: string) => void;
  onMenu: (action: MenuAction) => void;
}) {
  const [draft, setDraft] = useState(note.text);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const finish = () => onSave(draftRef.current);

  return (
    <HtmlDialog
      open
      onOpenChange={(o) => {
        if (!o) finish();
      }}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4"
      backdropStyle={MODAL_BACKDROP_STYLE}
      panelClassName="mobile-note-sheet relative w-full max-w-[380px] rounded-[6px_6px_22px_6px] p-5 pt-6 shadow-2xl sm:my-auto"
      panelStyle={paper(note.color)}
      contentProps={{ 'data-mobile-note-editor': '' }}
    >
      <HtmlDialogTitle className="sr-only">Editar anotação</HtmlDialogTitle>
      <HtmlDialogDescription className="sr-only">
        Edite o texto, a cor, a cadeira ou a data do post-it.
      </HtmlDialogDescription>

      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onMenu('pin')}
          aria-pressed={note.pinned}
          className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] px-3 text-[12px] font-semibold transition-opacity active:opacity-75"
          style={{ backgroundColor: note.pinned ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.08)' }}
        >
          <Pin className="h-3.5 w-3.5" />
          <span>{note.pinned ? 'Fixada' : 'Fixar'}</span>
        </button>

        <button
          type="button"
          data-mobile-note-done
          onClick={finish}
          className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] bg-black/15 px-3.5 text-[12px] font-semibold transition-opacity active:opacity-75"
        >
          <Check className="h-3.5 w-3.5" />
          <span>Concluir</span>
        </button>
      </div>

      <textarea
        data-note-editor
        aria-label="Texto da anotação"
        autoFocus
        maxLength={2000}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            finish();
          }
        }}
        placeholder="Escreva sua anotação..."
        className="note-textarea min-h-[168px] w-full resize-none rounded-[10px] bg-black/8 p-3 text-[16px] font-medium leading-relaxed placeholder:opacity-60 focus:outline-none"
      />

      <div className="mt-3.5 space-y-3 border-t border-black/10 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2" role="group" aria-label="Cor do post-it">
            {COLORS.map((c) => {
              const active = note.color === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`Cor: ${c.label}`}
                  aria-pressed={active}
                  onClick={() => onMenu({ color: c.id })}
                  className="focus-ring h-6 w-6 rounded-full transition-transform active:scale-90"
                  style={{
                    backgroundColor: c.swatch,
                    boxShadow: active
                      ? '0 0 0 2px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.65)'
                      : '0 0 0 1px rgba(0, 0, 0, 0.2)',
                    transform: active ? 'scale(1.15)' : undefined,
                  }}
                />
              );
            })}
          </div>

          <button
            type="button"
            aria-label="Excluir anotação"
            onClick={() => {
              finish();
              setTimeout(() => onMenu('delete'), 0);
            }}
            className="focus-ring flex h-8 w-8 items-center justify-center rounded-[10px] bg-black/10 transition-opacity active:opacity-70"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DM.Root>
            <DM.Trigger asChild>
              <button
                type="button"
                className="focus-ring inline-flex h-8 max-w-[60%] items-center gap-1.5 rounded-[999px] bg-black/10 px-3 text-[12px] font-semibold transition-opacity active:opacity-75"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{courseName ?? 'Cadeira'}</span>
              </button>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="start" sideOffset={6} className={MENU_CLASS} style={MENU_STYLE}>
                {courseOptions.map((c) => (
                  <DM.Item key={c.id} onSelect={() => onMenu({ courseId: c.id })} className={`${ITEM_CLASS} gap-3`}>
                    <span className="truncate">{c.name}</span>
                    {note.courseId === c.id ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} /> : null}
                  </DM.Item>
                ))}
                <DM.Item onSelect={() => onMenu({ courseId: null })} className={`${ITEM_CLASS} gap-3`}>
                  <span>Nenhuma</span>
                  {note.courseId === null ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} /> : null}
                </DM.Item>
              </DM.Content>
            </DM.Portal>
          </DM.Root>

          <button
            type="button"
            onClick={() => {
              finish();
              setTimeout(() => onMenu('date'), 0);
            }}
            className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] bg-black/10 px-3 text-[12px] font-semibold tabular-nums transition-opacity active:opacity-75"
          >
            <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{note.dueDate ? noteDateLabel(note.dueDate) : 'Data'}</span>
          </button>
        </div>
      </div>
    </HtmlDialog>
  );
}

// Diálogos que o .html não tem (§11 e §13.4 item 5), no estilo do AlertDialog de configuracoes.html.
const MODAL_BACKDROP = 'fixed inset-0 z-50 flex items-center justify-center p-4';
const MODAL_BACKDROP_STYLE: CSSProperties = { background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' };
const MODAL_PANEL = 'glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6';
const SECONDARY_BTN = 'focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85';

function DateDialog({ note, onClose, onSave }: { note: Note; onClose: () => void; onSave: (date: string | null) => void }) {
  const [value, setValue] = useState<string | null>(note.dueDate);
  return (
    <HtmlDialog
      open
      onOpenChange={(o) => !o && onClose()}
      backdropClassName={MODAL_BACKDROP}
      backdropStyle={MODAL_BACKDROP_STYLE}
      panelClassName={MODAL_PANEL}
      panelStyle={{ color: 'var(--text)' }}
      contentProps={{ 'data-note-date-dialog': '' }}
    >
      <div className="space-y-1">
        <HtmlDialogTitle className="text-[16px] font-semibold">Definir data</HtmlDialogTitle>
        <HtmlDialogDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          A anotação aparece neste dia do Calendário.
        </HtmlDialogDescription>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="nota-data" className="block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Data
        </label>
        {/* Seletor estilizado no lugar do input de data nativo (emenda F5.9, §13.4 item 5). */}
        <DatePicker id="nota-data" value={value} onChange={setValue} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        {note.dueDate ? (
          <button type="button" onClick={() => onSave(null)} className={`${SECONDARY_BTN} mr-auto`} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            Remover data
          </button>
        ) : null}
        <button type="button" onClick={onClose} className={SECONDARY_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
          Cancelar
        </button>
        <button
          type="button"
          data-note-date-save
          disabled={value === null}
          onClick={() => value !== null && onSave(value)}
          className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-45"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          Salvar
        </button>
      </div>
    </HtmlDialog>
  );
}

/** Paleta de cores da pilha de post-its (no desktop fica sobre a pilha; no mobile, na barra limpa acima do mural). */
function StackColorSwatches({ color, onColor }: { color: NoteColor; onColor: (c: NoteColor) => void }) {
  return (
    <div
      id="stack-colors"
      className="flex items-center gap-0.5 rounded-[999px] px-1.5 py-1 shadow-lg sm:gap-1.5 sm:px-2.5 sm:py-1.5"
      style={{ backgroundColor: 'var(--surface)', boxShadow: 'var(--glass-btn-shadow)' }}
    >
      {COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-label={`Cor da pilha: ${c.label}`}
          aria-pressed={color === c.id}
          title={c.label}
          data-stack-color={c.id}
          onClick={() => onColor(c.id)}
          className="focus-ring flex h-11 w-11 items-center justify-center rounded-full sm:h-6 sm:w-6"
        >
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full transition-transform"
            style={{
              backgroundColor: c.swatch,
              ...(color === c.id ? { transform: 'scale(1.28)', boxShadow: '0 0 0 2px var(--surface), 0 0 0 3.5px var(--primary)' } : {}),
            }}
          />
        </button>
      ))}
    </div>
  );
}

/** A pilha 3D do canto do .html, como botão "Nova anotação" (§13.4 item 5: sem arrastar da pilha). */
function NewNoteStack({
  color,
  onColor,
  onClick,
  compact = false,
}: {
  color: NoteColor;
  onColor: (c: NoteColor) => void;
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col items-end gap-2.5">
      {!compact ? <StackColorSwatches color={color} onColor={onColor} /> : null}
      <button
        type="button"
        id="postit-stack"
        data-new-note
        onClick={onClick}
        className={`postit-stack-pad focus-ring${compact ? ' postit-stack-compact' : ''}`}
        aria-label="Nova anotação"
        title="Clique para colar um novo post-it no mural"
      >
        <div className="stack-sheet stack-sheet-3" style={paper(color)} />
        <div className="stack-sheet stack-sheet-2" style={paper(color)} />
        <div
          className={`stack-sheet stack-sheet-top flex flex-col items-center justify-center text-center ${
            compact ? 'gap-0.5 p-2' : 'gap-1 p-3'
          }`}
          style={paper(color)}
        >
          {compact ? (
            <>
              <Plus className="h-4 w-4 stroke-[2.4] opacity-80" />
              <span className="text-[11px] font-semibold leading-tight">Nova</span>
            </>
          ) : (
            <>
              <GripHorizontal className="h-4 w-4 opacity-60" />
              <span className="text-[12px] font-semibold leading-tight">
                Nova
                <br />
                anotação
              </span>
            </>
          )}
        </div>
      </button>
    </div>
  );
}

/** Anotações (design.md §11 e §13.4 item 5). */
export default function NotesPage() {
  const wide = useWide();
  const { data: notes } = useNotes();
  const { data: currentCourses } = useCourses('current');
  const courseNames = useCourseNames();
  const { update, create, remove } = useNoteActions();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'date' | 'delete'; note: Note } | null>(null);
  const [stackColor, setStackColor] = useState<NoteColor>('amarelo');
  const [onlyPinned, setOnlyPinned] = useState(false);
  // Posição do último arraste até o cache refletir: o useQuery só recebe o setQueryData num setTimeout(0) do
  // notifyManager, depois do commit em que o dnd-kit zera o transform; sem isto, o post-it volta um frame ao lugar antigo.
  const [drop, setDrop] = useState<{ id: number; x: number; y: number; fromX: number; fromY: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const list = notes ?? [];
  const board = drop ? list.map((n) => (n.id === drop.id ? { ...n, x: drop.x, y: drop.y } : n)) : list;
  // Sai quando o cache chega à posição solta, ou quando ela muda para outra (seta, outra aba).
  const cached = drop ? list.find((n) => n.id === drop.id) : undefined;
  const dropSettled = drop !== null && (!cached || (cached.x === drop.x && cached.y === drop.y) || cached.x !== drop.fromX || cached.y !== drop.fromY);
  useEffect(() => {
    if (dropSettled) setDrop(null);
  }, [dropSettled]);
  const pinnedCount = list.filter((n) => n.pinned).length;
  const mobileNotes = narrowOrder(onlyPinned && pinnedCount > 0 ? list.filter((n) => n.pinned) : list);
  const editingNote = !wide && editingId !== null ? (list.find((n) => n.id === editingId) ?? null) : null;
  // "Ligar a uma cadeira": as cadeiras do semestre atual com Moodle (anotação só se liga a cadeira do Moodle).
  const courseOptions = (currentCourses ?? [])
    .filter((c) => c.moodleCourseId !== null)
    .map((c) => ({ id: c.moodleCourseId!, name: c.name }));

  /** Grava a posição limitada ao mural e leva o post-it ao topo. Pela seta, sem mudança de posição, não grava. */
  const move = (note: Note, dx: number, dy: number, onDrop = false) => {
    const pos = clampPosition(note.x + dx, note.y + dy);
    if (!onDrop && pos.x === note.x && pos.y === note.y) return;
    if (onDrop) setDrop({ id: note.id, ...pos, fromX: note.x, fromY: note.y });
    void update(note.id, pos, { z: raiseZ(list) }).then((saved) => {
      // PATCH falhou: o cache volta à posição antiga, e o post-it não pode ficar preso onde foi solto.
      if (!saved && onDrop) setDrop((d) => (d && d.id === note.id && d.x === pos.x && d.y === pos.y ? null : d));
    });
  };

  // Ao soltar, sempre z = max(z) + 1 (design.md §11), mesmo quando o limite do mural segura a posição.
  // Chamado pelo dnd-kit no mesmo lote que zera o transform: o setDrop entra no mesmo commit.
  const onDragEnd = (e: DragEndEvent) => {
    const note = board.find((n) => n.id === e.active.id);
    if (note) move(note, e.delta.x, e.delta.y, true);
  };

  const newNote = async () => {
    const el = scrollRef.current;
    // Centro da área visível do mural; sem mural (layout estreito), o centro do mural.
    const cx = el ? el.scrollLeft + el.clientWidth / 2 : BOARD.width / 2;
    const cy = el ? el.scrollTop + el.clientHeight / 2 : BOARD.height / 2;
    const pos = clampPosition(Math.round(cx - BOARD.noteWidth / 2), Math.round(cy - BOARD.noteHeight / 2));
    const note = await create(pos.x, pos.y, stackColor);
    if (note) setEditingId(note.id);
  };

  const propsOf = (note: Note): NoteProps => ({
    note,
    courseName: note.courseId !== null ? (courseNames.get(note.courseId) ?? null) : null,
    courseOptions,
    editing: editingId === note.id,
    onEdit: () => setEditingId(note.id),
    onSave: (text) => {
      setEditingId(null);
      if (text !== note.text) void update(note.id, { text });
    },
    onMove: wide ? (dx, dy) => move(note, dx, dy) : undefined,
    onMenu: (action) => {
      if (action === 'pin') void update(note.id, { pinned: !note.pinned });
      else if (typeof action === 'object' && 'color' in action) void update(note.id, { color: action.color });
      else if (typeof action === 'object') void update(note.id, { courseId: action.courseId });
      else setDialog({ kind: action, note });
    },
  });

  const stack = <NewNoteStack color={stackColor} onColor={setStackColor} onClick={() => void newNote()} compact={!wide} />;

  return (
    <main data-notes-page className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-2.5 px-3 pt-1 pb-2 lg:gap-3 lg:px-8 lg:py-2 lg:pb-6">
      {wide ? (
        <p className="px-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Clique na pilha para colar um post-it no mural. Clique duas vezes para escrever — com foco, setas movem e Enter edita.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-[12px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {!notes
                ? ''
                : list.length === 0
                  ? 'Mural vazio'
                  : `${list.length} ${list.length === 1 ? 'post-it' : 'post-its'}`}
            </p>
            {pinnedCount > 0 ? (
              <button
                type="button"
                aria-pressed={onlyPinned}
                onClick={() => setOnlyPinned((v) => !v)}
                className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold transition-colors"
                style={
                  onlyPinned
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
                    : { backgroundColor: 'var(--surface)', color: 'var(--text-muted)', boxShadow: '0 0 0 1px var(--border)' }
                }
              >
                <Pin className="h-3 w-3" />
                <span>Fixados ({pinnedCount})</span>
              </button>
            ) : null}
          </div>
          <StackColorSwatches color={stackColor} onColor={setStackColor} />
        </div>
      )}

      {!notes ? (
        <div aria-busy="true" className="mural-wall min-h-[540px] flex-1 animate-pulse rounded-[20px]" />
      ) : wide ? (
        <div id="mural-board" className="mural-wall relative min-h-[600px] flex-1 overflow-hidden rounded-[20px]">
          {/* A área de 2400 × 1600 px de §11 rola dentro do mural do .html. */}
          <div
            ref={scrollRef}
            data-note-board-scroll
            role="region"
            aria-label="Mural de post-its"
            tabIndex={0}
            className="focus-ring absolute inset-0 overflow-auto"
          >
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
              <div
                data-note-board
                id="notes-layer"
                className="relative"
                style={{
                  width: BOARD.width,
                  height: BOARD.height,
                  backgroundImage: 'radial-gradient(var(--board-dot) 1.5px, transparent 1.5px)',
                  backgroundSize: '26px 26px',
                }}
              >
                {board.map((note) => (
                  <BoardNote key={note.id} {...propsOf(note)} />
                ))}
                {list.length === 0 ? <EmptyHint /> : null}
              </div>
            </DndContext>
          </div>
          <div className="absolute bottom-5 right-5 z-40 flex flex-col items-end gap-2.5">{stack}</div>
        </div>
      ) : (
        <div className="mural-wall mobile-mural-wall relative flex-1 min-h-[calc(100dvh-190px)] rounded-[22px] px-3.5 pt-5 pb-36">
          {mobileNotes.length === 0 ? (
            <EmptyHint mobile />
          ) : (
            <div data-note-list className="grid grid-cols-2 items-start gap-x-3.5 gap-y-5">
              {mobileNotes.map((note, idx) => (
                <ListNote key={note.id} {...propsOf(note)} staggered={mobileNotes.length > 1 && idx % 2 === 1} />
              ))}
            </div>
          )}
          <div className="fixed right-4 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+76px)] z-20 flex flex-col items-end">
            {stack}
          </div>
        </div>
      )}

      {editingNote ? (
        <MobileNoteEditor
          key={editingNote.id}
          note={editingNote}
          courseName={editingNote.courseId !== null ? (courseNames.get(editingNote.courseId) ?? null) : null}
          courseOptions={courseOptions}
          onSave={(text) => {
            setEditingId(null);
            if (text !== editingNote.text) void update(editingNote.id, { text });
          }}
          onMenu={propsOf(editingNote).onMenu}
        />
      ) : null}

      {dialog?.kind === 'date' ? (
        <DateDialog
          note={dialog.note}
          onClose={() => setDialog(null)}
          onSave={(dueDate) => {
            setDialog(null);
            void update(dialog.note.id, { dueDate });
          }}
        />
      ) : null}
      <HtmlAlertDialog
        open={dialog?.kind === 'delete'}
        onOpenChange={(o) => !o && setDialog(null)}
        backdropClassName={MODAL_BACKDROP}
        backdropStyle={MODAL_BACKDROP_STYLE}
        panelClassName={MODAL_PANEL}
        panelStyle={{ color: 'var(--text)' }}
      >
        <div className="space-y-1">
          <HtmlAlertTitle className="text-[16px] font-semibold">Excluir esta anotação?</HtmlAlertTitle>
          <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Ela sai do mural, do Calendário e do detalhe da cadeira. Não dá para desfazer.
          </HtmlAlertDescription>
        </div>
        <div className="flex items-center justify-end gap-2.5">
          <HtmlAlertCancel data-note-delete-cancel className={SECONDARY_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            Cancelar
          </HtmlAlertCancel>
          <HtmlAlertAction
            data-note-delete-confirm
            onClick={() => {
              if (dialog?.kind === 'delete') {
                void remove(dialog.note.id);
                toast('Post-it removido do mural.');
              }
            }}
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
          >
            Excluir
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </main>
  );
}

function EmptyHint({ mobile = false }: { mobile?: boolean }) {
  if (mobile) {
    return (
      <div className="flex min-h-[300px] flex-col items-center justify-center px-6 text-center" data-notes-empty>
        <div
          aria-hidden="true"
          className="mb-4 flex h-24 w-24 -rotate-3 items-center justify-center rounded-[6px_6px_16px_6px] border border-dashed"
          style={{ borderColor: 'var(--border)', backgroundColor: 'color-mix(in srgb, var(--surface) 45%, transparent)' }}
        >
          <Plus className="h-6 w-6 opacity-40" style={{ color: 'var(--text-muted)' }} />
        </div>
        <p className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
          Nenhuma anotação no mural
        </p>
        <p className="mt-1 max-w-[230px] text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Toque na pilha de post-its abaixo para colar sua primeira anotação.
        </p>
      </div>
    );
  }
  return (
    <p className="pointer-events-none p-5 text-[14px]" style={{ color: 'var(--text-muted)' }} data-notes-empty>
      Nenhuma anotação ainda. Clique na pilha para colar a primeira.
    </p>
  );
}
