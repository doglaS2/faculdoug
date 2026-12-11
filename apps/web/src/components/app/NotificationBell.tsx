import { Bell } from 'lucide-react';
import { Link } from 'react-router';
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

/**
 * Sino da topbar: as 8 notificações mais recentes, badge de não lidas e "Ver todas" (design.md §8.4). O botão é o
 * dos `.html`; o dropdown (que os `.html` não têm) usa a superfície do menu do post-it de anotacoes.html.
 */
export function NotificationBell() {
  const { data: all } = useNotifications(false);
  const { data: unread } = useNotifications(true);
  const open = useOpenNotification();
  const count = unread?.length ?? 0;
  const latest = (all ?? []).slice(0, 8);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-notification-bell
              aria-label={`Notificações, ${count} não lidas`}
              title="Notificações"
              className="meta-glass-control focus-ring relative flex h-11 w-11 items-center justify-center rounded-[999px] sm:h-10 sm:w-10"
              style={{ color: 'var(--text)' }}
            >
              <Bell className="h-4 w-4" />
              {count > 0 && (
                <span
                  data-unread-badge
                  className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] px-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(20rem,calc(100vw-2rem))] rounded-[14px] border-0 p-1.5 shadow-2xl"
        style={{ backgroundColor: 'var(--surface)', color: 'var(--text)', boxShadow: '0 20px 50px -12px rgba(0,0,0,0.38), 0 0 0 1px var(--border)' }}
      >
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
