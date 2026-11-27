import { useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, MoreHorizontal, RefreshCw, Sun } from 'lucide-react';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { startSync } from '@/lib/api';
import { greetingLabel } from '@/lib/format';
import { queryKeys, useDashboard, useNotifications, useRefreshAfterSync, useSession } from '@/lib/queries';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { triggerWaveThemeChange } from '@/lib/theme-wave';
import { Glass } from './Glass';
import { BOTTOM_NAV, HOURS_NAV, MAIN_NAV, NOTES_NAV, NOTIFICATIONS_NAV, PAGE_TITLES, SETTINGS_NAV, type NavItem } from './nav';
import { NotificationBell } from './NotificationBell';
import { NotificationToaster } from './NotificationToaster';
import { ShellBanners } from './ShellBanners';
import { SyncPill, useSyncLabel } from './SyncPill';

// Moldura de /app portada dos designs (docs/designs/*Screen.tsx; design.md §13.4 item 3), com os
// comportamentos de §8.4. A variante comum a Cadeiras, Calendário, Horas e Anotações é a base; o Início só
// troca o título oculto pela saudação visível.

function SidebarLink({ item, badge }: { item: NavItem; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        `flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
          isActive
            ? 'bg-[var(--accent)] text-[var(--accent-2)] shadow-sm ring-1 ring-[var(--border)]'
            : 'text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] hover:shadow-xs'
        }`
      }
    >
      <span className="flex items-center gap-3">
        <item.Icon className="h-4 w-4 shrink-0" />
        <span>{item.label}</span>
      </span>
      {typeof badge === 'number' && badge > 0 && (
        <span
          data-sidebar-unread
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[999px] bg-[var(--danger)] px-1.5 text-[12px] font-semibold tabular-nums text-[var(--primary-fg)]"
        >
          {badge}
          <span className="sr-only"> não lidas</span>
        </span>
      )}
    </NavLink>
  );
}

function Sidebar({ studentName, lastSyncedLabel, unread }: { studentName: string; lastSyncedLabel: string; unread: number }) {
  return (
    <aside
      data-shell-sidebar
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
            <p data-sidebar-name className="truncate text-[14px] font-semibold text-[var(--text)]">
              {studentName}
            </p>
            <p className="truncate text-[12px] text-[var(--text-muted)]">{lastSyncedLabel}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="px-3 text-[12px] font-medium text-[var(--text-muted)]">Menu</p>
          <nav className="space-y-1">
            {MAIN_NAV.map((item) => (
              <SidebarLink key={item.to} item={item} />
            ))}
            <SidebarLink item={HOURS_NAV} />
            <SidebarLink item={NOTES_NAV} />
            <SidebarLink item={NOTIFICATIONS_NAV} badge={unread} />
          </nav>
        </div>
      </div>

      <NavLink
        to={SETTINGS_NAV.to}
        className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <SETTINGS_NAV.Icon className="h-4 w-4 shrink-0" />
        <span>Configurações</span>
      </NavLink>
    </aside>
  );
}

const THEME_OPTIONS: { id: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: 'Tema claro', icon: Sun },
  { id: 'dark', label: 'Tema escuro', icon: Moon },
  { id: 'system', label: 'Tema do sistema', icon: Monitor },
];

function ThemePill() {
  const { choice, setChoice } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  return (
    <div
      role="group"
      aria-label="Alternar tema claro e escuro"
      data-theme-toggle
      className="relative inline-flex items-center gap-0.5 rounded-[999px] bg-[var(--surface)] p-1 shadow-xs"
    >
      {THEME_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = choice === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-label={opt.label}
            aria-pressed={active}
            data-theme-option={opt.id}
            onClick={(e) => triggerWaveThemeChange(e, () => setChoice(opt.id), prefersReducedMotion)}
            className={`relative flex h-8 w-8 items-center justify-center rounded-[999px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
              active ? 'text-[var(--accent-2)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId="theme-pill-slider"
                transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 32 }}
                className="absolute inset-0 rounded-[999px] bg-[var(--accent)]"
              />
            )}
            <Icon className="relative z-10 h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}

function SyncButton({ lastSyncedLabel }: { lastSyncedLabel: string }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const handleSync = async () => {
    setBusy(true);
    try {
      await startSync();
      toast.success('Sincronização iniciada com GURI e Moodle.');
    } catch {
      toast('Não foi possível sincronizar agora.');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
    }
  };
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-sync-button
          disabled={busy}
          aria-label={`Sincronizar (${lastSyncedLabel})`}
          onClick={() => void handleSync()}
          className="h-10 w-10 rounded-[999px] bg-[var(--surface)] text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Sincronizar · {lastSyncedLabel}</TooltipContent>
    </Tooltip>
  );
}

function Topbar({ title, greeting, lastSyncedLabel }: { title: string; greeting: string | null; lastSyncedLabel: string }) {
  return (
    <header
      className={`flex h-16 items-center gap-3 px-4 pt-2 lg:px-8 ${greeting ? 'justify-between' : 'justify-end'}`}
    >
      {greeting ? (
        <div className="min-w-0">
          <h1 data-greeting className="truncate text-[24px] font-semibold tracking-tight text-[var(--text)]">
            {greeting}
          </h1>
        </div>
      ) : (
        <h1 className="sr-only">{title}</h1>
      )}

      <div className="flex items-center gap-2">
        <SyncPill />
        <ThemePill />
        <SyncButton lastSyncedLabel={lastSyncedLabel} />
        <NotificationBell />
      </div>
    </header>
  );
}

function BottomNav({ unread }: { unread: number }) {
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const navigate = useNavigate();
  const go = (to: string) => {
    setMoreSheetOpen(false);
    void navigate(to);
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden" data-shell-bottom-nav>
      <Glass radius={999} className="pointer-events-auto w-full max-w-[366px]">
        <nav aria-label="Navegação inferior" className="grid h-16 grid-cols-5 px-1.5">
          {BOTTOM_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-bottom-item
              className={({ isActive }) =>
                `my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  isActive ? 'bg-[var(--accent)] text-[var(--accent-2)]' : 'text-[var(--text)]'
                }`
              }
            >
              <item.Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          ))}

          <Sheet open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                data-bottom-item
                className="my-auto flex h-12 flex-col items-center justify-center gap-0.5 rounded-[999px] text-[12px] font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              >
                <MoreHorizontal className="h-4 w-4" />
                <span>Mais</span>
              </button>
            </SheetTrigger>
            <SheetContent side="bottom" className="rounded-t-[14px] border-0 bg-[var(--surface)] text-[var(--text)]">
              <SheetHeader>
                <SheetTitle className="text-[18px] font-semibold text-[var(--text)]">Mais opções</SheetTitle>
                <SheetDescription className="sr-only">Outras seções do faculdoug</SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-2 px-4 pb-6">
                <Button
                  type="button"
                  variant="ghost"
                  data-more-item="horas"
                  onClick={() => go(HOURS_NAV.to)}
                  className="w-full justify-start rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <HOURS_NAV.Icon className="mr-2.5 h-4 w-4" />
                  Horas
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  data-more-item="notificacoes"
                  onClick={() => go(NOTIFICATIONS_NAV.to)}
                  className="w-full justify-between rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <span className="flex items-center">
                    <NOTIFICATIONS_NAV.Icon className="mr-2.5 h-4 w-4" />
                    Notificações
                  </span>
                  {unread > 0 && (
                    <span className="rounded-[999px] bg-[var(--danger)] px-2 py-0.5 text-[12px] font-semibold text-[var(--primary-fg)]">
                      {unread}
                    </span>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  data-more-item="configuracoes"
                  onClick={() => go(SETTINGS_NAV.to)}
                  className="w-full justify-start rounded-[10px] text-[14px] text-[var(--text)]"
                >
                  <SETTINGS_NAV.Icon className="mr-2.5 h-4 w-4" />
                  Configurações
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </nav>
      </Glass>
    </div>
  );
}

/** Shell de `/app/*`. */
export function AppShell() {
  const { pathname } = useLocation();
  useRefreshAfterSync();
  const { data: unreadList } = useNotifications(true);
  const { data: session } = useSession();
  const { label: lastSyncedLabel } = useSyncLabel();
  const path = pathname.replace(/\/+$/, '') || '/app';
  const isHome = path === '/app';
  const { data: dashboard } = useDashboard({ enabled: isHome });
  const title = PAGE_TITLES[path] ?? (path.startsWith('/app/cadeiras/') ? 'Cadeiras' : 'faculdoug');
  const unread = unreadList?.length ?? 0;
  const firstName = dashboard?.firstName ?? null;
  const greeting = isHome ? (firstName ? `${greetingLabel()}, ${firstName}` : `${greetingLabel()}!`) : null;
  const studentName = session?.firstName ?? 'faculdoug';
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={160}>
        <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)] font-sans antialiased">
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-0 h-80 opacity-50"
            style={{ background: 'radial-gradient(65% 85% at 50% 0%, var(--accent) 0%, transparent 100%)' }}
          />

          <div className="relative z-10 flex min-h-screen">
            <Sidebar studentName={studentName} lastSyncedLabel={lastSyncedLabel} unread={unread} />

            <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
              <ShellBanners />
              <Topbar title={title} greeting={greeting} lastSyncedLabel={lastSyncedLabel} />
              <Outlet />
            </div>
          </div>

          <BottomNav unread={unread} />
        </div>
        <Toaster />
        <NotificationToaster />
      </TooltipProvider>
    </MotionConfig>
  );
}
