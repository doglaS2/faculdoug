import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  Home,
  Layers,
  Moon,
  MoreHorizontal,
  Network,
  RefreshCw,
  ScanEye,
  Search,
  Settings,
  ShieldCheck,
  Sigma,
  Sparkles,
  Sun,
} from "lucide-react";

import { GlassSurface } from "./GlassSurface";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

export interface CurrentCourse {
  id: string;
  name: string;
  pendingCount: number;
  pendingLabel: string;
  attendancePercentage: number;
  attendanceLabel: string;
  absences: number;
  classesLogged: number;
  tone: "warning" | "danger" | "success";
}

export interface PastCourse {
  id: string;
  name: string;
  pendingLabel: string;
}

export interface PastSemesterGroup {
  semesterLabel: string;
  courses: PastCourse[];
}

export interface CadeirasScreenProps {
  studentName?: string;
  lastSyncedLabel: string;
  unreadNotificationsCount: number;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  currentCourses: CurrentCourse[];
  pastSemesters: PastSemesterGroup[];
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onSelectCourse?: (courseId: string) => void;
}

function getToneVar(tone: CurrentCourse["tone"]): string {
  if (tone === "success") return "var(--success)";
  if (tone === "warning") return "var(--warning)";
  return "var(--danger)";
}

function pickCourseIcon(_name: string) {
  return Layers;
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

function FrequencyRing({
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

export function CadeirasScreen({
  studentName = "Ana",
  lastSyncedLabel,
  unreadNotificationsCount,
  activeRoute = "cadeiras",
  themeMode,
  currentCourses,
  pastSemesters,
  onNavigate,
  onThemeChange,
  onSync,
  onSelectCourse,
}: CadeirasScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = React.useState<"atual" | "anteriores">(
    "atual"
  );
  const [searchTerm, setSearchTerm] = React.useState("");
  const [selectedCourse, setSelectedCourse] = React.useState<{
    id: string;
    name: string;
    pendingLabel: string;
    detailLine?: string;
  } | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);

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

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredPastSemesters = React.useMemo(() => {
    if (!normalizedQuery) return pastSemesters;
    return pastSemesters
      .map((group) => ({
        ...group,
        courses: group.courses.filter((c) =>
          c.name.toLowerCase().includes(normalizedQuery)
        ),
      }))
      .filter((g) => g.courses.length > 0);
  }, [pastSemesters, normalizedQuery]);

  const handleSync = () => {
    onSync?.();
    toast.success("Sincronização iniciada com GURI e Moodle.");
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
          {/* Desktop Borderless Glass Sidebar (248px, >= 1024px) */}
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
            {/* Borderless Topbar with Icon-Only Controls */}
            <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
              <h1 className="sr-only">Cadeiras</h1>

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
                            layoutId="theme-pill-slider"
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

            <motion.main
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.28 }}
              className="mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-5 lg:px-8"
            >
              {/* Controls Row: Glass Segmented Tabs + Search (when viewing Anteriores) */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Período das cadeiras"
                  className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1.5 shadow-xs"
                >
                  {(
                    [
                      { id: "atual", label: "Semestre atual" },
                      { id: "anteriores", label: "Anteriores" },
                    ] as const
                  ).map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveTab(tab.id)}
                        className={`relative rounded-[999px] px-4 py-2 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          selected
                            ? "text-[var(--primary-fg)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId="cadeiras-tab-pill"
                            transition={
                              prefersReducedMotion
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 420, damping: 32 }
                            }
                            className="absolute inset-0 rounded-[999px] bg-[var(--primary)] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {activeTab === "anteriores" && (
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                    <Input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar cadeira..."
                      aria-label="Buscar cadeira anterior"
                      className="h-10 rounded-[10px] border-0 bg-[var(--surface)] pl-9 text-[14px] text-[var(--text)] shadow-xs placeholder:text-[var(--text-muted)] focus-visible:ring-[var(--ring)]"
                    />
                  </div>
                )}
              </div>

              {/* TAB CONTENT */}
              <AnimatePresence mode="wait">
                {activeTab === "atual" ? (
                  <motion.section
                    key="atual"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
                    aria-label="Semestre atual"
                    className="grid grid-cols-1 gap-5 md:grid-cols-3"
                  >
                    {currentCourses.map((course, idx) => {
                      const Icon = pickCourseIcon(course.name);
                      const toneVar = getToneVar(course.tone);
                      return (
                        <motion.div
                          key={course.id}
                          initial={
                            prefersReducedMotion ? false : { opacity: 0, y: 8 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.24,
                            delay: prefersReducedMotion ? 0 : idx * 0.05,
                          }}
                        >
                          <Card
                            onClick={() => {
                              setSelectedCourse({
                                id: course.id,
                                name: course.name,
                                pendingLabel: course.pendingLabel,
                                detailLine: `Frequência ${course.attendanceLabel} · ${course.absences} faltas · ${course.classesLogged} aulas lançadas`,
                              });
                              onSelectCourse?.(course.id);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedCourse({
                                  id: course.id,
                                  name: course.name,
                                  pendingLabel: course.pendingLabel,
                                  detailLine: `Frequência ${course.attendanceLabel} · ${course.absences} faltas · ${course.classesLogged} aulas lançadas`,
                                });
                                onSelectCourse?.(course.id);
                              }
                            }}
                            className="group h-full cursor-pointer border-0 rounded-[14px] bg-[var(--surface)] shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                          >
                            <CardContent className="flex h-full flex-col justify-between gap-5 p-6">
                              <div className="space-y-4">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    aria-hidden="true"
                                    className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--accent)] text-[var(--accent-2)] transition-transform group-hover:scale-105"
                                  >
                                    <Icon className="h-5 w-5" />
                                  </span>

                                  <Badge
                                    variant="secondary"
                                    className="rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold"
                                    style={{
                                      color:
                                        course.pendingCount > 0
                                          ? toneVar
                                          : "var(--text-muted)",
                                    }}
                                  >
                                    {course.pendingLabel}
                                  </Badge>
                                </div>

                                <h2 className="text-[18px] font-semibold leading-snug text-[var(--text)]">
                                  {course.name}
                                </h2>
                              </div>

                              <div className="flex items-center justify-between gap-4 rounded-[14px] bg-[var(--surface-2)] p-3.5">
                                <FrequencyRing
                                  percentage={course.attendancePercentage}
                                  label={course.attendanceLabel}
                                  toneVar={toneVar}
                                />
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="text-[12px] font-semibold text-[var(--text)]">
                                    Frequência {course.attendanceLabel}
                                  </p>
                                  <p className="text-[12px] text-[var(--text-muted)]">
                                    {course.absences} faltas ·{" "}
                                    {course.classesLogged} aulas lançadas
                                  </p>
                                </div>
                                <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                              </div>
                            </CardContent>
                          </Card>
                        </motion.div>
                      );
                    })}
                  </motion.section>
                ) : (
                  <motion.section
                    key="anteriores"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
                    aria-label="Cadeiras anteriores"
                    className="space-y-8"
                  >
                    {filteredPastSemesters.map((semester) => (
                      <div key={semester.semesterLabel} className="space-y-3.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="flex h-7 w-7 items-center justify-center rounded-[999px] bg-[var(--accent)] text-[var(--accent-2)]"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </span>
                          <h2 className="text-[18px] font-semibold text-[var(--text)]">
                            {semester.semesterLabel}
                          </h2>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          {semester.courses.map((course, idx) => {
                            const Icon = pickCourseIcon(course.name);
                            return (
                              <motion.button
                                key={course.id}
                                type="button"
                                initial={
                                  prefersReducedMotion
                                    ? false
                                    : { opacity: 0, y: 8 }
                                }
                                animate={{ opacity: 1, y: 0 }}
                                transition={{
                                  duration: prefersReducedMotion ? 0 : 0.22,
                                  delay: prefersReducedMotion ? 0 : idx * 0.04,
                                }}
                                onClick={() => {
                                  setSelectedCourse({
                                    id: course.id,
                                    name: course.name,
                                    pendingLabel: course.pendingLabel,
                                    detailLine: semester.semesterLabel,
                                  });
                                  onSelectCourse?.(course.id);
                                }}
                                className="group flex items-start gap-3.5 rounded-[14px] bg-[var(--surface)] p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                              >
                                <span
                                  aria-hidden="true"
                                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--accent-2)] transition-transform group-hover:scale-105"
                                >
                                  <Icon className="h-4 w-4" />
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <p className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                                    {course.name}
                                  </p>
                                  <p className="text-[12px] text-[var(--text-muted)]">
                                    {course.pendingLabel}
                                  </p>
                                </div>
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </motion.section>
                )}
              </AnimatePresence>
            </motion.main>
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

        {/* Course Detail Dialog */}
        <Dialog
          open={Boolean(selectedCourse)}
          onOpenChange={(open) => {
            if (!open) setSelectedCourse(null);
          }}
        >
          <DialogContent className="rounded-[14px] border-0 bg-[var(--surface)] text-[var(--text)] shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">
                {selectedCourse?.name}
              </DialogTitle>
              <DialogDescription className="text-[14px] text-[var(--text-muted)]">
                {selectedCourse?.pendingLabel}
                {selectedCourse?.detailLine
                  ? ` · ${selectedCourse.detailLine}`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                onClick={() => setSelectedCourse(null)}
                className="rounded-[10px] bg-[var(--primary)] text-[var(--primary-fg)]"
              >
                Fechar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

export default CadeirasScreen;
