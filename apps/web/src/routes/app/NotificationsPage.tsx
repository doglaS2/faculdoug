import type { Notification } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertCircle, AlertTriangle, Bell, CalendarDays, Check, CheckCheck, CheckCircle2, FilePlus2, Mail, MessageCircle, ServerCrash, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useOpenNotification } from '@/components/app/useOpenNotification';
import { markNotificationsRead } from '@/lib/api';
import { dateKey } from '@/lib/format';
import { useNotifications } from '@/lib/queries';

// Notificações copiado de docs/designs/notificacoes/notificacoes.html (design.md §13.4 item 10, emenda F5.7), com
// os dados de GET /api/notifications. A moldura fica no AppShell. "Marcar como não lida" do .html sai, porque a
// API só marca como lida (§13.4 item 10).

interface KindStyle {
  source: 'Moodle' | 'GURI' | 'Google' | 'Servidor';
  Icon: LucideIcon;
  tone: string;
}

/** Ícone, cor e fonte de cada `kind` (os quatro ícones e tons do .html). */
export function kindStyle(n: Pick<Notification, 'kind' | 'title'>): KindStyle {
  switch (n.kind) {
    case 'deadline_24h':
    case 'deadline_72h':
      return { source: 'Moodle', Icon: AlertTriangle, tone: 'var(--warning)' };
    case 'new_assignment':
    case 'new_activity':
    case 'moodle_notification':
      return { source: 'Moodle', Icon: FilePlus2, tone: 'var(--primary)' };
    case 'feedback':
      return { source: 'Moodle', Icon: CheckCircle2, tone: 'var(--success)' };
    case 'new_absence':
      return { source: 'GURI', Icon: AlertCircle, tone: 'var(--warning)' };
    case 'attendance_risk':
      return { source: 'GURI', Icon: AlertCircle, tone: 'var(--danger)' };
    case 'calendar_invite':
      return { source: 'Google', Icon: CalendarDays, tone: 'var(--accent-2)' };
    case 'mail_new':
      return { source: 'Google', Icon: Mail, tone: 'var(--accent-2)' };
    case 'chat_message':
      return { source: 'Google', Icon: MessageCircle, tone: 'var(--accent-2)' };
    // Avisos da VPS (design §4 da change add-server-status).
    case 'server_alert':
      return { source: 'Servidor', Icon: ServerCrash, tone: 'var(--warning)' };
    case 'sync_error':
      return {
        source: n.title.includes('Google') ? 'Google' : n.title.includes('GURI') ? 'GURI' : 'Moodle',
        Icon: AlertCircle,
        tone: 'var(--danger)',
      };
    default:
      return { source: 'Moodle', Icon: Bell, tone: 'var(--primary)' };
  }
}

/** Grupos do .html ("Hoje", "Esta semana") pelo dia de `createdAt` no fuso de São Paulo; o resto, "Anteriores". */
export function groupLabel(createdAt: string, now: Date = new Date()): 'Hoje' | 'Esta semana' | 'Anteriores' {
  const created = new Date(createdAt);
  if (dateKey(created) === dateKey(now)) return 'Hoje';
  return now.getTime() - created.getTime() < 7 * 86_400_000 ? 'Esta semana' : 'Anteriores';
}

const FILTERS = [
  { id: 'todas', label: 'Todas' },
  { id: 'nao-lidas', label: 'Não lidas' },
] as const;

/** Notificações: filtro Todas / Não lidas e "Marcar todas como lidas" (design.md §8.5). */
export default function NotificationsPage() {
  const [filter, setFilter] = useState<'todas' | 'nao-lidas'>('todas');
  const { data } = useNotifications(filter === 'nao-lidas');
  const { data: unreadList } = useNotifications(true);
  const unread = unreadList?.length ?? 0;
  const open = useOpenNotification();
  const queryClient = useQueryClient();
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [slider, setSlider] = useState({ width: 0, left: 0 });

  useLayoutEffect(() => {
    const update = () => {
      const el = tabRefs.current[filter];
      if (el) setSlider({ width: el.offsetWidth, left: el.offsetLeft });
    };
    update();
    window.addEventListener('resize', update);
    const ro = typeof ResizeObserver !== 'undefined' && tablistRef.current ? new ResizeObserver(update) : null;
    if (ro && tablistRef.current) ro.observe(tablistRef.current);
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [filter, unread]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const markAll = async () => {
    await markNotificationsRead('all').catch(() => undefined);
    await refresh();
    toast('Todas as notificações marcadas como lidas.');
  };
  const markOne = async (n: Notification) => {
    await markNotificationsRead([n.id]).catch(() => undefined);
    await refresh();
  };

  const groups: { name: string; items: Notification[] }[] = [];
  for (const n of data ?? []) {
    const name = groupLabel(n.createdAt);
    const g = groups.find((x) => x.name === name);
    if (g) g.items.push(n);
    else groups.push({ name, items: [n] });
  }

  return (
    <main className="enter-fade mx-auto w-full max-w-[920px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:space-y-6 sm:py-4 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Filtrar notificações"
          className="glass-surface relative grid w-full grid-cols-2 items-center gap-1 rounded-[999px] p-1.5 sm:inline-flex sm:w-auto"
        >
          <span
            className="tab-slider-pill"
            aria-hidden="true"
            style={{ width: `${slider.width}px`, transform: `translate3d(${slider.left}px, 0, 0)` }}
          />
          {FILTERS.map((f) => (
            <button
              key={f.id}
              ref={(el) => {
                tabRefs.current[f.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              data-filter={f.id}
              onClick={() => setFilter(f.id)}
              className="focus-ring relative z-10 inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-4 text-[14px] font-semibold transition-colors sm:h-auto sm:min-h-0 sm:py-2"
              style={{ color: filter === f.id ? 'var(--primary-fg)' : 'var(--text-muted)' }}
            >
              {f.id === 'nao-lidas' && unread > 0 ? `Não lidas (${unread})` : f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          data-mark-all
          disabled={unread === 0}
          onClick={() => void markAll()}
          className="glass-surface focus-ring inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85 disabled:opacity-45 sm:h-10 sm:min-h-0 sm:w-auto sm:rounded-[10px]"
          style={{ color: 'var(--text)' }}
        >
          <CheckCheck className="h-4 w-4" style={{ color: 'var(--primary)' }} />
          <span>Marcar todas como lidas</span>
        </button>
      </div>

      <div id="notif-feed" className="space-y-6">
        {!data ? (
          <div aria-busy="true" className="glass-surface h-48 animate-pulse rounded-[16px]" />
        ) : data.length === 0 ? (
          <div data-notifications-empty className="glass-surface flex flex-col items-center justify-center gap-3 rounded-[16px] px-6 py-16 text-center">
            <span
              className="flex h-12 w-12 items-center justify-center rounded-[999px]"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              <CheckCheck className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                Tudo em dia por aqui
              </p>
              <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {filter === 'nao-lidas' ? 'Nenhuma notificação não lida no momento.' : 'Nenhuma notificação por enquanto.'}
              </p>
            </div>
          </div>
        ) : (
          <div data-notification-list className="space-y-6">
            {groups.map((group) => (
              <section key={group.name} className="space-y-2.5" data-notification-group={group.name}>
                <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  {group.name}
                </h2>
                <div className="space-y-2.5">
                  {group.items.map((n) => {
                    const isRead = n.readAt !== null;
                    const k = kindStyle(n);
                    return (
                      <div
                        key={n.id}
                        className="notif-card glass-surface flex items-start gap-3.5 rounded-[14px] p-4"
                        style={isRead ? { opacity: 0.72 } : { boxShadow: '0 0 0 1px rgba(124, 58, 237, 0.22), var(--glass-card-shadow)' }}
                      >
                        {/* O clique no item marca como lida e abre o destino (§8.5); no .html o card não é clicável. */}
                        <button
                          type="button"
                          data-notification-id={n.id}
                          data-unread={isRead ? 'false' : 'true'}
                          onClick={() => void open(n)}
                          className="focus-ring flex min-w-0 flex-1 items-start gap-3.5 rounded-[10px] text-left"
                        >
                          <span
                            className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
                            style={{ backgroundColor: 'var(--surface-2)', color: k.tone }}
                          >
                            <k.Icon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {!isRead ? <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} /> : null}
                              <span
                                className="rounded-[999px] px-2 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                              >
                                {k.source}
                              </span>
                              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                há {formatDistanceToNowStrict(new Date(n.createdAt), { locale: ptBR })}
                              </span>
                              {!isRead ? <span className="sr-only">não lida</span> : null}
                            </div>
                            <p className="text-[14px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                              {n.title}
                            </p>
                            {n.body ? (
                              <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                                {n.body}
                              </p>
                            ) : null}
                          </div>
                        </button>
                        {!isRead ? (
                          <button
                            type="button"
                            data-mark-read={n.id}
                            aria-label="Marcar como lida"
                            title="Marcar como lida"
                            onClick={() => void markOne(n)}
                            className="toggle-read-btn focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-[999px] sm:h-8 sm:w-8"
                            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--primary)' }}
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
