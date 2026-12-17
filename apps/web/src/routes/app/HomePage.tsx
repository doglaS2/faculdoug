import type { Deadline } from '@faculdoug/core';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Check, CheckCircle2, ChevronRight, Clock, ExternalLink, Sparkles, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { useOpenNotification } from '@/components/app/useOpenNotification';
import { BorderBeam } from '@/components/magicui/border-beam';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { getCalendar, patchNote } from '@/lib/api';
import { ATTENDANCE_STATUS_LABEL, countdownText, shortDateTime } from '@/lib/format';
import { boardLink, dayItems, homeCourseRow, homeHours, homeWeek, STATUS_COLORS, weekMonths, type DayItem } from '@/lib/home';
import { queryKeys, useAcademic, useCourses, useDashboard, useHours, useNotifications, useSyncStatus } from '@/lib/queries';
import { toggleNoteDone } from '@/lib/note-done';
import { safeHttpUrl } from '@/lib/url';

// Início (design.md §13.4 item 12, emenda F5.9), com os dados da API.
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

const MAIN_CLASS = 'enter-fade mx-auto w-full max-w-[1180px] flex-1 space-y-5 px-4 pt-3 pb-2 lg:space-y-5 lg:px-8 lg:py-3';
const INSET = { backgroundColor: 'var(--surface-2)', boxShadow: 'var(--surface-inset-ring)' } as const;
const CIRCUMFERENCE = 289.02;

/** Tempo relativo compacto para a lista de novidades no mobile/desktop. */
function compactRelativeTime(iso: string): string {
  return formatDistanceToNowStrict(new Date(iso), { locale: ptBR })
    .replace(/\bminutos?\b/, 'min')
    .replace(/\bsegundos?\b/, 'seg')
    .replace(/\bhoras?\b/, 'h');
}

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
  // Um PATCH por nota de cada vez: o clique durante um PATCH pendente é ignorado.
  const pending = useRef(new Set<number>());
  return (noteId: number, done: boolean) =>
    toggleNoteDone(
      {
        qc,
        keys: months.map((m) => queryKeys.calendar(m)),
        pending: pending.current,
        patch: (id, value) => patchNote(id, { done: value }),
        onSaved: () => void qc.invalidateQueries({ queryKey: queryKeys.notes }),
        onError: () => toast('Não foi possível marcar a anotação.'),
      },
      noteId,
      done,
    );
}

/** Selo de cada item do dia: fundo e texto. "Agenda" (Google) usa o par de destaque, igual aos selos do Calendário. */
const TAG_COLORS: Record<DayItem['tag'], [string, string]> = {
  Agenda: ['var(--accent)', 'var(--accent-2)'],
  Moodle: ['var(--warning-soft)', 'var(--warning)'],
  Anotação: ['var(--success-soft)', 'var(--success)'],
};

function AgendaRow({ item, onToggle }: { item: DayItem; onToggle: (item: DayItem) => void }) {
  const [tagBg, tagColor] = TAG_COLORS[item.tag];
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
    'home-mobile-row focus-ring flex min-h-[50px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--surface-2)] lg:min-h-0 lg:rounded-[12px] lg:p-3 lg:transition-opacity lg:hover:opacity-90';
  const href = item.url ? safeHttpUrl(item.url) : null;
  if (item.boardTo !== undefined) {
    // Prazo com cartão no quadro (add-task-board §7): abre o cartão no app.
    return (
      <Link to={item.boardTo} data-agenda-item={item.id} data-board-link data-done={item.done ? 'true' : 'false'} className={className} style={INSET}>
        {inner}
      </Link>
    );
  }
  if (item.noteId === undefined) {
    // Prazo ou evento do Google: abre o link em nova aba, sem estado de feito.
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
  const openNotification = useOpenNotification();
  const now = useMinuteClock();
  const { data: sync } = useSyncStatus();
  const { data, isPending, isError, refetch } = useDashboard();
  const { data: courses } = useCourses('current');
  const { data: hours } = useHours();
  const academic = useAcademic();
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
  const h = hours ? homeHours(hours, academic.data?.totals) : null;
  const agenda = dayItems(selectedDay, calendarDays, courseNames);
  const news = (notifications ?? []).slice(0, 3);

  return (
    <main className={MAIN_CLASS}>
      {/* Urgent Spotlight: Vence primeiro */}
      <section
        data-next-deadline={priority?.eventId ?? 'none'}
        className="glass-surface relative flex flex-col justify-between gap-3.5 overflow-hidden rounded-[18px] p-4 sm:flex-row sm:items-center sm:gap-4 sm:rounded-[14px] sm:px-5"
        style={{ background: 'var(--urgent-glow)' }}
      >
        {priority ? <BorderBeam size={80} duration={8} /> : null}
        {priority ? (
          <>
            <div className="min-w-0 space-y-1.5 sm:space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-2.5">
                <span
                  className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  Vence primeiro
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--warning-soft)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums sm:bg-transparent sm:px-0 sm:py-0"
                  style={{ color: 'var(--warning)' }}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span data-countdown>{countdownText(new Date(priority.dueAt), now)}</span>
                </span>
              </div>
              <p data-next-deadline-name className="line-clamp-2 text-[16px] font-semibold leading-snug sm:truncate sm:text-[15px]">
                {boardLink(priority) ? (
                  <Link to={boardLink(priority)!} data-board-link className="focus-ring rounded-[6px] hover:underline">
                    {priority.name}
                  </Link>
                ) : (
                  priority.name
                )}
              </p>
              <p className="truncate text-[13px] sm:text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {priority.courseName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:pt-0">
              {canSubmit(priority) ? (
                <button
                  type="button"
                  data-submission-open={priority.cmid}
                  onClick={() => setDelivering(priority)}
                  className="glass-btn-primary focus-ring inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[12px] px-4 text-[14px] font-semibold sm:h-9 sm:flex-none sm:rounded-[10px] sm:text-[13px]"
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
                  aria-label="Abrir no Moodle"
                  className={`focus-ring inline-flex h-11 items-center justify-center gap-1.5 rounded-[12px] px-3.5 text-[13px] font-medium transition-opacity hover:opacity-85 sm:h-9 sm:rounded-[10px] ${
                    canSubmit(priority) ? 'shrink-0' : 'flex-1 sm:flex-none'
                  }`}
                  style={{ ...INSET, color: 'var(--text)' }}
                >
                  {canSubmit(priority) ? (
                    <>
                      <span className="sm:hidden">Moodle</span>
                      <span className="hidden sm:inline">Abrir no Moodle</span>
                    </>
                  ) : (
                    <span>Abrir no Moodle</span>
                  )}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              ) : null}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2.5">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
            <p data-next-deadline-empty className="truncate text-[14px] font-semibold sm:text-[15px]">
              Nada vencendo nos próximos 14 dias.
            </p>
          </div>
        )}
      </section>

      {/* Grade unificada: no mobile prioriza Esta semana → Cadeiras → Horas → Novidades; no desktop mantém o bento 2×2 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Cadeiras do semestre: lista agrupada plana no mobile, tabela 3 colunas no desktop */}
        <section
          data-home-courses
          className="home-bento-card glass-surface order-2 space-y-2.5 rounded-[14px] p-5 lg:order-1 lg:col-span-7 lg:space-y-4"
        >
          <div className="flex items-center justify-between gap-2 px-1 lg:px-0">
            <div className="flex items-baseline gap-2 lg:flex-1 lg:justify-between">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] lg:text-[16px]">Cadeiras do semestre</h2>
              <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {courses ? `${rows.length} ${rows.length === 1 ? 'cadeira' : 'cadeiras'}` : ''}
              </span>
            </div>
            <Link
              to="/app/cadeiras"
              className="focus-ring inline-flex min-h-[44px] items-center gap-0.5 rounded-[8px] px-2 text-[12px] font-semibold transition-opacity active:opacity-70 lg:hidden"
              style={{ color: 'var(--accent-2)' }}
            >
              <span>Ver todas</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div
            className="hidden lg:grid grid-cols-[1fr_170px_76px] gap-3 px-3 text-[11px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>Cadeira</span>
            <span>Frequência</span>
            <span className="text-right">Status</span>
          </div>

          <div className="home-mobile-group divide-y divide-[var(--border)] overflow-hidden lg:space-y-2 lg:divide-y-0 lg:overflow-visible">
            {courses && rows.length === 0 ? (
              <div className="p-3 lg:p-0">
                <Empty>Nenhuma cadeira no semestre atual.</Empty>
              </div>
            ) : null}
            {rows.map((c) => {
              const colors = c.status ? STATUS_COLORS[c.status] : null;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-home-course={c.id}
                  onClick={() => void navigate(`/app/cadeiras/${c.id}`)}
                  className="course-row home-mobile-row focus-ring grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3.5 text-left transition-colors active:bg-[var(--surface-2)] lg:grid-cols-[minmax(0,1fr)_170px_76px] lg:gap-y-0 lg:rounded-[12px] lg:p-3.5"
                  style={INSET}
                >
                  <p className="col-start-1 row-start-1 min-w-0 truncate text-[14px] font-semibold leading-snug">{c.name}</p>
                  <p
                    className="col-start-1 row-start-2 min-w-0 truncate text-[12px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {c.line}
                  </p>
                  <div className="col-start-2 row-start-2 flex items-center justify-end gap-2 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:justify-start lg:gap-2.5">
                    <div className="flex items-center gap-[3px] lg:gap-1" data-meter-blocks={c.blocks}>
                      {Array.from({ length: 10 }, (_, i) => (
                        <span
                          key={i}
                          className="h-2.5 w-[5px] rounded-[2px] lg:h-3.5 lg:w-2 lg:rounded-[3px]"
                          style={{ backgroundColor: i < c.blocks && colors ? colors.block : 'var(--border)' }}
                        />
                      ))}
                    </div>
                    <span className="min-w-[38px] text-right text-[12px] font-semibold tabular-nums lg:min-w-0 lg:text-left">
                      {c.pct}
                    </span>
                  </div>
                  <div className="col-start-2 row-start-1 flex items-center justify-end gap-1 lg:col-start-3 lg:row-start-1 lg:row-span-2">
                    {c.status && colors ? (
                      <span
                        data-home-course-status={c.status}
                        className="inline-block rounded-[999px] px-2 py-0.5 text-[11px] font-semibold lg:px-2.5 lg:py-1"
                        style={{ backgroundColor: colors.pillBg, color: colors.pillText }}
                      >
                        {ATTENDANCE_STATUS_LABEL[c.status]}
                      </span>
                    ) : null}
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-40 lg:hidden" aria-hidden="true" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Horas complementares: cartão horizontal compacto no mobile, donut amplo no desktop */}
        <section
          data-home-hours
          className="home-bento-card glass-surface order-3 flex flex-col justify-between gap-2.5 rounded-[14px] p-5 lg:order-2 lg:col-span-5 lg:gap-5"
        >
          <div className="flex items-center justify-between gap-2 px-1 lg:px-0">
            <div className="flex items-baseline gap-2 lg:flex-1 lg:justify-between">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] lg:text-[16px]">Horas complementares</h2>
              <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {h ? `${h.legend.length} ${h.legend.length === 1 ? 'grupo' : 'grupos'}` : ''}
              </span>
            </div>
            <Link
              to="/app/horas"
              className="focus-ring inline-flex min-h-[44px] items-center gap-0.5 rounded-[8px] px-2 text-[12px] font-semibold transition-opacity active:opacity-70 lg:hidden"
              style={{ color: 'var(--accent-2)' }}
            >
              <span>Detalhes</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="home-mobile-group flex flex-col gap-3.5 p-4 lg:flex-1 lg:justify-between lg:gap-5 lg:p-0">
            <div className="flex items-center gap-4 lg:gap-6 lg:py-1">
              <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center lg:h-[116px] lg:w-[116px]">
                <svg className="-rotate-90 h-full w-full" viewBox="0 0 116 116" aria-hidden="true">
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
                  <p className="text-[15px] font-semibold leading-none tabular-nums lg:text-[20px]">
                    {h ? (
                      <>
                        <NumberTicker value={h.approved} /> h
                      </>
                    ) : (
                      '—'
                    )}
                  </p>
                  <p className="mt-0.5 text-[9.5px] lg:mt-1 lg:text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    aprovadas
                  </p>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-2 lg:space-y-3">
                {h && h.legend.length === 0 ? <Empty>Nenhuma hora lançada no GURI.</Empty> : null}
                {(h?.legend ?? []).map((g) => (
                  <div key={g.name} data-hours-group={g.name} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="flex min-w-0 items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                      <span className="h-2 w-2 shrink-0 rounded-[999px] lg:h-2.5 lg:w-2.5" style={{ backgroundColor: g.color }} />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{g.approved} h</span>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="home-mobile-row flex items-center justify-between border-t pt-3 text-[13px] lg:rounded-[12px] lg:border-t-0 lg:px-4 lg:py-3"
              style={{ ...INSET, borderColor: 'var(--border)' }}
            >
              <span style={{ color: 'var(--text-muted)' }}>Horas solicitadas (GURI)</span>
              <span
                data-hours-requested
                className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
                style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
              >
                {h ? `${h.requested} h` : '—'}
              </span>
            </div>
          </div>
        </section>

        {/* Calendário da Semana: primeiro bloco no mobile, logo abaixo da entrega urgente */}
        <section
          data-home-week
          className="home-bento-card glass-surface order-1 space-y-2.5 rounded-[14px] p-5 lg:order-3 lg:col-span-6 lg:space-y-4"
        >
          <div className="flex items-center justify-between gap-2 px-1 lg:items-start lg:px-0">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] lg:text-[16px]">
                <span className="lg:hidden">Esta semana</span>
                <span className="hidden lg:inline">Calendário da Semana</span>
              </h2>
              <p className="hidden text-[12px] lg:block" style={{ color: 'var(--text-muted)' }}>
                Clique em um dia para ver o que cada cadeira tem
              </p>
            </div>
            <Link
              to="/app/calendario"
              className="focus-ring inline-flex min-h-[44px] items-center gap-0.5 rounded-[8px] px-2 text-[12px] font-semibold transition-opacity active:opacity-70 lg:hidden"
              style={{ color: 'var(--accent-2)' }}
            >
              <span>Calendário</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <span
              className="hidden shrink-0 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold lg:inline-block"
              style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
            >
              Prazos + anotações
            </span>
          </div>

          <div className="home-mobile-group space-y-3 p-3 lg:space-y-4 lg:p-0">
            <div className="grid grid-cols-5 gap-1.5 lg:gap-2">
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
                    className={`day-tile focus-ring flex flex-col items-center justify-center gap-0.5 rounded-[13px] py-2.5 lg:gap-1 lg:rounded-[12px] lg:py-3${active ? ' is-active' : ''}`}
                    style={active ? undefined : { ...INSET, color: 'var(--text)' }}
                  >
                    <span className="text-[10px] font-semibold opacity-80">{d.weekday}</span>
                    <span className="text-[16px] font-semibold tabular-nums">{d.num}</span>
                    <span data-day-dot={hasItems ? 'true' : 'false'} className="h-1.5 w-1.5 rounded-[999px]" style={{ backgroundColor: dotColor }} />
                  </button>
                );
              })}
            </div>
            <div
              className="divide-y divide-[var(--border)] overflow-hidden rounded-[12px] border border-[var(--border)]/60 lg:space-y-2 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:border-0"
              data-day-agenda={selectedDay}
            >
              {agenda.length === 0 ? (
                <div
                  className="home-mobile-row rounded-[12px] px-3 py-3 text-center text-[12px] lg:p-4"
                  style={{ ...INSET, color: 'var(--text-muted)' }}
                >
                  Sem prazos ou anotações para este dia.
                </div>
              ) : (
                agenda.map((item) => (
                  <AgendaRow key={item.id} item={item} onToggle={(it) => void toggleDone(it.noteId!, !it.done)} />
                ))
              )}
            </div>
          </div>
        </section>

        {/* Novidades: feed clicável (abre a notificação) */}
        <section
          data-recent
          className="home-bento-card glass-surface order-4 space-y-2.5 rounded-[14px] p-5 lg:order-4 lg:col-span-6 lg:space-y-4"
        >
          <div className="flex items-center justify-between gap-2 px-1 lg:items-start lg:px-0">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] lg:text-[16px]">Novidades</h2>
              <p className="hidden text-[12px] lg:block" style={{ color: 'var(--text-muted)' }}>
                Últimas atualizações do Moodle
              </p>
            </div>
            <Link
              to="/app/notificacoes"
              className="focus-ring inline-flex min-h-[44px] items-center gap-0.5 rounded-[8px] px-2 text-[12px] font-semibold transition-opacity active:opacity-70 lg:hidden"
              style={{ color: 'var(--accent-2)' }}
            >
              <span>Ver todas</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <span
              className="hidden shrink-0 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold lg:inline-block"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              Moodle
            </span>
          </div>

          <div className="home-mobile-group divide-y divide-[var(--border)] overflow-hidden lg:space-y-2.5 lg:divide-y-0 lg:overflow-visible">
            {notifications && news.length === 0 ? (
              <div className="p-3 lg:p-0">
                <Empty>Nenhuma novidade por enquanto.</Empty>
              </div>
            ) : null}
            {news.map((n) => (
              <button
                key={n.id}
                type="button"
                data-recent-item={n.id}
                onClick={() => void openNotification(n)}
                className="home-mobile-row focus-ring flex w-full items-start gap-3 px-4 py-3 text-left transition-colors active:bg-[var(--surface-2)] lg:rounded-[12px] lg:p-3.5 lg:transition-opacity lg:hover:opacity-90"
                style={INSET}
              >
                <span
                  className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  <Sparkles className="h-4 w-4" />
                  {n.readAt === null && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-[999px]"
                      style={{ backgroundColor: 'var(--primary)', boxShadow: '0 0 0 2px var(--surface)' }}
                    />
                  )}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[13px] font-semibold">{n.title}</p>
                    <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      há {compactRelativeTime(n.createdAt)}
                    </span>
                  </div>
                  {n.body ? (
                    <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {n.body}
                    </p>
                  ) : null}
                </div>
                <ChevronRight className="mt-2 h-3.5 w-3.5 shrink-0 opacity-40 lg:hidden" aria-hidden="true" />
              </button>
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
