import { DndContext, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import type { Note } from '@faculdoug/core';
import { Ellipsis, Plus, StickyNote } from 'lucide-react';
import { useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { NoteSeals, PAPER_CLASS, paperStyle } from '@/components/app/NotePaper';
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { BOARD, clampPosition, keyboardStep, narrowOrder, noteAriaLabel, noteRotation, raiseZ } from '@/lib/notes';
import { useCourses, useNotes } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { NOTE_COLORS, paperColors, type NoteColor } from '@/styles/tokens';

const COLOR_LABEL: Record<NoteColor, string> = {
  amarelo: 'Amarelo',
  rosa: 'Rosa',
  lilas: 'Lilás',
  verde: 'Verde',
  azul: 'Azul',
  pessego: 'Pêssego',
};

const WIDE_QUERY = '(min-width: 1024px)';
const subscribeWide = (cb: () => void) => {
  const mql = window.matchMedia(WIDE_QUERY);
  mql.addEventListener('change', cb);
  return () => mql.removeEventListener('change', cb);
};
/** ≥ 1024 px: mural com arraste; abaixo disso, coluna sem arrastar (design.md §11). */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => true);

type Dialogs = { kind: 'course' | 'date' | 'delete'; note: Note } | null;

interface NoteProps {
  note: Note;
  courseName: string | null;
  editing: boolean;
  onEdit: () => void;
  onSave: (text: string) => void;
  onMove?: (dx: number, dy: number) => void;
  onMenu: (action: 'course' | 'date' | 'delete' | 'pin' | { color: NoteColor }) => void;
}

function NoteMenu({ note, onMenu }: Pick<NoteProps, 'note' | 'onMenu'>) {
  // Abre o diálogo depois que o menu fecha, para o foco não brigar com o dropdown.
  const later = (action: 'course' | 'date' | 'delete') => () => setTimeout(() => onMenu(action), 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-note-menu={note.id}
          aria-label="Opções da anotação"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="-mt-1 -mr-1 ml-auto flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-black/[.07] focus-visible:outline-2 focus-visible:outline-current dark:hover:bg-white/10"
        >
          <Ellipsis className="size-4" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-52"
        // O portal propaga eventos pela árvore React: sem isso, o post-it receberia o arraste e o duplo clique.
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuLabel>Cor</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={note.color} onValueChange={(v) => onMenu({ color: v as NoteColor })}>
          {NOTE_COLORS.map((c) => (
            <DropdownMenuRadioItem key={c} value={c} data-note-color-option={c}>
              <span
                aria-hidden
                className="size-3.5 rounded-full border border-black/10"
                style={{ backgroundColor: paperColors.light[c] }}
              />
              {COLOR_LABEL[c]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-note-action="course" onSelect={later('course')}>
          Ligar a uma cadeira
        </DropdownMenuItem>
        <DropdownMenuItem data-note-action="date" onSelect={later('date')}>
          Definir data
        </DropdownMenuItem>
        <DropdownMenuItem data-note-action="pin" onSelect={() => onMenu('pin')}>
          {note.pinned ? 'Desafixar' : 'Fixar'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-note-action="delete" variant="destructive" onSelect={later('delete')}>
          Excluir
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Conteúdo do post-it: selos, menu e texto (ou o editor). */
function NoteBody({ note, courseName, editing, onSave, onMenu }: NoteProps) {
  return (
    <>
      <div className="flex items-start gap-2">
        <NoteSeals note={note} courseName={courseName} />
        <NoteMenu note={note} onMenu={onMenu} />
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
          className="mt-2 min-h-0 w-full flex-1 resize-none rounded-md bg-black/[.04] p-1.5 text-sm leading-snug outline-none focus-visible:outline-2 focus-visible:outline-current dark:bg-white/[.06]"
        />
      ) : (
        <p className="mt-2 min-h-0 flex-1 overflow-hidden text-sm leading-snug break-words whitespace-pre-wrap">
          {note.text || <span className="italic">Anotação vazia. Clique duas vezes para escrever.</span>}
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

const NOTE_CLASS =
  'flex flex-col rounded-[6px] p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function BoardNote(props: NoteProps) {
  const { note, editing } = props;
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: note.id, disabled: editing });
  const translate = CSS.Translate.toString(transform);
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
      className={cn(
        NOTE_CLASS,
        PAPER_CLASS,
        'absolute touch-none select-none',
        isDragging
          ? 'cursor-grabbing shadow-[0_22px_48px_rgb(17_20_57/.34)]'
          : 'cursor-grab shadow-[0_2px_6px_rgb(17_20_57/.14)] transition-shadow',
      )}
      style={{
        ...paperStyle(note.color),
        left: note.x,
        top: note.y,
        width: BOARD.noteWidth,
        height: BOARD.noteHeight,
        zIndex: isDragging ? 100000 : note.z,
        transform: `${translate ?? ''} rotate(${noteRotation(note.id)}deg)`.trim(),
      }}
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
      className={cn(NOTE_CLASS, PAPER_CLASS, 'min-h-32 shadow-[0_1px_3px_rgb(17_20_57/.12)]')}
      style={paperStyle(note.color)}
    >
      <NoteBody {...props} />
    </div>
  );
}

function CourseDialog({ note, courseName, onClose, onSave }: {
  note: Note;
  courseName: string | null;
  onClose: () => void;
  onSave: (courseId: number | null) => void;
}) {
  const { data: courses } = useCourses('current');
  const options = (courses ?? [])
    .filter((c) => c.moodleCourseId !== null)
    .map((c) => ({ id: c.moodleCourseId!, name: c.name }));
  // Nota já ligada a uma cadeira de outro termo: a cadeira dela continua na lista, para o select não ficar vazio.
  if (note.courseId !== null && !options.some((o) => o.id === note.courseId)) {
    options.push({ id: note.courseId, name: courseName ?? 'Cadeira de outro semestre' });
  }
  const [value, setValue] = useState(note.courseId !== null ? String(note.courseId) : 'none');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-note-course-dialog>
        <DialogHeader>
          <DialogTitle>Ligar a uma cadeira</DialogTitle>
          <DialogDescription>A anotação também aparece no detalhe da cadeira.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="nota-cadeira">Cadeira</Label>
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger id="nota-cadeira" className="w-full" data-note-course-select>
              <SelectValue placeholder="Escolha a cadeira" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none" data-note-course-option="none">
                Nenhuma
              </SelectItem>
              {options.map((c) => (
                <SelectItem key={c.id} value={String(c.id)} data-note-course-option={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button data-note-course-save onClick={() => onSave(value === 'none' ? null : Number(value))}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

/** Anotações (design.md §11). */
export default function NotesPage() {
  const wide = useWide();
  const { data: notes } = useNotes();
  const courseNames = useCourseNames();
  const { update, create, remove } = useNoteActions();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const list = notes ?? [];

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
    editing: editingId === note.id,
    onEdit: () => setEditingId(note.id),
    onSave: (text) => {
      setEditingId(null);
      if (text !== note.text) void update(note.id, { text });
    },
    onMove: wide ? (dx, dy) => move(note, dx, dy) : undefined,
    onMenu: (action) => {
      if (action === 'pin') void update(note.id, { pinned: !note.pinned });
      else if (typeof action === 'object') void update(note.id, { color: action.color });
      else setDialog({ kind: action, note });
    },
  });

  return (
    <div data-notes-page className="mx-auto flex max-w-[1400px] flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-text-muted">
          {wide
            ? 'Arraste os post-its pelo mural. Com um post-it em foco, as setas movem e Enter edita.'
            : 'Fixadas primeiro, depois as mais recentes. Toque duas vezes para editar.'}
        </p>
        <Button data-new-note onClick={() => void newNote()}>
          <Plus className="size-4" aria-hidden />
          Nova anotação
        </Button>
      </div>

      {!notes ? (
        <Skeleton className="h-[480px] rounded-card" />
      ) : wide ? (
        <div
          ref={scrollRef}
          data-note-board-scroll
          role="region"
          aria-label="Mural de anotações"
          tabIndex={0}
          className="h-[calc(100svh-13rem)] min-h-[420px] overflow-auto rounded-card border border-border bg-surface-2/50"
        >
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <div
              data-note-board
              className="relative"
              style={{
                width: BOARD.width,
                height: BOARD.height,
                backgroundImage: 'radial-gradient(circle, var(--border) 1.2px, transparent 1.2px)',
                backgroundSize: '24px 24px',
              }}
            >
              {list.map((note) => (
                <BoardNote key={note.id} {...propsOf(note)} />
              ))}
              {list.length === 0 ? (
                <div className="absolute top-0 left-0">
                  <EmptyHint />
                </div>
              ) : null}
            </div>
          </DndContext>
        </div>
      ) : list.length === 0 ? (
        <EmptyHint />
      ) : (
        <div data-note-list className="flex flex-col gap-3">
          {narrowOrder(list).map((note) => (
            <ListNote key={note.id} {...propsOf(note)} />
          ))}
        </div>
      )}

      {dialog?.kind === 'course' ? (
        <CourseDialog
          note={dialog.note}
          courseName={dialog.note.courseId !== null ? (courseNames.get(dialog.note.courseId) ?? null) : null}
          onClose={() => setDialog(null)}
          onSave={(courseId) => {
            setDialog(null);
            void update(dialog.note.id, { courseId });
          }}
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
                if (dialog?.kind === 'delete') void remove(dialog.note.id);
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EmptyHint() {
  return (
    <p className="pointer-events-none flex items-center gap-2 p-5 text-sm text-text-muted" data-notes-empty>
      <StickyNote className="size-4" aria-hidden />
      Nenhuma anotação ainda. Use "Nova anotação" para criar a primeira.
    </p>
  );
}
