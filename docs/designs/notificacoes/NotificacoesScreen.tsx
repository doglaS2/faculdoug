import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  Home,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Settings,
  Sun,
} from "lucide-react";

import { GlassSurface } from "./GlassSurface";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

export type NotificationKind = "deadline" | "task" | "hours" | "attendance";

export interface NotificationEntry {
  id: string;
  title: string;
  subtitle: string;
  timeAgo: string;
  groupLabel: string;
  sourceLabel: "Moodle" | "GURI";
  kind: NotificationKind;
  read: boolean;
}

export interface NotificacoesScreenProps {
  studentName?: string;
  lastSyncedLabel: string;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  notifications: NotificationEntry[];
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onToggleRead?: (id: string) => void;
  onMarkAllRead?: () => void;
}

function getKindMeta(kind: NotificationKind) {
  switch (kind) {
    case "deadline":
      return { icon: AlertTriangle, toneVar: "var(--warning)" };
    case "task":
      return { icon: FilePlus2, toneVar: "var(--primary)" };
    case "hours":
      return { icon: CheckCircle2, toneVar: "var(--success)" };
    case "attendance":
      return { icon: AlertCircle, toneVar: "var(--danger)" };
  }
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

export function NotificacoesScreen({
  studentName = "Ana",
  lastSyncedLabel,
  activeRoute = "notificacoes",
  themeMode,
  notifications: initialNotifications,
  onNavigate,
  onThemeChange,
  onSync,
  onToggleRead,
  onMarkAllRead,
}: NotificacoesScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [items, setItems] =
    React.useState<NotificationEntry[]>(initialNotifications);
  const [filter, setFilter] = React.useState<"todas" | "nao-lidas">("todas");
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);

  const unreadCount = items.filter((n) => !n.read).length;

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
      badge: unreadCount,
    },
  ];

  const filteredItems =
    filter === "todas" ? items : items.filter((item) => !item.read);

  const grouped = React.useMemo(() => {
    const map = new Map<string, NotificationEntry[]>();
    for (const item of filteredItems) {
      const list = map.get(item.groupLabel) ?? [];
      list.push(item);
      map.set(item.groupLabel, list);
    }
    return Array.from(map.entries());
  }, [filteredItems]);

  const handleToggleRead = (id: string) => {
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: !n.read } : n))
    );
    onToggleRead?.(id);
  };

  const handleMarkAllRead = () => {
    if (unreadCount === 0) return;
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    onMarkAllRead?.();
    toast.success("Todas as notificações marcadas como lidas.");
  };

  const handleSync = () => {
    onSync?.();
    toast.success("Notificações atualizadas.");
  };

  return (
    <TooltipProvider delayDuration={160}>
      <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)] font-sans antialiased">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-80 opacity-45"
          style={{
            background:
              "radial-gradient(65% 85% at 50% 0%, var(--accent) 0%, transparent 100%)",
          }}
        />

        <div className="relative z-10 flex min-h-screen">
          {/* Desktop Sidebar (248px) */}
          <aside
            aria-label="Navegação principal"
            className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between bg-[var(--surface)] px-4 py-6 shadow-sm"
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
                            : "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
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
              className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span>Configurações</span>
            </button>
          </aside>

          {/* Main Stage */}
          <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
            <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
              <h1 className="sr-only">Notificações</h1>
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
                            layoutId="notif-theme-slider"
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
                      aria-label={`Notificações (${unreadCount} não lidas)`}
                      onClick={() => setFilter("nao-lidas")}
                      className="relative h-10 w-10 rounded-[999px] bg-[var(--surface)] text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                    >
                      <Bell className="h-4 w-4" />
                      {unreadCount > 0 && (
                        <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] bg-[var(--danger)] px-1 text-[11px] font-semibold text-[var(--primary-fg)]">
                          {unreadCount}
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
              className="mx-auto w-full max-w-[920px] flex-1 space-y-6 px-4 py-4 lg:px-8"
            >
              {/* Action Bar: Sliding Filter Pill + Marcar todas como lidas */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Filtrar notificações"
                  className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1.5 shadow-xs"
                >
                  {(
                    [
                      { id: "todas", label: "Todas" },
                      {
                        id: "nao-lidas",
                        label:
                          unreadCount > 0
                            ? `Não lidas (${unreadCount})`
                            : "Não lidas",
                      },
                    ] as const
                  ).map((tab) => {
                    const selected = filter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setFilter(tab.id)}
                        className={`relative rounded-[999px] px-4 py-2 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          selected
                            ? "text-[var(--primary-fg)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId="notif-filter-pill"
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

                <Button
                  type="button"
                  variant="ghost"
                  disabled={unreadCount === 0}
                  onClick={handleMarkAllRead}
                  className="h-10 rounded-[10px] bg-[var(--surface)] px-4 text-[14px] font-medium text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] disabled:opacity-50 focus-visible:ring-[var(--ring)]"
                >
                  <CheckCheck className="mr-2 h-4 w-4 text-[var(--primary)]" />
                  <span>Marcar todas como lidas</span>
                </Button>
              </div>

              {/* Grouped Notification Feed */}
              <AnimatePresence mode="wait">
                {grouped.length === 0 ? (
                  <motion.div
                    key="empty"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                    className="flex flex-col items-center justify-center gap-3 rounded-[14px] bg-[var(--surface)] px-6 py-16 text-center shadow-xs"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-[999px] bg-[var(--accent)] text-[var(--accent-2)]">
                      <CheckCheck className="h-5 w-5" />
                    </span>
                    <div className="space-y-1">
                      <p className="text-[16px] font-semibold text-[var(--text)]">
                        Tudo em dia por aqui
                      </p>
                      <p className="text-[14px] text-[var(--text-muted)]">
                        Nenhuma notificação não lida no momento.
                      </p>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={filter}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                    className="space-y-6"
                  >
                    {grouped.map(([groupLabel, entries]) => (
                      <section key={groupLabel} className="space-y-2.5">
                        <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {groupLabel}
                        </h2>
                        <div className="space-y-2.5">
                          {entries.map((entry) => {
                            const { icon: Icon, toneVar } = getKindMeta(
                              entry.kind
                            );
                            return (
                              <div
                                key={entry.id}
                                className={`group flex items-start gap-3.5 rounded-[14px] p-4 shadow-xs transition-all ${
                                  entry.read
                                    ? "bg-[var(--surface)]/75 opacity-80"
                                    : "bg-[var(--surface)] ring-1 ring-[var(--primary)]/20"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)]"
                                  style={{ color: toneVar }}
                                >
                                  <Icon className="h-5 w-5" />
                                </span>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {!entry.read && (
                                      <span
                                        aria-label="Não lida"
                                        className="h-2 w-2 rounded-[999px] bg-[var(--primary)]"
                                      />
                                    )}
                                    <Badge
                                      variant="secondary"
                                      className="rounded-[999px] bg-[var(--surface-2)] px-2 py-0 text-[11px] font-semibold text-[var(--text-muted)]"
                                    >
                                      {entry.sourceLabel}
                                    </Badge>
                                    <span className="text-[12px] text-[var(--text-muted)]">
                                      {entry.timeAgo}
                                    </span>
                                  </div>

                                  <p className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                                    {entry.title}
                                  </p>
                                  <p className="text-[13px] text-[var(--text-muted)]">
                                    {entry.subtitle}
                                  </p>
                                </div>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={
                                        entry.read
                                          ? "Marcar como não lida"
                                          : "Marcar como lida"
                                      }
                                      onClick={() => handleToggleRead(entry.id)}
                                      className="h-8 w-8 shrink-0 rounded-[999px] text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:ring-[var(--ring)]"
                                    >
                                      <Check className="h-4 w-4" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {entry.read
                                      ? "Marcar como não lida"
                                      : "Marcar como lida"}
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.main>
          </div>
        </div>

        {/* Floating Liquid Glass Mobile Bottom Bar */}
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
                      onClick={() => setMoreSheetOpen(false)}
                      className="w-full justify-between rounded-[10px] bg-[var(--accent)] text-[14px] text-[var(--accent-2)]"
                    >
                      <span className="flex items-center">
                        <Bell className="mr-2.5 h-4 w-4" />
                        Notificações
                      </span>
                      {unreadCount > 0 && (
                        <span className="rounded-[999px] bg-[var(--danger)] px-2 py-0.5 text-[12px] font-semibold text-[var(--primary-fg)]">
                          {unreadCount}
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
      </div>
    </TooltipProvider>
  );
}

export default NotificacoesScreen;
