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
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-notification-bell
          className="relative"
        >
          <Bell className="size-4" aria-hidden />
          <span className="sr-only">Notificações</span>
          {count > 0 ? (
            <span
              data-unread-badge
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-pill bg-primary px-1 text-[10px] leading-none font-semibold text-primary-fg"
            >
              {count > 99 ? '99+' : count}
              <span className="sr-only"> não lidas</span>
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-1">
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
