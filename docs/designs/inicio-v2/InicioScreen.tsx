import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  Bell,
  BookOpen,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  FileText,
  GitBranch,
  Home,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GlassSurface } from './GlassSurface';

export interface SemesterCourseAttendance {
  id: string;
  name: string;
  absences: number;
  totalClasses: number;
  percent: number;
  status: 'Em dia' | 'Atenção' | 'Em risco';
}

export interface HoursGroupSummary {
  id: string;
  label: string;
  hours: number;
  tone: 'success' | 'primary' | 'accent';
}

export interface WeekDayAgenda {
  key: string;
  weekday: string;
  dayNumber: string;
  items: Array<{
    id: string;
    title: string;
    subtitle: string;
    tag: 'Moodle' | 'Anotação';
    done?: boolean;
  }>;
}

export interface NewsItem {
  id: string;
  title: string;
  detail: string;
  timeAgo: string;
}

export interface InicioScreenProps {
  studentName?: string;
  studentInitial?: string;
  greeting?: string;
  lastUpdatedLabel?: string;
  unreadCount?: number;
  urgentTask?: {
    title: string;
    course: string;
    countdown: string;
  };
  courses?: SemesterCourseAttendance[];
  hoursApproved?: number;
  hoursRequested?: number;
  hoursGroups?: HoursGroupSummary[];
  weekDays?: WeekDayAgenda[];
  news?: NewsItem[];
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  onSync?: () => void;
  onDeliverUrgent?: () => void;
  onOpenMoodle?: () => void;
  onSelectCourse?: (courseId: string) => void;
  onNavigate?: (route: string) => void;
}

const DEFAULT_COURSES: SemesterCourseAttendance[] = [
  {
    id: 'cg',
    name: 'Computação Gráfica',
    absences: 4,
    totalClasses: 46,
    percent: 91.3,
    status: 'Atenção',
  },
  {
    id: 'er',
    name: 'Engenharia de Requisitos',
    absences: 20,
    totalClasses: 40,
    percent: 50.0,
    status: 'Em risco',
  },
  {
    id: 'pi',
    name: 'Projeto Integrador',
    absences: 2,
    totalClasses: 44,
    percent: 95.5,
    status: 'Em dia',
  },
];

const DEFAULT_HOURS_GROUPS: HoursGroupSummary[] = [
  { id: 'acee', label: 'ACEE', hours: 40, tone: 'primary' },
  { id: 'acg', label: 'ACG', hours: 0, tone: 'success' },
  { id: 'pesq', label: 'Pesquisa', hours: 0, tone: 'accent' },
];

const DEFAULT_WEEK: WeekDayAgenda[] = [
  {
    key: 'seg',
    weekday: 'SEG',
    dayNumber: '23',
    items: [
      {
        id: 'w1',
        title: 'Revisar curvas de Bézier',
        subtitle: 'Computação Gráfica · anotação',
        tag: 'Anotação',
      },
    ],
  },
  { key: 'ter', weekday: 'TER', dayNumber: '24', items: [] },
  {
    key: 'qua',
    weekday: 'QUA',
    dayNumber: '25',
    items: [
      {
        id: 'w2',
        title: 'Entrega do código-fonte (PDF ou link do repositório)',
        subtitle: 'Computação Gráfica · enviada',
        tag: 'Moodle',
        done: true,
      },
    ],
  },
  { key: 'qui', weekday: 'QUI', dayNumber: '26', items: [] },
  {
    key: 'sex',
    weekday: 'SEX',
    dayNumber: '27',
    items: [
      {
        id: 'w3',
        title: 'Relatório do projeto (com o nome da dupla)',
        subtitle: 'Computação Gráfica · 23:59',
        tag: 'Moodle',
      },
      {
        id: 'w4',
        title: 'Estudar para a prova',
        subtitle: 'Computação Gráfica · anotação',
        tag: 'Anotação',
      },
    ],
  },
];

const DEFAULT_NEWS: NewsItem[] = [
  {
    id: 'n1',
    title: 'Novo conteúdo em ENGENHARIA DE REQUISITOS',
    detail: 'Roteiro da entrevista com o cliente é novo no curso.',
    timeAgo: 'há 4 horas',
  },
  {
    id: 'n2',
    title: 'Vence em até 3 dias: Entrega do código-fonte (PDF ou link do repositório)',
    detail: 'Computação Gráfica · 29/11 às 23:59',
    timeAgo: 'há 16 horas',
  },
  {
    id: 'n3',
    title: 'Vence em menos de 24 h: Relatório do projeto.',
    detail: 'Computação Gráfica · 27/11 às 23:59',
    timeAgo: 'há 16 horas',
  },
];

export function InicioScreen({
  studentName = 'Ana',
  studentInitial = 'A',
  greeting = 'Boa noite, Ana',
  lastUpdatedLabel = 'Atualizado há 10 minutos',
  unreadCount = 1,
  urgentTask = {
    title: 'Relatório do projeto (com o nome da dupla)',
    course: 'Computação Gráfica',
    countdown: 'em 3 h e 55 min',
  },
  courses = DEFAULT_COURSES,
  hoursApproved = 40,
  hoursRequested = 40,
  hoursGroups = DEFAULT_HOURS_GROUPS,
  weekDays = DEFAULT_WEEK,
  news = DEFAULT_NEWS,
  theme = 'dark',
  onThemeChange,
  onSync,
  onDeliverUrgent,
  onOpenMoodle,
  onSelectCourse,
  onNavigate,
}: InicioScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedDayKey, setSelectedDayKey] = React.useState(weekDays[weekDays.length - 1]?.key ?? 'sex');
  const [doneIds, setDoneIds] = React.useState<Record<string, boolean>>({ w2: true });

  const activeDay = weekDays.find((d) => d.key === selectedDayKey) ?? weekDays[0];
  const isDark = theme === 'dark';

  const statusTone = (status: SemesterCourseAttendance['status']) =>
    status === 'Em dia' ? 'var(--success)' : status === 'Atenção' ? 'var(--warning)' : 'var(--danger)';

  const navItems = [
    { id: 'inicio', label: 'Início', icon: Home, active: true },
    { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
    { id: 'grade', label: 'Grade', icon: GitBranch },
    { id: 'calendario', label: 'Calendário', icon: Calendar },
    { id: 'horas', label: 'Horas', icon: Clock },
    { id: 'anotacoes', label: 'Anotações', icon: FileText },
    { id: 'notificacoes', label: 'Notificações', icon: Bell, badge: unreadCount },
  ];

  return (
    <div
      className="relative flex min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Borderless Sidebar */}
      <aside
        aria-label="Navegação principal"
        className="hidden w-[248px] shrink-0 flex-col justify-between px-4 py-6 lg:flex"
        style={{ backgroundColor: 'var(--surface)' }}
      >
        <div className="space-y-7">
          <div className="flex items-center gap-3 px-2">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-[999px] text-[14px] font-semibold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
            >
              {studentInitial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold">{studentName}</p>
              <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {lastUpdatedLabel}
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <p className="px-3 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Menu
            </p>
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={item.active ? 'page' : undefined}
                    onClick={() => onNavigate?.(item.id)}
                    className="flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium"
                    style={{
                      backgroundColor: item.active ? 'var(--accent)' : 'transparent',
                      color: item.active ? 'var(--accent-2)' : 'var(--text-muted)',
                    }}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span
                        className="flex h-5 min-w-5 items-center justify-center rounded-[999px] px-1.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate?.('configuracoes')}
          className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium"
          style={{ color: 'var(--text-muted)' }}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Configurações</span>
        </button>
      </aside>

      {/* Main Bento Dashboard */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-10">
        <header className="flex flex-wrap items-center justify-between gap-4 px-4 pt-5 pb-2 lg:px-8">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] sm:text-[26px]">{greeting}</h1>
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Resumo completo do seu semestre · GURI + Moodle
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onSync?.();
                toast.success('Sincronização ativa');
              }}
              className="hidden sm:inline-flex h-9 items-center gap-2 rounded-[999px] px-3.5 text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--success)' }}
            >
              <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--success)' }} />
              <span>Sync ativo</span>
            </button>

            <div
              role="group"
              aria-label="Alternar tema"
              className="inline-flex items-center gap-0.5 rounded-[999px] p-1"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <button
                type="button"
                aria-label="Tema claro"
                onClick={() => onThemeChange?.('light')}
                className="flex h-8 w-8 items-center justify-center rounded-[999px]"
                style={{
                  backgroundColor: !isDark ? 'var(--accent)' : 'transparent',
                  color: !isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                }}
              >
                <Sun className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Tema escuro"
                onClick={() => onThemeChange?.('dark')}
                className="flex h-8 w-8 items-center justify-center rounded-[999px]"
                style={{
                  backgroundColor: isDark ? 'var(--accent)' : 'transparent',
                  color: isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                }}
              >
                <Moon className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              aria-label="Sincronizar"
              onClick={() => {
                onSync?.();
                toast.success('Sincronizando com GURI e Moodle');
              }}
              className="flex h-10 w-10 items-center justify-center rounded-[999px]"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label="Notificações"
              onClick={() => onNavigate?.('notificacoes')}
              className="relative flex h-10 w-10 items-center justify-center rounded-[999px]"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span
                  className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] px-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                >
                  {unreadCount}
                </span>
              ) : null}
            </button>
          </div>
        </header>

        <motion.main
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="mx-auto w-full max-w-[1180px] flex-1 space-y-5 px-4 py-3 lg:px-8"
        >
          {/* Compact Urgent Strip: Vence primeiro */}
          <section
            className="flex flex-col justify-between gap-4 rounded-[14px] p-4 sm:flex-row sm:items-center sm:px-5"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="secondary"
                  className="rounded-[999px] border-0 px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  Vence primeiro
                </Badge>
                <span
                  className="inline-flex items-center gap-1 text-[12px] font-semibold"
                  style={{ color: 'var(--warning)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {urgentTask.countdown}
                </span>
              </div>
              <p className="truncate text-[15px] font-semibold">{urgentTask.title}</p>
              <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {urgentTask.course}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                onClick={() => onDeliverUrgent?.()}
                className="h-9 gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Entregar</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenMoodle?.()}
                className="h-9 gap-1.5 rounded-[10px] px-3 text-[13px] font-medium"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                <span>Moodle</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </div>
          </section>

          {/* Bento Row 1: Cadeiras do semestre (7) + Horas complementares (5) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Cadeiras do semestre */}
            <section
              className="space-y-4 rounded-[14px] p-5 lg:col-span-7"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold">Cadeiras do semestre</h2>
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {courses.length} cadeiras
                </span>
              </div>

              <div className="space-y-2.5">
                {courses.map((course) => {
                  const filled = Math.max(1, Math.min(10, Math.round(course.percent / 10)));
                  const tone = statusTone(course.status);
                  return (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() => onSelectCourse?.(course.id)}
                      className="flex w-full flex-col justify-between gap-3 rounded-[12px] p-3.5 text-left transition-opacity hover:opacity-90 sm:flex-row sm:items-center"
                      style={{ backgroundColor: 'var(--surface-2)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold">{course.name}</p>
                        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {course.absences} faltas · {course.totalClasses} aulas lançadas
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="flex items-center gap-1" aria-hidden="true">
                          {Array.from({ length: 10 }).map((_, idx) => (
                            <span
                              key={idx}
                              className="h-3 w-1.5 rounded-[3px]"
                              style={{
                                backgroundColor: idx < filled ? tone : 'var(--border)',
                              }}
                            />
                          ))}
                        </div>
                        <span className="w-11 text-right text-[12px] font-semibold tabular-nums">
                          {course.percent.toFixed(1).replace('.', ',')}%
                        </span>
                        <span
                          className="w-[72px] rounded-[999px] py-1 text-center text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--surface)', color: tone }}
                        >
                          {course.status}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Horas complementares */}
            <section
              className="flex flex-col justify-between gap-5 rounded-[14px] p-5 lg:col-span-5"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold">Horas complementares</h2>
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {hoursGroups.length} grupos
                </span>
              </div>

              <div className="flex items-center gap-6">
                <div className="relative flex h-[112px] w-[112px] shrink-0 items-center justify-center">
                  <svg className="-rotate-90 h-[112px] w-[112px]" viewBox="0 0 112 112">
                    <circle cx="56" cy="56" r="44" fill="none" stroke="var(--border)" strokeWidth="10" />
                    <circle
                      cx="56"
                      cy="56"
                      r="44"
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 44}
                      strokeDashoffset={2 * Math.PI * 44 * 0.25}
                    />
                  </svg>
                  <div className="absolute text-center">
                    <p className="text-[18px] font-semibold leading-none tabular-nums">{hoursApproved} h</p>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      aprovadas
                    </p>
                  </div>
                </div>

                <div className="flex-1 space-y-2.5">
                  {hoursGroups.map((g) => (
                    <div key={g.id} className="flex items-center justify-between text-[13px]">
                      <span className="flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                        <span
                          className="h-2.5 w-2.5 rounded-[999px]"
                          style={{
                            backgroundColor:
                              g.tone === 'success'
                                ? 'var(--success)'
                                : g.tone === 'primary'
                                  ? 'var(--primary)'
                                  : 'var(--accent-2)',
                          }}
                        />
                        <span>{g.label}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{g.hours} h</span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="flex items-center justify-between rounded-[12px] px-3.5 py-2.5 text-[13px]"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <span style={{ color: 'var(--text-muted)' }}>Horas solicitadas (GURI)</span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--success)' }}>
                  {hoursRequested} h
                </span>
              </div>
            </section>
          </div>

          {/* Bento Row 2: Calendário da Semana (6) + Novidades (6) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Calendário da Semana */}
            <section
              className="space-y-4 rounded-[14px] p-5 lg:col-span-6"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold">Calendário da Semana</h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Clique em um dia para ver o que cada cadeira tem
                  </p>
                </div>
                <span
                  className="rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--warning)' }}
                >
                  Prazos + anotações
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2">
                {weekDays.map((day) => {
                  const active = day.key === activeDay?.key;
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => setSelectedDayKey(day.key)}
                      className="flex flex-col items-center justify-center gap-1 rounded-[12px] py-3 transition-transform"
                      style={{
                        backgroundColor: active ? 'var(--primary)' : 'var(--surface-2)',
                        color: active ? 'var(--primary-fg)' : 'var(--text)',
                      }}
                    >
                      <span className="text-[10px] font-semibold opacity-80">{day.weekday}</span>
                      <span className="text-[16px] font-semibold tabular-nums">{day.dayNumber}</span>
                      <span
                        className="h-1.5 w-1.5 rounded-[999px]"
                        style={{
                          backgroundColor:
                            day.items.length > 0
                              ? active
                                ? 'var(--primary-fg)'
                                : 'var(--primary)'
                              : 'transparent',
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                {activeDay && activeDay.items.length > 0 ? (
                  activeDay.items.map((item) => {
                    const checked = !!doneIds[item.id];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDoneIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                        className="flex w-full items-center justify-between gap-3 rounded-[12px] p-3 text-left"
                        style={{ backgroundColor: 'var(--surface-2)' }}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[999px]"
                            style={{
                              backgroundColor: checked ? 'var(--success)' : 'var(--surface)',
                              color: 'var(--primary-fg)',
                            }}
                          >
                            {checked ? <Check className="h-3 w-3" /> : null}
                          </span>
                          <span className="min-w-0">
                            <span
                              className={`block truncate text-[13px] font-semibold ${checked ? 'line-through opacity-60' : ''}`}
                            >
                              {item.title}
                            </span>
                            <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {item.subtitle}
                            </span>
                          </span>
                        </span>
                        <span
                          className="shrink-0 rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--surface)',
                            color: item.tag === 'Moodle' ? 'var(--warning)' : 'var(--success)',
                          }}
                        >
                          {item.tag}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p
                    className="rounded-[12px] p-4 text-center text-[12px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                  >
                    Sem prazos ou anotações para este dia.
                  </p>
                )}
              </div>
            </section>

            {/* Novidades */}
            <section
              className="space-y-4 rounded-[14px] p-5 lg:col-span-6"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold">Novidades</h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Últimas atualizações sincronizadas
                  </p>
                </div>
                <span
                  className="rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  Moodle
                </span>
              </div>

              <div className="space-y-2.5">
                {news.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 rounded-[12px] p-3.5"
                    style={{ backgroundColor: 'var(--surface-2)' }}
                  >
                    <span
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                    >
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-[13px] font-semibold">{item.title}</p>
                      <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {item.detail} · {item.timeAgo}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </motion.main>

        {/* Mobile Floating Meta Liquid Glass Bottom Navbar */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden">
          <GlassSurface width={366} height={64} borderRadius={999} className="pointer-events-auto">
            <nav
              aria-label="Navegação inferior"
              className="grid h-full w-full grid-cols-5 items-center px-1.5"
            >
              {[
                { id: 'inicio', label: 'Início', icon: Home, active: true },
                { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
                { id: 'calendario', label: 'Calendário', icon: Calendar },
                { id: 'anotacoes', label: 'Anotações', icon: FileText },
                { id: 'mais', label: 'Mais', icon: MoreHorizontal },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onNavigate?.(tab.id)}
                    className="mx-0.5 flex h-[50px] flex-col items-center justify-center gap-0.5 rounded-[999px] text-[11px] font-medium"
                    style={{
                      backgroundColor: tab.active ? 'var(--accent)' : 'transparent',
                      color: tab.active ? 'var(--accent-2)' : 'var(--text)',
                    }}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </GlassSurface>
        </div>
      </div>
    </div>
  );
}

export default InicioScreen;
