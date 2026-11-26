import type { Notification } from '@faculdoug/core';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '@/lib/utils';

/** Conteúdo de uma notificação: ponto de não lida, título, corpo e há quanto tempo chegou. */
export function NotificationBody({ n, compact = false }: { n: Notification; compact?: boolean }) {
  const unread = n.readAt === null;
  return (
    <>
      <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', unread ? 'bg-brand-accent' : 'bg-transparent')} />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm text-text', unread ? 'font-semibold' : 'font-medium')}>{n.title}</span>
        {n.body ? <span className={cn('block text-sm text-text-muted', compact && 'line-clamp-1')}>{n.body}</span> : null}
        <span className="mt-0.5 block text-xs text-text-muted">
          há {formatDistanceToNowStrict(new Date(n.createdAt), { locale: ptBR })}
          {unread ? <span className="sr-only"> · não lida</span> : null}
        </span>
      </span>
    </>
  );
}

/** Linha clicável de notificação (Início e página Notificações). */
export function NotificationItem({ n, onOpen }: { n: Notification; onOpen: (n: Notification) => void }) {
  return (
    <button
      type="button"
      data-notification-id={n.id}
      data-unread={n.readAt === null ? 'true' : 'false'}
      onClick={() => onOpen(n)}
      className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <NotificationBody n={n} />
    </button>
  );
}
