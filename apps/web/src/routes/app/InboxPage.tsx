import { Inbox, Mail, MessageCircle } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { inboxDefaultTab } from '@/lib/google';
import { useGoogleStatus } from '@/lib/queries';

// Caixa de entrada (design §12.1 da change add-google-workspace-integration): abas no topo e a aba atual no
// <Outlet>. Tela nova, com os tokens, `glass-surface` e os componentes atuais (contraste do axe ligado).

export const INBOX_BTN = 'focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85 sm:h-9 sm:min-h-0';
export const INBOX_BTN_PRIMARY = 'focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90 sm:h-9 sm:min-h-0';

const TABS = [
  { to: '/app/caixa/email', label: 'E-mail', Icon: Mail, id: 'email' },
  { to: '/app/caixa/chat', label: 'Chat', Icon: MessageCircle, id: 'chat' },
] as const;

export default function InboxPage() {
  const { data: status } = useGoogleStatus();
  const { pathname } = useLocation();
  const activeTab = TABS.find((t) => pathname.startsWith(t.to))?.id ?? 'email';
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [slider, setSlider] = useState<{ width: number; left: number }>({ width: 0, left: 0 });

  useLayoutEffect(() => {
    const update = () => {
      const el = tabRefs.current[activeTab];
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
  }, [activeTab, status?.connected]);

  // `/app/caixa` redireciona com ou sem conta conectada (design §12.1).
  if (pathname.replace(/\/+$/, '') === '/app/caixa') return status ? <Navigate to={inboxDefaultTab(status)} replace /> : <div aria-busy="true" className="min-h-40" />;

  return (
    <main data-inbox className="mx-auto w-full max-w-[1280px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:py-3 lg:px-8">
      {!status ? (
        <div aria-busy="true" className="glass-surface h-40 animate-pulse rounded-[14px]" />
      ) : !status.connected ? (
        <section data-inbox-connect className="glass-surface flex flex-col items-start gap-4 rounded-[14px] p-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <Inbox className="h-5 w-5" aria-hidden />
          </span>
          <p className="max-w-[560px] text-[15px] leading-relaxed" style={{ color: 'var(--text)' }}>
            Conecte sua conta Google da Unipampa em Configurações para ver seus e-mails e conversas aqui.
          </p>
          <Link to="/app/configuracoes" className={INBOX_BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
            Abrir Configurações
          </Link>
        </section>
      ) : (
        <>
          <div
            ref={tablistRef}
            role="tablist"
            aria-label="Caixa de entrada"
            className="glass-surface relative grid w-full grid-cols-2 items-center gap-1 rounded-[999px] p-1.5 sm:inline-flex sm:w-auto"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 rounded-[999px] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={{
                width: `${slider.width}px`,
                transform: `translate3d(${slider.left}px, 0, 0)`,
                backgroundColor: 'var(--primary)',
                boxShadow: '0 6px 18px -6px rgba(124, 58, 237, 0.48), inset 0 1px 1px rgba(255, 255, 255, 0.32)',
              }}
            />
            {TABS.map((t) => {
              const active = t.id === activeTab;
              return (
                <Link
                  key={t.to}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  to={t.to}
                  role="tab"
                  id={`inbox-tab-${t.id}`}
                  aria-selected={active}
                  data-inbox-tab={t.id}
                  className="focus-ring relative z-10 inline-flex h-10 items-center justify-center gap-2 rounded-[999px] px-4 text-[14px] font-semibold transition-colors sm:h-9"
                  style={{ color: active ? 'var(--primary-fg)' : 'var(--text-muted)' }}
                >
                  <t.Icon className="h-4 w-4 shrink-0" aria-hidden />
                  {t.label}
                </Link>
              );
            })}
          </div>
          <div role="tabpanel" aria-labelledby={`inbox-tab-${activeTab}`}>
            <Outlet />
          </div>
        </>
      )}
    </main>
  );
}
