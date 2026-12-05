import type { GoogleStatus } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, ArrowUpRight, CalendarDays, Check, FileJson, KeyRound, Loader2, MessageCircle, Mail, RefreshCw, Unplug, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle } from '@/components/app/HtmlDialog';
import {
  ApiError,
  cancelGoogleConnect,
  connectGoogle,
  deleteGoogleClient,
  disconnectGoogle,
  pasteGoogleCallback,
  putGoogleClient,
  startGoogleSync,
} from '@/lib/api';
import {
  apiDisabledText,
  callbackErrorText,
  connectErrorText,
  FEATURE_LABEL,
  missingFeaturesText,
  PASTE_CALLBACK_TEXT,
  GUIDE_GOOGLE_URL,
  RECONNECT_REQUIRED_TEXT,
  showPasteField,
} from '@/lib/google';
import { queryKeys, useGoogleStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Seção "Conta Google" de Configurações (design §12.2 da change add-google-workspace-integration), com o padrão
// visual das outras seções (glass-surface, títulos e botões iguais).

const FEATURE_ICON = { agenda: CalendarDays, email: Mail, chat: MessageCircle, pessoas: UserRound } as const;

const BTN = 'focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85';
const BTN_PRIMARY = 'focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90';
const LINK = 'focus-ring inline-flex items-center gap-1 rounded-[6px] text-[13px] font-semibold underline-offset-2 hover:underline';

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
  const fileInput = useRef<HTMLInputElement>(null);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Conexão colando o endereço (design §6 da change add-vps-hosting).
  const [pasted, setPasted] = useState('');
  const [callbackError, setCallbackError] = useState<string | null>(null);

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

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    setBusy(true);
    try {
      await putGoogleClient(await file.text());
      toast('Arquivo do cliente carregado.');
    } catch (err) {
      setFileError(
        err instanceof ApiError && (err.code === 'invalid_client_json' || err.code === 'invalid_body')
          ? 'Esse arquivo não é um cliente OAuth do tipo App para computador. Baixe o JSON de novo no Google Cloud.'
          : 'Não consegui carregar o arquivo. Tente de novo.',
      );
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
      await refresh();
    }
  };

  const connect = () => {
    setPasted('');
    setCallbackError(null);
    return run(async () => {
      const { authUrl } = await connectGoogle();
      const url = safeHttpUrl(authUrl);
      setAuthUrl(url);
      if (url) window.open(url, '_blank', 'noopener');
    }, 'Não deu para começar a conexão. Tente de novo.');
  };

  /** A rota só responde depois da troca do código: na volta, o status já diz se conectou. */
  const submitCallback = async () => {
    setCallbackError(null);
    setBusy(true);
    try {
      await pasteGoogleCallback(pasted.trim());
      setPasted('');
    } catch (err) {
      setCallbackError(callbackErrorText(err instanceof ApiError ? err.code : null));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const chooseFile = () => fileInput.current?.click();

  const s: GoogleStatus | undefined = status;
  const connected = s?.connected === true;
  const disabledApi = connected ? apiDisabledText(s?.lastRun?.errorCode) : null;
  // Token revogado (item 5): a seção troca 'Sincronizar agora' por 'Reconectar'; os dados guardados continuam.
  const revoked = connected && s?.problem === 'reconnect_required';

  return (
    <section aria-labelledby="sec-google" data-settings-section="google" className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <Mail className="h-4 w-4" />
          </span>
          <h2 id="sec-google" className="text-[18px] font-semibold tracking-[-0.015em]">
            Conta Google
          </h2>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
        >
          @unipampa.edu.br
        </span>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/json"
        data-google-client-file
        className="sr-only"
        tabIndex={-1}
        aria-label="Arquivo do cliente (.json)"
        onChange={(e) => void loadFile(e.target.files?.[0])}
      />

      {s?.keyring === 'unavailable' ? (
        <Notice kind="keyring" tone="muted">
          Sem chaveiro do sistema: a conta Google será desconectada quando o faculdoug fechar.
        </Notice>
      ) : null}
      {s?.connectError && !s.connecting ? (
        <Notice kind="connect-error" tone="danger">
          {connectErrorText(s.connectError)}
        </Notice>
      ) : null}
      {fileError ? (
        <Notice kind="file-error" tone="danger">
          {fileError}
        </Notice>
      ) : null}
      {callbackError ? (
        <Notice kind="callback-error" tone="danger" id="google-callback-error" data-google-callback-error>
          {callbackError}
        </Notice>
      ) : null}

      {!s ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
      ) : s.connecting ? (
        // Estado 3: tem precedência sobre conectado e funcionalidades novas.
        <div data-google-state="connecting" className="space-y-3">
          <p className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent-2)' }} aria-hidden />
            Termine a conexão na aba do Google que abriu…
          </p>
          {showPasteField(s) ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitCallback();
              }}
            >
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text)' }}>
                {PASTE_CALLBACK_TEXT}
              </p>
              <label htmlFor="google-callback-url" className="block text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                Endereço da página
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="google-callback-url"
                  data-google-callback-url
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  aria-invalid={callbackError !== null}
                  aria-describedby={callbackError ? 'google-callback-error' : undefined}
                  className="focus-ring block h-10 min-w-0 flex-1 basis-64 rounded-[10px] px-3 text-[16px] sm:text-[14px]"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                />
                <button
                  type="submit"
                  data-google-callback-submit
                  disabled={busy || pasted.trim() === ''}
                  className={BTN_PRIMARY}
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                >
                  Concluir conexão
                </button>
              </div>
            </form>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            {authUrl ? (
              <a href={authUrl} target="_blank" rel="noopener noreferrer" data-google-open-auth className={LINK} style={{ color: 'var(--text)' }}>
                Abrir a página do Google
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ) : null}
            <button
              type="button"
              data-google-cancel
              disabled={busy}
              onClick={() => {
                setCallbackError(null);
                void run(cancelGoogleConnect, 'Não consegui cancelar. Tente de novo.');
              }}
              className={BTN}
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
            >
              Cancelar
            </button>
          </div>
        </div>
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
            <ul data-google-features className="flex flex-wrap gap-2" aria-label="Funcionalidades liberadas">
              {s.grantedFeatures.map((f) => {
                const Icon = FEATURE_ICON[f];
                return (
                  <li
                    key={f}
                    data-google-feature={f}
                    className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-semibold"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                  >
                    <Icon className="h-3.5 w-3.5" style={{ color: 'var(--accent-2)' }} aria-hidden />
                    {FEATURE_LABEL[f]}
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--success)' }} aria-hidden />
                  </li>
                );
              })}
            </ul>
          </div>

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

          <div className="flex flex-wrap items-center gap-2.5">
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
                className={BTN}
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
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
              className={BTN}
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
            >
              <Unplug className="h-3.5 w-3.5" style={{ color: 'var(--danger)' }} />
              Desconectar
            </button>
            <button
              type="button"
              data-google-remove-client
              disabled={busy}
              onClick={() => void run(deleteGoogleClient, 'Não consegui remover o arquivo do cliente.')}
              className={BTN}
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
            >
              Remover arquivo do cliente
            </button>
          </div>
        </div>
      ) : s.client === 'present' ? (
        <div data-google-state="ready" className="flex flex-wrap items-center gap-4">
          <button type="button" data-google-connect disabled={busy} onClick={() => void connect()} className={BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
            Conectar conta Google
          </button>
          <button type="button" data-google-change-client disabled={busy} onClick={chooseFile} className={LINK} style={{ color: 'var(--text)' }}>
            Trocar arquivo do cliente
          </button>
        </div>
      ) : (
        <div data-google-state="no-client" className="space-y-4">
          <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text)' }}>
            Conecte o e-mail, a agenda e o chat da Unipampa. Primeiro crie seu próprio projeto no Google Cloud seguindo o passo a passo do guia de configuração (uns
            10 minutos).
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" data-google-load-client disabled={busy} onClick={chooseFile} className={BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
              <FileJson className="h-4 w-4" />
              Carregar arquivo do cliente (.json)
            </button>
            <a href={GUIDE_GOOGLE_URL} target="_blank" rel="noopener noreferrer" data-google-guide className={LINK} style={{ color: 'var(--text)' }}>
              Ver passo a passo
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </div>
      )}

      <HtmlAlertDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}>
            <Unplug className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <HtmlAlertTitle className="text-[16px] font-semibold">Desconectar a conta Google?</HtmlAlertTitle>
            <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Os eventos, e-mails e conversas guardados neste computador serão apagados.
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
