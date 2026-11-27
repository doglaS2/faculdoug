import { formatTz } from '@faculdoug/core';
import { ArrowUpRight, CalendarCheck2, ChevronLeft, ChevronRight, Clock, FileUp, Pin, StickyNote } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { useCourseNames } from '@/components/app/useNoteActions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { dateKey, timeLabel } from '@/lib/format';
import { noteDateLabel } from '@/lib/notes';
import { useCalendar } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Calendário portado de docs/designs/calendario/CalendarioScreen.tsx (design.md §13.4). A moldura fica no
// AppShell. O mês é "YYYY-MM" no fuso de São Paulo; os dias vêm de GET /api/calendar.

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAYS_PT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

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

function fullDateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} de ${MONTH_NAMES_PT[m - 1]!.toLowerCase()} de ${y}`;
}

/** Calendário mensal, semana começando no domingo (design.md §8.5 e §13.4). */
export default function CalendarPage() {
  const prefersReducedMotion = useReducedMotion();
  const todayDateKey = dateKey(new Date());
  const currentMonth = formatTz(new Date(), 'yyyy-MM');
  const [month, setMonth] = useState(currentMonth);
  const [direction, setDirection] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const { data } = useCalendar(month);
  const courseNames = useCourseNames();
  const [year, monthNum] = month.split('-').map(Number) as [number, number];
  const monthName = MONTH_NAMES_PT[monthNum - 1]!;
  const selectedDay = data?.days.find((d) => d.date === selected) ?? null;

  const firstWeekday = data?.days[0] ? weekdayOf(data.days[0].date) : 0;
  const markedCountThisMonth = (data?.days ?? []).filter((d) => d.deadlines.length > 0 || d.notes.length > 0).length;

  const goPrevMonth = () => {
    setDirection(-1);
    setMonth((m) => shiftMonth(m, -1));
  };
  const goNextMonth = () => {
    setDirection(1);
    setMonth((m) => shiftMonth(m, 1));
  };
  const goToday = () => {
    setDirection(0);
    setMonth(currentMonth);
  };

  return (
    <main className="mx-auto w-full max-w-[1120px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      {/* Month Header + Glass Navigation Pill */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2
            data-calendar-month={month}
            className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[var(--text)]"
          >
            {monthName} de {year}
          </h2>
          {markedCountThisMonth > 0 && (
            <Badge
              variant="secondary"
              className="rounded-[999px] bg-[var(--accent)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-2)]"
            >
              {markedCountThisMonth} {markedCountThisMonth === 1 ? 'dia marcado' : 'dias marcados'}
            </Badge>
          )}
        </div>

        <div className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1 shadow-xs">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Mês anterior"
            data-calendar-prev
            onClick={goPrevMonth}
            className="h-9 w-9 rounded-[999px] text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            data-calendar-today
            onClick={goToday}
            className="h-9 rounded-[999px] px-4 text-[14px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            Hoje
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Próximo mês"
            data-calendar-next
            onClick={goNextMonth}
            className="h-9 w-9 rounded-[999px] text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 gap-2 sm:gap-3 px-1">
        {WEEKDAYS_PT.map((wd) => (
          <div
            key={wd}
            data-weekday
            className="text-center text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
          >
            {wd}
          </div>
        ))}
      </div>

      {/* Borderless Floating Day Tiles Grid */}
      {!data ? (
        <Skeleton className="h-[420px] rounded-[14px] bg-[var(--surface)]" />
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={month}
            initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -18 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
            className="grid grid-cols-7 gap-2 sm:gap-3"
          >
            {Array.from({ length: firstWeekday }, (_, i) => (
              <div key={`empty-start-${i}`} aria-hidden="true" className="min-h-[60px] sm:min-h-[104px] rounded-[14px]" />
            ))}
            {data.days.map((day) => {
              const dayNumber = Number(day.date.slice(8));
              const hasDeadlines = day.deadlines.length > 0;
              const hasNotes = day.notes.length > 0;
              const hasAnything = hasDeadlines || hasNotes;
              const isToday = day.date === todayDateKey;

              return (
                <button
                  key={day.date}
                  type="button"
                  data-calendar-day={day.date}
                  data-deadline-count={day.deadlines.length}
                  data-note-count={day.notes.length}
                  disabled={!hasAnything}
                  onClick={() => {
                    if (hasAnything) setSelected(day.date);
                  }}
                  // Com prévia visível, o nome acessível parte do texto visível e termina no texto do design
                  // (axe label-content-name-mismatch); sem conteúdo, fica o aria-label do design.
                  aria-label={hasAnything ? undefined : `${dayNumber} de ${monthName}`}
                  className={`group relative flex min-h-[60px] sm:min-h-[104px] flex-col justify-between rounded-[14px] p-2 sm:p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                    hasAnything
                      ? 'cursor-pointer bg-[var(--accent)] shadow-sm hover:-translate-y-0.5'
                      : 'cursor-default bg-[var(--surface)]/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-[999px] text-[13px] font-semibold tabular-nums ${
                        isToday ? 'bg-[var(--primary)] text-[var(--primary-fg)]' : 'text-[var(--text)]'
                      }`}
                    >
                      {dayNumber}
                    </span>
                    {hasNotes && <Pin data-calendar-note-icon className="h-3.5 w-3.5 text-[var(--accent-2)]" />}
                  </div>

                  {hasAnything && (
                    <div className="mt-1.5 space-y-1">
                      {/* Desktop compact preview */}
                      <div className="hidden sm:block space-y-1">
                        {day.deadlines.slice(0, 1).map((dl) => (
                          <p
                            key={dl.eventId}
                            className="truncate rounded-[8px] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]"
                          >
                            {dl.name}
                          </p>
                        ))}
                      </div>
                      {/* Mobile compact indicator dots */}
                      <div className="flex items-center gap-1 sm:hidden">
                        {hasDeadlines && <span className="h-1.5 w-1.5 rounded-[999px] bg-[var(--primary)]" />}
                        {hasNotes && <span className="h-1.5 w-1.5 rounded-[999px] bg-[var(--warning)]" />}
                      </div>
                    </div>
                  )}
                  {hasAnything && <span className="sr-only">, {fullDateLabel(day.date)}, abrir prazos e anotações</span>}
                </button>
              );
            })}
          </motion.div>
        </AnimatePresence>
      )}

      {/* Centered Reimagined Pop-up Modal with High-Contrast Cards & Date Stamp */}
      <Dialog
        open={Boolean(selectedDay)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent
          data-day-panel={selected ?? ''}
          className="max-w-[460px] overflow-hidden rounded-[14px] border-0 bg-[var(--bg)] p-6 text-[var(--text)] shadow-2xl"
        >
          <DialogHeader>
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[14px] bg-[var(--primary)] text-[var(--primary-fg)] shadow-md">
                <span className="text-[10px] font-bold uppercase tracking-widest opacity-85">
                  {selectedDay ? MONTH_NAMES_PT[Number(selectedDay.date.slice(5, 7)) - 1]!.slice(0, 3) : ''}
                </span>
                <span className="text-[22px] font-bold leading-none tabular-nums">{selectedDay?.date.slice(-2)}</span>
              </div>
              <div className="text-left">
                <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">
                  {selectedDay ? fullDateLabel(selectedDay.date) : ''}
                </DialogTitle>
                <DialogDescription className="text-[13px] text-[var(--text-muted)]">Prazos e anotações deste dia</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="mt-2 space-y-5">
            {selectedDay && selectedDay.deadlines.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--accent-2)]">
                    <CalendarCheck2 className="h-3.5 w-3.5" />
                    Prazos
                  </span>
                  <Badge
                    variant="secondary"
                    className="rounded-[999px] bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-2)]"
                  >
                    {selectedDay.deadlines.length} {selectedDay.deadlines.length === 1 ? 'entrega' : 'entregas'}
                  </Badge>
                </div>

                {selectedDay.deadlines.map((dl, idx) => {
                  const href = safeHttpUrl(dl.url);
                  return (
                    <motion.div
                      key={dl.eventId}
                      data-day-deadline={dl.eventId}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: prefersReducedMotion ? 0 : idx * 0.06 }}
                      className="relative overflow-hidden rounded-[14px] bg-[var(--surface)] p-4 shadow-sm ring-1 ring-[var(--border)] space-y-3.5"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-3 left-0 w-1 rounded-r-[999px] bg-[var(--primary)]"
                      />
                      <div className="flex items-start gap-3 pl-2">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-2)]">
                          <FileUp className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-[14px] font-semibold leading-snug text-[var(--text)]">{dl.name}</p>
                          <p className="text-[12px] font-medium text-[var(--text-muted)]">{dl.courseName}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
                        <span className="inline-flex items-center gap-1.5 rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold tabular-nums text-[var(--text)]">
                          <Clock className="h-3.5 w-3.5 text-[var(--warning)]" />
                          <span>Até {timeLabel(new Date(dl.dueAt))}</span>
                        </span>
                        {href ? (
                          <Button
                            asChild
                            className="h-9 rounded-[10px] bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] hover:opacity-90"
                          >
                            <a href={href} target="_blank" rel="noopener noreferrer">
                              <span>Abrir no Moodle</span>
                              <ArrowUpRight className="ml-1.5 h-4 w-4" />
                            </a>
                          </Button>
                        ) : null}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {selectedDay && selectedDay.notes.length > 0 && (
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--text)]">
                  <StickyNote className="h-3.5 w-3.5 text-[var(--warning)]" />
                  Anotações
                </span>
                {selectedDay.notes.map((note, idx) => {
                  const courseLabel = note.courseId !== null ? courseNames.get(note.courseId) : undefined;
                  return (
                    <motion.div
                      key={note.id}
                      data-day-note={note.id}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.25, delay: prefersReducedMotion ? 0 : 0.1 + idx * 0.06 }}
                      className="rounded-[14px] bg-[var(--accent)] p-4 shadow-sm ring-1 ring-[var(--border)] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-[var(--surface)] text-[var(--warning)]">
                            <Pin className="h-3.5 w-3.5" />
                          </span>
                          {courseLabel ? (
                            <span className="max-w-[175px] truncate rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--text)]">
                              {courseLabel}
                            </span>
                          ) : null}
                        </div>
                        {note.dueDate ? (
                          <span className="rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--text-muted)]">
                            {noteDateLabel(note.dueDate)}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[14px] font-medium leading-relaxed text-[var(--text)]">{note.text}</p>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
