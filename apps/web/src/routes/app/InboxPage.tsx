import { Inbox, Mail, MessageCircle } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { inboxDefaultTab } from '@/lib/google';
import { useGoogleStatus } from '@/lib/queries';

// Caixa de entrada (design §12.1 da change add-google-workspace-integration): abas no topo e a aba atual no
// <Outlet>. Tela nova, com os tokens, `glass-surface` e os componentes atuais (contraste do axe ligado).

export const INBOX_BTN = 'focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85';
export const INBOX_BTN_PRIMARY = 'focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90';

const TABS = [
  { to: '/app/caixa/email', label: 'E-mail', Icon: Mail, id: 'email' },
  { to: '/app/caixa/chat', label: 'Chat', Icon: MessageCircle, id: 'chat' },
] as const;

export default function InboxPage() {
  const { data: status } = useGoogleStatus();
  const { pathname } = useLocation();

  // `/app/caixa` redireciona com ou sem conta conectada (design §12.1).
  if (pathname.replace(/\/+$/, '') === '/app/caixa') return status ? <Navigate to={inboxDefaultTab(status)} replace /> : <div aria-busy="true" className="min-h-40" />;

  return (
    <main data-inbox className="mx-auto w-full max-w-[1280px] flex-1 space-y-4 px-4 py-3 lg:px-8">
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
          <div role="tablist" aria-label="Caixa de entrada" className="meta-glass-pill inline-flex gap-1 rounded-[999px] p-1">
            {TABS.map((t) => {
              const active = pathname.startsWith(t.to);
              return (
                <Link
                  key={t.to}
                  to={t.to}
                  role="tab"
                  id={`inbox-tab-${t.id}`}
                  aria-selected={active}
                  data-inbox-tab={t.id}
                  className="focus-ring inline-flex h-9 items-center gap-2 rounded-[999px] px-4 text-[14px] font-semibold"
                  style={active ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' } : { color: 'var(--text)' }}
                >
                  <t.Icon className="h-4 w-4" aria-hidden />
                  {t.label}
                </Link>
              );
            })}
          </div>
          <div role="tabpanel" aria-labelledby={`inbox-tab-${TABS.find((t) => pathname.startsWith(t.to))?.id ?? 'email'}`}>
            <Outlet />
          </div>
        </>
      )}
    </main>
  );
}
