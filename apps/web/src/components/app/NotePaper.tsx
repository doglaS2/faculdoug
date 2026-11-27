import type { Note } from '@faculdoug/core';
import { CalendarDays, Pin } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { noteDateLabel } from '@/lib/notes';
import { cn } from '@/lib/utils';
import { paperColors, paperText } from '@/styles/tokens';

/** Cor de papel e de texto do post-it nos dois temas, via variáveis CSS (design.md §11). */
export function paperStyle(color: Note['color']): CSSProperties {
  return {
    '--paper': paperColors.light[color],
    '--paper-dark': paperColors.dark[color],
    '--paper-text': paperText.light,
    '--paper-text-dark': paperText.dark,
  } as CSSProperties;
}

export const PAPER_CLASS = 'bg-[var(--paper)] text-[var(--paper-text)] dark:bg-[var(--paper-dark)] dark:text-[var(--paper-text-dark)]';

/** Selos do post-it: nome curto da cadeira e data, quando houver. */
export function NoteSeals({ note, courseName, children }: { note: Note; courseName?: string | null; children?: ReactNode }) {
  const seal = 'inline-flex max-w-full items-center gap-1 truncate rounded-pill bg-black/[.07] px-2 py-0.5 text-xs font-medium dark:bg-white/10';
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {note.pinned ? (
        <span className={seal} data-note-seal="pinned">
          <Pin className="size-3" aria-hidden />
          <span className="sr-only">Fixada</span>
        </span>
      ) : null}
      {note.courseId !== null && courseName ? (
        <span className={cn(seal, 'max-w-[140px]')} data-note-seal="course" title={courseName}>
          <span className="truncate">{courseName}</span>
        </span>
      ) : null}
      {note.dueDate ? (
        <span className={seal} data-note-seal="date">
          <CalendarDays className="size-3" aria-hidden />
          {noteDateLabel(note.dueDate)}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** Post-it compacto, só leitura, para Calendário, Detalhe e Início. */
export function NotePaper({ note, courseName, className, ...rest }: {
  note: Note;
  courseName?: string | null;
  className?: string;
} & Record<`data-${string}`, string | number | undefined>) {
  return (
    <div
      {...rest}
      className={cn('flex min-h-24 flex-col gap-2 rounded-[6px] p-3 shadow-[0_1px_3px_rgb(17_20_57/.12)]', PAPER_CLASS, className)}
      style={paperStyle(note.color)}
    >
      <NoteSeals note={note} courseName={courseName} />
      <p className="line-clamp-4 text-sm leading-snug break-words whitespace-pre-wrap">{note.text || 'Anotação vazia'}</p>
    </div>
  );
}
