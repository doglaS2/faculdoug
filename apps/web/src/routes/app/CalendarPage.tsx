import { formatTz, type RuMeal } from '@faculdoug/core';
import { AlertTriangle, ArrowUpRight, CalendarCheck2, CalendarDays, ChevronLeft, ChevronRight, Clock, FileUp, Pin, StickyNote, Utensils, Video, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePauseCloud } from '@/components/app/CloudBackdrop';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { dateKey, timeLabel } from '@/lib/format';
import { featureScopeWarning } from '@/lib/google';
import { eventTimeLabel, firstEvent, sortEvents } from '@/lib/home';
import { noteDateLabel } from '@/lib/notes';
import { useCalendar, useGoogleStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Calendário copiado de docs/designs/calendario/calendario.html (design.md §13.4, emenda F5.6), com os dados de
// GET /api/calendar. A moldura fica no AppShell. O mês é "YYYY-MM" no fuso de São Paulo.

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MEAL_FIELDS: readonly [key: Exclude<keyof RuMeal, 'meal'>, label: string][] = [
  ['main', 'Prato principal'],
  ['sides', 'Acompanhamento'],
  ['garnish', 'Guarnição'],
  ['vegetarian', 'Opção vegetariana'],
  ['salad', 'Salada'],
  ['dessert', 'Sobremesa'],
  ['juice', 'Suco'],
];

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
  return `${d} de ${MONTHS[m - 1]!.toLowerCase()} de ${y}`;
}

/** Calendário mensal, semana começando no domingo (design.md §8.5 e §13.4). */
export default function CalendarPage() {
  const todayKey = dateKey(new Date());
  const currentMonth = formatTz(new Date(), 'yyyy-MM');
  const [month, setMonth] = useState(currentMonth);
  const [selected, setSelected] = useState<string | null>(null);
  const { data } = useCalendar(month);
  // Agenda sem escopo com a conta conectada (design §5.3 da change add-google-workspace-integration).
  const agendaWarning = featureScopeWarning(useGoogleStatus().data, 'agenda');
  const courseNames = useCourseNames();
  const [year, monthNum] = month.split('-').map(Number) as [number, number];
  const selectedDay = data?.days.find((d) => d.date === selected) ?? null;
  usePauseCloud(selectedDay !== null);

  const firstDay = data?.days[0] ? weekdayOf(data.days[0].date) : 0;
  const markedCount = (data?.days ?? []).filter((d) => d.deadlines.length > 0 || d.notes.length > 0 || d.events.length > 0).length;

  let stagger = 0;

  return (
    <main className="mx-auto w-full max-w-[1120px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:space-y-5 sm:py-3 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-center justify-between gap-2 sm:flex-wrap sm:justify-start sm:gap-3">
          <h2
            id="month-heading"
            data-calendar-month={month}
            className="truncate text-[20px] font-semibold tracking-tight sm:text-[32px]"
            style={{ color: 'var(--text)' }}
          >
            {MONTHS[monthNum - 1]} de {year}
          </h2>
          {markedCount > 0 ? (
            <span
              id="marked-badge"
              className="shrink-0 rounded-[999px] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums sm:px-3 sm:text-[12px]"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              {markedCount} {markedCount === 1 ? 'dia marcado' : 'dias marcados'}
            </span>
          ) : null}
        </div>

        <div className="glass-surface grid w-full grid-cols-[44px_1fr_44px] items-center gap-1 rounded-[999px] p-1 sm:inline-flex sm:w-auto">
          <button
            type="button"
            aria-label="Mês anterior"
            data-calendar-prev
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-[999px] transition-colors active:opacity-70 sm:h-9 sm:w-9"
            style={{ color: 'var(--text)' }}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-calendar-today
            onClick={() => setMonth(currentMonth)}
            className="focus-ring flex h-11 items-center justify-center rounded-[999px] px-4 text-[14px] font-semibold transition-colors active:opacity-70 sm:h-9"
            style={{ color: 'var(--text)' }}
          >
            Hoje
          </button>
          <button
            type="button"
            aria-label="Próximo mês"
            data-calendar-next
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            className="focus-ring flex h-11 w-11 items-center justify-center justify-self-end rounded-[999px] transition-colors active:opacity-70 sm:h-9 sm:w-9"
            style={{ color: 'var(--text)' }}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {agendaWarning ? (
        <div
          data-calendar-agenda-scope
          role="status"
          className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[16px] px-4 py-3"
        >
          <p className="flex items-start gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden />
            <span>{agendaWarning}</span>
          </p>
          <Link
            to="/app/configuracoes"
            className="focus-ring inline-flex h-9 items-center rounded-[999px] px-4 text-[13px] font-semibold"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            Reconectar
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-7 gap-1.5 px-0.5 sm:gap-3 sm:px-1">
        {WEEKDAYS.map((wd) => (
          <div key={wd} data-weekday className="text-center text-[11px] font-semibold uppercase tracking-wider sm:text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {wd}
          </div>
        ))}
      </div>

      {!data ? (
        <div aria-busy="true" className="glass-surface h-[420px] animate-pulse rounded-[14px]" />
      ) : (
        <div key={month} id="calendar-grid" className="month-enter grid grid-cols-7 gap-1.5 sm:gap-3">
          {Array.from({ length: firstDay }, (_, i) => (
            <div key={`empty-${i}`} className="cal-day-tile min-h-[56px] rounded-[13px] sm:min-h-[106px] sm:rounded-[14px]" />
          ))}
          {data.days.map((day) => {
            const d = Number(day.date.slice(8));
            const hasDeadlines = day.deadlines.length > 0;
            const hasNotes = day.notes.length > 0;
            const hasEvents = day.events.length > 0;
            const hasAny = hasDeadlines || hasNotes || hasEvents;
            const canOpen = hasAny || day.meals.length > 0;
            const pendingInvite = day.events.some((e) => e.invite === 'pending');
            const isToday = day.date === todayKey;
            const eventColor = hasEvents ? (firstEvent(day.events).calendarColor ?? 'var(--accent-2)') : undefined;
            return (
              <button
                key={day.date}
                type="button"
                data-calendar-day={day.date}
                data-deadline-count={day.deadlines.length}
                data-note-count={day.notes.length}
                data-event-count={day.events.length}
                data-meal-count={day.meals.length}
                disabled={!canOpen}
                onClick={() => {
                  if (canOpen) setSelected(day.date);
                }}
                className={
                  'cal-day-tile focus-ring flex min-h-[56px] flex-col items-center justify-between rounded-[13px] px-1 py-2 text-center transition-transform active:scale-95 sm:min-h-[106px] sm:items-stretch sm:rounded-[14px] sm:p-3 sm:text-left sm:active:scale-100 ' +
                  (hasAny ? 'day-tile-marked cursor-pointer' : 'cursor-default')
                }
                style={hasAny ? undefined : { backgroundColor: 'var(--glass-bg)' }}
              >
                {/* Mobile (<640px): número centralizado em cima e todos os indicadores alinhados numa única linha embaixo (zero aperto/sobreposição). Desktop (>=640px): layout original preservado. */}
                <div className="flex w-full items-center justify-center gap-1 sm:justify-between">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-[999px] text-[13px] font-semibold tabular-nums"
                    style={isToday ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' } : { color: 'var(--text)' }}
                  >
                    {d}
                  </span>
                  <span className="hidden sm:flex sm:items-center sm:gap-1">
                    {hasEvents ? (
                      <span
                        data-calendar-event-dot
                        data-event-invite={pendingInvite ? 'pending' : undefined}
                        className="h-2 w-2 shrink-0 rounded-[999px]"
                        style={{
                          backgroundColor: eventColor,
                          boxShadow: pendingInvite ? '0 0 0 2px var(--surface), 0 0 0 3.5px var(--accent-2)' : undefined,
                        }}
                      />
                    ) : null}
                    {hasNotes ? <Pin data-calendar-note-icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-2)' }} /> : null}
                  </span>
                </div>
                {hasAny ? (
                  <>
                    <div className="cal-desktop-preview hidden sm:block w-full space-y-1">
                      {day.deadlines.slice(0, 1).map((dl) => (
                        <p
                          key={dl.eventId}
                          className="truncate rounded-[8px] px-2 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                        >
                          {dl.name}
                        </p>
                      ))}
                    </div>
                    <div className="cal-mobile-dots flex h-3 items-center justify-center gap-1 sm:hidden">
                      {hasEvents ? (
                        <span
                          className="h-[5px] w-[5px] shrink-0 rounded-[999px]"
                          style={{
                            backgroundColor: eventColor,
                            boxShadow: pendingInvite ? '0 0 0 1.5px var(--surface), 0 0 0 2.5px var(--accent-2)' : undefined,
                          }}
                        />
                      ) : null}
                      {hasDeadlines ? <span className="h-[5px] w-[5px] shrink-0 rounded-[999px]" style={{ backgroundColor: 'var(--primary)' }} /> : null}
                      {hasNotes ? <span className="h-[5px] w-[5px] shrink-0 rounded-[999px]" style={{ backgroundColor: 'var(--warning)' }} /> : null}
                    </div>
                  </>
                ) : (
                  <span aria-hidden="true" className="h-3 sm:hidden" />
                )}
                {/* nome acessível: o texto visível seguido da data (axe label-content-name-mismatch) */}
                {canOpen ? <span className="sr-only">, {fullDateLabel(day.date)}, abrir detalhes do dia</span> : null}
              </button>
            );
          })}
        </div>
      )}

      {/* Legenda compacta no mobile para identificar os pontos de cada dia */}
      <div className="flex items-center justify-center gap-4 pt-1 text-[11px] font-medium sm:hidden" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-[999px]" style={{ backgroundColor: 'var(--accent-2)' }} aria-hidden="true" />
          Agenda
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-[999px]" style={{ backgroundColor: 'var(--primary)' }} aria-hidden="true" />
          Prazo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-[999px]" style={{ backgroundColor: 'var(--warning)' }} aria-hidden="true" />
          Anotação
        </span>
      </div>

      <HtmlDialog
        open={selectedDay !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        backdropClassName="popup-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        panelClassName="popup-card relative max-h-[86dvh] w-full max-w-[460px] overflow-y-auto overscroll-contain rounded-[22px] p-5 sm:p-6 space-y-5"
        panelStyle={{ color: 'var(--text)' }}
        contentProps={{ 'data-day-panel': selected ?? '' }}
        blurFrame
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 opacity-40"
          style={{ background: 'radial-gradient(70% 100% at 30% 0%, var(--primary) 0%, transparent 100%)' }}
        />
        <HtmlDialogClose
          aria-label="Fechar detalhes do dia"
          className="focus-ring cursor-pointer absolute right-5 top-5 z-30 flex h-9 w-9 items-center justify-center rounded-[999px] transition-transform hover:scale-105 active:scale-95"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          <X className="h-4 w-4" />
        </HtmlDialogClose>

        <div className="relative z-10 flex items-center gap-4 pr-10">
          <div
            className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[14px] text-white shadow-lg"
            style={{
              background: 'linear-gradient(145deg, #8B5CF6 0%, #6D28D9 100%)',
              boxShadow: '0 10px 24px -8px rgba(124, 58, 237, 0.55), inset 0 1px 1px rgba(255,255,255,0.4)',
            }}
          >
            <span className="text-[10px] font-bold uppercase tracking-widest opacity-85">
              {selectedDay ? MONTHS[Number(selectedDay.date.slice(5, 7)) - 1]!.slice(0, 3).toUpperCase() : ''}
            </span>
            <span className="text-[22px] font-bold leading-none tabular-nums">{selectedDay ? Number(selectedDay.date.slice(8)) : ''}</span>
          </div>
          <div className="min-w-0">
            <HtmlDialogTitle className="text-[18px] sm:text-[20px] font-semibold tracking-tight leading-snug">
              {selectedDay ? fullDateLabel(selectedDay.date) : ''}
            </HtmlDialogTitle>
            <HtmlDialogDescription className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Prazos e anotações deste dia
            </HtmlDialogDescription>
          </div>
        </div>

        <div className="relative z-10 space-y-4">
          {selectedDay && selectedDay.events.length > 0 ? (
            <div data-day-events className="space-y-3">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-2)' }}>
                <CalendarDays className="h-3.5 w-3.5" />
                Agenda
              </span>
              {sortEvents(selectedDay.events).map((ev) => {
                const meet = safeHttpUrl(ev.meetUrl);
                const link = safeHttpUrl(ev.htmlLink);
                const delay = `${stagger++ * 70 + 60}ms`;
                return (
                  <div
                    key={ev.id}
                    data-day-event={ev.id}
                    className="popup-stagger relative overflow-hidden rounded-[16px] p-4 space-y-3"
                    style={{ background: 'var(--modal-item-bg)', boxShadow: 'var(--modal-item-shadow)', animationDelay: delay }}
                  >
                    <span aria-hidden="true" className="absolute inset-y-3 left-0 w-1 rounded-r-full" style={{ backgroundColor: ev.calendarColor ?? 'var(--accent-2)' }} />
                    <div className="space-y-1 pl-2">
                      <p data-event-time className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {eventTimeLabel(ev)}
                      </p>
                      <p className="text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                        {ev.title}
                      </p>
                      <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        {ev.calendarName}
                      </p>
                    </div>
                    {ev.invite === 'pending' || ev.invite === 'tentative' ? (
                      <span
                        data-event-invite={ev.invite}
                        className="ml-2 inline-flex rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                      >
                        {ev.invite === 'pending' ? 'Convite pendente' : 'Talvez'}
                      </span>
                    ) : null}
                    {meet || link ? (
                      <div className="flex flex-wrap items-center gap-2 pl-2">
                        {meet ? (
                          <a
                            href={meet}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-event-meet
                            className="moodle-open-btn moodle-cta-btn focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-semibold"
                          >
                            <Video className="h-4 w-4" />
                            <span>Entrar na call</span>
                          </a>
                        ) : null}
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-event-link
                            className="focus-ring inline-flex h-9 items-center gap-1 rounded-[10px] px-2 text-[13px] font-semibold underline-offset-2 hover:underline"
                            style={{ color: 'var(--text)' }}
                          >
                            <span>Abrir no Google Agenda</span>
                            <ArrowUpRight className="h-4 w-4" />
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {selectedDay && selectedDay.deadlines.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-2)' }}>
                  <CalendarCheck2 className="h-3.5 w-3.5" />
                  Prazos
                </span>
                <span
                  className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  {selectedDay.deadlines.length} {selectedDay.deadlines.length === 1 ? 'entrega' : 'entregas'}
                </span>
              </div>
              {selectedDay.deadlines.map((dl) => {
                const href = safeHttpUrl(dl.url);
                const delay = `${stagger++ * 70 + 60}ms`;
                return (
                  <div
                    key={dl.eventId}
                    data-day-deadline={dl.eventId}
                    className="popup-stagger relative overflow-hidden rounded-[16px] p-4 space-y-3.5"
                    style={{ background: 'var(--modal-item-bg)', boxShadow: 'var(--modal-item-shadow)', animationDelay: delay }}
                  >
                    <span aria-hidden="true" className="absolute inset-y-3 left-0 w-1 rounded-r-full" style={{ backgroundColor: 'var(--primary)' }} />
                    <div className="flex items-start gap-3 pl-2">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                      >
                        {/* o .html usa h-4.5 w-4.5, que não existe no Tailwind v3: o ícone fica com os 24 px padrão */}
                        <FileUp />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                          {dl.name}
                        </p>
                        <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                          {dl.courseName}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-2 pt-1">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--warning)' }}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>Até {timeLabel(new Date(dl.dueAt))}</span>
                      </span>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="moodle-open-btn moodle-cta-btn focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-semibold"
                        >
                          <span>Abrir no Moodle</span>
                          <ArrowUpRight className="moodle-arrow h-4 w-4" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {selectedDay && selectedDay.notes.length > 0 ? (
            <div className="space-y-2.5 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
                <StickyNote className="h-3.5 w-3.5" />
                Anotações
              </span>
              {selectedDay.notes.map((note) => {
                const courseLabel = note.courseId !== null ? courseNames.get(note.courseId) : undefined;
                const delay = `${stagger++ * 70 + 80}ms`;
                return (
                  <div
                    key={note.id}
                    data-day-note={note.id}
                    className="popup-stagger rounded-[16px] p-4 space-y-2.5"
                    style={{ background: 'var(--modal-note-bg)', boxShadow: 'var(--modal-note-shadow)', animationDelay: delay }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="flex h-6 w-6 items-center justify-center rounded-[8px]"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--warning)' }}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </span>
                        {courseLabel ? (
                          <span
                            className="max-w-[175px] truncate rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold"
                            style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                          >
                            {courseLabel}
                          </span>
                        ) : null}
                      </div>
                      {note.dueDate ? (
                        <span
                          className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
                        >
                          {noteDateLabel(note.dueDate)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[14px] font-medium leading-relaxed pl-0.5" style={{ color: 'var(--text)' }}>
                      {note.text}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}

          {selectedDay && selectedDay.meals.length > 0 ? (
            <div data-day-meals className="space-y-3 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--success)' }}>
                <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                Restaurante Universitário
              </span>
              {[...selectedDay.meals]
                .sort((a, b) => (a.meal === b.meal ? 0 : a.meal === 'lunch' ? -1 : 1))
                .map((meal) => {
                  const delay = `${stagger++ * 70 + 60}ms`;
                  const items = MEAL_FIELDS.flatMap(([key, label]) => {
                    const value = meal[key];
                    return value !== null ? [[key, label, value] as const] : [];
                  });
                  return (
                    <div
                      key={meal.meal}
                      data-day-meal={meal.meal}
                      className="popup-stagger relative overflow-hidden rounded-[16px] p-4 space-y-2.5"
                      style={{ background: 'var(--modal-item-bg)', boxShadow: 'var(--modal-item-shadow)', animationDelay: delay }}
                    >
                      <span aria-hidden="true" className="absolute inset-y-3 left-0 w-1 rounded-r-full" style={{ backgroundColor: 'var(--success)' }} />
                      <p className="pl-2 text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                        {meal.meal === 'lunch' ? 'Almoço' : 'Janta'}
                      </p>
                      {items.length > 0 ? (
                        <dl className="space-y-1.5 pl-2">
                          {items.map(([key, label, value]) => (
                            <div key={key} className="grid grid-cols-1 gap-0.5 sm:grid-cols-[132px_1fr] sm:gap-3">
                              <dt className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                                {label}
                              </dt>
                              <dd className="text-[13.5px] font-medium leading-snug" style={{ color: 'var(--text)' }}>
                                {value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </div>
                  );
                })}
            </div>
          ) : null}
        </div>
      </HtmlDialog>
    </main>
  );
}
