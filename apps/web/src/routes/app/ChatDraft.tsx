import type { ChatPerson, DirectMessageSent } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Loader2, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, sendDirectMessage } from '@/lib/api';
import { composerRows, draftFailure } from '@/lib/chat';
import { featureScopeWarning } from '@/lib/google';
import { queryKeys, useGoogleStatus } from '@/lib/queries';
import { PersonAvatar } from './ChatSearch';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Rascunho de uma conversa nova (change add-chat-search, design §5.5): nada é criado no Google até o primeiro
// envio. Marcação portada de docs/designs/inbox/chat-busca.html (design §6).

interface PendingDraft {
  clientId: string;
  text: string;
  status: 'sending' | 'failed';
  refused: boolean;
  expired: boolean;
}

const BUBBLE_STYLE = { whiteSpace: 'pre-wrap', wordBreak: 'break-word', backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' } as const;

export function ChatDraft({
  person,
  canCreate,
  onBack,
  onSent,
}: {
  person: ChatPerson;
  canCreate: boolean;
  onBack: () => void;
  onSent: (sent: DirectMessageSent) => void;
}) {
  const queryClient = useQueryClient();
  const { data: status } = useGoogleStatus();
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<PendingDraft | null>(null);
  const inFlight = useRef(false);

  const deliver = async (p: PendingDraft) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending({ ...p, status: 'sending', refused: false, expired: false });
    try {
      const sent = await sendDirectMessage({ userId: person.userId, text: p.text, clientId: p.clientId });
      onSent(sent);
    } catch (err) {
      // nunca reenvia sozinho
      const failure = draftFailure(err instanceof ApiError ? err.code : null);
      setPending({ ...p, status: 'failed', refused: failure === 'refused', expired: failure === 'expired' });
      if (failure === 'scope') void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
      if (failure === 'expired') void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] });
    } finally {
      inFlight.current = false;
    }
  };

  const canSubmit = pending === null && draft.trim() !== '';
  const submit = () => {
    if (!canSubmit || draft.length > 4096) return;
    const p: PendingDraft = { clientId: crypto.randomUUID(), text: draft, status: 'sending', refused: false, expired: false };
    setDraft('');
    void deliver(p);
  };

  return (
    <article data-chat-draft={person.userId} className="flex h-full min-h-0 flex-1 flex-col bg-bg lg:glass-surface lg:min-h-[480px] lg:rounded-[14px]">
      <header
        className="flex shrink-0 items-center gap-2.5 border-b px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] lg:gap-3 lg:px-4 lg:py-3"
        style={{ borderColor: 'var(--border)' }}
      >
        <button type="button" data-chat-back onClick={onBack} className={`${INBOX_BTN} shrink-0 lg:hidden`} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Voltar
        </button>
        <PersonAvatar person={person} size={24} />
        <div className="min-w-0">
          <h2 data-chat-thread-name className="min-w-0 truncate text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
            {person.displayName}
          </h2>
          <p data-chat-draft-email className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {person.email}
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5 lg:max-h-[calc(100vh-320px)] lg:min-h-[300px] lg:px-4 lg:py-4" aria-live="polite">
        {pending === null ? (
          <p data-chat-draft-empty className="pt-6 text-center text-[14px]" style={{ color: 'var(--text-muted)' }}>
            Vocês ainda não têm uma conversa no Chat. Ela começa quando você enviar a primeira mensagem.
          </p>
        ) : (
          <div data-chat-pending={pending.status} className="flex flex-col items-end">
            <div className="max-w-[80%] rounded-[14px] px-3 py-2 text-[14px] leading-relaxed" style={BUBBLE_STYLE}>
              {pending.text}
            </div>
            {pending.status === 'sending' ? (
              <span className="px-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Enviando…
              </span>
            ) : pending.refused || pending.expired ? (
              <span className="flex items-center gap-2 px-1 text-[12px]" style={{ color: 'var(--text)' }}>
                {pending.refused ? 'O Google não deixou começar uma conversa com essa pessoa.' : <span data-chat-draft-expired>A busca dessa pessoa expirou. Procure de novo.</span>}
                <button type="button" data-chat-discard onClick={() => setPending(null)} className="focus-ring rounded-[6px] px-1 font-semibold underline underline-offset-2">
                  Descartar
                </button>
              </span>
            ) : (
              <button
                type="button"
                data-chat-retry
                onClick={() => void deliver(pending)}
                className="focus-ring rounded-[6px] px-1 text-[12px] font-semibold underline underline-offset-2"
                style={{ color: 'var(--text)' }}
              >
                Não enviada. Tentar de novo
              </button>
            )}
          </div>
        )}
      </div>

      {canCreate ? (
        <form
          className="flex shrink-0 items-end gap-2 border-t px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:px-4 lg:py-3"
          style={{ borderColor: 'var(--border)' }}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            data-chat-input
            aria-label="Mensagem"
            placeholder="Escreva a primeira mensagem"
            value={draft}
            maxLength={4096}
            rows={composerRows(draft)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter envia; Shift+Enter quebra linha
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            className="focus-ring block min-h-10 min-w-0 flex-1 resize-none rounded-[12px] px-3 py-2 text-[16px] leading-relaxed lg:rounded-[10px] lg:text-[14px]"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          />
          <button
            type="submit"
            data-chat-send
            disabled={!canSubmit}
            className={`${INBOX_BTN_PRIMARY} h-10 shrink-0 rounded-[12px] disabled:opacity-50 lg:rounded-[10px]`}
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            {pending?.status === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Enviar
          </button>
        </form>
      ) : (
        <div
          data-chat-draft-scope
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:px-4 lg:py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <p className="flex items-start gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden style={{ color: 'var(--warning)' }} />
            <span>{featureScopeWarning(status, 'conversas') ?? 'Reconecte sua conta Google em Configurações para liberar as conversas novas no Chat.'}</span>
          </p>
          <Link to="/app/configuracoes" className="focus-ring inline-flex h-9 items-center rounded-[999px] px-4 text-[13px] font-semibold" style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
            Reconectar
          </Link>
        </div>
      )}
    </article>
  );
}
