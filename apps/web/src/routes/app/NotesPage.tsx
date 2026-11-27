import { DndContext, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import type { Note } from '@faculdoug/core';
import { Check, MoreHorizontal, Pin, Plus, StickyNote, Trash2 } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { useCourseNames, useNoteActions } from '@/components/app/useNoteActions';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { BOARD, clampPosition, keyboardStep, narrowOrder, noteAriaLabel, noteDateLabel, noteRotation, raiseZ } from '@/lib/notes';
import { useCourses, useNotes } from '@/lib/queries';
import type { NoteColor } from '@/styles/tokens';

// Anotações: visual portado de docs/designs/anotacoes/AnotacoesScreen.tsx, com o arrastar do @dnd-kit e as
// regras de design.md §11 (design.md §13.4 item 5). A moldura fica no AppShell.

const COLOR_OPTIONS: Array<{ id: NoteColor; label: string; surfaceClass: string; dotVar: string }> = [
  { id: 'amarelo', label: 'Amarelo', surfaceClass: 'bg-[var(--surface)] ring-1 ring-[var(--warning)]/35', dotVar: 'var(--warning)' },
  { id: 'rosa', label: 'Rosa', surfaceClass: 'bg-[var(--surface)] ring-1 ring-[var(--danger)]/35', dotVar: 'var(--danger)' },
  { id: 'lilas', label: 'Lilás', surfaceClass: 'bg-[var(--accent)] ring-1 ring-[var(--primary)]/30', dotVar: 'var(--primary)' },
  { id: 'verde', label: 'Verde', surfaceClass: 'bg-[var(--surface)] ring-1 ring-[var(--success)]/35', dotVar: 'var(--success)' },
  { id: 'azul', label: 'Azul', surfaceClass: 'bg-[var(--surface-2)] ring-1 ring-[var(--accent-2)]/35', dotVar: 'var(--accent-2)' },
  { id: 'pessego', label: 'Pêssego', surfaceClass: 'bg-[var(--surface-2)] ring-1 ring-[var(--warning)]/30', dotVar: 'var(--warning)' },
];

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

function NoteMenu({ note, courseOptions, onMenu }: Pick<NoteProps, 'note' | 'courseOptions' | 'onMenu'>) {
  // Abre o diálogo depois que o menu fecha, para o foco não brigar com o dropdown.
  const later = (action: 'date' | 'delete') => () => setTimeout(() => onMenu(action), 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-note-menu={note.id}
          aria-label="Opções do post-it"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="h-7 w-7 rounded-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-52 rounded-[14px] border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
        // O portal propaga eventos pela árvore React: sem isso, o post-it receberia o arraste e o duplo clique.
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuLabel className="text-[12px] text-[var(--text-muted)]">Cor</DropdownMenuLabel>
        {COLOR_OPTIONS.map((opt) => (
          <DropdownMenuItem
            key={opt.id}
            data-note-color-option={opt.id}
            onClick={() => onMenu({ color: opt.id })}
            className="flex items-center justify-between text-[13px]"
          >
            <span className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-[999px]" style={{ backgroundColor: opt.dotVar }} />
              <span>{opt.label}</span>
            </span>
            {note.color === opt.id && <Check className="h-3.5 w-3.5 text-[var(--primary)] dark:text-[var(--accent-2)]" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-note-action="course">Ligar a uma cadeira</DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            className="rounded-[14px] border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {courseOptions.map((c) => (
              <DropdownMenuItem
                key={c.id}
                data-note-course-option={c.id}
                onClick={() => onMenu({ courseId: c.id })}
                className="flex items-center justify-between gap-3 text-[13px]"
              >
                <span>{c.name}</span>
                {note.courseId === c.id && <Check className="h-3.5 w-3.5 text-[var(--primary)] dark:text-[var(--accent-2)]" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              data-note-course-option="none"
              onClick={() => onMenu({ courseId: null })}
              className="flex items-center justify-between gap-3 text-[13px]"
            >
              <span>Nenhuma</span>
              {note.courseId === null && <Check className="h-3.5 w-3.5 text-[var(--primary)] dark:text-[var(--accent-2)]" />}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem data-note-action="date" onSelect={later('date')}>
          Definir data
        </DropdownMenuItem>
        <DropdownMenuItem data-note-action="pin" onClick={() => onMenu('pin')}>
          {note.pinned ? 'Desafixar' : 'Fixar'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-note-action="delete" onSelect={later('delete')} className="text-[var(--danger)]">
          <Trash2 className="mr-2 h-3.5 w-3.5" />
          Excluir
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Conteúdo do post-it do design: ponto de cor, menu, selos e texto (ou o editor). */
function NoteBody({ note, courseName, courseOptions, editing, onSave, onMenu }: NoteProps) {
  const colorMeta = COLOR_OPTIONS.find((c) => c.id === note.color) ?? COLOR_OPTIONS[0]!;
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[999px]" style={{ backgroundColor: colorMeta.dotVar }} />
        <NoteMenu note={note} courseOptions={courseOptions} onMenu={onMenu} />
      </div>

      {(note.pinned || courseName || note.dueDate) && (
        <div className="mb-2.5 flex flex-wrap items-center gap-1" data-note-seals>
          {note.pinned && (
            <span
              data-note-pinned
              className="inline-flex h-5 w-5 items-center justify-center rounded-[999px] bg-[var(--surface-2)] text-[var(--primary)] dark:text-[var(--accent-2)]"
            >
              <Pin className="h-3 w-3" />
              <span className="sr-only">Fixada</span>
            </span>
          )}
          {courseName && (
            <span className="max-w-[140px] truncate rounded-[999px] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
              {courseName}
            </span>
          )}
          {note.dueDate && (
            <span className="rounded-[999px] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
              {noteDateLabel(note.dueDate)}
            </span>
          )}
        </div>
      )}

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
          className="h-28 w-full resize-none rounded-[10px] bg-[var(--surface-2)] p-2 text-[14px] text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
        />
      ) : (
        <p className={`text-[14px] leading-relaxed ${note.text ? 'text-[var(--text)]' : 'italic text-[var(--text-muted)]'}`}>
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

const CARD_CLASS =
  'w-[224px] min-h-[204px] rounded-[14px] p-4 shadow-lg group-focus-visible:outline-none group-focus-visible:ring-2 group-focus-visible:ring-[var(--ring)]';

function BoardNote(props: NoteProps) {
  const { note, editing } = props;
  const prefersReducedMotion = useReducedMotion();
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: note.id, disabled: editing });
  const colorMeta = COLOR_OPTIONS.find((c) => c.id === note.color) ?? COLOR_OPTIONS[0]!;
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
      className="group absolute touch-none select-none outline-none"
      style={{
        left: note.x,
        top: note.y,
        zIndex: isDragging ? 100000 : note.z,
        transform: CSS.Translate.toString(transform) ?? undefined,
      }}
    >
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 1.12, y: -12 }}
        animate={{
          opacity: 1,
          scale: isDragging && !prefersReducedMotion ? 1.05 : 1,
          y: 0,
          rotate: isDragging && !prefersReducedMotion ? 0 : noteRotation(note.id),
        }}
        exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.88, y: -12 }}
        transition={{ type: 'spring', stiffness: 380, damping: 26 }}
        className={`${CARD_CLASS} ${editing ? '' : 'cursor-grab active:cursor-grabbing'} ${colorMeta.surfaceClass}`}
      >
        <NoteBody {...props} />
      </motion.div>
    </div>
  );
}

function ListNote(props: NoteProps) {
  const { note, editing } = props;
  const colorMeta = COLOR_OPTIONS.find((c) => c.id === note.color) ?? COLOR_OPTIONS[0]!;
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={noteAriaLabel(note.text)}
      data-note-id={note.id}
      data-note-color={note.color}
      onKeyDown={noteKeyDown(props)}
      onDoubleClick={() => !editing && props.onEdit()}
      className="group outline-none"
    >
      <div className={`${CARD_CLASS} w-full ${colorMeta.surfaceClass}`}>
        <NoteBody {...props} />
      </div>
    </div>
  );
}

function DateDialog({ note, onClose, onSave }: { note: Note; onClose: () => void; onSave: (date: string | null) => void }) {
  const [value, setValue] = useState(note.dueDate ?? '');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-note-date-dialog>
        <DialogHeader>
          <DialogTitle>Definir data</DialogTitle>
          <DialogDescription>A anotação aparece neste dia do Calendário.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="nota-data">Data</Label>
          <Input id="nota-data" type="date" value={value} onChange={(e) => setValue(e.target.value)} data-note-date-input />
        </div>
        <DialogFooter>
          {note.dueDate ? (
            <Button variant="outline" className="sm:mr-auto" onClick={() => onSave(null)}>
              Remover data
            </Button>
          ) : null}
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button data-note-date-save disabled={!valid} onClick={() => onSave(value)}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewNoteButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      data-new-note
      onClick={onClick}
      className="group relative flex h-24 w-28 flex-col items-center justify-center gap-1 rounded-[14px] bg-[var(--primary)] text-[var(--primary-fg)] shadow-xl transition-transform hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      <Plus className="h-5 w-5" />
      <span className="text-[12px] font-semibold">Nova anotação</span>
    </button>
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
    const note = await create(pos.x, pos.y);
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

  return (
    <main data-notes-page className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-3 px-4 py-2 lg:px-8">
      <p className="px-1 text-[13px] text-[var(--text-muted)]">
        {wide
          ? 'Use "Nova anotação" para criar um post-it. Clique duas vezes para escrever — com foco, setas movem e Enter edita.'
          : 'Fixadas primeiro, depois as mais recentes. Toque duas vezes para editar.'}
      </p>

      {!notes ? (
        <Skeleton className="h-[600px] rounded-[14px] bg-[var(--surface)]" />
      ) : wide ? (
        /* Bounded Tactile Post-it Wall: a área de 2400 × 1600 px de §11 rola dentro da moldura do design. */
        <div className="relative min-h-[600px] flex-1 overflow-hidden rounded-[14px] bg-[var(--surface)]/65 shadow-inner ring-1 ring-[var(--border)]">
          <div
            ref={scrollRef}
            data-note-board-scroll
            role="region"
            aria-label="Mural de post-its"
            tabIndex={0}
            className="absolute inset-0 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
          >
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
              <div
                data-note-board
                className="relative"
                style={{
                  width: BOARD.width,
                  height: BOARD.height,
                  backgroundImage: 'radial-gradient(var(--border) 1.5px, transparent 1.5px)',
                  backgroundSize: '24px 24px',
                }}
              >
                <AnimatePresence>
                  {list.map((note) => (
                    <BoardNote key={note.id} {...propsOf(note)} />
                  ))}
                </AnimatePresence>
                {list.length === 0 ? (
                  <div className="absolute top-0 left-0">
                    <EmptyHint />
                  </div>
                ) : null}
              </div>
            </DndContext>
          </div>

          <div className="absolute bottom-5 right-5 z-20 flex flex-col items-end gap-2">
            <NewNoteButton onClick={() => void newNote()} />
          </div>
        </div>
      ) : (
        <>
          <div className="flex justify-end">
            <NewNoteButton onClick={() => void newNote()} />
          </div>
          {list.length === 0 ? (
            <EmptyHint />
          ) : (
            <div data-note-list className="flex flex-col gap-3">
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
      <AlertDialog open={dialog?.kind === 'delete'} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir esta anotação?</AlertDialogTitle>
            <AlertDialogDescription>Ela sai do mural, do Calendário e do detalhe da cadeira. Não dá para desfazer.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-note-delete-cancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              data-note-delete-confirm
              variant="destructive"
              onClick={() => {
                if (dialog?.kind === 'delete') {
                  void remove(dialog.note.id);
                  toast.success('Anotação removida do mural.');
                }
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

function EmptyHint() {
  return (
    <p className="pointer-events-none flex items-center gap-2 p-5 text-[14px] text-[var(--text-muted)]" data-notes-empty>
      <StickyNote className="h-4 w-4" aria-hidden />
      Nenhuma anotação ainda. Use "Nova anotação" para criar a primeira.
    </p>
  );
}
