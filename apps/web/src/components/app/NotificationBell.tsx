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

/**
 * Sino da topbar: dropdown das 8 notificações mais recentes e "Ver todas" (design.md §8.4).
 * A lista e o badge de não lidas passam a vir de `/api/notifications` na Fase 1 (F1.6–F1.7).
 */
export function NotificationBell() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notificações" data-notification-bell>
          <Bell className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Notificações</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <p className="px-2 py-6 text-center text-sm text-text-muted">Nenhuma notificação por enquanto.</p>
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
