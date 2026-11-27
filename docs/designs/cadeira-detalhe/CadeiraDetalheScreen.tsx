import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Folder,
  GitBranch,
  Home,
  Link2,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Upload,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GlassSurface } from './GlassSurface';

export interface CourseTaskItem {
  id: string;
  title: string;
  submissionStatus: string;
  gradeStatus: string;
  dueLabel: string;
  remainingLabel: string;
  state: 'urgent' | 'submitted' | 'overdue';
  fileName?: string;
}

export interface MoodleResourceItem {
  id: string;
  title: string;
  type: 'forum' | 'file' | 'folder' | 'link';
  url?: string;
}

export interface MoodleSectionItem {
  id: string;
  title: string;
  items: MoodleResourceItem[];
}

export interface AttendanceRecordItem {
  id: string;
  date: string;
  type: 'Aula Teórica' | 'Aula Prática';
  content: string;
  status: 'Presença' | 'Falta' | 'Justificada';
}

export interface CadeiraDetalheScreenProps {
  studentName?: string;
  studentInitial?: string;
  lastUpdatedLabel?: string;
  unreadCount?: number;
  courseName?: string;
  semesterLabel?: string;
  moodleUrl?: string;
  attendancePercent?: number;
  attendanceStatus?: 'Em dia' | 'Atenção' | 'Em risco';
  totalClasses?: number;
  presences?: number;
  justified?: number;
  absences?: number;
  tasks?: CourseTaskItem[];
  sections?: MoodleSectionItem[];
  attendanceLog?: AttendanceRecordItem[];
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  onSync?: () => void;
  onBack?: () => void;
  onOpenMoodle?: () => void;
  onSubmitTask?: (taskId: string) => void;
  onNavigate?: (route: string) => void;
}

const DEFAULT_TASKS: CourseTaskItem[] = [
  {
    id: 't-artigo',
    title: 'Relatório do projeto (com o nome da dupla)',
    submissionStatus: 'Nenhum envio foi feito ainda',
    gradeStatus: 'Não há notas',
    dueLabel: 'sexta-feira, 27 nov. 2026, 23:59',
    remainingLabel: '6 horas 35 minutos restando',
    state: 'urgent',
  },
  {
    id: 't-codigo',
    title: 'Entrega do código-fonte (PDF ou link do repositório)',
    submissionStatus: 'Enviado para avaliação',
    gradeStatus: 'Não há notas',
    dueLabel: 'domingo, 29 nov. 2026, 23:59',
    remainingLabel: 'A tarefa foi enviada 2 dias 9 horas adiantado',
    state: 'submitted',
    fileName: 'trabalho.pdf',
  },
  {
    id: 't-bezier',
    title: 'Lista de exercícios sobre curvas de Bézier',
    submissionStatus: 'Nenhum envio foi feito ainda',
    gradeStatus: 'Não há notas',
    dueLabel: 'segunda-feira, 2 nov. 2026, 23:59',
    remainingLabel: 'A tarefa está atrasada há: 25 dias 1 hora',
    state: 'overdue',
  },
];

const DEFAULT_SECTIONS: MoodleSectionItem[] = [
  {
    id: 'sec-geral',
    title: 'Geral',
    items: [{ id: 'r-avisos', title: 'Avisos', type: 'forum' }],
  },
  {
    id: 'sec-plano',
    title: 'plano de ensino',
    items: [{ id: 'r-plano', title: 'Plano de ensino', type: 'file' }],
  },
  {
    id: 'sec-materiais',
    title: 'materiais de aula',
    items: [{ id: 'r-materiais', title: 'materiais', type: 'folder' }],
  },
  {
    id: 'sec-0309',
    title: 'aula 26/08/26',
    items: [
      { id: 'r-nb-abrir', title: 'notebook de exemplos', type: 'link' },
      { id: 'r-basico', title: 'introdução ao OpenGL', type: 'file' },
    ],
  },
  {
    id: 'sec-0409',
    title: '27/08/2026',
    items: [
      { id: 'r-transformacoes', title: 'transformações geométricas', type: 'file' },
      { id: 'r-transformacoes-nb', title: 'notebook de transformações', type: 'link' },
      { id: 'r-shaders', title: 'notebook de shaders', type: 'link' },
    ],
  },
  { id: 'sec-empty-1', title: 'Nova seção', items: [] },
  { id: 'sec-empty-2', title: 'Nova seção', items: [] },
];

const DEFAULT_ATTENDANCE: AttendanceRecordItem[] = [
  { id: 'a1', date: '12/08/2026', type: 'Aula Teórica', content: 'divulgação plano de ensino. Atividade de acolhida discente.', status: 'Presença' },
  { id: 'a2', date: '12/08/2026', type: 'Aula Teórica', content: 'divulgação plano de ensino. Atividade de acolhida discente.', status: 'Presença' },
  { id: 'a3', date: '13/08/2026', type: 'Aula Prática', content: 'Atividade de acolhida discente. Avaliação diagnóstica.', status: 'Presença' },
  { id: 'a4', date: '13/08/2026', type: 'Aula Prática', content: 'Atividade de acolhida discente. Avaliação diagnóstica.', status: 'Presença' },
  { id: 'a5', date: '19/08/2026', type: 'Aula Prática', content: 'Apresentação do ambiente de desenvolvimento.', status: 'Presença' },
  { id: 'a6', date: '19/08/2026', type: 'Aula Teórica', content: 'Apresentação do ambiente de desenvolvimento.', status: 'Presença' },
  { id: 'a7', date: '20/08/2026', type: 'Aula Prática', content: 'Introdução à Computação Gráfica. Pipeline gráfico.', status: 'Falta' },
  { id: 'a8', date: '20/08/2026', type: 'Aula Prática', content: 'Introdução à Computação Gráfica. Pipeline gráfico.', status: 'Falta' },
  { id: 'a9', date: '26/08/2026', type: 'Aula Teórica', content: 'Bibliotecas gráficas e ambiente de desenvolvimento.', status: 'Presença' },
  { id: 'a10', date: '26/08/2026', type: 'Aula Teórica', content: 'Bibliotecas gráficas e ambiente de desenvolvimento.', status: 'Presença' },
  { id: 'a11', date: '27/08/2026', type: 'Aula Prática', content: 'Transformações geométricas 2D.', status: 'Falta' },
  { id: 'a12', date: '27/08/2026', type: 'Aula Prática', content: 'Transformações geométricas 2D.', status: 'Falta' },
  { id: 'a13', date: '02/09/2026', type: 'Aula Teórica', content: 'Aula prática de transformações geométricas (recuperada)', status: 'Presença' },
  { id: 'a14', date: '02/09/2026', type: 'Aula Teórica', content: 'Aula prática de transformações geométricas.', status: 'Presença' },
];

export function CadeiraDetalheScreen({
  studentName = 'Ana',
  studentInitial = 'A',
  lastUpdatedLabel = 'Atualizado há 9 minutos',
  unreadCount = 3,
  courseName = 'Computação Gráfica',
  semesterLabel = '2º semestre de 2026',
  attendancePercent = 91.2,
  attendanceStatus = 'Atenção',
  totalClasses = 46,
  presences = 42,
  justified = 0,
  absences = 4,
  tasks = DEFAULT_TASKS,
  sections = DEFAULT_SECTIONS,
  attendanceLog = DEFAULT_ATTENDANCE,
  theme = 'dark',
  onThemeChange,
  onSync,
  onBack,
  onOpenMoodle,
  onSubmitTask,
  onNavigate,
}: CadeiraDetalheScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = React.useState<'all' | 'tasks' | 'content' | 'attendance'>('all');
  const [query, setQuery] = React.useState('');
  const [attendanceFilter, setAttendanceFilter] = React.useState<'all' | 'Presença' | 'Falta'>('all');
  const [showEmptySections, setShowEmptySections] = React.useState(false);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredTasks = React.useMemo(
    () =>
      tasks.filter(
        (t) =>
          !normalizedQuery ||
          t.title.toLowerCase().includes(normalizedQuery) ||
          t.dueLabel.toLowerCase().includes(normalizedQuery)
      ),
    [tasks, normalizedQuery]
  );

  const filteredSections = React.useMemo(
    () =>
      sections
        .filter((s) => showEmptySections || s.items.length > 0)
        .map((s) => ({
          ...s,
          items: normalizedQuery
            ? s.items.filter(
                (i) =>
                  i.title.toLowerCase().includes(normalizedQuery) ||
                  s.title.toLowerCase().includes(normalizedQuery)
              )
            : s.items,
        }))
        .filter((s) => !normalizedQuery || s.items.length > 0 || s.title.toLowerCase().includes(normalizedQuery)),
    [sections, showEmptySections, normalizedQuery]
  );

  const filteredAttendance = React.useMemo(
    () =>
      attendanceLog.filter((row) => {
        if (attendanceFilter !== 'all' && row.status !== attendanceFilter) return false;
        if (!normalizedQuery) return true;
        return (
          row.content.toLowerCase().includes(normalizedQuery) ||
          row.date.toLowerCase().includes(normalizedQuery) ||
          row.type.toLowerCase().includes(normalizedQuery)
        );
      }),
    [attendanceLog, attendanceFilter, normalizedQuery]
  );

  const isDark = theme === 'dark';
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - attendancePercent / 100);
  const ringColor =
    attendanceStatus === 'Em dia'
      ? 'var(--success)'
      : attendanceStatus === 'Atenção'
        ? 'var(--warning)'
        : 'var(--danger)';

  const navItems = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen, active: true },
    { id: 'grade', label: 'Grade', icon: GitBranch },
    { id: 'calendario', label: 'Calendário', icon: Calendar },
    { id: 'horas', label: 'Horas', icon: Clock },
    { id: 'anotacoes', label: 'Anotações', icon: FileText },
    { id: 'notificacoes', label: 'Notificações', icon: Bell, badge: unreadCount },
  ];

  const renderResourceIcon = (type: MoodleResourceItem['type']) => {
    switch (type) {
      case 'forum':
        return <MessageSquare className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-2)' }} />;
      case 'folder':
        return <Folder className="h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} />;
      case 'link':
        return <Link2 className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} />;
      default:
        return <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />;
    }
  };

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
                    className="flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{
                      backgroundColor: item.active ? 'var(--accent)' : 'transparent',
                      color: item.active ? 'var(--accent-2)' : 'var(--text-muted)',
                      outlineColor: 'var(--ring)',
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

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-12">
        <header className="flex h-16 items-center justify-between gap-3 px-4 pt-2 lg:px-8">
          <button
            type="button"
            onClick={() => onBack?.()}
            className="inline-flex h-9 items-center gap-2 rounded-[999px] px-3 text-[13px] font-medium transition-opacity hover:opacity-80"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Cadeiras</span>
          </button>

          <div className="flex items-center gap-2">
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
                toast.success('Cadeira sincronizada com GURI e Moodle');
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
          className="mx-auto w-full max-w-[1040px] flex-1 space-y-6 px-4 py-3 lg:px-8"
        >
          {/* Course Hero Card */}
          <section
            className="flex flex-col justify-between gap-6 rounded-[14px] p-6 lg:flex-row lg:items-center"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="secondary"
                  className="rounded-[999px] border-0 px-3 py-1 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  {semesterLabel}
                </Badge>
                <Badge
                  variant="secondary"
                  className="rounded-[999px] border-0 px-3 py-1 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                >
                  GURI · Moodle
                </Badge>
              </div>
              <h1 className="max-w-[640px] text-[24px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]">
                {courseName}
              </h1>
              <div className="pt-1">
                <Button
                  type="button"
                  onClick={() => {
                    onOpenMoodle?.();
                    toast.success('Abrindo cadeira no Moodle');
                  }}
                  className="h-10 gap-2 rounded-[10px] px-4 text-[14px] font-semibold"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                >
                  <span>Abrir no Moodle</span>
                  <ExternalLink className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Compact Live Frequency Ring */}
            <div
              className="flex items-center gap-4 self-start rounded-[14px] px-5 py-4 lg:self-center"
              style={{ backgroundColor: 'var(--surface-2)' }}
            >
              <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center">
                <svg className="-rotate-90 h-[84px] w-[84px]" viewBox="0 0 84 84">
                  <circle
                    cx="42"
                    cy="42"
                    r={radius}
                    fill="none"
                    stroke="var(--border)"
                    strokeWidth="7"
                  />
                  <circle
                    cx="42"
                    cy="42"
                    r={radius}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                  />
                </svg>
                <span className="absolute text-[15px] font-semibold tabular-nums">
                  {attendancePercent.toFixed(1).replace('.', ',')}%
                </span>
              </div>
              <div className="space-y-1">
                <p className="text-[13px] font-semibold">Frequência até agora</p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {absences} faltas · {totalClasses} aulas lançadas
                </p>
                <span
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold"
                  style={{ color: ringColor }}
                >
                  <span
                    className="h-2 w-2 rounded-[999px]"
                    style={{ backgroundColor: ringColor }}
                  />
                  {attendanceStatus}
                </span>
              </div>
            </div>
          </section>

          {/* Filter Tabs + Instant Search */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              className="inline-flex h-[44px] flex-wrap items-center gap-1 rounded-[999px] p-1"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              {[
                { id: 'all', label: 'Visão geral' },
                { id: 'tasks', label: `Tarefas (${tasks.length})` },
                { id: 'content', label: 'Conteúdo' },
                { id: 'attendance', label: 'Frequência' },
              ].map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id as typeof activeTab)}
                    className="inline-flex h-[36px] items-center rounded-[999px] px-4 text-[13px] font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--primary)' : 'transparent',
                      color: active ? 'var(--primary-fg)' : 'var(--text-muted)',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-[290px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar tarefas, notebooks ou aulas..."
                className="h-[44px] rounded-[999px] border-0 pl-10 text-[13px]"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
              />
            </div>
          </div>

          {/* Section 1: Tarefas */}
          {activeTab === 'all' || activeTab === 'tasks' ? (
            <section className="space-y-3">
              <h2 className="text-[16px] font-semibold">Tarefas</h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {filteredTasks.map((task) => (
                  <article
                    key={task.id}
                    className="flex flex-col justify-between gap-4 rounded-[14px] p-5"
                    style={{ backgroundColor: 'var(--surface)' }}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--surface-2)',
                            color:
                              task.state === 'submitted'
                                ? 'var(--success)'
                                : task.state === 'urgent'
                                  ? 'var(--warning)'
                                  : 'var(--danger)',
                          }}
                        >
                          {task.state === 'submitted'
                            ? 'Enviada'
                            : task.state === 'urgent'
                              ? 'Vence hoje'
                              : 'Atrasada'}
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {task.gradeStatus}
                        </span>
                      </div>

                      <h3 className="text-[14px] font-semibold leading-snug">{task.title}</h3>

                      <div
                        className="space-y-1.5 rounded-[10px] p-3 text-[12px]"
                        style={{ backgroundColor: 'var(--surface-2)' }}
                      >
                        <p style={{ color: 'var(--text-muted)' }}>
                          <strong style={{ color: 'var(--text)' }}>Prazo:</strong> {task.dueLabel}
                        </p>
                        <p style={{ color: 'var(--text-muted)' }}>{task.remainingLabel}</p>
                        {task.fileName ? (
                          <p
                            className="inline-flex items-center gap-1.5 pt-1 font-medium"
                            style={{ color: 'var(--accent-2)' }}
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            <span>{task.fileName}</span>
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {task.state !== 'submitted' ? (
                      <Button
                        type="button"
                        onClick={() => {
                          onSubmitTask?.(task.id);
                          toast.success('Abrindo envio no Moodle');
                        }}
                        className="h-9 w-full gap-2 rounded-[10px] text-[13px] font-semibold"
                        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Entregar</span>
                      </Button>
                    ) : (
                      <div
                        className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] text-[12px] font-medium"
                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--success)' }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{task.submissionStatus}</span>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {/* Section 2: Conteúdo do Moodle */}
          {activeTab === 'all' || activeTab === 'content' ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[16px] font-semibold">Conteúdo</h2>
                <button
                  type="button"
                  onClick={() => setShowEmptySections((v) => !v)}
                  className="text-[12px] font-medium transition-opacity hover:opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showEmptySections ? 'Ocultar seções vazias' : 'Mostrar seções vazias'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredSections.map((sec) => (
                  <div
                    key={sec.id}
                    className="space-y-2.5 rounded-[14px] p-4"
                    style={{ backgroundColor: 'var(--surface)' }}
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-[14px] font-semibold">{sec.title}</h3>
                      <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    </div>
                    {sec.items.length === 0 ? (
                      <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        Sem atividades.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {sec.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toast.success(`Abrindo ${item.title}`)}
                            className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-left text-[13px] font-medium transition-opacity hover:opacity-85"
                            style={{ backgroundColor: 'var(--surface-2)' }}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              {renderResourceIcon(item.type)}
                              <span className="truncate">{item.title}</span>
                            </span>
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Section 3: Frequência do GURI */}
          {activeTab === 'all' || activeTab === 'attendance' ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[16px] font-semibold">Frequência</h2>
                <div className="flex items-center gap-1.5">
                  {(['all', 'Presença', 'Falta'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setAttendanceFilter(f)}
                      className="rounded-[999px] px-3 py-1 text-[12px] font-medium"
                      style={{
                        backgroundColor: attendanceFilter === f ? 'var(--accent)' : 'var(--surface)',
                        color: attendanceFilter === f ? 'var(--accent-2)' : 'var(--text-muted)',
                      }}
                    >
                      {f === 'all' ? 'Todas' : `${f}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="grid grid-cols-2 gap-3 rounded-[14px] p-4 sm:grid-cols-4"
                style={{ backgroundColor: 'var(--surface)' }}
              >
                {[
                  { label: 'Aulas lançadas', value: totalClasses, tone: 'var(--text)' },
                  { label: 'Presenças', value: presences, tone: 'var(--success)' },
                  { label: 'Justificadas', value: justified, tone: 'var(--text-muted)' },
                  { label: 'Faltas', value: absences, tone: 'var(--danger)' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-[12px] p-3"
                    style={{ backgroundColor: 'var(--surface-2)' }}
                  >
                    <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {stat.label}
                    </p>
                    <p
                      className="mt-1 text-[20px] font-semibold tabular-nums"
                      style={{ color: stat.tone }}
                    >
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              <div
                className="space-y-1.5 rounded-[14px] p-3"
                style={{ backgroundColor: 'var(--surface)' }}
              >
                {filteredAttendance.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col justify-between gap-2 rounded-[10px] px-3.5 py-2.5 sm:flex-row sm:items-center"
                    style={{ backgroundColor: 'var(--surface-2)' }}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:flex-nowrap">
                      <span className="shrink-0 text-[12px] font-semibold tabular-nums">
                        {row.date}
                      </span>
                      <span
                        className="shrink-0 rounded-[999px] px-2 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
                      >
                        {row.type}
                      </span>
                      <p className="truncate text-[13px]">{row.content}</p>
                    </div>

                    <span
                      className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold"
                      style={{
                        color:
                          row.status === 'Presença'
                            ? 'var(--success)'
                            : row.status === 'Falta'
                              ? 'var(--danger)'
                              : 'var(--warning)',
                      }}
                    >
                      {row.status === 'Presença' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : row.status === 'Falta' ? (
                        <XCircle className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      <span>{row.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </motion.main>

        {/* Mobile Floating Meta Liquid Glass Bottom Navbar */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden">
          <GlassSurface width={366} height={64} borderRadius={999} className="pointer-events-auto">
            <nav
              aria-label="Navegação inferior"
              className="grid h-full w-full grid-cols-5 items-center px-1.5"
            >
              {[
                { id: 'inicio', label: 'Início', icon: Home },
                { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen, active: true },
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

export default CadeiraDetalheScreen;
