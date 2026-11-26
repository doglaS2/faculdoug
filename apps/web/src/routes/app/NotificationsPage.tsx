import { useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { NotificationItem } from '@/components/app/NotificationItem';
import { StaggerItem } from '@/components/app/Stagger';
import { useOpenNotification } from '@/components/app/useOpenNotification';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { markNotificationsRead } from '@/lib/api';
import { useNotifications } from '@/lib/queries';
import { cn } from '@/lib/utils';

const FILTERS = [
  { value: 'todas', label: 'Todas' },
  { value: 'nao-lidas', label: 'Não lidas' },
] as const;

/** Notificações: filtro Todas / Não lidas e "Marcar todas como lidas" (design.md §8.5). */
export default function NotificationsPage() {
  const [filter, setFilter] = useState<'todas' | 'nao-lidas'>('todas');
  const { data } = useNotifications(filter === 'nao-lidas');
  const open = useOpenNotification();
  const queryClient = useQueryClient();
  const markAll = async () => {
    await markNotificationsRead('all').catch(() => undefined);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Filtro" className="mr-auto inline-flex rounded-lg border border-border bg-surface-2 p-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              data-filter={f.value}
              onClick={() => setFilter(f.value)}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                filter === f.value ? 'bg-surface text-text shadow-card' : 'text-text-muted hover:text-text',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <Button variant="outline" onClick={() => void markAll()} data-mark-all>
          <CheckCheck className="size-4" aria-hidden />
          Marcar todas como lidas
        </Button>
      </div>
      {!data ? (
        <Skeleton className="h-48 rounded-card" />
      ) : data.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-5 text-sm text-text-muted">
          {filter === 'nao-lidas' ? 'Nenhuma notificação não lida.' : 'Nenhuma notificação por enquanto.'}
        </p>
      ) : (
        <ul data-notification-list className="flex flex-col rounded-card border border-border bg-surface p-1">
          {data.map((n, i) => (
            <StaggerItem key={n.id} index={i}>
              <NotificationItem n={n} onOpen={(x) => void open(x)} />
            </StaggerItem>
          ))}
        </ul>
      )}
    </div>
  );
}
