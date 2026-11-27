import { DndContext, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { Note } from '@faculdoug/core';
import { Check, ChevronRight, GripHorizontal, MoreHorizontal, Pin } from 'lucide-react';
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
          className="note-menu-btn focus-ring flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] hover:bg-black/10"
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

function ListNote(props: NoteProps) {
  const { note, editing } = props;
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={noteAriaLabel(note.text)}
      data-note-id={note.id}
      data-note-color={note.color}
      onKeyDown={noteKeyDown(props)}
      onDoubleClick={() => !editing && props.onEdit()}
      className="sticky-note focus-ring"
      style={{ ...paper(note.color), position: 'relative', width: '100%', cursor: 'auto' }}
    >
      <NoteBody {...props} />
    </div>
  );
}

// Diálogos que o .html não tem (§11 e §13.4 item 5), no estilo do AlertDialog de configuracoes.html.
const MODAL_BACKDROP = 'fixed inset-0 z-50 flex items-center justify-center p-4';
const MODAL_BACKDROP_STYLE: CSSProperties = { background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' };
const MODAL_PANEL = 'glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6';
const SECONDARY_BTN = 'focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85';

function DateDialog({ note, onClose, onSave }: { note: Note; onClose: () => void; onSave: (date: string | null) => void }) {
  const [value, setValue] = useState(note.dueDate ?? '');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value);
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
      <label htmlFor="nota-data" className="block space-y-1.5">
        <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Data
        </span>
        <input
          id="nota-data"
          type="date"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          data-note-date-input
          className="focus-ring h-10 w-full rounded-[10px] px-3 text-[14px] font-medium"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        />
      </label>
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
          disabled={!valid}
          onClick={() => onSave(value)}
          className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-45"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          Salvar
        </button>
      </div>
    </HtmlDialog>
  );
}

/** A pilha 3D do canto do .html, como botão "Nova anotação" (§13.4 item 5: sem arrastar da pilha). */
function NewNoteStack({ color, onColor, onClick }: { color: NoteColor; onColor: (c: NoteColor) => void; onClick: () => void }) {
  return (
    <div className="flex flex-col items-end gap-2.5">
      <div
        id="stack-colors"
        className="flex items-center gap-1.5 rounded-[999px] px-2.5 py-1.5 shadow-lg"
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
            className="focus-ring h-4 w-4 rounded-full transition-transform"
            style={{
              backgroundColor: c.swatch,
              ...(color === c.id ? { transform: 'scale(1.28)', boxShadow: '0 0 0 2px var(--surface), 0 0 0 3.5px var(--primary)' } : {}),
            }}
          />
        ))}
      </div>
      <button
        type="button"
        id="postit-stack"
        data-new-note
        onClick={onClick}
        className="postit-stack-pad focus-ring"
        aria-label="Nova anotação"
        title="Clique para colar um novo post-it no mural"
      >
        <div className="stack-sheet stack-sheet-3" style={paper(color)} />
        <div className="stack-sheet stack-sheet-2" style={paper(color)} />
        <div className="stack-sheet stack-sheet-top flex flex-col items-center justify-center gap-1 p-3 text-center" style={paper(color)}>
          <GripHorizontal className="h-4 w-4 opacity-60" />
          <span className="text-[12px] font-semibold leading-tight">
            Nova
            <br />
            anotação
          </span>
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const list = notes ?? [];
  // "Ligar a uma cadeira": as cadeiras do semestre atual com Moodle (anotação só se liga a cadeira do Moodle).
  const courseOptions = (currentCourses ?? [])
    .filter((c) => c.moodleCourseId !== null)
    .map((c) => ({ id: c.moodleCourseId!, name: c.name }));

  /** Grava a posição limitada ao mural e leva o post-it ao topo. Pela seta, sem mudança de posição, não grava. */
  const move = (note: Note, dx: number, dy: number, onDrop = false) => {
    const pos = clampPosition(note.x + dx, note.y + dy);
    if (!onDrop && pos.x === note.x && pos.y === note.y) return;
    void update(note.id, pos, { z: raiseZ(list) });
  };

  // Ao soltar, sempre z = max(z) + 1 (design.md §11), mesmo quando o limite do mural segura a posição.
  const onDragEnd = (e: DragEndEvent) => {
    const note = list.find((n) => n.id === e.active.id);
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

  const stack = <NewNoteStack color={stackColor} onColor={setStackColor} onClick={() => void newNote()} />;

  return (
    <main data-notes-page className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-3 px-4 py-2 lg:px-8 lg:pb-6">
      <p className="px-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        {wide
          ? 'Clique na pilha para colar um post-it no mural. Clique duas vezes para escrever — com foco, setas movem e Enter edita.'
          : 'Fixadas primeiro, depois as mais recentes. Toque duas vezes para editar.'}
      </p>

      {!notes ? (
        <div aria-busy="true" className="mural-wall min-h-[600px] flex-1 animate-pulse rounded-[20px]" />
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
                {list.map((note) => (
                  <BoardNote key={note.id} {...propsOf(note)} />
                ))}
                {list.length === 0 ? <EmptyHint /> : null}
              </div>
            </DndContext>
          </div>
          <div className="absolute bottom-5 right-5 z-40 flex flex-col items-end gap-2.5">{stack}</div>
        </div>
      ) : (
        <>
          <div className="flex justify-end">{stack}</div>
          {list.length === 0 ? (
            <EmptyHint />
          ) : (
            <div data-note-list className="flex flex-col gap-5 pt-2">
              {narrowOrder(list).map((note) => (
                <ListNote key={note.id} {...propsOf(note)} />
              ))}
            </div>
          )}
        </>
      )}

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

function EmptyHint() {
  return (
    <p className="pointer-events-none p-5 text-[14px]" style={{ color: 'var(--text-muted)' }} data-notes-empty>
      Nenhuma anotação ainda. Clique na pilha para colar a primeira.
    </p>
  );
}
