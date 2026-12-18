import type { GoogleStatus } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, KeyRound, Mail, RefreshCw, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle } from '@/components/app/HtmlDialog';
import { Switch } from '@/components/ui/switch';
import { connectGoogle, disconnectGoogle, setChatMarkRead, startGoogleSync } from '@/lib/api';
import { apiDisabledText, connectResultText, missingFeaturesText, NO_CLIENT_TEXT, RECONNECT_REQUIRED_TEXT } from '@/lib/google';
import { queryKeys, useGoogleStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Seção "Conta Google" de Configurações (design §12.2 da change add-google-workspace-integration), com o padrão
// visual das outras seções (glass-surface, títulos e botões iguais). Conexão de um clique pelo cliente OAuth Web do
// servidor, configurado pelo admin (design §12.3 da change add-multi-user-sessions).

const BTN = 'focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85';
const BTN_PRIMARY = 'focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90';

function Notice({
  children,
  kind,
  tone = 'warning',
  ...rest
}: { children: React.ReactNode; kind: string; tone?: 'warning' | 'danger' | 'muted' } & Omit<React.HTMLAttributes<HTMLParagraphElement>, 'children'>) {
  return (
    <p
      {...rest}
      role={tone === 'muted' ? undefined : 'alert'}
      data-google-notice={kind}
      className="flex items-start gap-2 rounded-[12px] p-3 text-[13px] leading-relaxed"
      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
    >
      {tone === 'muted' ? (
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
      ) : (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: tone === 'danger' ? 'var(--danger)' : 'var(--warning)' }} aria-hidden />
      )}
      <span>{children}</span>
    </p>
  );
}

export function GoogleSection() {
  const { data: status } = useGoogleStatus();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Resultado da volta do Google (`?google=`), lido uma vez ao montar. O sucesso vira toast: o card já mostra
  // "Conectado como", e uma caixa "Conta Google conectada." ali em cima seria repetida.
  const [outcome] = useState(() => new URLSearchParams(location.search).get('google'));
  const result = outcome === 'conectado' ? null : connectResultText(outcome);

  useEffect(() => {
    if (outcome === 'conectado') toast(connectResultText(outcome));
    if (new URLSearchParams(location.search).has('google')) void navigate(location.pathname, { replace: true });
    // Só ao montar: o parâmetro sai da URL e não volta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
  /** Roda a ação com o botão travado; devolve `false` (e mostra o toast) se ela falhou. */
  const run = async (fn: () => Promise<unknown>, failure: string): Promise<boolean> => {
    setBusy(true);
    try {
      await fn();
      return true;
    } catch {
      toast(failure);
      return false;
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  /** Um clique: a aba atual vai ao Google e volta por /api/google/callback. */
  const connect = async () => {
    setBusy(true);
    try {
      const { authUrl } = await connectGoogle();
      const url = safeHttpUrl(authUrl);
      if (url === null) throw new Error('authUrl');
      window.location.assign(url);
    } catch {
      toast('Não deu para começar a conexão. Tente de novo.');
      setBusy(false);
      await refresh();
    }
  };

  const s: GoogleStatus | undefined = status;
  const connected = s?.connected === true;
  const disabledApi = connected ? apiDisabledText(s?.lastRun?.errorCode) : null;
  // Token revogado (item 5): a seção troca 'Sincronizar agora' por 'Reconectar'; os dados guardados continuam.
  const revoked = connected && s?.problem === 'reconnect_required';

  return (
    <section id="google" aria-labelledby="sec-google" data-settings-section="google" className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <Mail className="h-4 w-4" />
          </span>
          <h2 id="sec-google" className="text-[18px] font-semibold tracking-[-0.015em]">
            Google
          </h2>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
        >
          @unipampa.edu.br
        </span>
      </div>

      {result ? (
        <p data-google-result role="status" className="rounded-[12px] p-3 text-[13px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
          {result}
        </p>
      ) : null}

      {!s ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
      ) : connected ? (
        <div data-google-state="connected" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div className="min-w-0">
              <p data-google-email className="truncate text-[15px] font-semibold">
                Conectado como {s.email}
              </p>
              <p data-google-last-sync className="mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {s.lastRun?.finishedAt
                  ? `Última sincronização há ${formatDistanceToNowStrict(new Date(s.lastRun.finishedAt), { locale: ptBR })}`
                  : 'Ainda não sincronizado'}
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
              {revoked ? null : (
                <button
                  type="button"
                  data-google-sync
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await startGoogleSync();
                      toast('Sincronizando com o Google...');
                    }, 'Não foi possível sincronizar agora.')
                  }
                  className={`${BTN} flex-1 justify-center whitespace-nowrap sm:flex-none`}
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sincronizar agora
                </button>
              )}
              <button
                type="button"
                data-google-disconnect
                disabled={busy}
                onClick={() => setConfirmOpen(true)}
                className={`${BTN} flex-1 justify-center whitespace-nowrap sm:flex-none`}
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
              >
                <Unplug className="h-3.5 w-3.5" style={{ color: 'var(--danger)' }} />
                Desconectar
              </button>
            </div>
          </div>

          {s.grantedFeatures.includes('leitura') ? (
            <div data-google-chat-mark-read className="flex items-start justify-between gap-4 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold">Marcar como lida no Google ao abrir a conversa</p>
                <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  A outra pessoa pode ver no Google Chat que você visualizou a conversa.
                </p>
              </div>
              <Switch
                checked={s.chatMarkRead}
                onCheckedChange={(v) => void run(() => setChatMarkRead(v), 'Não consegui salvar. Tente de novo.')}
                disabled={busy}
                aria-label="Marcar como lida no Google ao abrir a conversa"
                data-google-chat-mark-read-switch
              />
            </div>
          ) : null}

          {revoked ? (
            <div data-google-reconnect-required className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
              <p className="flex items-start gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden />
                <span>{RECONNECT_REQUIRED_TEXT}</span>
              </p>
              <button type="button" data-google-reconnect disabled={busy} onClick={() => void connect()} className={BTN} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
                Reconectar
              </button>
            </div>
          ) : null}
          {s.missingFeatures.length > 0 ? (
            <div data-google-missing className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
              <p className="text-[13px]" style={{ color: 'var(--text)' }}>
                {missingFeaturesText(s.missingFeatures)}
              </p>
              <button type="button" data-google-reconnect disabled={busy} onClick={() => void connect()} className={BTN} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
                Reconectar
              </button>
            </div>
          ) : null}
          {disabledApi ? <Notice kind="api-disabled">{disabledApi}</Notice> : null}
        </div>
      ) : s.client === 'present' ? (
        <div data-google-state="ready" className="flex flex-wrap items-center gap-4">
          <button type="button" data-google-connect disabled={busy} onClick={() => void connect()} className={BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
            Conectar Google
          </button>
        </div>
      ) : (
        <div data-google-state="no-client">
          <Notice kind="no-client" tone="muted">
            {NO_CLIENT_TEXT}
          </Notice>
        </div>
      )}

      <HtmlAlertDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}>
            <Unplug className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <HtmlAlertTitle className="text-[16px] font-semibold">Desconectar a conta Google?</HtmlAlertTitle>
            <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Os eventos, e-mails e conversas guardados no faculdoug serão apagados.
            </HtmlAlertDescription>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5">
          <HtmlAlertCancel
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            Cancelar
          </HtmlAlertCancel>
          <HtmlAlertAction
            data-google-confirm-disconnect
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void run(disconnectGoogle, 'Não consegui desconectar. Tente de novo.').then((ok) => {
                if (!ok) return; // falhou: o diálogo fica aberto com o toast, para tentar de novo
                setConfirmOpen(false);
                void queryClient.invalidateQueries({ queryKey: ['calendar'] });
              });
            }}
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
          >
            Desconectar
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </section>
  );
}
