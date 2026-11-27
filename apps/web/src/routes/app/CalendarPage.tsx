import type { Deadline } from '@faculdoug/core';
import { formatTz } from '@faculdoug/core';
import { ChevronLeft, ChevronRight, ExternalLink, StickyNote } from 'lucide-react';
import { useState } from 'react';
import { CourseDot } from '@/components/app/CourseDot';
import { NotePaper } from '@/components/app/NotePaper';
import { useCourseNames } from '@/components/app/useNoteActions';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { dateKey, timeLabel } from '@/lib/format';
import { useCalendar } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Aritmética de calendário sobre "YYYY-MM" (sem fuso: só ano, mês e dia). */
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** Dia da semana (0 = domingo) de uma data "YYYY-MM-DD" do calendário. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1]} de ${y}`;
}

function longDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** Calendário mensal, semana começando no domingo (design.md §8.5). */
export default function CalendarPage() {
  const today = dateKey(new Date());
  const [month, setMonth] = useState(() => formatTz(new Date(), 'yyyy-MM'));
  const [selected, setSelected] = useState<string | null>(null);
  const { data } = useCalendar(month);
  const selectedDay = data?.days.find((d) => d.date === selected);
  const courseNames = useCourseNames();
  const dayDeadlines = selectedDay?.deadlines.length ?? 0;
  const dayNotes = selectedDay?.notes.length ?? 0;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-serif text-3xl text-text first-letter:uppercase" data-calendar-month={month}>
          {monthTitle(month)}
        </h2>
        <Button variant="outline" size="icon" aria-label="Mês anterior" data-calendar-prev onClick={() => setMonth((m) => shiftMonth(m, -1))}>
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <Button variant="outline" data-calendar-today onClick={() => setMonth(formatTz(new Date(), 'yyyy-MM'))}>
          Hoje
        </Button>
        <Button variant="outline" size="icon" aria-label="Próximo mês" data-calendar-next onClick={() => setMonth((m) => shiftMonth(m, 1))}>
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>

      {!data ? (
        <Skeleton className="h-[420px] rounded-card" />
      ) : (
        <div className="overflow-hidden rounded-card border border-border bg-surface" role="grid" aria-label={monthTitle(month)}>
          <div className="grid grid-cols-7 border-b border-border" role="row">
            {WEEKDAYS.map((w) => (
              <div key={w} role="columnheader" className="px-2 py-2 text-center text-xs font-medium text-text-muted">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7" role="row">
            {Array.from({ length: data.days[0] ? weekdayOf(data.days[0].date) : 0 }, (_, i) => (
              <div key={`vazio-${i}`} className="min-h-20 border-r border-b border-border bg-surface-2/40" aria-hidden />
            ))}
            {data.days.map((day) => {
              const day1 = Number(day.date.slice(8));
              const count = day.deadlines.length;
              const notes = day.notes.length;
              return (
                <button
                  key={day.date}
                  type="button"
                  role="gridcell"
                  data-calendar-day={day.date}
                  data-deadline-count={count}
                  data-note-count={notes}
                  aria-label={`${longDay(day.date)}${count > 0 ? `, ${count} ${count === 1 ? 'prazo' : 'prazos'}` : ''}${notes > 0 ? `, ${notes} ${notes === 1 ? 'anotação' : 'anotações'}` : ''}`}
                  onClick={() => setSelected(day.date)}
                  className={cn(
                    'flex min-h-20 flex-col items-start gap-1.5 border-r border-b border-border p-2 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-xs tabular-nums',
                      day.date === today ? 'bg-primary font-semibold text-primary-fg' : 'text-text',
                    )}
                  >
                    {day1}
                  </span>
                  {count > 0 || notes > 0 ? (
                    <span className="flex flex-wrap items-center gap-1">
                      {day.deadlines.slice(0, 6).map((d) => (
                        <CourseDot key={d.eventId} color={d.courseColor} />
                      ))}
                      {notes > 0 ? <StickyNote data-calendar-note-icon className="size-3.5 text-text-muted" aria-hidden /> : null}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent side="right" data-day-panel={selected ?? ''}>
          <SheetHeader>
            <SheetTitle>{selected ? longDay(selected) : ''}</SheetTitle>
            <SheetDescription>
              {dayDeadlines > 0 && dayNotes > 0
                ? 'Prazos e anotações deste dia'
                : dayDeadlines > 0
                  ? 'Prazos deste dia'
                  : dayNotes > 0
                    ? 'Anotações deste dia'
                    : 'Nenhum prazo neste dia.'}
            </SheetDescription>
          </SheetHeader>
          <ul className="flex flex-col gap-2 px-4 pb-6">
            {(selectedDay?.deadlines ?? []).map((d: Deadline) => (
              <li key={d.eventId} data-day-deadline={d.eventId} className="rounded-lg border border-border p-3">
                <p className="font-medium text-text">{d.name}</p>
                <p className="mt-1 flex items-center gap-2 text-sm text-text-muted">
                  <CourseDot color={d.courseColor} />
                  {d.courseName} · {timeLabel(new Date(d.dueAt))}
                </p>
                {safeHttpUrl(d.url) ? (
                  <a
                    href={safeHttpUrl(d.url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-text underline-offset-4 hover:underline"
                  >
                    Abrir no Moodle
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
          {dayNotes > 0 ? (
            <div className="flex flex-col gap-2 px-4 pb-6">
              <h3 className="text-sm font-semibold text-text">Anotações</h3>
              {selectedDay!.notes.map((n) => (
                <NotePaper
                  key={n.id}
                  note={n}
                  courseName={n.courseId !== null ? courseNames.get(n.courseId) : null}
                  data-day-note={n.id}
                />
              ))}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
