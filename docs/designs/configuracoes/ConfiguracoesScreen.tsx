import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Home,
  Link2,
  LogOut,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Settings,
  Sun,
  Target,
  Unlink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { GlassSurface } from './GlassSurface';

export interface CourseBindingItem {
  id: string;
  guriName: string;
  mode: 'Automático' | 'Manual';
  moodleId: string;
  defaultMoodleId: string;
}

export interface MoodleOption {
  id: string;
  label: string;
}

export interface HourGoalItem {
  id: string;
  label: string;
  hours: number;
  tone: 'primary' | 'success' | 'warning' | 'accent';
}

export interface ConfiguracoesScreenProps {
  studentName?: string;
  studentInitial?: string;
  matricula?: string;
  lastUpdatedLabel?: string;
  unreadCount?: number;
  lastSyncLabel?: string;
  nextSyncLabel?: string;
  bindings?: CourseBindingItem[];
  moodleOptions?: MoodleOption[];
  hourGoals?: HourGoalItem[];
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  onSync?: () => void;
  onLogoutAndErase?: () => void;
  onBindingChange?: (bindingId: string, nextMoodleId: string, nextMode: 'Automático' | 'Manual') => void;
  onSaveGoals?: (goals: HourGoalItem[]) => void;
  onNavigate?: (route: string) => void;
}

const DEFAULT_MOODLE_OPTIONS: MoodleOption[] = [
  { id: 'pid', label: 'Computação Gráfica' },
  { id: 'mpa', label: 'Engenharia de Requisitos' },
  { id: 'rp6', label: 'Projeto Integrador' },
  { id: 'none', label: 'Não vincular' },
];

const DEFAULT_BINDINGS: CourseBindingItem[] = [
  {
    id: 'b-pid',
    guriName: 'Computação Gráfica',
    mode: 'Automático',
    moodleId: 'pid',
    defaultMoodleId: 'pid',
  },
  {
    id: 'b-mpa',
    guriName: 'Engenharia de Requisitos',
    mode: 'Automático',
    moodleId: 'mpa',
    defaultMoodleId: 'mpa',
  },
  {
    id: 'b-rp6',
    guriName: 'Projeto Integrador',
    mode: 'Manual',
    moodleId: 'rp6',
    defaultMoodleId: 'rp6',
  },
];

const DEFAULT_GOALS: HourGoalItem[] = [
  { id: 'g-acee', label: 'ACEE - Extensão comunitária', hours: 60, tone: 'primary' },
  { id: 'g-acg', label: 'ACGs', hours: 60, tone: 'success' },
  { id: 'g-pesquisa', label: 'Pesquisa', hours: 40, tone: 'accent' },
  { id: 'g-cultura', label: 'Cultura', hours: 30, tone: 'warning' },
  { id: 'g-ccg', label: 'CCGs', hours: 50, tone: 'primary' },
];

const TONE_COLOR: Record<HourGoalItem['tone'], string> = {
  primary: 'var(--primary)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  accent: 'var(--accent-2)',
};

export function ConfiguracoesScreen({
  studentName = 'Ana',
  studentInitial = 'D',
  matricula = '1234567890',
  lastUpdatedLabel = 'Atualizado há 8 minutos',
  unreadCount = 3,
  lastSyncLabel = '27/11 às 16:53',
  nextSyncLabel = '27/11 às 17:23',
  bindings: initialBindings = DEFAULT_BINDINGS,
  moodleOptions = DEFAULT_MOODLE_OPTIONS,
  hourGoals: initialGoals = DEFAULT_GOALS,
  theme = 'dark',
  onThemeChange,
  onSync,
  onLogoutAndErase,
  onBindingChange,
  onSaveGoals,
  onNavigate,
}: ConfiguracoesScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [bindings, setBindings] = React.useState<CourseBindingItem[]>(initialBindings);
  const [goals, setGoals] = React.useState<HourGoalItem[]>(initialGoals);
  const [dirtyGoals, setDirtyGoals] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);

  const unlinkedCourses = React.useMemo(
    () => bindings.filter((item) => item.moodleId === 'none'),
    [bindings]
  );

  const totalGoalHours = React.useMemo(
    () => goals.reduce((acc, g) => acc + (Number.isFinite(g.hours) ? Math.max(0, g.hours) : 0), 0),
    [goals]
  );

  const handleCopyMatricula = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(matricula).catch(() => {});
    }
    setCopied(true);
    toast.success('Matrícula copiada');
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSync = () => {
    setSyncing(true);
    onSync?.();
    toast.success('Sincronização com GURI e Moodle iniciada');
    window.setTimeout(() => setSyncing(false), 700);
  };

  const handleBindingSelect = (bindingId: string, nextMoodleId: string) => {
    setBindings((prev) =>
      prev.map((item) => {
        if (item.id !== bindingId) return item;
        const nextMode: 'Automático' | 'Manual' =
          nextMoodleId === item.defaultMoodleId && item.id !== 'b-rp6' ? 'Automático' : 'Manual';
        onBindingChange?.(bindingId, nextMoodleId, nextMode);
        return { ...item, moodleId: nextMoodleId, mode: nextMode };
      })
    );
    toast.success('Vínculo atualizado');
  };

  const handleGoalChange = (goalId: string, raw: string) => {
    const parsed = raw === '' ? 0 : Math.max(0, Math.min(999, parseInt(raw, 10) || 0));
    setGoals((prev) => prev.map((g) => (g.id === goalId ? { ...g, hours: parsed } : g)));
    setDirtyGoals(true);
  };

  const handleSaveGoals = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveGoals?.(goals);
    setDirtyGoals(false);
    toast.success('Metas de horas salvas');
  };

  const handleConfirmLogout = () => {
    onLogoutAndErase?.();
    toast.success('Sessão encerrada e dados locais apagados');
  };

  const navItems = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
    { id: 'calendario', label: 'Calendário', icon: Calendar },
    { id: 'horas', label: 'Horas', icon: Clock },
    { id: 'anotacoes', label: 'Anotações', icon: FileText },
    { id: 'notificacoes', label: 'Notificações', icon: Bell, badge: unreadCount },
  ];

  const isDark = theme === 'dark';

  return (
    <div
      className="relative flex min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Borderless Sidebar (Desktop >= 1024px) */}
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
              <p className="truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                {studentName}
              </p>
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
                    onClick={() => onNavigate?.(item.id)}
                    className="flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{
                      color: 'var(--text-muted)',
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
          aria-current="page"
          onClick={() => onNavigate?.('configuracoes')}
          className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-2)',
            outlineColor: 'var(--ring)',
          }}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Configurações</span>
        </button>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-10">
        {/* Minimal Icon-Only Topbar */}
        <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
          <h1 className="sr-only">Configurações</h1>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Alternar tema"
              className="relative inline-flex items-center gap-0.5 rounded-[999px] p-1"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <motion.span
                aria-hidden="true"
                layout
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 32 }
                }
                className="pointer-events-none absolute top-1 h-8 w-8 rounded-[999px]"
                style={{
                  left: isDark ? '38px' : '4px',
                  backgroundColor: 'var(--accent)',
                }}
              />
              <button
                type="button"
                aria-label="Tema claro"
                onClick={() => onThemeChange?.('light')}
                className="relative z-10 flex h-8 w-8 items-center justify-center rounded-[999px] focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{
                  color: !isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                  outlineColor: 'var(--ring)',
                }}
              >
                <Sun className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Tema escuro"
                onClick={() => onThemeChange?.('dark')}
                className="relative z-10 flex h-8 w-8 items-center justify-center rounded-[999px] focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{
                  color: isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                  outlineColor: 'var(--ring)',
                }}
              >
                <Moon className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              aria-label="Sincronizar"
              onClick={handleSync}
              className="flex h-10 w-10 items-center justify-center rounded-[999px] focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                outlineColor: 'var(--ring)',
              }}
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              aria-label="Notificações"
              onClick={() => onNavigate?.('notificacoes')}
              className="relative flex h-10 w-10 items-center justify-center rounded-[999px] focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                outlineColor: 'var(--ring)',
              }}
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
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-[980px] flex-1 space-y-6 px-4 py-4 lg:px-8"
        >
          {/* Top Bento Row: Conta + Sincronização */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Conta */}
            <section
              aria-labelledby="sec-conta"
              className="flex flex-col justify-between gap-5 rounded-[14px] p-6 lg:col-span-5"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 id="sec-conta" className="text-[18px] font-semibold tracking-[-0.015em]">
                    Conta
                  </h2>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                  >
                    GURI · Moodle
                  </span>
                </div>

                <div
                  className="flex items-center justify-between gap-3 rounded-[12px] p-3.5"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <div>
                    <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      Matrícula
                    </p>
                    <p className="mt-0.5 text-[18px] font-semibold tabular-nums tracking-[0.01em]">
                      {matricula}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyMatricula}
                    aria-label="Copiar matrícula"
                    className="flex h-9 w-9 items-center justify-center rounded-[10px] transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: copied ? 'var(--success)' : 'var(--text-muted)',
                      outlineColor: 'var(--ring)',
                    }}
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-10 w-full justify-center gap-2 rounded-[10px] text-[14px] font-medium"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--danger)',
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sair e apagar dados</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent
                  className="rounded-[14px] border-0"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                >
                  <AlertDialogHeader>
                    <AlertDialogTitle>Sair e apagar dados?</AlertDialogTitle>
                    <AlertDialogDescription style={{ color: 'var(--text-muted)' }}>
                      Sua sessão será encerrada e os dados salvos localmente neste navegador serão
                      removidos. Você poderá entrar novamente com sua matrícula quando quiser.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel
                      className="rounded-[10px] border-0"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    >
                      Cancelar
                    </AlertDialogCancel>
                    <AlertDialogAction
                      onClick={handleConfirmLogout}
                      className="rounded-[10px]"
                      style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                    >
                      Sair e apagar dados
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </section>

            {/* Sincronização */}
            <section
              aria-labelledby="sec-sync"
              className="flex flex-col justify-between gap-5 rounded-[14px] p-6 lg:col-span-7"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h2 id="sec-sync" className="text-[18px] font-semibold tracking-[-0.015em]">
                    Sincronização
                  </h2>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--success)' }}
                  >
                    <span
                      className="h-2 w-2 rounded-[999px]"
                      style={{ backgroundColor: 'var(--success)' }}
                    />
                    Automática
                  </span>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleSync}
                  className="h-9 gap-2 rounded-[10px] px-3 text-[13px] font-medium"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Sincronizar agora</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className="rounded-[12px] p-4"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <div
                    className="flex items-center gap-2 text-[12px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--success)' }} />
                    <span>Última execução</span>
                  </div>
                  <p className="mt-1.5 text-[18px] font-semibold tabular-nums">{lastSyncLabel}</p>
                </div>

                <div
                  className="rounded-[12px] p-4"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <div
                    className="flex items-center gap-2 text-[12px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Clock className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
                    <span>Próxima execução</span>
                  </div>
                  <p className="mt-1.5 text-[18px] font-semibold tabular-nums">{nextSyncLabel}</p>
                </div>
              </div>
            </section>
          </div>

          {/* Vínculos GURI↔Moodle */}
          <section
            aria-labelledby="sec-vinculos"
            className="space-y-5 rounded-[14px] p-6"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-[10px]"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </span>
                <h2 id="sec-vinculos" className="text-[18px] font-semibold tracking-[-0.015em]">
                  Vínculos GURI↔Moodle
                </h2>
              </div>

              <Badge
                variant="secondary"
                className="rounded-[999px] border-0 px-3 py-1 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: unlinkedCourses.length === 0 ? 'var(--success)' : 'var(--warning)',
                }}
              >
                {bindings.length - unlinkedCourses.length} de {bindings.length} vinculadas
              </Badge>
            </div>

            <div className="space-y-2.5">
              {bindings.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-[12px] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[999px]"
                      style={{
                        backgroundColor:
                          item.moodleId === 'none'
                            ? 'var(--warning)'
                            : item.mode === 'Automático'
                              ? 'var(--primary)'
                              : 'var(--accent-2)',
                      }}
                    />
                    <span className="truncate text-[14px] font-semibold">{item.guriName}</span>
                    <span
                      className="inline-flex shrink-0 items-center rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor:
                          item.mode === 'Automático' ? 'var(--accent)' : 'var(--surface)',
                        color:
                          item.mode === 'Automático' ? 'var(--accent-2)' : 'var(--text-muted)',
                      }}
                    >
                      {item.mode}
                    </span>
                  </div>

                  <div className="w-full shrink-0 sm:w-[290px]">
                    <Select
                      value={item.moodleId}
                      onValueChange={(val) => handleBindingSelect(item.id, val)}
                    >
                      <SelectTrigger
                        aria-label={`Cadeira no Moodle para ${item.guriName}`}
                        className="h-10 rounded-[10px] border-0 px-3 text-[13px] font-medium shadow-sm transition-shadow"
                        style={{
                          backgroundColor: 'var(--surface)',
                          color: item.moodleId === 'none' ? 'var(--text-muted)' : 'var(--text)',
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {item.moodleId === 'none' ? (
                            <Unlink className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
                          ) : (
                            <BookOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} />
                          )}
                          <SelectValue placeholder="Selecionar cadeira" />
                        </span>
                      </SelectTrigger>
                      <SelectContent
                        className="rounded-[14px] border-0 p-1.5 shadow-2xl"
                        style={{
                          backgroundColor: 'var(--surface)',
                          color: 'var(--text)',
                          boxShadow: '0 20px 44px -12px var(--border)',
                        }}
                      >
                        <p
                          className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Cadeiras no Moodle
                        </p>
                        {moodleOptions.map((opt) => (
                          <SelectItem
                            key={opt.id}
                            value={opt.id}
                            className="rounded-[10px] py-2 text-[13px] font-medium"
                            style={{
                              color: opt.id === 'none' ? 'var(--warning)' : 'var(--text)',
                            }}
                          >
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ))}
            </div>

            <div
              className="flex items-start gap-3 rounded-[12px] p-4"
              style={{ backgroundColor: 'var(--surface-2)' }}
            >
              {unlinkedCourses.length === 0 ? (
                <Link2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: 'var(--warning)' }}
                />
              )}
              <div className="space-y-0.5">
                <p className="text-[14px] font-semibold">Turmas do GURI sem cadeira no Moodle</p>
                <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  {unlinkedCourses.length === 0
                    ? 'Todas as turmas deste semestre estão vinculadas.'
                    : unlinkedCourses.map((c) => c.guriName).join(', ')}
                </p>
              </div>
            </div>
          </section>

          {/* Metas de horas */}
          <form
            onSubmit={handleSaveGoals}
            aria-labelledby="sec-metas"
            className="space-y-5 rounded-[14px] p-6"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-[10px]"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  <Target className="h-4 w-4" />
                </span>
                <div>
                  <h2 id="sec-metas" className="text-[18px] font-semibold tracking-[-0.015em]">
                    Metas de horas
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Usadas para calcular seu progresso na tela de Horas.
                  </p>
                </div>
              </div>

              <span
                className="rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                Total: {totalGoalHours} h
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {goals.map((goal) => (
                <label
                  key={goal.id}
                  htmlFor={`goal-${goal.id}`}
                  className="flex items-center justify-between gap-3 rounded-[12px] p-3.5"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[999px]"
                      style={{ backgroundColor: TONE_COLOR[goal.tone] }}
                    />
                    <span className="truncate text-[14px] font-medium">{goal.label}</span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    <Input
                      id={`goal-${goal.id}`}
                      type="number"
                      min={0}
                      max={999}
                      value={goal.hours === 0 ? '' : goal.hours}
                      placeholder="0"
                      onChange={(e) => handleGoalChange(goal.id, e.target.value)}
                      className="h-9 w-[84px] rounded-[10px] border-0 text-right text-[14px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                    />
                    <span
                      className="w-4 text-[13px] font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      h
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {dirtyGoals ? 'Você tem alterações não salvas.' : 'Todas as metas estão salvas.'}
              </p>
              <Button
                type="submit"
                className="h-10 rounded-[10px] px-5 text-[14px] font-semibold"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                Salvar metas
              </Button>
            </div>
          </form>
        </motion.main>

        {/* Mobile Floating Meta Liquid Glass Bottom Navbar */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden">
          <GlassSurface
            width={366}
            height={64}
            borderRadius={999}
            className="pointer-events-auto"
          >
            <nav
              aria-label="Navegação inferior"
              className="grid h-full w-full grid-cols-5 items-center px-1.5"
            >
              {[
                { id: 'inicio', label: 'Início', icon: Home },
                { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
                { id: 'calendario', label: 'Calendário', icon: Calendar },
                { id: 'anotacoes', label: 'Anotações', icon: FileText },
                { id: 'mais', label: 'Mais', icon: MoreHorizontal, active: true },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onNavigate?.(tab.id)}
                    className="mx-0.5 flex h-[50px] flex-col items-center justify-center gap-0.5 rounded-[999px] text-[11px] font-medium focus-visible:outline-2"
                    style={{
                      backgroundColor: tab.active ? 'var(--accent)' : 'transparent',
                      color: tab.active ? 'var(--accent-2)' : 'var(--text)',
                      outlineColor: 'var(--ring)',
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

export default ConfiguracoesScreen;
