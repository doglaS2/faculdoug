import type { Notification } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { markNotificationsRead } from '@/lib/api';

/** Clicar numa notificação: marca como lida e abre o destino (externo em nova aba, interno por navegação). */
export function useOpenNotification() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (n: Notification) => {
    if (n.url && !n.url.startsWith('/')) window.open(n.url, '_blank', 'noopener');
    if (n.readAt === null) {
      await markNotificationsRead([n.id]).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
    if (n.url?.startsWith('/')) await navigate(n.url);
  };
}
