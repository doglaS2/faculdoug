import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowUpRight,
  CalendarCheck2,
  FileUp,
  StickyNote,
  FileText,
  Home,
  Moon,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Settings,
  Sun,
} from "lucide-react";

import { GlassSurface } from "./GlassSurface";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

export interface CalendarDeadline {
  id: string;
  title: string;
  course: string;
  time: string;
  moodleUrl: string;
}

export interface CalendarNote {
  id: string;
  courseLabel: string;
  dateLabel: string;
  content: string;
}

export interface CalendarDayData {
  /** ISO date key YYYY-MM-DD */
  dateKey: string;
  fullDateLabel: string;
  deadlines: CalendarDeadline[];
  notes: CalendarNote[];
}

export interface CalendarioScreenProps {
  studentName?: string;
  lastSyncedLabel: string;
  unreadNotificationsCount: number;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  initialYear?: number;
  /** 0-indexed month (10 = Novembro) */
  initialMonth?: number;
  todayDateKey: string;
  daysByDateKey: Record<string, CalendarDayData>;
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onOpenMoodle?: (url: string) => void;
}

const MONTH_NAMES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const WEEKDAYS_PT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function toDateKey(year: number, month: number, day: number): string {
  const m = String(month + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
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
          duration: 420,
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

export function CalendarioScreen({
  studentName = "Ana",
  lastSyncedLabel,
  unreadNotificationsCount,
  activeRoute = "calendario",
  themeMode,
  initialYear = 2026,
  initialMonth = 10,
  todayDateKey,
  daysByDateKey,
  onNavigate,
  onThemeChange,
  onSync,
  onOpenMoodle,
}: CalendarioScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [year, setYear] = React.useState(initialYear);
  const [month, setMonth] = React.useState(initialMonth);
  const [direction, setDirection] = React.useState(0);
  const [selectedDay, setSelectedDay] = React.useState<CalendarDayData | null>(
    null
  );
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);

  const navItems: Array<{
    id: NavRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "inicio", label: "Início", icon: Home },
    { id: "cadeiras", label: "Cadeiras", icon: BookOpen },
    { id: "calendario", label: "Calendário", icon: CalendarIcon },
    { id: "horas", label: "Horas", icon: Clock },
    { id: "anotacoes", label: "Anotações", icon: FileText },
    {
      id: "notificacoes",
      label: "Notificações",
      icon: Bell,
      badge: unreadNotificationsCount,
    },
  ];

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<{ day: number | null; key: string }> = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ day: null, key: `empty-start-${i}` });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, key: toDateKey(year, month, d) });
  }

  const markedCountThisMonth = cells.filter(
    (c) =>
      c.day !== null &&
      daysByDateKey[c.key] &&
      (daysByDateKey[c.key].deadlines.length > 0 ||
        daysByDateKey[c.key].notes.length > 0)
  ).length;

  const goPrevMonth = () => {
    setDirection(-1);
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    setDirection(1);
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setDirection(0);
    setYear(initialYear);
    setMonth(initialMonth);
  };

  const handleSync = () => {
    onSync?.();
    toast.success("Calendário sincronizado com GURI e Moodle.");
  };

  return (
    <TooltipProvider delayDuration={160}>
      <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)] font-sans antialiased">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-80 opacity-50"
          style={{
            background:
              "radial-gradient(65% 85% at 50% 0%, var(--accent) 0%, transparent 100%)",
          }}
        />

        <div className="relative z-10 flex min-h-screen">
          {/* Desktop Sidebar (248px, >= 1024px) */}
          <aside
            aria-label="Navegação principal"
            className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between bg-[var(--surface)]/80 backdrop-blur-md px-4 py-6 shadow-sm"
          >
            <div className="space-y-6">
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

            <button
              type="button"
              onClick={() => onNavigate?.("configuracoes")}
              className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span>Configurações</span>
            </button>
          </aside>

          {/* Main Stage */}
          <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
            {/* Minimal Topbar (no visible "Calendário" text) */}
            <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
              <h1 className="sr-only">Calendário</h1>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Alternar tema claro e escuro"
                  className="relative inline-flex items-center gap-0.5 rounded-[999px] bg-[var(--surface)] p-1 shadow-xs"
                >
                  {(
                    [
                      { id: "light", label: "Tema claro", icon: Sun },
                      { id: "dark", label: "Tema escuro", icon: Moon },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = themeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-label={opt.label}
                        aria-pressed={active}
                        onClick={(e) =>
                          triggerWaveThemeChange(
                            e,
                            () => onThemeChange?.(opt.id),
                            prefersReducedMotion
                          )
                        }
                        className={`relative flex h-8 w-8 items-center justify-center rounded-[999px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          active
                            ? "text-[var(--accent-2)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="cal-theme-slider"
                            transition={
                              prefersReducedMotion
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 460, damping: 32 }
                            }
                            className="absolute inset-0 rounded-[999px] bg-[var(--accent)]"
                          />
                        )}
                        <Icon className="relative z-10 h-4 w-4" />
                      </button>
                    );
                  })}
                </div>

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

            <main className="mx-auto w-full max-w-[1120px] flex-1 space-y-6 px-4 py-4 lg:px-8">
              {/* Month Header + Glass Navigation Pill */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-baseline gap-3">
                  <h2 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[var(--text)]">
                    {MONTH_NAMES_PT[month]} de {year}
                  </h2>
                  {markedCountThisMonth > 0 && (
                    <Badge
                      variant="secondary"
                      className="rounded-[999px] bg-[var(--accent)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-2)]"
                    >
                      {markedCountThisMonth}{" "}
                      {markedCountThisMonth === 1
                        ? "dia marcado"
                        : "dias marcados"}
                    </Badge>
                  )}
                </div>

                <div className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1 shadow-xs">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Mês anterior"
                    onClick={goPrevMonth}
                    className="h-9 w-9 rounded-[999px] text-[var(--text)] hover:bg-[var(--surface-2)]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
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
                    className="text-center text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Borderless Floating Day Tiles Grid */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${year}-${month}`}
                  initial={
                    prefersReducedMotion
                      ? false
                      : { opacity: 0, x: direction * 18 }
                  }
                  animate={{ opacity: 1, x: 0 }}
                  exit={
                    prefersReducedMotion
                      ? undefined
                      : { opacity: 0, x: direction * -18 }
                  }
                  transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
                  className="grid grid-cols-7 gap-2 sm:gap-3"
                >
                  {cells.map((cell) => {
                    if (cell.day === null) {
                      return (
                        <div
                          key={cell.key}
                          aria-hidden="true"
                          className="min-h-[60px] sm:min-h-[104px] rounded-[14px]"
                        />
                      );
                    }

                    const data = daysByDateKey[cell.key];
                    const hasDeadlines = Boolean(data?.deadlines.length);
                    const hasNotes = Boolean(data?.notes.length);
                    const hasAnything = hasDeadlines || hasNotes;
                    const isToday = cell.key === todayDateKey;

                    return (
                      <button
                        key={cell.key}
                        type="button"
                        disabled={!hasAnything}
                        onClick={() => {
                          if (hasAnything && data) setSelectedDay(data);
                        }}
                        aria-label={
                          hasAnything
                            ? `${data.fullDateLabel}, abrir prazos e anotações`
                            : `${cell.day} de ${MONTH_NAMES_PT[month]}`
                        }
                        className={`group relative flex min-h-[60px] sm:min-h-[104px] flex-col justify-between rounded-[14px] p-2 sm:p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          hasAnything
                            ? "cursor-pointer bg-[var(--accent)] shadow-sm hover:-translate-y-0.5"
                            : "cursor-default bg-[var(--surface)]/75"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-[999px] text-[13px] font-semibold tabular-nums ${
                              isToday
                                ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                                : "text-[var(--text)]"
                            }`}
                          >
                            {cell.day}
                          </span>
                          {hasNotes && (
                            <Pin className="h-3.5 w-3.5 text-[var(--accent-2)]" />
                          )}
                        </div>

                        {hasAnything && (
                          <div className="mt-1.5 space-y-1">
                            {/* Desktop compact preview */}
                            <div className="hidden sm:block space-y-1">
                              {data.deadlines.slice(0, 1).map((dl) => (
                                <p
                                  key={dl.id}
                                  className="truncate rounded-[8px] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]"
                                >
                                  {dl.title}
                                </p>
                              ))}
                            </div>
                            {/* Mobile compact indicator dots */}
                            <div className="flex items-center gap-1 sm:hidden">
                              {hasDeadlines && (
                                <span className="h-1.5 w-1.5 rounded-[999px] bg-[var(--primary)]" />
                              )}
                              {hasNotes && (
                                <span className="h-1.5 w-1.5 rounded-[999px] bg-[var(--warning)]" />
                              )}
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>
        </div>

        {/* Floating Liquid Glass Mobile Bottom Bar (< 1024px, 5 items) */}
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
                  { id: "calendario", label: "Calendário", icon: CalendarIcon },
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
                    className={`my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                      isActive
                        ? "bg-[var(--accent)] text-[var(--accent-2)]"
                        : "text-[var(--text)]"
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
                    className="my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] text-[12px] font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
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

        {/* Centered Reimagined Pop-up Modal with High-Contrast Cards & Date Stamp */}
        <Dialog
          open={Boolean(selectedDay)}
          onOpenChange={(open) => {
            if (!open) setSelectedDay(null);
          }}
        >
          <DialogContent className="max-w-[460px] overflow-hidden rounded-[14px] border-0 bg-[var(--bg)] p-6 text-[var(--text)] shadow-2xl">
            <DialogHeader>
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[14px] bg-[var(--primary)] text-[var(--primary-fg)] shadow-md">
                  <span className="text-[10px] font-bold uppercase tracking-widest opacity-85">
                    {MONTH_NAMES_PT[month].slice(0, 3)}
                  </span>
                  <span className="text-[22px] font-bold leading-none tabular-nums">
                    {selectedDay?.dateKey.slice(-2)}
                  </span>
                </div>
                <div className="text-left">
                  <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">
                    {selectedDay?.fullDateLabel}
                  </DialogTitle>
                  <DialogDescription className="text-[13px] text-[var(--text-muted)]">
                    Prazos e anotações deste dia
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="mt-2 space-y-5">
              {selectedDay?.deadlines && selectedDay.deadlines.length > 0 && (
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
                      {selectedDay.deadlines.length}{" "}
                      {selectedDay.deadlines.length === 1
                        ? "entrega"
                        : "entregas"}
                    </Badge>
                  </div>

                  {selectedDay.deadlines.map((dl, idx) => (
                    <motion.div
                      key={dl.id}
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.25,
                        delay: prefersReducedMotion ? 0 : idx * 0.06,
                      }}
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
                          <p className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                            {dl.title}
                          </p>
                          <p className="text-[12px] font-medium text-[var(--text-muted)]">
                            {dl.course}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
                        <span className="inline-flex items-center gap-1.5 rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold tabular-nums text-[var(--warning)]">
                          <Clock className="h-3.5 w-3.5" />
                          <span>Até {dl.time}</span>
                        </span>
                        <Button
                          type="button"
                          onClick={() => onOpenMoodle?.(dl.moodleUrl)}
                          className="h-9 rounded-[10px] bg-[var(--primary)] px-3.5 text-[13px] font-semibold text-[var(--primary-fg)] hover:opacity-90"
                        >
                          <span>Abrir no Moodle</span>
                          <ArrowUpRight className="ml-1.5 h-4 w-4" />
                        </Button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}

              {selectedDay?.notes && selectedDay.notes.length > 0 && (
                <div className="space-y-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--warning)]">
                    <StickyNote className="h-3.5 w-3.5" />
                    Anotações
                  </span>
                  {selectedDay.notes.map((note, idx) => (
                    <motion.div
                      key={note.id}
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.25,
                        delay: prefersReducedMotion ? 0 : 0.1 + idx * 0.06,
                      }}
                      className="rounded-[14px] bg-[var(--accent)] p-4 shadow-sm ring-1 ring-[var(--border)] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-[var(--surface)] text-[var(--warning)]">
                            <Pin className="h-3.5 w-3.5" />
                          </span>
                          <span className="max-w-[175px] truncate rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--text)]">
                            {note.courseLabel}
                          </span>
                        </div>
                        <span className="rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--text-muted)]">
                          {note.dateLabel}
                        </span>
                      </div>
                      <p className="text-[14px] font-medium leading-relaxed text-[var(--text)]">
                        {note.content}
                      </p>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

export default CalendarioScreen;
