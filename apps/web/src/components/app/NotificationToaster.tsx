import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useNotifications } from '@/lib/queries';

/** Toast com o título de cada notificação não lida que chega com a aplicação aberta (design.md §8.2). */
export function NotificationToaster() {
  const { data } = useNotifications(true);
  const seen = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!data) return;
    if (seen.current === null) {
      seen.current = new Set(data.map((n) => n.id));
      return;
    }
    for (const n of [...data].reverse()) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      toast(n.title, { id: `notification-${n.id}` });
    }
  }, [data]);
  return null;
}
