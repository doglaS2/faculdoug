import { gradeCodes } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Calendar,
  Clock,
  FileText,
  GitBranch,
  GraduationCap,
  Home,
  SquareKanban,
  Inbox,
  LibraryBig,
  Monitor,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { motion, MotionConfig, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { deletePushDevice, getPushSettings, sendPushPresence, startSync, subscribePush } from '@/lib/api';
import { greetingLabel } from '@/lib/format';
import { matchCurriculum } from '@/routes/app/grade/grid';
import { browserPushDeps, pushSupport, resyncThisDevice } from '@/lib/push';
import {
  queryKeys,
  useAcademic,
  useChatSpaces,
  useDashboard,
  useGoogleStatus,
  useMailMessages,
  useNotifications,
  usePushConfig,
  usePushDeviceId,
  usePushSettings,
  useRefreshAfterSync,
  useSession,
} from '@/lib/queries';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { triggerWaveThemeChange } from '@/lib/theme-wave';
import { CloudBackdrop, pauseCloudSync, resumeCloudSync } from './CloudBackdrop';
import { LiquidGlassFilters } from './LiquidGlassFilters';
import { bottomNavActiveIndex, matchesNavPath, PAGE_TITLES } from './nav';
import { NotificationBell } from './NotificationBell';
import { NotificationToaster } from './NotificationToaster';
import {
  CLIP_X_SCREENS,
  mainColumnClass,
  screenOf,
  syncButtonText,
  syncToast,
  waveDuration,
  WIDE_DOCK_SCREENS,
  type ScreenId,
} from './screen';
import { useSheetDrag } from './sheet-drag';
import { ShellBanners } from './ShellBanners';
import { SYNC_PILL_COLOR, SyncPill, useSyncLabel } from './SyncPill';

// Moldura de /app (design.md §13.4 itens 3, 4 e 9), com os comportamentos
// de §8.4. As diferenças entre as telas (onda, alternador de tema, coluna, botão Sincronizar) vêm de `screen.ts`.

interface SidebarItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { to: '/app', label: 'Início', Icon: Home, end: true },
  // Quadro de tarefas logo depois de Início (add-task-board D17); Cadeiras continua no trilho.
  { to: '/app/tarefas', label: 'Tarefas', Icon: SquareKanban },
  { to: '/app/cadeiras', label: 'Cadeiras', Icon: GraduationCap },
  // Grade (emenda F5.8): entre Cadeiras e Calendário, como no Detalhe da cadeira e na Grade
  { to: '/app/grade', label: 'Grade', Icon: GitBranch },
  { to: '/app/calendario', label: 'Calendário', Icon: Calendar },
  // Caixa de entrada (change add-google-workspace-integration, design §12.1): logo depois de Calendário.
  { to: '/app/caixa', label: 'Caixa de entrada', Icon: Inbox },
  { to: '/app/horas', label: 'Horas', Icon: Clock },
  { to: '/app/anotacoes', label: 'Anotações', Icon: FileText },
  { to: '/app/biblioteca', label: 'Biblioteca', Icon: LibraryBig },
];
const NOTIFICATIONS_ITEM: SidebarItem = { to: '/app/notificacoes', label: 'Notificações', Icon: Bell };
// Configurações logo abaixo de Notificações, no trilho e na sidebar aberta (emenda F5.9, §13.4 item 12).
const SETTINGS_ITEM: SidebarItem = { to: '/app/configuracoes', label: 'Configurações', Icon: Settings };
// Avisos no celular logo abaixo de Configurações (change add-push-notifications, design §4.4).
const PUSH_ITEM: SidebarItem = { to: '/app/push', label: 'Avisos no celular', Icon: BellRing };
const RAIL_ITEMS: SidebarItem[] = [...SIDEBAR_ITEMS, NOTIFICATIONS_ITEM, SETTINGS_ITEM, PUSH_ITEM];

const BOTTOM_ITEMS: SidebarItem[] = [
  { to: '/app', label: 'Início', Icon: Home, end: true },
  // Tarefas no lugar de Cadeiras, que vai para o "Mais" (add-task-board D17).
  { to: '/app/tarefas', label: 'Tarefas', Icon: SquareKanban },
  { to: '/app/calendario', label: 'Calendário', Icon: Calendar },
  { to: '/app/anotacoes', label: 'Anotações', Icon: FileText },
];

function SidebarLink({
  item,
  badge,
  screen,
  onNavigate,
}: {
  item: SidebarItem;
  badge?: number;
  screen: ScreenId | null;
  onNavigate?: () => void;
}) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      data-sidebar-item={item.to}
      onClick={onNavigate}
      className={({ isActive }) =>
        'sidebar-nav-item focus-ring flex h-10 w-full items-center justify-between rounded-[10px] px-3 text-[14px] font-medium' +
        (isActive ? ' sidebar-nav-active' : '')
      }
      style={({ isActive }) => ({ color: isActive ? 'var(--accent-2)' : 'var(--text-muted)' })}
    >
      <span className="flex min-w-0 items-center gap-3">
        <item.Icon className="h-4 w-4 shrink-0" />
        <span className="shell-drawer-fade truncate">{item.label}</span>
      </span>
      {typeof badge === 'number' && badge > 0 && (
        <span
          data-sidebar-unread
          className={
            'shell-drawer-fade ' +
            (screen && WIDE_DOCK_SCREENS.has(screen)
              ? 'flex h-5 min-w-5 items-center justify-center rounded-[999px] px-1.5 text-[11px] font-semibold'
              : 'inline-flex h-5 min-w-5 items-center justify-center rounded-[999px] px-1.5 text-[12px] font-semibold')
          }
          style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
        >
          {badge}
          <span className="sr-only"> não lidas</span>
        </span>
      )}
    </NavLink>
  );
}

/** Avatar com a inicial, como no `.html`. */
function Avatar({ studentName }: { studentName: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[999px] text-[14px] font-semibold"
      style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
    >
      {studentName.charAt(0).toUpperCase()}
    </span>
  );
}

/** Item do trilho: só o ícone, com o estado ativo do `.html` e o contador de não lidas no canto. */
function RailLink({ item, badge }: { item: SidebarItem; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      // Começa pelo rótulo; com não lidas, segue a contagem do badge (o axe dá label-content-name-mismatch sem ela).
      aria-label={typeof badge === 'number' && badge > 0 ? `${item.label}, ${badge > 99 ? '99+' : badge} não lidas` : item.label}
      title={item.label}
      data-rail-item={item.to}
      className={({ isActive }) =>
        'sidebar-nav-item focus-ring relative flex h-10 w-10 items-center justify-center rounded-[10px]' +
        (isActive ? ' sidebar-nav-active' : '')
      }
      style={({ isActive }) => ({ color: isActive ? 'var(--accent-2)' : 'var(--text-muted)' })}
    >
      <item.Icon className="h-4 w-4 shrink-0" />
      {typeof badge === 'number' && badge > 0 && (
        <span
          data-rail-unread
          aria-hidden="true"
          className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-[999px] px-1 text-[11px] font-semibold"
          style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
        >
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </NavLink>
  );
}

/**
 * Sidebar recolhível (design.md §13.4 item 12), só a partir de 1024 px. Fechada, é um trilho fixo de 72 px que não
 * rola com a página; aberta, a sidebar de 248 px do `.html` aparece por cima do conteúdo, com o resto do app
 * desfocado. O Dialog do Radix dá o `Esc`, o clique fora, o foco preso e a volta do foco ao botão. Trilho, botões
 * de abrir e fechar e camada de desfoque não existem nos `.html`: usam as classes de vidro e de item dos `.html`.
 */
function Sidebar({
  studentName,
  lastSyncedLabel,
  unread,
  screen,
  path,
}: {
  studentName: string;
  lastSyncedLabel: string;
  unread: number;
  screen: ScreenId | null;
  path: string;
}) {
  const [open, setOpen] = useState(false);
  const [backdropMounted, setBackdropMounted] = useState(false);
  const firstItem = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const pausedRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    if (next) {
      if (!pausedRef.current) {
        pausedRef.current = true;
        pauseCloudSync();
      }
      setBackdropMounted(true);
      setOpen(true);
    } else {
      setOpen(false);
      closeTimer.current = setTimeout(() => {
        setBackdropMounted(false);
        if (pausedRef.current) {
          pausedRef.current = false;
          resumeCloudSync();
        }
      }, 240);
    }
  };

  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (pausedRef.current) {
        pausedRef.current = false;
        resumeCloudSync();
      }
    };
  }, []);

  // Navegar fecha (inclusive pelo histórico ou por um link fora da sidebar).
  useEffect(() => {
    handleOpenChange(false);
  }, [path]);
  const close = () => handleOpenChange(false);
  // Abaixo de 1024 px a sidebar não existe: se a janela encolher com ela aberta, fecha (senão a camada e o foco
  // preso ficariam sobre o app sem a sidebar visível).
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => {
      if (!mq.matches) handleOpenChange(false);
    };
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [open]);

  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !drawerRef.current) return;
    const focusables = [...drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange} modal={false}>
      <aside
        data-shell-sidebar
        data-shell-rail
        aria-label="Navegação principal"
        className="glass-sidebar hidden lg:flex sticky top-0 h-[100dvh] w-[72px] shrink-0 flex-col gap-6 self-start px-4 py-6"
      >
        <DialogPrimitive.Trigger asChild>
          <button
            ref={openBtnRef}
            type="button"
            data-sidebar-open
            aria-label="Abrir menu"
            title="Abrir menu"
            aria-expanded={open}
            className="sidebar-nav-item focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </DialogPrimitive.Trigger>
        <span title={studentName} className="flex h-10 w-10 shrink-0 items-center justify-center">
          <Avatar studentName={studentName} />
        </span>
        <nav aria-label="Menu" className="flex flex-col gap-1">
          {RAIL_ITEMS.map((item) => (
            <RailLink key={item.to} item={item} badge={item.to === NOTIFICATIONS_ITEM.to ? unread : undefined} />
          ))}
        </nav>
      </aside>

      <DialogPrimitive.Portal>
        {backdropMounted ? (
          <div
            data-sidebar-backdrop
            data-state={open ? 'open' : 'closed'}
            aria-hidden="true"
            onClick={close}
            className="shell-backdrop fixed inset-y-0 left-[72px] right-0 z-50 hidden lg:block"
            style={{
              backgroundColor: 'rgba(4, 11, 36, 0.36)',
            }}
          />
        ) : null}
        <DialogPrimitive.Content
          ref={drawerRef}
          data-shell-drawer
          aria-describedby={undefined}
          onKeyDown={trapTab}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            firstItem.current?.querySelector<HTMLElement>('[data-sidebar-item]')?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            openBtnRef.current?.focus({ preventScroll: true });
          }}
          className="glass-sidebar shell-drawer fixed inset-y-0 left-0 z-[60] hidden lg:flex h-[100dvh] w-[248px] overflow-hidden outline-none"
          style={{ color: 'var(--text)' }}
        >
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          <div
            data-state={open ? 'open' : 'closed'}
            className="shell-drawer-inner flex h-full w-[248px] shrink-0 flex-col gap-6 px-4 py-6"
          >
            <div className="flex h-10 items-center gap-3">
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  data-sidebar-close
                  aria-label="Fechar menu"
                  title="Fechar menu"
                  className="sidebar-nav-item focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </DialogPrimitive.Close>
              <span className="shell-drawer-fade truncate text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Menu
              </span>
            </div>

            <div className="flex h-10 items-center gap-3">
              <Avatar studentName={studentName} />
              <div className="shell-drawer-fade min-w-0 flex-1">
                <p data-sidebar-name className="truncate text-[14px] font-semibold leading-tight" style={{ color: 'var(--text)' }}>
                  {studentName}
                </p>
                <p className="truncate text-[12px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                  {lastSyncedLabel}
                </p>
              </div>
            </div>

            <nav className="flex flex-col gap-1" ref={firstItem}>
              {RAIL_ITEMS.map((item) => (
                <SidebarLink
                  key={item.to}
                  item={item}
                  screen={screen}
                  badge={item.to === NOTIFICATIONS_ITEM.to ? unread : undefined}
                  onNavigate={close}
                />
              ))}
            </nav>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const THEME_OPTIONS: { id: ThemeChoice; label: string; shortLabel: string; Icon: LucideIcon }[] = [
  { id: 'light', label: 'Tema claro', shortLabel: 'Claro', Icon: Sun },
  { id: 'dark', label: 'Tema escuro', shortLabel: 'Escuro', Icon: Moon },
  // §8.4 exige a terceira opção; os `.html` só têm claro e escuro.
  { id: 'system', label: 'Tema do sistema', shortLabel: 'Sistema', Icon: Monitor },
];

/** Dispara sincronização manual com feedback de carregamento e toast da tela atual. */
function useSyncAction(screen: ScreenId | null) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const trigger = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await startSync();
      toast(syncToast(screen));
    } catch {
      toast('Não foi possível sincronizar agora.');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
    }
  };
  return { busy, trigger };
}

/** Alternador de tema (desktop/tablet): um ponto `.theme-slider-dot` desliza 34 px por opção, como nos `.html`. */
function ThemeToggle({ screen }: { screen: ScreenId | null }) {
  const { choice, setChoice } = useTheme();
  const reduced = useReducedMotion();
  const index = THEME_OPTIONS.findIndex((o) => o.id === choice);
  return (
    <div
      role="group"
      aria-label="Alternar tema"
      data-theme-toggle
      className="meta-glass-control relative hidden sm:inline-flex items-center gap-0.5 rounded-[999px] p-1"
    >
      <span className="theme-slider-dot" aria-hidden="true" style={{ transform: `translate3d(${index * 34}px, 0, 0)` }} />
      {THEME_OPTIONS.map((opt) => {
        const active = choice === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-label={opt.label}
            title={opt.label}
            aria-pressed={active}
            data-theme-option={opt.id}
            onClick={(e) => triggerWaveThemeChange(e, () => setChoice(opt.id), reduced, waveDuration(screen))}
            className="focus-ring relative z-10 flex h-8 w-8 items-center justify-center rounded-[999px]"
            // grupo próprio na onda do tema, acima do ponto que desliza (globals.css, .theme-slider-dot)
            style={{ color: active ? 'var(--accent-2)' : 'var(--text-muted)', viewTransitionName: `theme-option-${opt.id}` }}
          >
            <opt.Icon className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}

function SyncButton({
  screen,
  lastSyncedLabel,
  className = '',
}: {
  screen: ScreenId | null;
  lastSyncedLabel: string;
  className?: string;
}) {
  const { busy, trigger } = useSyncAction(screen);
  const { state } = useSyncLabel();
  const { label, title } = syncButtonText(screen, lastSyncedLabel);
  const spinning = busy || state === 'running';
  return (
    <button
      type="button"
      data-sync-button
      disabled={busy}
      aria-label={label}
      title={title}
      onClick={() => void trigger()}
      className={`meta-glass-control focus-ring relative flex h-11 w-11 items-center justify-center rounded-[999px] transition-transform active:scale-95 sm:h-10 sm:w-10 ${className}`}
      style={{ color: 'var(--text)' }}
    >
      <RefreshCw className={`h-4 w-4 ${spinning ? 'animate-spin' : ''}`} />
      {(state === 'error' || state === 'warning') && (
        <span
          aria-hidden="true"
          className="sm:hidden absolute right-1 top-1 h-2 w-2 rounded-[999px]"
          style={{ backgroundColor: SYNC_PILL_COLOR[state] }}
        />
      )}
    </button>
  );
}

/** Linha viva de status e sincronização no cabeçalho mobile do Início (substitui subtítulo estático + botões soltos). */
function MobileHomeSyncTrigger({ screen }: { screen: ScreenId | null }) {
  const { state, label } = useSyncLabel();
  const { busy, trigger } = useSyncAction(screen);
  const spinning = busy || state === 'running';
  const compactLabel = label
    .replace(/\bminutos?\b/, 'min')
    .replace(/\bsegundos?\b/, 'seg')
    .replace(/\bhoras?\b/, 'h');
  return (
    <button
      type="button"
      data-mobile-sync-trigger
      disabled={busy}
      aria-label={`${compactLabel}. Sincronizar`}
      onClick={() => void trigger()}
      className="focus-ring sm:hidden -ml-2 mt-0.5 inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-[999px] px-2 py-2 text-left text-[12px] font-medium transition-transform active:scale-[0.97]"
      style={{ color: state === 'error' || state === 'warning' ? SYNC_PILL_COLOR[state] : 'var(--text-muted)' }}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-[999px] ${spinning ? 'animate-pulse' : ''}`}
        style={{ backgroundColor: SYNC_PILL_COLOR[state] }}
      />
      <span className="truncate">{compactLabel}</span>
      <RefreshCw className={`h-3 w-3 shrink-0 opacity-75 ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
    </button>
  );
}

function Topbar({
  screen,
  title,
  greeting,
  lastSyncedLabel,
  gradeReady,
  courseLabel,
}: {
  screen: ScreenId | null;
  title: string;
  greeting: string | null;
  lastSyncedLabel: string;
  /** A Grade tem caixas: só então o selo e a dica aparecem (design §6.6 de add-multi-course-curricula). */
  gradeReady: boolean;
  courseLabel: string | null;
}) {
  if (screen === 'inicio') {
    // Início: saudação no desktop; no mobile (<640px), cabeçalho limpo em 1 linha com status tocável + sino.
    return (
      <header className="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-3 px-4 pt-5 pb-1 sm:flex-wrap sm:gap-4 sm:pt-6 sm:pb-2 lg:px-8">
        <div className="min-w-0">
          <h1 data-greeting className="truncate text-[22px] font-semibold leading-tight tracking-[-0.025em] sm:text-[26px]">
            {greeting}
          </h1>
          <p className="hidden text-[13px] sm:block" style={{ color: 'var(--text-muted)' }}>
            Resumo completo do seu semestre · GURI + Moodle
          </p>
          <MobileHomeSyncTrigger screen={screen} />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SyncPill variant="inicio" />
          <ThemeToggle screen={screen} />
          <SyncButton screen={screen} lastSyncedLabel={lastSyncedLabel} className="hidden sm:flex" />
          <NotificationBell />
        </div>
      </header>
    );
  }
  return (
    <header
      className={`flex h-16 items-center justify-between ${greeting || screen === 'cadeira-detalhe' || screen === 'grade' ? 'sm:justify-between' : 'sm:justify-end'} gap-3 px-4 pt-2 lg:px-8`}
    >
      {screen === 'cadeira-detalhe' ? (
        // Detalhe da cadeira: botão de volta no lugar do título (o h1 fica no card da cadeira)
        <Link
          to="/app/cadeiras"
          data-back-courses
          className="glass-surface focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-[999px] px-4 text-[13px] font-medium transition-opacity hover:opacity-85 sm:h-9 sm:min-h-0 sm:px-3.5"
          style={{ color: 'var(--text-muted)' }}
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Cadeiras</span>
        </Link>
      ) : screen === 'grade' ? (
        <>
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.025em] sm:sr-only">Grade Curricular</h1>
          {gradeReady && (
            <div className="hidden sm:flex items-center gap-2.5">
              {courseLabel !== null && (
                <span
                  data-course-badge
                  className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  {courseLabel}
                </span>
              )}
              <span data-grade-hint className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Clique em uma cadeira para ver requisitos e o que ela tranca.
              </span>
            </div>
          )}
        </>
      ) : greeting ? (
        <h1 data-greeting className="text-[22px] sm:text-[24px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
          {greeting}
        </h1>
      ) : (
        <h1 className="truncate text-[22px] font-semibold tracking-[-0.025em] sm:sr-only" style={{ color: 'var(--text)' }}>
          {title}
        </h1>
      )}

      <div className={`${screen === 'grade' ? 'ml-auto ' : ''}flex items-center gap-2`}>
        <SyncPill />
        <ThemeToggle screen={screen} />
        <SyncButton screen={screen} lastSyncedLabel={lastSyncedLabel} className="hidden sm:flex" />
        <NotificationBell />
      </div>
    </header>
  );
}

function BottomItem({
  item,
  index,
  reduced,
  onHover,
}: {
  item: SidebarItem;
  index: number;
  reduced: boolean | null;
  onHover: (index: number | null) => void;
}) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      data-bottom-item
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') onHover(index);
      }}
      className={({ isActive }) =>
        `bottom-nav-item focus-ring relative z-10 flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-[999px] text-[11px] leading-none tracking-[-0.01em] select-none ${
          isActive ? 'font-semibold' : 'font-medium'
        }`
      }
      style={({ isActive }) => ({ color: isActive ? 'var(--accent-2)' : 'var(--text)' })}
    >
      {({ isActive }) => (
        <>
          <motion.span
            aria-hidden="true"
            className="flex items-center justify-center"
            animate={reduced ? undefined : { y: isActive ? -1 : 0, scale: isActive ? 1.08 : 1 }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
          >
            <item.Icon className="h-[17px] w-[17px]" strokeWidth={isActive ? 2.2 : 1.85} />
          </motion.span>
          <span>{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

/**
 * Seções do painel "Mais" (variante D, docs/designs/inbox/mais-opcoes.html), na ordem do bento de 3 colunas.
 * `span` é quantas colunas o bloco ocupa; `row` põe ícone e rótulo lado a lado. A Caixa de entrada é o destaque.
 */
const MORE_ITEMS: { to: string; label: string; Icon: LucideIcon; id: string; span: 1 | 2 | 3; row?: boolean }[] = [
  { to: '/app/caixa', label: 'Caixa de entrada', Icon: Inbox, id: 'caixa', span: 2 },
  { to: '/app/notificacoes', label: 'Notificações', Icon: Bell, id: 'notificacoes', span: 1 },
  { to: '/app/grade', label: 'Grade', Icon: GitBranch, id: 'grade', span: 1 },
  { to: '/app/horas', label: 'Horas', Icon: Clock, id: 'horas', span: 1 },
  { to: '/app/biblioteca', label: 'Biblioteca', Icon: LibraryBig, id: 'biblioteca', span: 1 },
  // Cadeiras saiu da barra de baixo (add-task-board D17): logo antes de Configurações.
  { to: '/app/cadeiras', label: 'Cadeiras', Icon: GraduationCap, id: 'cadeiras', span: 3, row: true },
  { to: '/app/configuracoes', label: 'Configurações', Icon: Settings, id: 'configuracoes', span: 3, row: true },
  // Avisos no celular logo abaixo de Configurações (change add-push-notifications, design §4.4).
  { to: '/app/push', label: 'Avisos no celular', Icon: BellRing, id: 'push', span: 3, row: true },
];

const SPAN_CLASS = { 1: '', 2: 'col-span-2', 3: 'col-span-3' } as const;

/** Conversas do Chat esperando (com mensagem não vista) e e-mails não lidos; `null` sem Google ou sem permissão. */
function useInboxCounts(open: boolean): { chats: number | null; mails: number | null } {
  const { data: status } = useGoogleStatus();
  const mailAllowed = status?.connected === true && status.grantedFeatures.includes('email');
  const chatAllowed = status?.connected === true && status.grantedFeatures.includes('chat');
  // Mesma chave da lista sem filtro da aba E-mail: `counts` ignora os filtros.
  const { data: mail } = useMailMessages({}, open && mailAllowed);
  const { data: spaces } = useChatSpaces(open && chatAllowed);
  return {
    chats: chatAllowed && spaces ? spaces.filter((s) => s.unseenCount > 0).length : null,
    mails: mailAllowed && mail ? mail.counts.naoLidas : null,
  };
}

/** Bloco "Modo escuro": interruptor claro/escuro e o botão Automático (segue o sistema). */
function MoreThemeBlock({ screen }: { screen: ScreenId | null }) {
  const { choice, resolved, setChoice } = useTheme();
  const reduced = useReducedMotion();
  const dark = resolved === 'dark';
  const auto = choice === 'system';
  return (
    <div
      role="group"
      aria-labelledby="more-theme-label"
      data-more-theme-toggle
      className="col-span-3 flex min-h-[60px] items-center gap-2.5 rounded-[18px] py-2 pr-2 pl-3"
      style={{ backgroundColor: 'var(--surface-2)', boxShadow: 'var(--surface-inset-ring)' }}
    >
      <Moon className="h-5 w-5 shrink-0" style={{ color: 'var(--accent-2)' }} aria-hidden="true" />
      <span id="more-theme-label" className="min-w-0 flex-1 text-[13px] leading-tight font-semibold tracking-[-0.01em]">
        Modo escuro
        <small className="mt-0.5 block text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
          {auto ? 'Segue o sistema' : dark ? 'Ligado' : 'Desligado'}
        </small>
      </span>
      <button
        type="button"
        aria-pressed={auto}
        data-more-theme-option="system"
        onClick={(e) => triggerWaveThemeChange(e, () => setChoice(auto ? resolved : 'system'), reduced, waveDuration(screen))}
        className="focus-ring min-h-[44px] rounded-[999px] px-3 text-[12.5px] font-semibold"
        style={
          auto
            ? { backgroundColor: 'var(--surface)', color: 'var(--accent-2)', boxShadow: '0 0 0 1px var(--border)' }
            : { color: 'var(--text-muted)', boxShadow: 'inset 0 0 0 1px var(--border)' }
        }
      >
        Automático
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={dark}
        aria-label="Modo escuro"
        data-more-theme-option={dark ? 'dark' : 'light'}
        onClick={(e) => triggerWaveThemeChange(e, () => setChoice(dark ? 'light' : 'dark'), reduced, waveDuration(screen))}
        className="more-switch focus-ring relative h-11 w-[76px] shrink-0 rounded-[999px]"
        style={{ backgroundColor: 'var(--surface)', boxShadow: 'inset 0 0 0 1px var(--border)' }}
      >
        <Sun className="absolute top-[13px] left-[11px] h-[18px] w-[18px]" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        <Moon className="absolute top-[13px] right-[11px] h-[18px] w-[18px]" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        <span
          aria-hidden="true"
          className="more-switch-knob absolute top-1 left-1 flex h-9 w-9 items-center justify-center rounded-[999px]"
          style={dark ? { backgroundColor: 'var(--accent-2)', color: 'var(--bg)' } : { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          {dark ? <Moon className="h-[18px] w-[18px]" /> : <Sun className="h-[18px] w-[18px]" />}
        </span>
      </button>
    </div>
  );
}

/**
 * Painel "Mais" do celular: cartão que cresce de dentro do slot Mais (globals.css, `.more-panel`), com a barra
 * de baixo ainda à vista. Sem X: a alça fecha, e arrastar pela alça ou pelo cabeçalho, tocar fora e Esc também.
 */
function MorePanel({
  open,
  unread,
  path,
  screen,
  onNavigate,
  onClose,
}: {
  open: boolean;
  unread: number;
  path: string;
  screen: ScreenId | null;
  onNavigate: (to: string) => void;
  onClose: () => void;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  useSheetDrag({ node: panel, overlayRef, onDismiss: onClose });
  const { state: syncState, label: syncLabel, detail: syncDetail } = useSyncLabel();
  const { busy: syncBusy, trigger: triggerSync } = useSyncAction(screen);
  const syncSpinning = syncBusy || syncState === 'running';
  const { chats, mails } = useInboxCounts(open);
  const hasCounts = chats !== null || mails !== null;
  const inboxLabel = [
    'Caixa de entrada',
    chats !== null ? `${chats} ${chats === 1 ? 'conversa esperando' : 'conversas esperando'}` : null,
    mails !== null ? `${mails} ${mails === 1 ? 'e-mail não lido' : 'e-mails não lidos'}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        ref={overlayRef}
        className="more-scrim fixed inset-0 z-[29] lg:hidden"
        style={{ backgroundColor: 'var(--scrim)', opacity: 0.55 }}
      />
      <DialogPrimitive.Content
        ref={setPanel}
        data-more-panel
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          panel?.querySelector<HTMLElement>('[data-more-item]')?.focus();
        }}
        className="more-panel fixed inset-x-3 z-[31] mx-auto max-w-[366px] rounded-[28px] px-3.5 pb-3.5 outline-none lg:hidden"
        style={{
          bottom: 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 76px)',
          backgroundColor: 'var(--surface)',
          color: 'var(--text)',
          boxShadow: '0 24px 60px -12px rgba(4, 11, 36, 0.45), 0 0 0 1px var(--border)',
        }}
      >
        <DialogPrimitive.Close
          data-sheet-handle
          data-sheet-drag
          aria-label="Fechar"
          className="focus-ring mx-auto flex h-7 w-[88px] cursor-grab items-center justify-center rounded-[999px] py-2 before:absolute before:inset-x-0 before:-top-2 before:h-11"
        >
          <span aria-hidden="true" className="h-[5px] w-9 rounded-[999px]" style={{ backgroundColor: 'var(--border)' }} />
        </DialogPrimitive.Close>
        <div data-sheet-drag className="flex items-center justify-between gap-3 px-1 pb-3.5">
          <div className="min-w-0">
            <DialogPrimitive.Title className="text-[26px] leading-none font-semibold tracking-[-0.03em]">Mais</DialogPrimitive.Title>
            <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-[999px] ${syncSpinning ? 'animate-pulse' : ''}`}
                style={{ backgroundColor: SYNC_PILL_COLOR[syncState] }}
              />
              <span
                className="truncate"
                style={syncState === 'error' || syncState === 'warning' ? { color: SYNC_PILL_COLOR[syncState], fontWeight: 600 } : undefined}
              >
                {syncLabel}
              </span>
            </p>
            {(syncState === 'error' || syncState === 'warning') && syncDetail ? (
              <p data-more-sync-detail className="mt-0.5 pl-3.5 text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                {syncDetail}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            data-more-sync-button
            aria-label="Sincronizar"
            disabled={syncBusy}
            onClick={() => void triggerSync()}
            className="focus-ring inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[999px] transition-transform active:scale-95 motion-reduce:transition-none"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)', boxShadow: 'inset 0 0 0 2px var(--accent-2)' }}
          >
            <RefreshCw className={`h-5 w-5 ${syncSpinning ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Outras seções" className="grid grid-cols-3 gap-2">
          {MORE_ITEMS.map((item) => {
            const active = matchesNavPath(path, item.to);
            const inbox = item.id === 'caixa';
            const notif = item.id === 'notificacoes';
            return (
              <button
                key={item.id}
                type="button"
                data-more-item={item.id}
                aria-current={active ? 'page' : undefined}
                aria-label={inbox ? inboxLabel : notif && unread > 0 ? `Notificações, ${unread} não lidas` : undefined}
                onClick={() => onNavigate(item.to)}
                className={`focus-ring relative flex min-h-[84px] rounded-[18px] p-3 text-left text-[13px] leading-[1.15] font-semibold tracking-[-0.01em] transition-transform active:scale-[0.97] motion-reduce:transition-none ${
                  item.row ? 'min-h-[56px] flex-row items-center gap-3' : 'flex-col items-start justify-between gap-2.5'
                } ${SPAN_CLASS[item.span]}`}
                style={
                  inbox
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
                    : {
                        backgroundColor: 'var(--surface-2)',
                        boxShadow: active ? 'inset 0 0 0 2px var(--accent-2)' : 'var(--surface-inset-ring)',
                        color: 'var(--text)',
                      }
                }
              >
                {inbox ? (
                  <>
                    <span className="flex items-center gap-2 text-[14px]">
                      <item.Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                      {item.label}
                    </span>
                    {hasCounts ? (
                      <span aria-hidden="true" className="flex gap-4">
                        {chats !== null ? (
                          <span className="flex flex-col gap-1">
                            <b className="text-[26px] leading-[0.9] font-bold tracking-[-0.03em] tabular-nums">{chats}</b>
                            <span className="text-[11.5px] font-medium opacity-85">{chats === 1 ? 'conversa esperando' : 'conversas esperando'}</span>
                          </span>
                        ) : null}
                        {mails !== null ? (
                          <span className="flex flex-col gap-1">
                            <b className="text-[26px] leading-[0.9] font-bold tracking-[-0.03em] tabular-nums">{mails}</b>
                            <span className="text-[11.5px] font-medium opacity-85">{mails === 1 ? 'e-mail não lido' : 'e-mails não lidos'}</span>
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <item.Icon className="h-5 w-5 shrink-0" style={{ color: 'var(--accent-2)' }} aria-hidden="true" />
                    <span>{item.label}</span>
                    {notif && unread > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-2.5 right-2.5 inline-flex h-5 min-w-5 items-center justify-center rounded-[999px] px-1.5 text-[11px] font-semibold tabular-nums"
                        style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                      >
                        {unread}
                      </span>
                    ) : null}
                  </>
                )}
              </button>
            );
          })}
          <MoreThemeBlock screen={screen} />
        </nav>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}


function BottomNav({ unread, path, screen }: { unread: number; path: string; screen: ScreenId | null }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const activeIndex = bottomNavActiveIndex(path);
  const hasActive = activeIndex >= 0;
  const moreIndex = BOTTOM_ITEMS.length;
  const moreActive = activeIndex === moreIndex;

  const prevActiveRef = useRef(activeIndex);
  const targetIndex = useMotionValue(hasActive ? activeIndex : 0);
  const smoothIndex = useSpring(targetIndex, { stiffness: 420, damping: 31, mass: 0.82 });
  const velocity = useVelocity(smoothIndex);
  const indicatorX = useTransform(smoothIndex, (v) => `${v * 100}%`);
  const indicatorScaleX = useTransform(velocity, [-22, 0, 22], [1.11, 1, 1.11]);
  const indicatorScaleY = useTransform(velocity, [-22, 0, 22], [0.93, 1, 0.93]);
  const sheenX = useTransform(velocity, [-20, 0, 20], [-14, 0, 14]);

  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = activeIndex;
    if (activeIndex < 0) return;
    if (reduced || prev < 0) {
      targetIndex.jump(activeIndex);
      smoothIndex.jump(activeIndex);
    } else {
      targetIndex.set(activeIndex);
    }
  }, [activeIndex, reduced, smoothIndex, targetIndex]);

  const showHoverPill = hoveredIndex !== null && hoveredIndex !== activeIndex;
  const go = (to: string) => {
    setMoreOpen(false);
    void navigate(to);
  };
  return (
    <div
      className="flex lg:hidden fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 justify-center px-3 pointer-events-none"
      data-shell-bottom-nav
    >
      <nav
        aria-label="Navegação inferior"
        onPointerLeave={() => setHoveredIndex(null)}
        className="meta-glass-pill pointer-events-auto relative grid h-[64px] w-full max-w-[366px] grid-cols-5 items-center rounded-[999px] p-1.5"
      >
        <span
          aria-hidden="true"
          data-bottom-hover-pill
          className="bottom-nav-hover-pill pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 z-0 w-[calc((100%-12px)/5)] rounded-[999px]"
          style={{
            opacity: showHoverPill ? 1 : 0,
            transform: `translate3d(${(hoveredIndex ?? 0) * 100}%, 0, 0)`,
          }}
        />
        <motion.span
          aria-hidden="true"
          data-bottom-active-pill
          className="pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 z-[1] w-[calc((100%-12px)/5)]"
          style={{ x: indicatorX }}
          animate={{ opacity: hasActive ? 1 : 0, scale: hasActive ? 1 : 0.92 }}
          transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.span
            className="bottom-nav-active-pill relative block h-full w-full overflow-hidden rounded-[999px]"
            style={reduced ? undefined : { scaleX: indicatorScaleX, scaleY: indicatorScaleY }}
          >
            <motion.span
              className="bottom-nav-sheen pointer-events-none absolute inset-0 rounded-[999px]"
              style={reduced ? undefined : { x: sheenX }}
            />
          </motion.span>
        </motion.span>
        {BOTTOM_ITEMS.map((item, idx) => (
          <BottomItem key={item.to} item={item} index={idx} reduced={reduced} onHover={setHoveredIndex} />
        ))}
        <DialogPrimitive.Root open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogPrimitive.Trigger asChild>
            <button
              type="button"
              data-bottom-item
              aria-expanded={moreOpen}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setHoveredIndex(moreIndex);
              }}
              className={`bottom-nav-item focus-ring relative z-10 flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-[999px] text-[11px] leading-none tracking-[-0.01em] select-none ${
                moreActive ? 'font-semibold' : 'font-medium'
              }${moreOpen && !moreActive ? ' bottom-nav-more-open' : ''}`}
              style={{ color: moreActive ? 'var(--accent-2)' : 'var(--text)' }}
            >
              <motion.span
                aria-hidden="true"
                className="flex items-center justify-center"
                animate={reduced ? undefined : { y: moreActive ? -1 : 0, scale: moreActive || moreOpen ? 1.08 : 1 }}
                transition={{ type: 'spring', stiffness: 520, damping: 26 }}
              >
                <MoreHorizontal className="h-[17px] w-[17px]" strokeWidth={moreActive ? 2.2 : 1.85} />
              </motion.span>
              <span>Mais</span>
            </button>
          </DialogPrimitive.Trigger>
          <MorePanel open={moreOpen} unread={unread} path={path} screen={screen} onNavigate={go} onClose={() => setMoreOpen(false)} />
        </DialogPrimitive.Root>
      </nav>
    </div>
  );
}

/** Presença do app visível a cada 60 s (add-push-notifications §8.6). */
const PRESENCE_MS = 60_000;

/** Caminho que o service worker pode pedir: da própria origem e começando com /app ou /login (§10.3). */
function isAppPath(url: unknown): url is string {
  return typeof url === 'string' && /^\/(?:app|login)(?:[/?#]|$)/.test(url);
}

/**
 * Push no shell (add-push-notifications §4.4, §8.6 e §10.2): ressincroniza o aparelho uma vez por carga, envia a
 * presença só com este aparelho inscrito e mensagens diretas ligadas, e navega quando o service worker pede.
 */
function usePushShell(matricula: string | null): void {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const config = usePushConfig();
  const enabled = config.data?.enabled === true && pushSupport() === 'supported';
  const publicKey = config.data?.publicKey ?? null;
  // Ressincroniza antes de ler o id: a query do id só liga depois, e as preferências só com o aparelho inscrito.
  const [resynced, setResynced] = useState(false);
  const deviceId = usePushDeviceId(enabled && resynced).data ?? null;
  const settings = usePushSettings(enabled && deviceId !== null);

  useEffect(() => {
    if (!enabled || publicKey === null || matricula === null) return;
    let cancelled = false;
    const cachedSettings = () => qc.fetchQuery({ queryKey: queryKeys.pushSettings, queryFn: getPushSettings, staleTime: 30_000 });
    void (async () => {
      const outcome = await resyncThisDevice(publicKey, matricula, { ...browserPushDeps(), api: { subscribe: subscribePush, remove: deletePushDevice, settings: cachedSettings } }).catch(
        () => 'none' as const,
      );
      if (cancelled) return;
      // `resent` e `none` não mudam o id nem a lista: nada a reler.
      if (outcome !== 'none' && outcome !== 'resent') {
        await qc.invalidateQueries({ queryKey: queryKeys.pushDevice });
        if (outcome !== 'unsubscribed') await qc.invalidateQueries({ queryKey: queryKeys.pushSettings });
      }
      setResynced(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, publicKey, matricula, qc]);

  const present = enabled && deviceId !== null && settings.data?.devices.some((d) => d.id === deviceId) === true && settings.data.prefs.types.chat_dm;
  useEffect(() => {
    if (!present) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const ping = () => void sendPushPresence().catch(() => undefined);
    const sync = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
      if (document.visibilityState !== 'visible') return;
      ping();
      timer = setInterval(ping, PRESENCE_MS);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      if (timer !== null) clearInterval(timer);
    };
  }, [present]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent<unknown>) => {
      const data = e.data as { type?: unknown; url?: unknown } | null;
      if (data?.type === 'faculdoug:navigate' && isAppPath(data.url)) void navigate(data.url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
}

/** Shell de `/app/*`. */
export function AppShell() {
  const { pathname } = useLocation();
  useRefreshAfterSync();
  const { data: unreadList } = useNotifications(true);
  const { data: session } = useSession();
  usePushShell(session?.authenticated ? (session.username ?? null) : null);
  const { label: lastSyncedLabel } = useSyncLabel();
  const path = pathname.replace(/\/+$/, '') || '/app';
  const screen = screenOf(path);
  const isHome = screen === 'inicio';
  const { data: dashboard } = useDashboard({ enabled: isHome });
  // Selo do curso e dica da Grade (design §6.6 de add-multi-course-curricula): só com a grade montada.
  const academic = useAcademic({ enabled: screen === 'grade' });
  const { gradeReady, courseLabel } = useMemo(() => {
    const ready = gradeCodes(academic.data?.components ?? []).length > 0;
    return {
      gradeReady: ready,
      courseLabel: ready
        ? (matchCurriculum(academic.data)?.curriculum.displayName ?? academic.data?.course?.name.trim() ?? null)
        : null,
    };
  }, [academic.data]);
  const title = PAGE_TITLES[path] ?? (path.startsWith('/app/cadeiras/') ? 'Cadeiras' : 'faculdoug');
  const unread = unreadList?.length ?? 0;
  const firstName = dashboard?.firstName ?? null;
  const greeting = isHome ? (firstName ? `${greetingLabel()}, ${firstName}` : `${greetingLabel()}!`) : null;
  const studentName = session?.firstName ?? 'faculdoug';

  // Os pop-ups (Radix) vão para o <body>, fora do contêiner da rota: o `data-screen` também fica nele, para os
  // overrides de design-screens.css valerem dentro deles.
  useEffect(() => {
    if (screen) document.body.dataset.screen = screen;
    else delete document.body.dataset.screen;
    // Rota sem design: as regras de desempenho do Início (screen-fallback.css) valem também nos pop-ups.
    if (screen) delete document.body.dataset.screenFallback;
    else document.body.dataset.screenFallback = '';
    return () => {
      delete document.body.dataset.screen;
      delete document.body.dataset.screenFallback;
    };
  }, [screen]);

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={160}>
        <div
          data-screen={screen ?? undefined}
          data-screen-fallback={screen ? undefined : ''}
          className={`relative min-h-screen ${screen && CLIP_X_SCREENS.has(screen) ? 'overflow-x-clip' : 'overflow-clip'} antialiased`}
          style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
        >
          <LiquidGlassFilters variant={screen && WIDE_DOCK_SCREENS.has(screen) ? 'configuracoes' : 'default'} />
          {/* Fundo em todas as rotas /app/* (emenda F5.9, §13.4 item 9). */}
          <CloudBackdrop key="klein-lime-global" />

          <div className="relative z-10 flex min-h-screen">
            <Sidebar studentName={studentName} lastSyncedLabel={lastSyncedLabel} unread={unread} screen={screen} path={path} />

            <div className={mainColumnClass(screen)}>
              <ShellBanners />
              <Topbar
                screen={screen}
                title={title}
                greeting={greeting}
                lastSyncedLabel={lastSyncedLabel}
                gradeReady={gradeReady}
                courseLabel={courseLabel}
              />
              <Outlet />
              <BottomNav unread={unread} path={path} screen={screen} />
            </div>
          </div>
        </div>
        <Toaster />
        <NotificationToaster />
      </TooltipProvider>
    </MotionConfig>
  );
}
