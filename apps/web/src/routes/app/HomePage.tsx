import type { CalendarResponse, Deadline } from '@faculdoug/core';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Check, Clock, ExternalLink, Sparkles, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { getCalendar, patchNote } from '@/lib/api';
import { ATTENDANCE_STATUS_LABEL, countdownText, shortDateTime } from '@/lib/format';
import { dayItems, homeCourseRow, homeHours, homeWeek, STATUS_COLORS, weekMonths, type DayItem } from '@/lib/home';
import { queryKeys, useCourses, useDashboard, useHours, useNotifications, useSyncStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Início copiado de docs/designs/inicio-v2/inicio.html (design.md §13.4 item 12, emenda F5.9), com os dados da API.
// A moldura (trilho, cabeçalho com a saudação, barra inferior e o canvas de nuvens) fica no AppShell.

/** Relógio que muda a cada minuto, para a contagem regressiva. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const canSubmit = (d: Deadline) => d.modname === 'assign' && d.cmid !== null;

const submissionTarget = (d: Deadline) => ({
  cmid: d.cmid!,
  taskName: d.name,
  courseName: d.courseName,
  dueText: shortDateTime(new Date(d.dueAt)),
  moodleUrl: d.url,
});

const MAIN_CLASS = 'enter-fade mx-auto w-full max-w-[1180px] flex-1 space-y-5 px-4 py-3 lg:px-8';
const INSET = { backgroundColor: 'var(--surface-2)', boxShadow: 'var(--surface-inset-ring)' } as const;
const CIRCUMFERENCE = 289.02;

/** Vazio no estilo do vazio da agenda do `.html`. */
function Empty({ children }: { children: string }) {
  return (
    <div className="rounded-[12px] p-4 text-center text-[12px]" style={{ ...INSET, color: 'var(--text-muted)' }}>
      {children}
    </div>
  );
}

/** Notas do "Calendário da Semana" marcadas e desmarcadas com PATCH otimista (§13.4 item 12). */
function useToggleNoteDone(months: string[]) {
  const qc = useQueryClient();
  // Um PATCH por nota de cada vez: o clique durante um PATCH pendente é ignorado, para o rollback não desfazer outro clique.
  const pending = useRef(new Set<number>());
  return async (noteId: number, done: boolean) => {
    if (pending.current.has(noteId)) return;
    pending.current.add(noteId);
    const keys = months.map((m) => queryKeys.calendar(m));
    const previous = keys.map((k) => qc.getQueryData<CalendarResponse>(k));
    for (const k of keys) {
      void qc.cancelQueries({ queryKey: k }, { revert: false });
      qc.setQueryData<CalendarResponse>(k, (cal) =>
        cal
          ? { days: cal.days.map((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, done } : n)) })) }
          : cal,
      );
    }
    try {
      await patchNote(noteId, { done });
      void qc.invalidateQueries({ queryKey: queryKeys.notes });
    } catch {
      keys.forEach((k, i) => qc.setQueryData(k, previous[i]));
      toast('Não foi possível marcar a anotação.');
    } finally {
      pending.current.delete(noteId);
    }
  };
}

function AgendaRow({ item, onToggle }: { item: DayItem; onToggle: (item: DayItem) => void }) {
  const tagBg = item.tag === 'Moodle' ? 'var(--warning-soft)' : 'var(--success-soft)';
  const tagColor = item.tag === 'Moodle' ? 'var(--warning)' : 'var(--success)';
  const inner = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        <span
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[999px]"
          style={{
            backgroundColor: item.done ? 'var(--success)' : 'var(--surface)',
            boxShadow: 'var(--surface-inset-ring)',
            color: 'var(--primary-fg)',
          }}
        >
          {item.done ? <Check className="h-3 w-3" /> : null}
        </span>
        <span className="min-w-0">
          <span className={`block truncate text-[13px] font-semibold ${item.done ? 'line-through opacity-55' : ''}`}>{item.title}</span>
          <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {item.sub}
          </span>
        </span>
      </span>
      <span
        className="shrink-0 rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
        style={{ backgroundColor: tagBg, color: tagColor }}
      >
        {item.tag}
      </span>
    </>
  );
  const className =
    'focus-ring flex w-full items-center justify-between gap-3 rounded-[12px] p-3 text-left transition-opacity hover:opacity-90';
  const href = item.url ? safeHttpUrl(item.url) : null;
  if (item.noteId === undefined) {
    // Prazo: abre o Moodle em nova aba, sem mudar a marcação.
    return href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-agenda-item={item.id}
        data-done={item.done ? 'true' : 'false'}
        className={className}
        style={INSET}
      >
        {inner}
      </a>
    ) : (
      <div data-agenda-item={item.id} data-done={item.done ? 'true' : 'false'} className={className} style={INSET}>
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-agenda-item={item.id}
      data-done={item.done ? 'true' : 'false'}
      aria-pressed={item.done}
      onClick={() => onToggle(item)}
      className={className}
      style={INSET}
    >
      {inner}
    </button>
  );
}

/** Início (design.md §13.4 item 12). */
export default function HomePage() {
  const navigate = useNavigate();
  const now = useMinuteClock();
  const { data: sync } = useSyncStatus();
  const { data, isPending, isError, refetch } = useDashboard();
  const { data: courses } = useCourses('current');
  const { data: hours } = useHours();
  const { data: notifications } = useNotifications(false);
  const courseNames = useCourseNames();
  const week = useMemo(() => homeWeek(now), [now]);
  const months = useMemo(() => weekMonths(week.days), [week]);
  const calendars = useQueries({
    queries: months.map((m) => ({ queryKey: queryKeys.calendar(m), queryFn: () => getCalendar(m) })),
  });
  const calendarDays = calendars.flatMap((q) => q.data?.days ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  const selectedDay = picked && week.days.some((d) => d.key === picked) ? picked : week.selected;
  const toggleDone = useToggleNoteDone(months);
  const [delivering, setDelivering] = useState<Deadline | null>(null);
  // Até existir uma execução do Moodle terminada, a tela mostra o carregamento (§8.5).
  const neverSynced = sync !== undefined && !sync.lastRun.moodle?.finishedAt;

  // Estados que o .html não desenha (§13.4 item 6), com a superfície dos cards vizinhos.
  if (isError && !data) {
    return (
      <main className={MAIN_CLASS}>
        <section data-home-error className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[14px] p-5">
          <p role="alert" className="text-[14px]" style={{ color: 'var(--text)' }}>
            Não consegui carregar o Início. Tente de novo.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="focus-ring inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            Tentar de novo
          </button>
        </section>
      </main>
    );
  }

  if (neverSynced || isPending || !data) {
    return (
      <main className={MAIN_CLASS}>
        <div data-home-loading className="space-y-5">
          <p className="text-[14px]" style={{ color: 'var(--text-muted)' }} role="status">
            Buscando seus dados no Moodle…
          </p>
          <div className="glass-surface h-24 animate-pulse rounded-[14px]" />
          <div className="glass-surface h-56 animate-pulse rounded-[14px]" />
        </div>
      </main>
    );
  }

  const priority = data.nextDeadline;
  const priorityHref = priority ? safeHttpUrl(priority.url) : null;
  const rows = (courses ?? []).map(homeCourseRow);
  const h = hours ? homeHours(hours) : null;
  const agenda = dayItems(selectedDay, calendarDays, courseNames);
  const news = (notifications ?? []).slice(0, 3);

  return (
    <main className={MAIN_CLASS}>
      {/* Slim Top Urgent Banner: Vence primeiro */}
      <section
        data-next-deadline={priority?.eventId ?? 'none'}
        className="glass-surface flex flex-col justify-between gap-4 rounded-[14px] p-4 sm:flex-row sm:items-center sm:px-5"
        style={{ background: 'var(--urgent-glow)' }}
      >
        {priority ? (
          <>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  Vence primeiro
                </span>
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: 'var(--warning)' }}>
                  <Clock className="h-3.5 w-3.5" />
                  <span data-countdown>{countdownText(new Date(priority.dueAt), now)}</span>
                </span>
              </div>
              <p data-next-deadline-name className="truncate text-[15px] font-semibold">
                {priority.name}
              </p>
              <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {priority.courseName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canSubmit(priority) ? (
                <button
                  type="button"
                  data-submission-open={priority.cmid}
                  onClick={() => setDelivering(priority)}
                  className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Entregar</span>
                </button>
              ) : null}
              {priorityHref ? (
                <a
                  href={priorityHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium transition-opacity hover:opacity-85"
                  style={{ ...INSET, color: 'var(--text)' }}
                >
                  <span>Abrir no Moodle</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
          </>
        ) : (
          <p data-next-deadline-empty className="truncate text-[15px] font-semibold">
            Nada vencendo nos próximos 14 dias.
          </p>
        )}
      </section>

      {/* BENTO ROW 1: Cadeiras do semestre (7 cols) + Horas complementares (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section data-home-courses className="glass-surface space-y-4 rounded-[14px] p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">Cadeiras do semestre</h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {courses ? `${rows.length} ${rows.length === 1 ? 'cadeira' : 'cadeiras'}` : ''}
            </span>
          </div>

          <div
            className="hidden sm:grid grid-cols-[1fr_170px_76px] gap-3 px-3 text-[11px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>Cadeira</span>
            <span>Frequência</span>
            <span className="text-right">Status</span>
          </div>

          <div className="space-y-2">
            {courses && rows.length === 0 ? <Empty>Nenhuma cadeira no semestre atual.</Empty> : null}
            {rows.map((c) => {
              const colors = c.status ? STATUS_COLORS[c.status] : null;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-home-course={c.id}
                  onClick={() => void navigate(`/app/cadeiras/${c.id}`)}
                  className="course-row focus-ring grid w-full grid-cols-1 items-center gap-3 rounded-[12px] p-3.5 text-left sm:grid-cols-[1fr_170px_76px]"
                  style={INSET}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold">{c.name}</p>
                    <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {c.line}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1" data-meter-blocks={c.blocks}>
                      {Array.from({ length: 10 }, (_, i) => (
                        <span
                          key={i}
                          className="h-3.5 w-2 rounded-[3px]"
                          style={{ backgroundColor: i < c.blocks && colors ? colors.block : 'var(--border)' }}
                        />
                      ))}
                    </div>
                    <span className="text-[12px] font-semibold tabular-nums">{c.pct}</span>
                  </div>
                  <div className="sm:text-right">
                    {c.status && colors ? (
                      <span
                        data-home-course-status={c.status}
                        className="inline-block rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
                        style={{ backgroundColor: colors.pillBg, color: colors.pillText }}
                      >
                        {ATTENDANCE_STATUS_LABEL[c.status]}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section data-home-hours className="glass-surface flex flex-col justify-between gap-5 rounded-[14px] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">Horas complementares</h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {h ? `${h.legend.length} ${h.legend.length === 1 ? 'grupo' : 'grupos'}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-6 py-1">
            <div className="relative flex h-[116px] w-[116px] shrink-0 items-center justify-center">
              <svg className="-rotate-90 h-[116px] w-[116px]" viewBox="0 0 116 116" aria-hidden="true">
                <circle cx="58" cy="58" r="46" fill="none" stroke="var(--border)" strokeWidth="10" />
                {h && h.pct > 0 ? (
                  <circle
                    data-hours-arc={Math.round(h.pct)}
                    cx="58"
                    cy="58"
                    r="46"
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={CIRCUMFERENCE}
                    strokeDashoffset={CIRCUMFERENCE * (1 - h.pct / 100)}
                  />
                ) : null}
              </svg>
              <div className="absolute text-center">
                <p className="text-[20px] font-semibold leading-none tabular-nums">{h ? `${h.approved} h` : '—'}</p>
                <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  aprovadas
                </p>
              </div>
            </div>

            <div className="flex-1 space-y-3">
              {h && h.legend.length === 0 ? <Empty>Nenhuma hora lançada no GURI.</Empty> : null}
              {(h?.legend ?? []).map((g) => (
                <div key={g.name} data-hours-group={g.name} className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                    <span className="h-2.5 w-2.5 rounded-[999px]" style={{ backgroundColor: g.color }} />
                    <span>{g.name}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{g.approved} h</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-[12px] px-4 py-3 text-[13px]" style={INSET}>
            <span style={{ color: 'var(--text-muted)' }}>Horas solicitadas (GURI)</span>
            <span
              data-hours-requested
              className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
              style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
            >
              {h ? `${h.requested} h` : '—'}
            </span>
          </div>
        </section>
      </div>

      {/* BENTO ROW 2: Calendário da Semana (6 cols) + Novidades (6 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section data-home-week className="glass-surface space-y-4 rounded-[14px] p-5 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold">Calendário da Semana</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Clique em um dia para ver o que cada cadeira tem
              </p>
            </div>
            <span
              className="shrink-0 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
            >
              Prazos + anotações
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {week.days.map((d) => {
              const active = d.key === selectedDay;
              const hasItems = dayItems(d.key, calendarDays, courseNames).length > 0;
              const dotColor = hasItems ? (active ? 'var(--primary-fg)' : 'var(--primary)') : 'transparent';
              return (
                <button
                  key={d.key}
                  type="button"
                  data-day-tile={d.key}
                  aria-pressed={active}
                  onClick={() => setPicked(d.key)}
                  className={`day-tile focus-ring flex flex-col items-center justify-center gap-1 rounded-[12px] py-3${active ? ' is-active' : ''}`}
                  style={active ? undefined : { ...INSET, color: 'var(--text)' }}
                >
                  <span className="text-[10px] font-semibold opacity-80">{d.weekday}</span>
                  <span className="text-[16px] font-semibold tabular-nums">{d.num}</span>
                  <span data-day-dot={hasItems ? 'true' : 'false'} className="h-1.5 w-1.5 rounded-[999px]" style={{ backgroundColor: dotColor }} />
                </button>
              );
            })}
          </div>
          <div className="space-y-2" data-day-agenda={selectedDay}>
            {agenda.length === 0 ? (
              <Empty>Sem prazos ou anotações para este dia.</Empty>
            ) : (
              agenda.map((item) => (
                <AgendaRow key={item.id} item={item} onToggle={(it) => void toggleDone(it.noteId!, !it.done)} />
              ))
            )}
          </div>
        </section>

        <section data-recent className="glass-surface space-y-4 rounded-[14px] p-5 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold">Novidades</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Últimas atualizações do Moodle
              </p>
            </div>
            <span
              className="shrink-0 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              Moodle
            </span>
          </div>

          <div className="space-y-2.5">
            {notifications && news.length === 0 ? <Empty>Nenhuma novidade por enquanto.</Empty> : null}
            {news.map((n) => (
              <div key={n.id} data-recent-item={n.id} className="flex items-start gap-3 rounded-[12px] p-3.5" style={INSET}>
                <span
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-[13px] font-semibold">{n.title}</p>
                  <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {n.body ? `${n.body} · ` : ''}há {formatDistanceToNowStrict(new Date(n.createdAt), { locale: ptBR })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {delivering && delivering.cmid !== null ? (
        <SubmissionDialog target={submissionTarget(delivering)} onClose={() => setDelivering(null)} />
      ) : null}
    </main>
  );
}
