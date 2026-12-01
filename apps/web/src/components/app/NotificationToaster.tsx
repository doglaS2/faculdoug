import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useNotifications } from '@/lib/queries';
import { useOpenNotification } from './useOpenNotification';

/** Toast com o título de cada notificação não lida que chega com a aplicação aberta (design.md §8.2). */
export function NotificationToaster() {
  const { data } = useNotifications(true);
  const seen = useRef<Set<number> | null>(null);
  const open = useOpenNotification();
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    if (!data) return;
    if (seen.current === null) {
      seen.current = new Set(data.map((n) => n.id));
      return;
    }
    for (const n of [...data].reverse()) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      // Com destino, o toast ganha "Abrir": caminho interno navega pelo roteador, externo abre em nova aba.
      toast(n.title, {
        id: `notification-${n.id}`,
        ...(n.url ? { action: { label: 'Abrir', onClick: () => void openRef.current(n) } } : {}),
      });
    }
  }, [data]);
  return null;
}
