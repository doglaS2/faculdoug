import type { Notification } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { markNotificationsRead } from '@/lib/api';
import { isInternalPath, safeHttpUrl } from '@/lib/url';

/**
 * Clicar numa notificação: marca como lida e abre o destino (externo em nova aba, interno por
 * navegação). Destino externo só abre com esquema http(s); outro esquema é ignorado.
 */
export function useOpenNotification() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (n: Notification) => {
    const external = safeHttpUrl(n.url);
    if (external) window.open(external, '_blank', 'noopener');
    if (n.readAt === null) {
      await markNotificationsRead([n.id]).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
    if (isInternalPath(n.url)) await navigate(n.url);
  };
}
