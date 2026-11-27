import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  Clock,
  ExternalLink,
  FileText,
  Home,
  Moon,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";

import { GlassSurface } from "./GlassSurface";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type ThemeMode = "light" | "dark" | "system";
export type NavRoute =
  | "inicio"
  | "cadeiras"
  | "calendario"
  | "horas"
  | "anotacoes"
  | "notificacoes"
  | "configuracoes";

export interface PriorityTask {
  id: string;
  title: string;
  course: string;
  countdownLabel: string;
  dueTimeLabel: string;
  moodleUrl: string;
}

export interface UpcomingTaskItem {
  id: string;
  title: string;
  course: string;
  time: string;
}

export interface UpcomingDayGroup {
  dayLabel: string;
  items: UpcomingTaskItem[];
}

export interface AttendanceCourse {
  id: string;
  course: string;
  percentage: number;
  percentageLabel: string;
  absences: number;
  classesLogged: number;
  status: "Em dia" | "Atenção" | "Em risco";
}

export interface NewsItem {
  id: string;
  title: string;
  subtitle: string;
  timeAgo: string;
}

export interface PinnedNote {
  id: string;
  courseLabel: string;
  dateLabel: string;
  content: string;
}

export interface InicioScreenProps {
  studentName?: string;
  greetingLabel?: string;
  lastSyncedLabel: string;
  unreadNotificationsCount: number;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  priorityTask: PriorityTask;
  upcomingGroups: UpcomingDayGroup[];
  attendance: AttendanceCourse[];
  news: NewsItem[];
  pinnedNotes: PinnedNote[];
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onDeliverTask?: (taskId: string) => void;
  onOpenTaskDetails?: (taskId: string) => void;
  onOpenMoodle?: (url: string) => void;
  onOpenBoard?: () => void;
  onOpenNote?: (noteId: string) => void;
}

function getStatusToneVar(status: AttendanceCourse["status"]): string {
  if (status === "Em dia") return "var(--success)";
  if (status === "Atenção") return "var(--warning)";
  return "var(--danger)";
}

function triggerWaveThemeChange(
  event: React.MouseEvent<HTMLButtonElement>,
  apply: () => void,
  reducedMotion: boolean | null
) {
  if (
    reducedMotion ||
    typeof document === "undefined" ||
    typeof (
      document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      }
    ).startViewTransition !== "function"
  ) {
    apply();
    return;
  }

  const rect = event.currentTarget.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  document.documentElement.classList.add("theme-switching");
  const transition = (
    document as Document & {
      startViewTransition: (cb: () => void) => {
        ready: Promise<void>;
        finished: Promise<void>;
      };
    }
  ).startViewTransition(apply);

  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 540,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        }
      );
    })
    .catch(() => {});

  transition.finished.finally(() => {
    document.documentElement.classList.remove("theme-switching");
  });
}

function AttendanceRing({
  percentage,
  label,
  toneVar,
}: {
  percentage: number;
  label: string;
  toneVar: string;
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percentage));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative h-16 w-16 shrink-0" aria-hidden="true">
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth="5.5"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={toneVar}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[12px] font-semibold tabular-nums text-[var(--text)]">
        {label}
      </span>
    </div>
  );
}

export function InicioScreen({
  studentName = "Ana",
  greetingLabel = "Bom dia",
  lastSyncedLabel,
  unreadNotificationsCount,
  activeRoute = "inicio",
  themeMode,
  priorityTask,
  upcomingGroups,
  attendance,
  news,
  pinnedNotes,
  onNavigate,
  onThemeChange,
  onSync,
  onDeliverTask,
  onOpenTaskDetails,
  onOpenMoodle,
  onOpenBoard,
  onOpenNote,
}: InicioScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedDay, setSelectedDay] = React.useState<string>("all");
  const [selectedTask, setSelectedTask] = React.useState<{
    id: string;
    title: string;
    course: string;
    timeInfo: string;
  } | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);

  const pageTransition = prefersReducedMotion
    ? {
        initial: { opacity: 1, y: 0 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const },
      };

  const navItems: Array<{
    id: NavRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "inicio", label: "Início", icon: Home },
    { id: "cadeiras", label: "Cadeiras", icon: BookOpen },
    { id: "calendario", label: "Calendário", icon: Calendar },
    { id: "horas", label: "Horas", icon: Clock },
    { id: "anotacoes", label: "Anotações", icon: FileText },
    {
      id: "notificacoes",
      label: "Notificações",
      icon: Bell,
      badge: unreadNotificationsCount,
    },
  ];

  const visibleGroups =
    selectedDay === "all"
      ? upcomingGroups
      : upcomingGroups.filter((g) => g.dayLabel === selectedDay);

  const handleSync = () => {
    onSync?.();
    toast.success("Sincronização iniciada com GURI e Moodle.");
  };

  const handleDeliver = () => {
    onDeliverTask?.(priorityTask.id);
    toast.success("Fluxo de entrega aberto para a tarefa.");
  };

  const handleOpenDetails = (task: {
    id: string;
    title: string;
    course: string;
    timeInfo: string;
  }) => {
    setSelectedTask(task);
    onOpenTaskDetails?.(task.id);
  };

  return (
    <TooltipProvider delayDuration={160}>
      <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)] font-sans antialiased">
        {/* Soft Atmospheric Top Aura (CSS-var driven) */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-80 opacity-50"
          style={{
            background:
              "radial-gradient(65% 85% at 50% 0%, var(--accent) 0%, transparent 100%)",
          }}
        />

        <div className="relative z-10 flex min-h-screen">
          {/* Borderless Floating Inset Sidebar (248px, >= 1024px, shadcn-admin style) */}
          <aside
            aria-label="Navegação principal"
            className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between bg-[var(--surface)]/80 backdrop-blur-md px-4 py-6 shadow-sm"
          >
            <div className="space-y-6">
              {/* Clean student identity (no "faculdoug" text) */}
              <div className="flex items-center gap-3 px-2">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 items-center justify-center rounded-[999px] bg-[var(--primary)] text-[14px] font-semibold text-[var(--primary-fg)]"
                >
                  {studentName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-[var(--text)]">
                    {studentName}
                  </p>
                  <p className="truncate text-[12px] text-[var(--text-muted)]">
                    {lastSyncedLabel}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="px-3 text-[12px] font-medium text-[var(--text-muted)]">
                  Menu
                </p>
                <nav className="space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onNavigate?.(item.id)}
                        aria-current={isActive ? "page" : undefined}
                        className={`flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          isActive
                            ? "bg-[var(--accent)] text-[var(--accent-2)] shadow-sm ring-1 ring-[var(--border)]"
                            : "text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] hover:shadow-xs"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {typeof item.badge === "number" && item.badge > 0 && (
                          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-[999px] bg-[var(--danger)] px-1.5 text-[12px] font-semibold tabular-nums text-[var(--primary-fg)]">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => onNavigate?.("configuracoes")}
                className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span>Configurações</span>
              </button>
            </div>
          </aside>

          {/* Main Stage (borderless tonal separation) */}
          <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
            {/* Borderless Minimal Topbar with Icon-Only Controls */}
            <header className="flex h-16 items-center justify-between gap-3 px-4 pt-2 lg:px-8">
              <div>
                <h1 className="text-[24px] font-semibold tracking-tight text-[var(--text)]">
                  {greetingLabel}, {studentName}
                </h1>
              </div>

              <div className="flex items-center gap-2">
                {/* Icon-only Light/Dark Pill Toggle (Skillio / Apple Glass style) */}
                <div
                  role="group"
                  aria-label="Alternar tema claro e escuro"
                  className="inline-flex items-center gap-0.5 rounded-[999px] bg-[var(--surface)] p-1 shadow-xs"
                >
                  <button
                    type="button"
                    aria-label="Tema claro"
                    aria-pressed={themeMode === "light"}
                    onClick={(e) =>
                      triggerWaveThemeChange(
                        e,
                        () => onThemeChange?.("light"),
                        prefersReducedMotion
                      )
                    }
                    className={`flex h-8 w-8 items-center justify-center rounded-[999px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                      themeMode === "light"
                        ? "bg-[var(--accent)] text-[var(--accent-2)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Tema escuro"
                    aria-pressed={themeMode === "dark"}
                    onClick={(e) =>
                      triggerWaveThemeChange(
                        e,
                        () => onThemeChange?.("dark"),
                        prefersReducedMotion
                      )
                    }
                    className={`flex h-8 w-8 items-center justify-center rounded-[999px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                      themeMode === "dark"
                        ? "bg-[var(--accent)] text-[var(--accent-2)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                  </button>
                </div>

                {/* Icon-only Sync Button */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Sincronizar (${lastSyncedLabel})`}
                      onClick={handleSync}
                      className="h-10 w-10 rounded-[999px] bg-[var(--surface)] text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Sincronizar · {lastSyncedLabel}
                  </TooltipContent>
                </Tooltip>

                {/* Icon-only Notifications Bell */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Notificações (${unreadNotificationsCount} não lidas)`}
                      onClick={() => onNavigate?.("notificacoes")}
                      className="relative h-10 w-10 rounded-[999px] bg-[var(--surface)] text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                    >
                      <Bell className="h-4 w-4" />
                      {unreadNotificationsCount > 0 && (
                        <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] bg-[var(--danger)] px-1 text-[11px] font-semibold text-[var(--primary-fg)]">
                          {unreadNotificationsCount}
                        </span>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Notificações</TooltipContent>
                </Tooltip>
              </div>
            </header>

            {/* 3-Zone Borderless Tonal Layout (Center 8 cols + Right Rail 4 cols) */}
            <motion.main
              {...pageTransition}
              className="mx-auto grid w-full max-w-[1200px] flex-1 grid-cols-1 gap-6 px-4 py-5 lg:grid-cols-12 lg:px-8"
            >
              {/* CENTER COLUMN (8 cols) */}
              <div className="space-y-6 lg:col-span-8">
                {/* Soft Apple Glass Hero Priority Banner (Vence primeiro) */}
                <Card
                  className="border-0 rounded-[14px] shadow-xs"
                  style={{
                    background:
                      "linear-gradient(135deg, var(--accent) 0%, var(--surface) 72%)",
                  }}
                >
                  <CardContent className="flex flex-col justify-between gap-5 p-6">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge
                          variant="secondary"
                          className="rounded-[999px] bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-2)]"
                        >
                          Vence primeiro
                        </Badge>
                        <span className="inline-flex items-center gap-1.5 rounded-[999px] bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--warning)]">
                          <Clock className="h-3.5 w-3.5" />
                          <span>{priorityTask.countdownLabel}</span>
                        </span>
                      </div>

                      <h2 className="text-[24px] font-semibold leading-snug tracking-tight text-[var(--text)]">
                        {priorityTask.title}
                      </h2>

                      <p className="text-[14px] text-[var(--text-muted)]">
                        {priorityTask.course}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        type="button"
                        onClick={handleDeliver}
                        className="h-10 rounded-[10px] bg-[var(--primary)] px-5 text-[14px] font-medium text-[var(--primary-fg)] hover:opacity-90 focus-visible:ring-[var(--ring)]"
                      >
                        Entregar
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() =>
                          handleOpenDetails({
                            id: priorityTask.id,
                            title: priorityTask.title,
                            course: priorityTask.course,
                            timeInfo: `${priorityTask.countdownLabel} (${priorityTask.dueTimeLabel})`,
                          })
                        }
                        className="h-10 rounded-[10px] bg-[var(--surface)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                      >
                        <span>Ver detalhes</span>
                        <ArrowRight className="ml-1.5 h-4 w-4" />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => onOpenMoodle?.(priorityTask.moodleUrl)}
                        className="h-10 rounded-[10px] bg-[var(--surface)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                      >
                        <span>Abrir no Moodle</span>
                        <ExternalLink className="ml-1.5 h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {/* Frequência: 3 Borderless Tonal Ring Cards (Skillio KPI rhythm) */}
                <section aria-labelledby="freq-title" className="space-y-3">
                  <div>
                    <h2
                      id="freq-title"
                      className="text-[16px] font-semibold text-[var(--text)]"
                    >
                      Frequência
                    </h2>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Frequência até agora, pelo diário do GURI.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {attendance.map((item, idx) => {
                      const toneVar = getStatusToneVar(item.status);
                      return (
                        <motion.div
                          key={item.id}
                          initial={
                            prefersReducedMotion ? false : { opacity: 0, y: 8 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.24,
                            delay: prefersReducedMotion ? 0 : idx * 0.05,
                          }}
                        >
                          <Card className="h-full border-0 rounded-[14px] bg-[var(--surface)] shadow-xs">
                            <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                              <div className="flex items-center justify-between gap-2">
                                <AttendanceRing
                                  percentage={item.percentage}
                                  label={item.percentageLabel}
                                  toneVar={toneVar}
                                />
                                <span
                                  className="rounded-[999px] bg-[var(--surface-2)] px-2.5 py-1 text-[12px] font-semibold"
                                  style={{ color: toneVar }}
                                >
                                  {item.status}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-[var(--text)]">
                                  {item.course}
                                </p>
                                <p className="text-[12px] text-[var(--text-muted)]">
                                  {item.absences} faltas · {item.classesLogged}{" "}
                                  aulas lançadas
                                </p>
                              </div>
                            </CardContent>
                          </Card>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>

                {/* Novidades: Borderless Tonal Activity Cards */}
                <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs">
                  <CardHeader className="pb-3 pt-5 px-5">
                    <CardTitle className="text-[16px] font-semibold text-[var(--text)]">
                      Novidades
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 px-5 pb-5">
                    {news.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start gap-3.5 rounded-[14px] bg-[var(--surface-2)] p-3.5"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-2)]"
                        >
                          <Sparkles className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[14px] font-medium leading-snug text-[var(--text)]">
                            {item.title}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            {item.subtitle} · {item.timeAgo}
                          </p>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>

              {/* RIGHT RAIL (4 cols): Próximos 14 dias + Anotações fixadas */}
              <div className="space-y-6 lg:col-span-4">
                <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs">
                  <CardHeader className="pb-3 pt-5 px-5">
                    <CardTitle className="text-[16px] font-semibold text-[var(--text)]">
                      Próximos 14 dias
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 px-5 pb-5">
                    <div
                      role="tablist"
                      aria-label="Filtrar por data"
                      className="flex flex-wrap gap-1.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedDay === "all"}
                        onClick={() => setSelectedDay("all")}
                        className={`rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          selectedDay === "all"
                            ? "bg-[var(--accent)] text-[var(--accent-2)]"
                            : "bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        Todos
                      </button>
                      {upcomingGroups.map((g) => {
                        const active = selectedDay === g.dayLabel;
                        return (
                          <button
                            key={g.dayLabel}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSelectedDay(g.dayLabel)}
                            className={`rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                              active
                                ? "bg-[var(--accent)] text-[var(--accent-2)]"
                                : "bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]"
                            }`}
                          >
                            {g.dayLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2.5">
                      {visibleGroups.map((group) =>
                        group.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              handleOpenDetails({
                                id: item.id,
                                title: item.title,
                                course: item.course,
                                timeInfo: `${group.dayLabel} às ${item.time}`,
                              })
                            }
                            className="flex w-full items-start gap-3 rounded-[14px] bg-[var(--surface-2)] p-3.5 text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                          >
                            <span
                              aria-hidden="true"
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-2)]"
                            >
                              <Calendar className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="line-clamp-2 text-[14px] font-medium leading-snug text-[var(--text)]">
                                {item.title}
                              </p>
                              <p className="truncate text-[12px] text-[var(--text-muted)]">
                                {item.course}
                              </p>
                              <p className="text-[12px] font-semibold text-[var(--accent-2)]">
                                {group.dayLabel} · {item.time}
                              </p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3 pt-5 px-5">
                    <CardTitle className="text-[16px] font-semibold text-[var(--text)]">
                      Anotações fixadas
                    </CardTitle>
                    <button
                      type="button"
                      onClick={() => onOpenBoard?.()}
                      className="rounded-[10px] px-2 py-1 text-[12px] font-medium text-[var(--accent-2)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                    >
                      Abrir o mural
                    </button>
                  </CardHeader>
                  <CardContent className="space-y-2.5 px-5 pb-5">
                    {pinnedNotes.map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => onOpenNote?.(note.id)}
                        className="block w-full rounded-[14px] bg-[var(--accent)] p-4 text-left transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                          <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-2)]" />
                          <span className="max-w-[140px] truncate rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text)]">
                            {note.courseLabel}
                          </span>
                          <span className="rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                            {note.dateLabel}
                          </span>
                        </div>
                        <p className="text-[14px] leading-relaxed text-[var(--text)]">
                          {note.content}
                        </p>
                      </button>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </motion.main>
          </div>
        </div>

        {/* Floating Liquid Glass Mobile Bottom Navigation (< 1024px, 5 items) */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden">
          <GlassSurface
            borderRadius={999}
            distortionScale={-180}
            blur={11}
            displace={0.5}
            className="pointer-events-auto w-full max-w-[366px]"
          >
            <nav
              aria-label="Navegação inferior"
              className="grid h-16 grid-cols-5 px-1.5"
            >
          {(
            [
              { id: "inicio", label: "Início", icon: Home },
              { id: "cadeiras", label: "Cadeiras", icon: BookOpen },
              { id: "calendario", label: "Calendário", icon: Calendar },
              { id: "anotacoes", label: "Anotações", icon: FileText },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate?.(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-1 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] ${
                  isActive
                    ? "text-[var(--primary)]"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <Sheet open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="flex flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
              >
                <MoreHorizontal className="h-4 w-4" />
                <span>Mais</span>
              </button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              className="rounded-t-[14px] border-0 bg-[var(--surface)] text-[var(--text)]"
            >
              <SheetHeader>
                <SheetTitle className="text-[18px] font-semibold text-[var(--text)]">
                  Mais opções
                </SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onNavigate?.("horas");
                  }}
                  className="w-full justify-start rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <Clock className="mr-2.5 h-4 w-4" />
                  Horas
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onNavigate?.("notificacoes");
                  }}
                  className="w-full justify-between rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <span className="flex items-center">
                    <Bell className="mr-2.5 h-4 w-4" />
                    Notificações
                  </span>
                  {unreadNotificationsCount > 0 && (
                    <span className="rounded-[999px] bg-[var(--danger)] px-2 py-0.5 text-[12px] font-semibold text-[var(--primary-fg)]">
                      {unreadNotificationsCount}
                    </span>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    onNavigate?.("configuracoes");
                  }}
                  className="w-full justify-start rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <Settings className="mr-2.5 h-4 w-4" />
                  Configurações
                </Button>
              </div>
            </SheetContent>
          </Sheet>
            </nav>
          </GlassSurface>
        </div>

        {/* Task Details Dialog */}
        <Dialog
          open={Boolean(selectedTask)}
          onOpenChange={(open) => {
            if (!open) setSelectedTask(null);
          }}
        >
          <DialogContent className="rounded-[14px] border-0 bg-[var(--surface)] text-[var(--text)] shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">
                {selectedTask?.title}
              </DialogTitle>
              <DialogDescription className="text-[14px] text-[var(--text-muted)]">
                {selectedTask?.course} · {selectedTask?.timeInfo}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSelectedTask(null)}
                className="rounded-[10px] bg-[var(--surface-2)] text-[var(--text)]"
              >
                Fechar
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (selectedTask) onDeliverTask?.(selectedTask.id);
                  setSelectedTask(null);
                  toast.success("Entrega aberta.");
                }}
                className="rounded-[10px] bg-[var(--primary)] text-[var(--primary-fg)]"
              >
                Entregar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

export default InicioScreen;
