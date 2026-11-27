import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  Bell,
  BookOpen,
  Calendar,
  Check,
  Clock,
  FileText,
  Home,
  Moon,
  MoreHorizontal,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
} from "lucide-react";

import { GlassSurface } from "./GlassSurface";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

export type StickyColor =
  | "amarelo"
  | "rosa"
  | "lilas"
  | "verde"
  | "azul"
  | "pessego";

export interface StickyNoteItem {
  id: string;
  content: string;
  color: StickyColor;
  x: number;
  y: number;
  rotation: number;
  pinned: boolean;
  courseLabel?: string;
  dateLabel?: string;
  zIndex: number;
}

export interface AnotacoesScreenProps {
  studentName?: string;
  lastSyncedLabel: string;
  unreadNotificationsCount: number;
  activeRoute?: NavRoute;
  themeMode: ThemeMode;
  notes: StickyNoteItem[];
  availableCourses: string[];
  onNavigate?: (route: NavRoute) => void;
  onThemeChange?: (mode: ThemeMode) => void;
  onSync?: () => void;
  onChangeNotes?: (notes: StickyNoteItem[]) => void;
}

const COLOR_OPTIONS: Array<{
  id: StickyColor;
  label: string;
  surfaceClass: string;
  dotVar: string;
}> = [
  {
    id: "amarelo",
    label: "Amarelo",
    surfaceClass: "bg-[var(--surface)] ring-1 ring-[var(--warning)]/35",
    dotVar: "var(--warning)",
  },
  {
    id: "rosa",
    label: "Rosa",
    surfaceClass: "bg-[var(--surface)] ring-1 ring-[var(--danger)]/35",
    dotVar: "var(--danger)",
  },
  {
    id: "lilas",
    label: "Lilás",
    surfaceClass: "bg-[var(--accent)] ring-1 ring-[var(--primary)]/30",
    dotVar: "var(--primary)",
  },
  {
    id: "verde",
    label: "Verde",
    surfaceClass: "bg-[var(--surface)] ring-1 ring-[var(--success)]/35",
    dotVar: "var(--success)",
  },
  {
    id: "azul",
    label: "Azul",
    surfaceClass: "bg-[var(--surface-2)] ring-1 ring-[var(--accent-2)]/35",
    dotVar: "var(--accent-2)",
  },
  {
    id: "pessego",
    label: "Pêssego",
    surfaceClass: "bg-[var(--surface-2)] ring-1 ring-[var(--warning)]/30",
    dotVar: "var(--warning)",
  },
];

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

export function AnotacoesScreen({
  studentName = "Ana",
  lastSyncedLabel,
  unreadNotificationsCount,
  activeRoute = "anotacoes",
  themeMode,
  notes: initialNotes,
  availableCourses,
  onNavigate,
  onThemeChange,
  onSync,
  onChangeNotes,
}: AnotacoesScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const boardRef = React.useRef<HTMLDivElement>(null);
  const [notes, setNotes] = React.useState<StickyNoteItem[]>(initialNotes);
  const [stackColor, setStackColor] = React.useState<StickyColor>("amarelo");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = React.useState(false);

  const commitNotes = (updater: (prev: StickyNoteItem[]) => StickyNoteItem[]) => {
    setNotes((prev) => {
      const next = updater(prev);
      onChangeNotes?.(next);
      return next;
    });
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

  const createNoteAt = (x: number, y: number, color: StickyColor) => {
    const maxZ = notes.reduce((m, n) => Math.max(m, n.zIndex), 1);
    const id = `note-${Date.now()}`;
    const newNote: StickyNoteItem = {
      id,
      content: "",
      color,
      x,
      y,
      rotation: ((notes.length % 5) - 2) * 1.1,
      pinned: false,
      zIndex: maxZ + 1,
    };
    commitNotes((prev) => [...prev, newNote]);
    setEditingId(id);
  };

  const handleQuickPeel = () => {
    const offset = (notes.length % 5) * 28;
    createNoteAt(40 + offset, 44 + offset, stackColor);
  };

  const bringToFront = (id: string) => {
    commitNotes((prev) => {
      const maxZ = prev.reduce((m, n) => Math.max(m, n.zIndex), 1);
      return prev.map((n) => (n.id === id ? { ...n, zIndex: maxZ + 1 } : n));
    });
  };

  const updateNote = (id: string, patch: Partial<StickyNoteItem>) => {
    commitNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...patch } : n))
    );
  };

  const deleteNote = (id: string) => {
    commitNotes((prev) => prev.filter((n) => n.id !== id));
    toast.success("Anotação removida do mural.");
  };

  const handleKeyMove = (
    e: React.KeyboardEvent<HTMLDivElement>,
    note: StickyNoteItem
  ) => {
    if (editingId === note.id) return;
    const step = e.shiftKey ? 24 : 12;
    if (e.key === "Enter") {
      e.preventDefault();
      setEditingId(note.id);
      return;
    }
    if (
      e.key === "ArrowUp" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight"
    ) {
      e.preventDefault();
      const board = boardRef.current;
      const maxX = board ? Math.max(0, board.clientWidth - 236) : 680;
      const maxY = board ? Math.max(0, board.clientHeight - 216) : 420;
      const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
      const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
      updateNote(note.id, {
        x: Math.max(12, Math.min(maxX, note.x + dx)),
        y: Math.max(12, Math.min(maxY, note.y + dy)),
      });
    }
  };

  const handleSync = () => {
    onSync?.();
    toast.success("Mural sincronizado.");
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

          {/* Main Mural Stage */}
          <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
            <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
              <h1 className="sr-only">Anotações</h1>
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
                            layoutId="notes-theme-slider"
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

            <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-3 px-4 py-2 lg:px-8">
              <p className="px-1 text-[13px] text-[var(--text-muted)]">
                Arraste um post-it da pilha para o mural. Clique duas vezes para
                escrever — com foco, setas movem e Enter edita.
              </p>
              {/* Bounded Tactile Post-it Wall */}
              <div
                ref={boardRef}
                aria-label="Mural de post-its"
                className="relative min-h-[600px] flex-1 overflow-hidden rounded-[14px] bg-[var(--surface)]/65 shadow-inner ring-1 ring-[var(--border)]"
                style={{
                  backgroundImage:
                    "radial-gradient(var(--border) 1.5px, transparent 1.5px)",
                  backgroundSize: "24px 24px",
                }}
              >
                <AnimatePresence>
                  {notes.map((note) => {
                    const colorMeta =
                      COLOR_OPTIONS.find((c) => c.id === note.color) ??
                      COLOR_OPTIONS[0];
                    const isEditing = editingId === note.id;

                    return (
                      <motion.div
                        key={note.id}
                        drag={!isEditing}
                        dragConstraints={boardRef}
                        dragElastic={0.05}
                        dragMomentum={false}
                        initial={
                          prefersReducedMotion
                            ? false
                            : { opacity: 0, scale: 1.12, y: -12 }
                        }
                        animate={{
                          opacity: 1,
                          scale: 1,
                          y: 0,
                          rotate: note.rotation,
                        }}
                        whileDrag={
                          prefersReducedMotion
                            ? undefined
                            : { scale: 1.05, rotate: 0, zIndex: 99 }
                        }
                        exit={
                          prefersReducedMotion
                            ? undefined
                            : { opacity: 0, scale: 0.88, y: -12 }
                        }
                        transition={{
                          type: "spring",
                          stiffness: 380,
                          damping: 26,
                        }}
                        tabIndex={0}
                        onKeyDown={(e) => handleKeyMove(e, note)}
                        onMouseDown={() => bringToFront(note.id)}
                        onDoubleClick={() => setEditingId(note.id)}
                        style={{
                          left: note.x,
                          top: note.y,
                          zIndex: note.zIndex,
                        }}
                        className={`absolute w-[224px] min-h-[204px] cursor-grab active:cursor-grabbing rounded-[14px] p-4 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${colorMeta.surfaceClass}`}
                      >
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 rounded-[999px]"
                            style={{ backgroundColor: colorMeta.dotVar }}
                          />

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="Opções do post-it"
                                className="h-7 w-7 rounded-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="w-52 rounded-[14px] border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                            >
                              <DropdownMenuLabel className="text-[12px] text-[var(--text-muted)]">
                                Cor
                              </DropdownMenuLabel>
                              {COLOR_OPTIONS.map((opt) => (
                                <DropdownMenuItem
                                  key={opt.id}
                                  onClick={() =>
                                    updateNote(note.id, { color: opt.id })
                                  }
                                  className="flex items-center justify-between text-[13px]"
                                >
                                  <span className="flex items-center gap-2">
                                    <span
                                      className="h-3 w-3 rounded-[999px]"
                                      style={{ backgroundColor: opt.dotVar }}
                                    />
                                    <span>{opt.label}</span>
                                  </span>
                                  {note.color === opt.id && (
                                    <Check className="h-3.5 w-3.5 text-[var(--primary)]" />
                                  )}
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() =>
                                  updateNote(note.id, {
                                    courseLabel: availableCourses[0],
                                  })
                                }
                              >
                                Ligar a uma cadeira
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  updateNote(note.id, {
                                    dateLabel: "27/11/2026",
                                  })
                                }
                              >
                                Definir data
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  updateNote(note.id, { pinned: !note.pinned })
                                }
                              >
                                {note.pinned ? "Desafixar" : "Fixar"}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => deleteNote(note.id)}
                                className="text-[var(--danger)]"
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" />
                                Excluir
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        {(note.pinned || note.courseLabel || note.dateLabel) && (
                          <div className="mb-2.5 flex flex-wrap items-center gap-1">
                            {note.pinned && (
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-[999px] bg-[var(--surface-2)] text-[var(--primary)]">
                                <Pin className="h-3 w-3" />
                              </span>
                            )}
                            {note.courseLabel && (
                              <span className="max-w-[140px] truncate rounded-[999px] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                                {note.courseLabel}
                              </span>
                            )}
                            {note.dateLabel && (
                              <span className="rounded-[999px] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                                {note.dateLabel}
                              </span>
                            )}
                          </div>
                        )}

                        {isEditing ? (
                          <textarea
                            autoFocus
                            value={note.content}
                            onChange={(e) =>
                              updateNote(note.id, { content: e.target.value })
                            }
                            onBlur={() => setEditingId(null)}
                            placeholder="Escreva sua anotação..."
                            className="h-28 w-full resize-none rounded-[10px] bg-[var(--surface-2)] p-2 text-[14px] text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
                          />
                        ) : (
                          <p
                            className={`text-[14px] leading-relaxed ${
                              note.content
                                ? "text-[var(--text)]"
                                : "italic text-[var(--text-muted)]"
                            }`}
                          >
                            {note.content ||
                              "Anotação vazia. Clique duas vezes para escrever."}
                          </p>
                        )}
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {/* Interactive Post-it Stack in Corner */}
                <div className="absolute bottom-5 right-5 z-20 flex flex-col items-end gap-2">
                  <div className="flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1.5 shadow-md">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-label={`Cor da pilha: ${c.label}`}
                        onClick={() => setStackColor(c.id)}
                        className={`h-5 w-5 rounded-[999px] transition-transform ${
                          stackColor === c.id ? "scale-125 ring-2 ring-[var(--ring)]" : ""
                        }`}
                        style={{ backgroundColor: c.dotVar }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleQuickPeel}
                    aria-label="Puxar novo post-it da pilha"
                    className="group relative flex h-24 w-28 flex-col items-center justify-center gap-1 rounded-[14px] bg-[var(--primary)] text-[var(--primary-fg)] shadow-xl transition-transform hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  >
                    <Plus className="h-5 w-5" />
                    <span className="text-[12px] font-semibold">
                      Puxar post-it
                    </span>
                  </button>
                </div>
              </div>
            </main>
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
      </div>
    </TooltipProvider>
  );
}

export default AnotacoesScreen;
