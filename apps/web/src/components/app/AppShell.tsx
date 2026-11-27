import { useQueryClient } from '@tanstack/react-query';
import { Ellipsis, RefreshCw } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { startSync } from '@/lib/api';
import { queryKeys, useNotifications, useRefreshAfterSync } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { BOTTOM_NAV, HOURS_NAV, MAIN_NAV, MORE_NAV, NOTES_NAV, NOTIFICATIONS_NAV, PAGE_TITLES, SETTINGS_NAV, type NavItem } from './nav';
import { NotificationBell } from './NotificationBell';
import { NotificationToaster } from './NotificationToaster';
import { ShellBanners } from './ShellBanners';
import { SyncPill } from './SyncPill';
import { ThemeToggle } from './ThemeToggle';

function SidebarLink({ item, badge = 0 }: { item: NavItem; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
          isActive ? 'bg-surface-2 text-text' : 'text-text-muted hover:bg-surface-2/60 hover:text-text',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive ? <span className="absolute inset-y-2 left-0 w-0.5 rounded-pill bg-brand-accent" aria-hidden /> : null}
          <item.Icon className="size-4" aria-hidden />
          {item.label}
          {badge > 0 ? (
            <span
              data-sidebar-unread
              className="ml-auto rounded-pill bg-primary px-1.5 py-0.5 text-[11px] leading-none font-semibold text-primary-fg"
            >
              {badge > 99 ? '99+' : badge}
              <span className="sr-only"> não lidas</span>
            </span>
          ) : null}
        </>
      )}
    </NavLink>
  );
}

function Sidebar() {
  const { data: unread } = useNotifications(true);
  return (
    <aside
      data-shell-sidebar
      className="sticky top-0 hidden h-svh w-[248px] shrink-0 flex-col border-r border-border bg-surface px-3 py-5 lg:flex"
    >
      <div className="px-3 pb-6 font-serif text-2xl leading-none text-text">faculdoug</div>
      <nav aria-label="Principal" className="flex flex-col gap-1">
        {MAIN_NAV.map((item) => (
          <SidebarLink key={item.to} item={item} />
        ))}
        <SidebarLink item={HOURS_NAV} />
        <SidebarLink item={NOTES_NAV} />
        <SidebarLink item={NOTIFICATIONS_NAV} badge={unread?.length ?? 0} />
      </nav>
      <div className="mt-auto flex flex-col gap-3">
        <SidebarLink item={SETTINGS_NAV} />
        <ThemeToggle />
      </div>
    </aside>
  );
}

const bottomItem = (active: boolean) =>
  cn(
    'flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors',
    active ? 'text-text' : 'text-text-muted',
  );

function BottomNav() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const moreActive = MORE_NAV.some((i) => pathname.startsWith(i.to));
  return (
    <nav
      aria-label="Principal"
      data-shell-bottom-nav
      className="fixed inset-x-0 bottom-0 z-20 flex h-16 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      {BOTTOM_NAV.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} data-bottom-item className={({ isActive }) => bottomItem(isActive)}>
          <item.Icon className="size-5" aria-hidden />
          {item.label}
        </NavLink>
      ))}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button type="button" data-bottom-item className={bottomItem(moreActive)}>
            <Ellipsis className="size-5" aria-hidden />
            Mais
          </button>
        </SheetTrigger>
        <SheetContent side="bottom" className="rounded-t-[14px]">
          <SheetHeader>
            <SheetTitle>Mais</SheetTitle>
            <SheetDescription className="sr-only">Outras seções do faculdoug</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-1 px-4 pb-6">
            {MORE_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className="flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-text hover:bg-surface-2"
              >
                <item.Icon className="size-4" aria-hidden />
                {item.label}
              </NavLink>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </nav>
  );
}

function Topbar({ title }: { title: string }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const sync = async () => {
    setBusy(true);
    try {
      await startSync();
    } catch {
      toast('Não foi possível sincronizar agora.');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
    }
  };
  return (
    <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur lg:px-6">
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-text">{title}</h1>
      <SyncPill />
      <Button variant="outline" onClick={() => void sync()} disabled={busy} data-sync-button>
        <RefreshCw className={cn('size-4', busy && 'animate-spin')} aria-hidden />
        <span className="hidden sm:inline">Sincronizar</span>
        <span className="sr-only sm:hidden">Sincronizar</span>
      </Button>
      <NotificationBell />
    </header>
  );
}

/** Shell de `/app/*` (design.md §8.4). */
export function AppShell() {
  const { pathname } = useLocation();
  useRefreshAfterSync();
  const path = pathname.replace(/\/+$/, '') || '/app';
  const title = PAGE_TITLES[path] ?? (path.startsWith('/app/cadeiras/') ? 'Cadeiras' : 'faculdoug');
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <div className="flex min-h-svh bg-bg text-text">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
            <ShellBanners />
            <Topbar title={title} />
            <motion.main
              key={pathname}
              id="conteudo"
              className="flex-1 px-4 py-6 lg:px-8"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <Outlet />
            </motion.main>
          </div>
          <BottomNav />
        </div>
        <Toaster />
        <NotificationToaster />
      </TooltipProvider>
    </MotionConfig>
  );
}
