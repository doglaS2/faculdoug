import { Bell } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useNotifications } from '@/lib/queries';
import { NotificationBody } from './NotificationItem';
import { useOpenNotification } from './useOpenNotification';

/** Sino da topbar: as 8 notificações mais recentes, badge de não lidas e "Ver todas" (design.md §8.4). */
export function NotificationBell() {
  const { data: all } = useNotifications(false);
  const { data: unread } = useNotifications(true);
  const open = useOpenNotification();
  const count = unread?.length ?? 0;
  const latest = (all ?? []).slice(0, 8);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-notification-bell
              aria-label={`Notificações, ${count} não lidas`}
              className="relative h-10 w-10 rounded-[999px] bg-[var(--surface)] text-[var(--text)] shadow-xs hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
            >
              <Bell className="h-4 w-4" />
              {count > 0 && (
                <span
                  data-unread-badge
                  className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] bg-[var(--danger)] px-1 text-[11px] font-semibold text-[var(--primary-fg)]"
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Notificações</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-80 rounded-[14px] border-[var(--border)] bg-[var(--surface)] p-1 text-[var(--text)]">
        <DropdownMenuLabel>Notificações</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {latest.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-text-muted">Nenhuma notificação por enquanto.</p>
        ) : (
          <div data-bell-list className="flex max-h-96 flex-col overflow-y-auto">
            {latest.map((n) => (
              <DropdownMenuItem
                key={n.id}
                data-notification-id={n.id}
                data-unread={n.readAt === null ? 'true' : 'false'}
                onSelect={() => void open(n)}
                className="items-start gap-3 px-3 py-2"
              >
                <NotificationBody n={n} compact />
              </DropdownMenuItem>
            ))}
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/app/notificacoes" className="justify-center font-medium">
            Ver todas
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
