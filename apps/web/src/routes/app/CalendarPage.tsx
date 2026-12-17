import { formatTz, type CalendarResponse, type ClassSession, type RuMeal } from '@faculdoug/core';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarCheck2,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileUp,
  GraduationCap,
  MapPin,
  Pin,
  SquareKanban,
  StickyNote,
  UserRound,
  Utensils,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { usePauseCloud } from '@/components/app/CloudBackdrop';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { CLASSES_PANEL_TEXT, classesPanelState, monthHasTeachers } from '@/lib/classes';
import {
  classesSummary,
  DAY_SECTIONS_STORAGE_KEY,
  eventsSummary,
  mealsSummary,
  readDaySections,
  type DaySectionKey,
  type DaySectionsOpen,
} from '@/lib/day-sections';
import { dateKey, timeLabel } from '@/lib/format';
import { featureScopeWarning } from '@/lib/google';
import { boardLink, eventTimeLabel, firstEvent, sortEvents } from '@/lib/home';
import { noteDateLabel } from '@/lib/notes';
import { useCalendar, useGoogleStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Calendário (design.md §13.4, emenda F5.6), com os dados de
// GET /api/calendar. A moldura fica no AppShell. O mês é "YYYY-MM" no fuso de São Paulo.

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEKDAY_NAMES = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
/** Rótulo e cor de cada tipo de aula (design §8.4 de add-class-schedule). */
const CLASS_KIND: Record<ClassSession['kind'], readonly [label: string, color: string]> = {
  teorica: ['Teórica', 'var(--accent-2)'],
  pratica: ['Prática', 'var(--success)'],
  extensao: ['Extensão', 'var(--warning)'],
};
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

const DESKTOP_QUERY = '(min-width: 1024px)';
const subscribeDesktop = (cb: () => void) => {
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener('change', cb);
  return () => mql.removeEventListener('change', cb);
};
/** ≥ 1024 px: painel lateral do dia ao lado da grade (design §8.2 de add-class-schedule). */
const useDesktop = () => useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => true);

type CalendarDay = CalendarResponse['days'][number];

/** `?dia=AAAA-MM-DD` válido no calendário (add-push-notifications §4.4); outro valor é ignorado. */
export function linkedDayParam(raw: string | null): string | null {
  if (raw === null || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === raw ? raw : null;
}

/** Aberto/fechado das gavetas do dia, lido e salvo em localStorage (o mesmo para o pop-up e o painel lateral). */
function useDaySections(): [DaySectionsOpen, (key: DaySectionKey) => void] {
  const [open, setOpen] = useState<DaySectionsOpen>(() => {
    try {
      return readDaySections(localStorage.getItem(DAY_SECTIONS_STORAGE_KEY));
    } catch {
      return readDaySections(null);
    }
  });
  const toggle = (key: DaySectionKey) =>
    setOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(DAY_SECTIONS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // navegador sem armazenamento: o estado vale só nesta visita
      }
      return next;
    });
  return [open, toggle];
}

/**
 * Gaveta de uma seção do dia: o cabeçalho é um botão com título, ícone, resumo e seta;
 * o corpo abre e fecha animando grid-template-rows (sem animação com movimento reduzido).
 */
function DayDrawer({
  section,
  sectionAttrs,
  icon,
  title,
  color,
  summary,
  open,
  onToggle,
  collapsible,
  staticClassName,
  children,
}: {
  section: DaySectionKey;
  sectionAttrs: Record<string, true>;
  icon: ReactNode;
  title: string;
  color: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  /** Só no celular; no desktop a seção fica sempre aberta, com o cabeçalho de antes. */
  collapsible: boolean;
  staticClassName: string;
  children: ReactNode;
}) {
  const bodyId = useId();
  if (!collapsible) {
    return (
      <div {...sectionAttrs} data-day-section={section} className={staticClassName}>
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color }}>
          <span aria-hidden="true" className="contents [&>svg]:h-3.5 [&>svg]:w-3.5">
            {icon}
          </span>
          {title}
        </span>
        {children}
      </div>
    );
  }
  return (
    <div {...sectionAttrs} data-day-section={section} data-drawer-open={open} className="day-drawer">
      <button
        type="button"
        data-drawer-toggle={section}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="day-drawer-head focus-ring flex cursor-pointer items-center gap-3 rounded-[14px] px-3 py-2.5 text-left"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
          style={{ backgroundColor: 'var(--surface-2)', color }}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] font-semibold uppercase tracking-wider" style={{ color }}>
            {title}
          </span>
          <span data-drawer-summary className="block truncate text-[13px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {summary}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className="day-drawer-chevron h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
      </button>
      <div id={bodyId} className="day-drawer-body" inert={!open} style={{ '--drawer-rows': open ? '1fr' : '0fr' } as CSSProperties}>
        <div className="day-drawer-clip">
          <div className="space-y-3 pt-2">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Calendário mensal, semana começando no domingo (design.md §8.5 e §13.4). */
export default function CalendarPage() {
  const todayKey = dateKey(new Date());
  const currentMonth = formatTz(new Date(), 'yyyy-MM');
  // Destino de um aviso push (`?dia=`), também com a página já aberta: o service worker navega sem remontar a rota.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedDay = linkedDayParam(searchParams.get('dia'));
  const [month, setMonth] = useState(linkedDay ? linkedDay.slice(0, 7) : currentMonth);
  const [selected, setSelected] = useState<string | null>(null);
  const isDesktop = useDesktop();
  const [panelDate, setPanelDate] = useState(linkedDay !== null && isDesktop ? linkedDay : todayKey);
  const { data, isError } = useCalendar(month);
  // Abaixo de 1024 px, o dia do aviso abre o pop-up quando os dados do mês chegam, se tiver conteúdo.
  const [pendingLinkedDay, setPendingLinkedDay] = useState<string | null>(null);
  useEffect(() => {
    if (searchParams.get('dia') === null) return;
    if (linkedDay !== null) {
      setMonth(linkedDay.slice(0, 7));
      if (isDesktop) setPanelDate(linkedDay);
      else setPendingLinkedDay(linkedDay);
    }
    // O parâmetro sai da URL: recarregar não reabre o dia, e o mesmo aviso tocado de novo volta a funcionar.
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('dia');
        return next;
      },
      { replace: true },
    );
  }, [searchParams, linkedDay, isDesktop, setSearchParams]);
  useEffect(() => {
    const day = pendingLinkedDay === null ? undefined : data?.days.find((d) => d.date === pendingLinkedDay);
    // Dados de outro mês (o novo ainda carregando): espera.
    if (!day) return;
    setPendingLinkedDay(null);
    if ((day.deadlines.length > 0 || day.notes.length > 0 || day.tasks.length > 0 || day.events.length > 0 || day.meals.length > 0 || day.classes.length > 0)) setSelected(day.date);
  }, [data, pendingLinkedDay]);
  const googleStatus = useGoogleStatus().data;
  // Agenda sem escopo com a conta conectada (design §5.3 da change add-google-workspace-integration).
  const agendaWarning = featureScopeWarning(googleStatus, 'agenda');
  // E-mail dos docentes sem o bloco pessoas (design §8.5 de add-class-schedule).
  const pessoasWarning =
    (featureScopeWarning(googleStatus, 'pessoas') !== null || featureScopeWarning(googleStatus, 'chat') !== null) && monthHasTeachers(data);
  const courseNames = useCourseNames();
  const [sections, toggleSection] = useDaySections();
  const nowLabel = timeLabel(new Date());
  const [year, monthNum] = month.split('-').map(Number) as [number, number];
  const selectedDay = data?.days.find((d) => d.date === selected) ?? null;
  const panelDay = data?.days.find((d) => d.date === panelDate) ?? null;
  usePauseCloud(selectedDay !== null);
  const mainRef = useRef<HTMLElement>(null);
  const cellRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);

  const goMonth = (delta: number) => {
    const next = shiftMonth(month, delta);
    setPendingLinkedDay(null);
    setMonth(next);
    setPanelDate(next === currentMonth ? todayKey : `${next}-01`);
  };

  // Altura do painel (design §8.4.2): innerHeight − max(topo da célula, 16) − 16, e nunca mais alto que a coluna da grade.
  useLayoutEffect(() => {
    if (!isDesktop) return;
    const main = mainRef.current;
    const fit = () => {
      const cell = cellRef.current;
      const aside = asideRef.current;
      if (!cell || !aside) return;
      aside.style.setProperty('--side-panel-max', `${Math.max(0, innerHeight - Math.max(cell.getBoundingClientRect().top, 16) - 16)}px`);
    };
    fit();
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    const observer = new ResizeObserver(fit);
    if (main) observer.observe(main);
    return () => {
      window.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      observer.disconnect();
    };
  }, [isDesktop, month]);

  const firstDay = data?.days[0] ? weekdayOf(data.days[0].date) : 0;
  const markedCount = (data?.days ?? []).filter((d) => d.deadlines.length > 0 || d.notes.length > 0 || d.tasks.length > 0 || d.events.length > 0).length;

  let stagger = 0;

  /** Seção Aulas (design §8.4): cartões e legenda; no painel, também os estados sem cartões. */
  const classesSection = (classes: ClassSession[], summary: string, body?: ReactNode) => (
    <DayDrawer
      section="classes"
      sectionAttrs={{ 'data-day-classes': true }}
      icon={<GraduationCap className="h-4 w-4" />}
      title="Aulas"
      color="var(--accent-2)"
      summary={summary}
      open={sections.classes}
      onToggle={() => toggleSection('classes')}
      collapsible={!isDesktop}
      staticClassName="space-y-3"
    >
      {body ??
        classes.map((c) => {
          const [kindLabel, color] = CLASS_KIND[c.kind];
          const delay = `${stagger++ * 70 + 60}ms`;
          return (
            <div
              key={`${c.code}|${c.start}`}
              data-class-card={`${c.code}|${c.start}`}
              data-class-kind={c.kind}
              className="popup-stagger relative overflow-hidden rounded-[16px] p-4 space-y-2.5"
              style={{ background: 'var(--modal-item-bg)', boxShadow: 'var(--modal-item-shadow)', animationDelay: delay }}
            >
              <span aria-hidden="true" className="absolute inset-y-3 left-0 w-1 rounded-r-full" style={{ backgroundColor: color }} />
              <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
                <span
                  data-class-time
                  className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>{`${c.start} – ${c.end}`}</span>
                </span>
                <span className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--surface-2)', color }}>
                  {kindLabel}
                </span>
              </div>
              <p className="pl-2 text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                {c.name}
              </p>
              {c.room !== null ? (
                <p data-class-room className="flex items-start gap-1.5 pl-2 text-[12.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{c.room}</span>
                </p>
              ) : null}
              {c.teachers.length > 0 ? (
                <ul className="space-y-1.5 pl-2">
                  {c.teachers.map((t) => (
                    <li key={t.name} data-class-teacher className="flex items-start gap-1.5 text-[12.5px] leading-snug" style={{ color: 'var(--text)' }}>
                      <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <span className="min-w-0">
                        <span className="font-medium">{t.name}</span>
                        {t.email !== null ? (
                          <a
                            data-class-email
                            href={`mailto:${t.email}`}
                            className="focus-ring block truncate underline underline-offset-2"
                            style={{ color: 'var(--accent-2)' }}
                          >
                            {t.email}
                          </a>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      <p data-classes-legend className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        {CLASSES_PANEL_TEXT.legend}
      </p>
    </DayDrawer>
  );

  /** Parágrafo de vazio do painel (design §8.1 A6), com o atributo de teste de cada estado. */
  const panelNotice = (attr: 'data-classes-empty' | 'data-classes-unsynced' | 'data-classes-error', text: string) => (
    <p {...{ [attr]: true }} className="rounded-[16px] p-4 text-[13.5px]" style={{ background: 'var(--modal-item-bg)', color: 'var(--text-muted)' }}>
      {text}
    </p>
  );

  /** Seção Restaurante Universitário do dia (a marcação atual do pop-up). */
  const mealsSection = (day: CalendarDay) => (
    <DayDrawer
      section="meals"
      sectionAttrs={{ 'data-day-meals': true }}
      icon={<Utensils className="h-4 w-4" />}
      title="Restaurante Universitário"
      color="var(--success)"
      summary={mealsSummary(day)}
      open={sections.meals}
      onToggle={() => toggleSection('meals')}
      collapsible={!isDesktop}
      staticClassName="space-y-3 pt-1"
    >
      {[...day.meals]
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
    </DayDrawer>
  );

  // Painel lateral do dia (design §8.4 e §8.4.2), só a partir de lg; o pop-up recomeça o contador do stagger.
  const panelState = classesPanelState(data, isError, panelDate);
  const sidePanel = isDesktop ? (
    <div ref={cellRef} className="hidden lg:block [contain:size]">
      <aside
        ref={asideRef}
        data-side-panel={panelDate}
        aria-labelledby="side-panel-title"
        className="glass-surface sticky top-4 flex max-h-[min(100%,var(--side-panel-max,calc(100dvh-2rem)))] flex-col overflow-hidden rounded-[22px]"
        style={{ color: 'var(--text)' }}
      >
        <div className="shrink-0 space-y-0.5 px-5 pt-5 pb-3">
          <h2 id="side-panel-title" className="text-[18px] font-semibold tracking-tight leading-snug">
            {fullDateLabel(panelDate)}
          </h2>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {WEEKDAY_NAMES[weekdayOf(panelDate)]}
          </p>
        </div>
        {/* A7 (autorizada pelo operador): o corpo rolável recebe foco e nome, sem efeito visual (axe scrollable-region-focusable). */}
        <div
          data-side-panel-body
          tabIndex={0}
          role="region"
          aria-label="Aulas e cardápio do dia"
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5"
        >
          {classesSection(
            panelDay?.classes ?? [],
            classesSummary(panelDay, panelState, panelDate === todayKey, nowLabel),
            panelState === 'list' ? undefined : panelState === 'loading' ? (
              <div aria-busy="true" className="glass-surface h-[120px] animate-pulse rounded-[16px]" />
            ) : panelState === 'error' ? (
              panelNotice('data-classes-error', CLASSES_PANEL_TEXT.error)
            ) : panelState === 'unsynced' ? (
              panelNotice('data-classes-unsynced', CLASSES_PANEL_TEXT.unsynced)
            ) : (
              panelNotice('data-classes-empty', CLASSES_PANEL_TEXT.empty)
            ),
          )}
          {panelDay && panelDay.meals.length > 0 ? mealsSection(panelDay) : null}
        </div>
      </aside>
    </div>
  ) : null;
  stagger = 0;

  return (
    <main ref={mainRef} className="mx-auto w-full max-w-[1480px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:space-y-5 sm:py-3 lg:px-8">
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
            onClick={() => goMonth(-1)}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-[999px] transition-colors active:opacity-70 sm:h-9 sm:w-9"
            style={{ color: 'var(--text)' }}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-calendar-today
            onClick={() => {
              setMonth(currentMonth);
              setPanelDate(todayKey);
            }}
            className="focus-ring flex h-11 items-center justify-center rounded-[999px] px-4 text-[14px] font-semibold transition-colors active:opacity-70 sm:h-9"
            style={{ color: 'var(--text)' }}
          >
            Hoje
          </button>
          <button
            type="button"
            aria-label="Próximo mês"
            data-calendar-next
            onClick={() => goMonth(1)}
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

      {pessoasWarning ? (
        <div
          data-calendar-pessoas-scope
          role="status"
          className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[16px] px-4 py-3"
        >
          <p className="flex items-start gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden />
            <span>{CLASSES_PANEL_TEXT.pessoasScope}</span>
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

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
        <div data-calendar-column className="space-y-4 sm:space-y-5">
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
                // Tarefa própria com prazo (add-task-board §7) marca o dia como a anotação.
                const hasNotes = day.notes.length > 0 || day.tasks.length > 0;
                const hasEvents = day.events.length > 0;
                const hasAny = hasDeadlines || hasNotes || hasEvents;
                // No desktop, RU e aulas ficam no painel: só prazo, agenda e anotação abrem o pop-up (design §8.3).
                const opens = isDesktop ? hasAny : hasAny || day.meals.length > 0 || day.classes.length > 0;
                const inPanel = isDesktop && day.date === panelDate;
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
                    data-task-count={day.tasks.length}
                    data-event-count={day.events.length}
                    data-meal-count={day.meals.length}
                    data-day-opens={opens ? 'true' : undefined}
                    disabled={!isDesktop && !opens}
                    aria-pressed={isDesktop ? day.date === panelDate : undefined}
                    onClick={() => {
                      if (isDesktop) setPanelDate(day.date);
                      if (opens) setSelected(day.date);
                    }}
                    className={
                      'cal-day-tile focus-ring flex min-h-[56px] flex-col items-center justify-between rounded-[13px] px-1 py-2 text-center transition-transform active:scale-95 sm:min-h-[106px] sm:items-stretch sm:rounded-[14px] sm:p-3 sm:text-left sm:active:scale-100 ' +
                      (hasAny ? 'day-tile-marked ' : '') +
                      (opens || isDesktop ? 'cursor-pointer' : 'cursor-default')
                    }
                    style={
                      hasAny
                        ? inPanel
                          ? { boxShadow: '0 0 0 2px var(--primary)' }
                          : undefined
                        : { backgroundColor: 'var(--glass-bg)', ...(inPanel ? { boxShadow: '0 0 0 2px var(--primary)' } : {}) }
                    }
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
                    {opens || isDesktop ? (
                      <span className="sr-only">{`, ${fullDateLabel(day.date)}${opens ? ', abrir detalhes do dia' : ', mostrar o dia no painel'}`}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {sidePanel}
      </div>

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
          className="focus-ring cursor-pointer absolute right-5 top-5 max-sm:hidden z-30 flex h-9 w-9 items-center justify-center rounded-[999px] transition-transform hover:scale-105 active:scale-95"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          <X className="h-4 w-4" />
        </HtmlDialogClose>

        <div data-sheet-drag className="relative z-10 flex items-center gap-4 sm:pr-10">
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
          {/* Ordem fixa do dia: Aulas, Prazos, Agenda, Restaurante Universitário, Anotações; Aulas e RU só no celular. */}
          {!isDesktop && selectedDay && selectedDay.classes.length > 0
            ? classesSection(selectedDay.classes, classesSummary(selectedDay, 'list', selectedDay.date === todayKey, nowLabel))
            : null}

          {selectedDay && selectedDay.deadlines.length > 0 ? (
            <div data-day-deadlines data-day-section="deadlines" className="space-y-3">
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
                      <span className="flex flex-wrap items-center gap-2">
                        {boardLink(dl) ? (
                          <Link
                            to={boardLink(dl)!}
                            data-board-link
                            className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-semibold"
                            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                          >
                            <SquareKanban className="h-4 w-4" aria-hidden="true" />
                            <span>Ver no quadro</span>
                          </Link>
                        ) : null}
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
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {selectedDay && selectedDay.tasks.length > 0 ? (
            <div data-day-tasks data-day-section="tasks" className="space-y-2.5">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-2)' }}>
                <SquareKanban className="h-3.5 w-3.5" />
                Minhas tarefas
              </span>
              {selectedDay.tasks.map((task) => (
                <Link
                  key={task.id}
                  to={`/app/tarefas?cartao=${task.id}`}
                  data-day-task={task.id}
                  data-board-link
                  className="popup-stagger focus-ring flex items-center justify-between gap-3 rounded-[16px] p-4"
                  style={{ background: 'var(--modal-item-bg)', boxShadow: 'var(--modal-item-shadow)', animationDelay: `${stagger++ * 70 + 60}ms` }}
                >
                  <span className="min-w-0 space-y-1">
                    <span className="block truncate text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                      {task.title}
                    </span>
                    <span className="block truncate text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {[task.courseName, `até ${timeLabel(new Date(task.dueAt))}`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] font-semibold" style={{ color: 'var(--accent-2)' }}>
                    Ver no quadro
                  </span>
                </Link>
              ))}
            </div>
          ) : null}

          {selectedDay && selectedDay.events.length > 0 ? (
            <DayDrawer
              section="events"
              sectionAttrs={{ 'data-day-events': true }}
              icon={<CalendarDays className="h-4 w-4" />}
              title="Agenda"
              color="var(--accent-2)"
              summary={eventsSummary(selectedDay)}
              open={sections.events}
              onToggle={() => toggleSection('events')}
              collapsible={!isDesktop}
              staticClassName="space-y-3"
            >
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
            </DayDrawer>
          ) : null}

          {!isDesktop && selectedDay && selectedDay.meals.length > 0 ? mealsSection(selectedDay) : null}

          {selectedDay && selectedDay.notes.length > 0 ? (
            <div data-day-notes data-day-section="notes" className="space-y-2.5 pt-1">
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
        </div>
      </HtmlDialog>
    </main>
  );
}
