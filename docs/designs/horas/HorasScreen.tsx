import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  Award,
  Bell,
  BookOpen,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  FlaskConical,
  HeartHandshake,
  Home,
  Hourglass,
  Moon,
  MoreHorizontal,
  Palette,
  RefreshCw,
  Settings,
  Sun,
  XCircle,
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

export type HourCategoryId =
  | "extensao"
  | "acgs"
  | "pesquisa"
  | "cultura"
  | "cccgs";

export type RequestStatus = "Deferido" | "Em análise" | "Indeferido";

export interface HourCategorySummary {
  id: HourCategoryId;
  name: string;
  shortLabel: string;
  semesterLabel?: string;
  approvedHours: number;
  requestedHours: number;
  goalHours: number;
  tone: "success" | "primary" | "accent2" | "warning" | "muted";
}

export interface HourRequestItem {
  code: string;
  title: string;
  categoryId: HourCategoryId;
  categoryLabel: string;
  semester: string;
  requestedHours: number;
  approvedHours: number;
  status: RequestStatus;
}

export interface HorasScreenProps {
  studentName?: string;
  lastSyncedLabel: string;
  unreadNotificationsCount: number;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  categories: HourCategorySummary[];
  requests: HourRequestItem[];
  guriLaunchUrl: string;
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onLaunchGuri?: (url: string) => void;
}

function getCategoryIcon(id: HourCategoryId) {
  switch (id) {
    case "extensao":
      return HeartHandshake;
    case "acgs":
      return Award;
    case "pesquisa":
      return FlaskConical;
    case "cultura":
      return Palette;
    case "cccgs":
      return BookOpenCheck;
  }
}

function getToneVar(tone: HourCategorySummary["tone"]): string {
  if (tone === "success") return "var(--success)";
  if (tone === "primary") return "var(--primary)";
  if (tone === "accent2") return "var(--accent-2)";
  if (tone === "warning") return "var(--warning)";
  return "var(--text-muted)";
}

function getStatusTone(status: RequestStatus): string {
  if (status === "Deferido") return "var(--success)";
  if (status === "Em análise") return "var(--warning)";
  return "var(--danger)";
}

function getStatusIcon(status: RequestStatus) {
  if (status === "Deferido") return CheckCircle2;
  if (status === "Em análise") return Hourglass;
  return XCircle;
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

export function HorasScreen({
  studentName = "Ana",
  lastSyncedLabel,
  unreadNotificationsCount,
  activeRoute = "horas",
  themeMode,
  categories,
  requests,
  guriLaunchUrl,
  onNavigate,
  onThemeChange,
  onSync,
  onLaunchGuri,
}: HorasScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedCategory, setSelectedCategory] = React.useState<
    "all" | HourCategoryId
  >("all");
  const [selectedRequest, setSelectedRequest] =
    React.useState<HourRequestItem | null>(null);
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

  const totalApproved = categories.reduce((acc, c) => acc + c.approvedHours, 0);
  const totalGoal = Math.max(
    1,
    categories.reduce((acc, c) => acc + c.goalHours, 0)
  );
  const overallPct = Math.min(100, Math.round((totalApproved / totalGoal) * 100));

  const filteredRequests =
    selectedCategory === "all"
      ? requests
      : requests.filter((r) => r.categoryId === selectedCategory);

  const handleSync = () => {
    onSync?.();
    toast.success("Horas sincronizadas com o GURI.");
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
            <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
              <h1 className="sr-only">Horas</h1>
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
                            layoutId="horas-theme-slider"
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
              className="mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-4 lg:px-8"
            >
              {/* Hero Summary Bento Banner */}
              <Card
                className="border-0 rounded-[14px] shadow-xs"
                style={{
                  background:
                    "linear-gradient(135deg, var(--accent) 0%, var(--surface) 74%)",
                }}
              >
                <CardContent className="flex flex-col justify-between gap-6 p-6 md:flex-row md:items-center">
                  <div className="space-y-3">
                    <p className="text-[13px] text-[var(--text-muted)]">
                      Horas complementares lidas do GURI. As metas ficam em
                      Configurações.
                    </p>
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="text-[44px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text)]">
                        {totalApproved} h
                      </span>
                      <span className="text-[16px] font-medium text-[var(--text-muted)]">
                        aprovadas de {totalGoal} h ({overallPct}%)
                      </span>
                    </div>

                    {/* Multi-category stacked progress bar */}
                    <div
                      className="flex h-2.5 w-full max-w-md overflow-hidden rounded-[999px] bg-[var(--surface-2)]"
                      role="progressbar"
                      aria-valuenow={overallPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      {categories.map((cat) => {
                        const widthPct = (cat.approvedHours / totalGoal) * 100;
                        if (widthPct <= 0) return null;
                        return (
                          <div
                            key={cat.id}
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor: getToneVar(cat.tone),
                            }}
                            title={`${cat.shortLabel}: ${cat.approvedHours} h`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() => onLaunchGuri?.(guriLaunchUrl)}
                    className="h-11 shrink-0 rounded-[10px] bg-[var(--primary)] px-5 text-[14px] font-semibold text-[var(--primary-fg)] hover:opacity-90 focus-visible:ring-[var(--ring)]"
                  >
                    <span>Lançar horas no GURI</span>
                    <ArrowUpRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </CardContent>
              </Card>

              {/* Separated Category Cards (Extensão, ACGs, Pesquisa, Cultura, CCGs) */}
              <section
                aria-label="Categorias de horas"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
              >
                {categories.map((cat, idx) => {
                  const Icon = getCategoryIcon(cat.id);
                  const toneVar = getToneVar(cat.tone);
                  const pct = Math.min(
                    100,
                    Math.round((cat.approvedHours / Math.max(1, cat.goalHours)) * 100)
                  );
                  const isSelected = selectedCategory === cat.id;

                  return (
                    <motion.button
                      key={cat.id}
                      type="button"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.24,
                        delay: prefersReducedMotion ? 0 : idx * 0.04,
                      }}
                      onClick={() =>
                        setSelectedCategory(isSelected ? "all" : cat.id)
                      }
                      aria-pressed={isSelected}
                      className={`group flex flex-col justify-between gap-4 rounded-[14px] bg-[var(--surface)] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                        isSelected ? "ring-2 ring-[var(--primary)]" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[var(--surface-2)] transition-transform group-hover:scale-105"
                          style={{ color: toneVar }}
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <span
                          className="rounded-[999px] bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
                          style={{ color: toneVar }}
                        >
                          {pct}%
                        </span>
                      </div>

                      <div className="space-y-1">
                        <p className="text-[14px] font-semibold text-[var(--text)]">
                          {cat.shortLabel}
                        </p>
                        <p className="text-[24px] font-semibold leading-none tabular-nums text-[var(--text)]">
                          {cat.approvedHours} h
                        </p>
                        <p className="text-[12px] text-[var(--text-muted)]">
                          {cat.requestedHours} h solicitadas · meta{" "}
                          {cat.goalHours} h
                        </p>
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-[999px] bg-[var(--surface-2)]">
                        <div
                          className="h-full rounded-[999px]"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: toneVar,
                          }}
                        />
                      </div>
                    </motion.button>
                  );
                })}
              </section>

              {/* Solicitações Section with Filter Pills */}
              <section aria-labelledby="solicitacoes-heading" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2
                    id="solicitacoes-heading"
                    className="text-[18px] font-semibold text-[var(--text)]"
                  >
                    Solicitações
                  </h2>

                  <div
                    role="tablist"
                    aria-label="Filtrar solicitações por categoria"
                    className="flex flex-wrap gap-1.5"
                  >
                    {(
                      [
                        { id: "all", label: "Todas" },
                        ...categories.map((c) => ({
                          id: c.id,
                          label: c.shortLabel,
                        })),
                      ] as const
                    ).map((pill) => {
                      const active = selectedCategory === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedCategory(pill.id)}
                          className={`rounded-[999px] px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                            active
                              ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                              : "bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={selectedCategory}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                    className="space-y-2.5"
                  >
                    {filteredRequests.length === 0 ? (
                      <div className="rounded-[14px] bg-[var(--surface)] p-8 text-center text-[14px] text-[var(--text-muted)]">
                        Nenhuma solicitação registrada nesta categoria.
                      </div>
                    ) : (
                      filteredRequests.map((req) => {
                        const StatusIcon = getStatusIcon(req.status);
                        const statusTone = getStatusTone(req.status);
                        return (
                          <button
                            key={req.code}
                            type="button"
                            onClick={() => setSelectedRequest(req)}
                            className="flex w-full flex-col justify-between gap-3 rounded-[14px] bg-[var(--surface)] p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:flex-row sm:items-center"
                          >
                            <div className="flex min-w-0 items-start gap-3.5">
                              <span className="shrink-0 rounded-[10px] bg-[var(--surface-2)] px-2.5 py-1.5 text-[12px] font-semibold tabular-nums text-[var(--text-muted)]">
                                #{req.code}
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <p className="truncate text-[14px] font-semibold text-[var(--text)]">
                                  {req.title}
                                </p>
                                <p className="text-[12px] text-[var(--text-muted)]">
                                  {req.categoryLabel} · {req.semester}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                              <Badge
                                variant="secondary"
                                className="rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold tabular-nums text-[var(--text)]"
                              >
                                {req.approvedHours} h / {req.requestedHours} h
                              </Badge>
                              <span
                                className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold"
                                style={{ color: statusTone }}
                              >
                                <StatusIcon className="h-3.5 w-3.5" />
                                <span>{req.status}</span>
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </motion.div>
                </AnimatePresence>
              </section>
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
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate?.(item.id)}
                    className="my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] text-[12px] font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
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
                    className="my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] bg-[var(--accent)] text-[12px] font-semibold text-[var(--accent-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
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
                      onClick={() => setMoreSheetOpen(false)}
                      className="w-full justify-start rounded-[10px] bg-[var(--accent)] text-[14px] text-[var(--accent-2)]"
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

        {/* Request Detail Dialog */}
        <Dialog
          open={Boolean(selectedRequest)}
          onOpenChange={(open) => {
            if (!open) setSelectedRequest(null);
          }}
        >
          <DialogContent className="rounded-[14px] border-0 bg-[var(--surface)] text-[var(--text)] shadow-2xl">
            <DialogHeader>
              <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">
                {selectedRequest?.title}
              </DialogTitle>
              <DialogDescription className="text-[14px] text-[var(--text-muted)]">
                Código #{selectedRequest?.code} ·{" "}
                {selectedRequest?.categoryLabel} · {selectedRequest?.semester}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-3 gap-3 py-2">
              <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
                <p className="text-[12px] text-[var(--text-muted)]">Carga</p>
                <p className="text-[16px] font-semibold tabular-nums">
                  {selectedRequest?.requestedHours} h
                </p>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
                <p className="text-[12px] text-[var(--text-muted)]">Aprovada</p>
                <p className="text-[16px] font-semibold tabular-nums">
                  {selectedRequest?.approvedHours} h
                </p>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
                <p className="text-[12px] text-[var(--text-muted)]">Status</p>
                <p
                  className="text-[14px] font-semibold"
                  style={{
                    color: selectedRequest
                      ? getStatusTone(selectedRequest.status)
                      : undefined,
                  }}
                >
                  {selectedRequest?.status}
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSelectedRequest(null)}
                className="rounded-[10px] bg-[var(--surface-2)] text-[var(--text)]"
              >
                Fechar
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onLaunchGuri?.(guriLaunchUrl);
                  setSelectedRequest(null);
                }}
                className="rounded-[10px] bg-[var(--primary)] text-[var(--primary-fg)]"
              >
                Abrir no GURI
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

export default HorasScreen;
