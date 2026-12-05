import type { ChatMessage, ChatSpace } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Hash, Loader2, Send, User, Users } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { markChatSeen, sendChatMessage } from '@/lib/api';
import { chatTime, composerRows, groupChatByDay, linkifyChat } from '@/lib/chat';
import { featureScopeWarning } from '@/lib/google';
import { queryKeys, useChatMessages, useChatSpaces, useGoogleStatus } from '@/lib/queries';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Aba Chat (design §12.5 da change add-google-workspace-integration): lista de conversas (360 px) e a conversa ao
// lado; abaixo de 1024 px a conversa abre por cima, com "Voltar". Texto sempre como texto, links em nova aba.

const TYPE_ICON = { DIRECT_MESSAGE: User, GROUP_CHAT: Users, SPACE: Hash } as const;

/** Primeira letra do primeiro nome, em maiúscula (improve-chat-people §8). */
const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase('pt-BR');

/**
 * Foto ou inicial da outra pessoa da DM (improve-chat-people §8): a foto é decorativa (`alt=""`), porque o nome já
 * está escrito ao lado. DM chamada "Conversa", grupo e espaço devolvem `null` (fica o ícone de hoje).
 */
function DmAvatar({ space, size }: { space: ChatSpace; size: 36 | 24 }) {
  if (space.type !== 'DIRECT_MESSAGE') return null;
  const box = size === 36 ? 'h-9 w-9' : 'h-6 w-6';
  if (space.avatar) return <img data-chat-avatar src={space.avatar} alt="" width={size} height={size} className={`${box} shrink-0 rounded-full object-cover`} />;
  if (space.displayName === 'Conversa') return null;
  const initial = initialOf(space.displayName);
  return (
    <span
      data-chat-avatar-initial={initial}
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size === 36 ? 'text-[14px]' : 'text-[11px]'}`}
      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
    >
      {initial}
    </span>
  );
}

/** Acompanha `visualViewport` no mobile (<1024px) para manter a conversa encaixada acima do teclado virtual. */
function useMobileViewport(active: boolean): { height: number; offsetTop: number } | null {
  const [vv, setVv] = useState<{ height: number; offsetTop: number } | null>(null);
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setVv(null);
      return;
    }
    const mq = window.matchMedia('(max-width: 1023px)');
    const viewport = window.visualViewport;
    const sync = () => {
      if (!mq.matches) {
        setVv(null);
        return;
      }
      setVv({ height: Math.round(viewport.height), offsetTop: Math.round(viewport.offsetTop) });
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    mq.addEventListener('change', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      mq.removeEventListener('change', sync);
    };
  }, [active]);
  return vv;
}

export default function ChatTab() {
  const { data: status } = useGoogleStatus();
  const [params, setParams] = useSearchParams();
  const selected = params.get('space');
  const mobileVv = useMobileViewport(selected !== null);
  const allowed = status?.connected === true && status.grantedFeatures.includes('chat');
  const scopeWarning = featureScopeWarning(status, 'chat');
  const { data: spaces, isPending, isError } = useChatSpaces(allowed);

  const open = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id) next.set('space', id);
      else next.delete('space');
      return next;
    });

  if (scopeWarning || (status && !allowed)) {
    return (
      <div data-chat-scope role="status" className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[14px] px-4 py-3">
        <p className="flex items-start gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden />
          <span>{scopeWarning ?? 'Reconecte sua conta Google em Configurações para liberar o Chat.'}</span>
        </p>
        <Link to="/app/configuracoes" className="focus-ring inline-flex h-9 items-center rounded-[999px] px-4 text-[13px] font-semibold" style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
          Reconectar
        </Link>
      </div>
    );
  }

  const space = spaces?.find((s) => s.id === selected) ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <section aria-label="Conversas" data-chat-list className="glass-surface overflow-hidden rounded-[16px] lg:rounded-[14px]">
        {isPending ? (
          <div aria-busy="true" className="h-64 animate-pulse" />
        ) : isError ? (
          <p className="p-5 text-[14px]" style={{ color: 'var(--text)' }}>
            Não consegui carregar as conversas. Tente de novo em instantes.
          </p>
        ) : spaces.length === 0 ? (
          <p data-chat-empty className="p-5 text-[14px]" style={{ color: 'var(--text-muted)' }}>
            Nenhuma conversa ainda.
          </p>
        ) : (
          <ul className="lg:max-h-[calc(100vh-200px)] lg:min-h-[240px] lg:overflow-y-auto">
            {spaces.map((s) => (
              <li key={s.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                <SpaceItem s={s} selected={s.id === selected} onOpen={() => open(s.id)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Conversa"
        className={
          selected
            ? 'fixed inset-x-0 top-0 z-40 flex h-[100dvh] flex-col bg-bg lg:static lg:z-auto lg:block lg:h-auto lg:bg-transparent'
            : 'hidden lg:block'
        }
        style={selected && mobileVv ? { height: `${mobileVv.height}px`, top: `${mobileVv.offsetTop}px` } : undefined}
      >
        {selected && space ? (
          <Thread key={space.id} space={space} onBack={() => open(null)} />
        ) : (
          <div className="glass-surface flex h-full min-h-[240px] flex-col rounded-none lg:rounded-[14px]">
            {selected ? (
              <div
                className="flex items-center gap-2 border-b px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] lg:hidden"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  data-chat-back
                  onClick={() => open(null)}
                  className={INBOX_BTN}
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  Voltar
                </button>
              </div>
            ) : null}
            <div className="flex flex-1 items-center justify-center p-6 text-[14px]" style={{ color: 'var(--text-muted)' }}>
              {selected && spaces ? 'Conversa não encontrada.' : 'Escolha uma conversa.'}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function SpaceItem({ s, selected, onOpen }: { s: ChatSpace; selected: boolean; onOpen: () => void }) {
  const Icon = TYPE_ICON[s.type];
  return (
    <button
      type="button"
      data-chat-space={s.id}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
      className="focus-ring flex w-full items-start gap-3 px-4 py-3 text-left"
      style={{ backgroundColor: selected ? 'var(--surface-2)' : 'transparent', color: 'var(--text)' }}
    >
      {DmAvatar({ space: s, size: 36 }) ?? (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span data-chat-space-name className={`truncate text-[14px] ${s.unseenCount > 0 ? 'font-bold' : 'font-semibold'}`}>
            {s.displayName}
          </span>
          <span className="shrink-0 text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {s.lastMessage ? chatTime(s.lastMessage.createdAt) : ''}
          </span>
        </span>
        <span className="flex items-center justify-between gap-3">
          <span className="block truncate text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {s.lastMessage ? `${s.lastMessage.senderName}: ${s.lastMessage.text}` : ''}
          </span>
          {s.unseenCount > 0 ? (
            <span data-chat-unseen className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[999px] px-1.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}>
              {s.unseenCount}
              <span className="sr-only"> não vistas</span>
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

interface Pending {
  clientId: string;
  text: string;
  status: 'sending' | 'failed';
}

function MessageText({ text }: { text: string }) {
  return (
    <>
      {linkifyChat(text).map((p, i) =>
        p.kind === 'text' ? (
          <Fragment key={i}>{p.text}</Fragment>
        ) : (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {p.href}
          </a>
        ),
      )}
    </>
  );
}

function Thread({ space, onBack }: { space: ChatSpace; onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data: messages, isPending, isError, refetch } = useChatMessages(space.id);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(new Set<string>());

  // Ao abrir, e a cada mensagem nova de outra pessoa com a conversa aberta: marca como vista (o badge some).
  const loaded = messages !== undefined;
  const lastOther = messages?.filter((m) => !m.mine).at(-1)?.name ?? null;
  useEffect(() => {
    if (!loaded) return;
    void markChatSeen(space.id)
      .catch(() => undefined)
      .finally(() => void queryClient.invalidateQueries({ queryKey: queryKeys.chatSpaces }));
  }, [space.id, lastOther, loaded, queryClient]);

  // Rolagem até o fim ao abrir e quando chega mensagem.
  const total = (messages?.length ?? 0) + pending.length;
  useLayoutEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [total]);

  const deliver = async (p: Pending) => {
    if (inFlight.current.has(p.clientId)) return;
    inFlight.current.add(p.clientId);
    setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, status: 'sending' } : x)));
    try {
      const sent = await sendChatMessage(space.id, { text: p.text, clientId: p.clientId });
      queryClient.setQueryData<ChatMessage[]>(queryKeys.chatMessages(space.id), (old) => (old && !old.some((m) => m.name === sent.name) ? [...old, sent] : old));
      setPending((list) => list.filter((x) => x.clientId !== p.clientId));
      void queryClient.invalidateQueries({ queryKey: queryKeys.chatSpaces });
    } catch {
      // nunca reenvia sozinho: o balão mostra "Não enviada. Tentar de novo"
      setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, status: 'failed' } : x)));
    } finally {
      inFlight.current.delete(p.clientId);
    }
  };

  const sending = pending.some((p) => p.status === 'sending');
  const submit = () => {
    const text = draft.trim();
    if (text === '' || text.length > 4096 || sending) return;
    const p: Pending = { clientId: crypto.randomUUID(), text: draft, status: 'sending' };
    setPending((list) => [...list, p]);
    setDraft('');
    void deliver(p);
  };

  const Icon = TYPE_ICON[space.type];
  return (
    <article
      data-chat-thread={space.id}
      className="flex h-full min-h-0 flex-1 flex-col bg-bg lg:glass-surface lg:min-h-[480px] lg:rounded-[14px]"
    >
      <header
        className="flex shrink-0 items-center gap-2.5 border-b px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] lg:gap-3 lg:px-4 lg:py-3"
        style={{ borderColor: 'var(--border)' }}
      >
        <button type="button" data-chat-back onClick={onBack} className={`${INBOX_BTN} shrink-0 lg:hidden`} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Voltar
        </button>
        {DmAvatar({ space, size: 24 }) ?? <Icon className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-2)' }} aria-hidden />}
        <h2 data-chat-thread-name className="min-w-0 truncate text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
          {space.displayName}
        </h2>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5 lg:max-h-[calc(100vh-320px)] lg:min-h-[300px] lg:px-4 lg:py-4" aria-live="polite">
        {isPending ? (
          <div aria-busy="true" className="h-40 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
        ) : isError && !messages ? (
          <div role="alert" className="space-y-2">
            <p className="text-[14px]" style={{ color: 'var(--text)' }}>
              Não consegui carregar a conversa.
            </p>
            <button type="button" onClick={() => void refetch()} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
              Tentar de novo
            </button>
          </div>
        ) : (
          groupChatByDay(messages ?? []).map((day) => (
            <div key={day.label} className="space-y-1.5" data-chat-day={day.label}>
              <p className="text-center text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                {day.label}
              </p>
              {day.items.map(({ message: m, showSender }) => (
                <div key={m.name} data-chat-message={m.name} data-chat-mine={m.mine ? '' : undefined} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
                  {showSender ? (
                    <span data-chat-sender className="px-1 text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                      {m.senderName}
                    </span>
                  ) : null}
                  <div
                    data-chat-bubble
                    className="max-w-[80%] rounded-[14px] px-3 py-2 text-[14px] leading-relaxed"
                    style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', ...(m.mine ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' } : { backgroundColor: 'var(--surface-2)', color: 'var(--text)' }) }}
                  >
                    <MessageText text={m.text} />
                    <span className="ml-2 align-bottom text-[11px]">{chatTime(m.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
        {pending.map((p) => (
          <div key={p.clientId} data-chat-pending={p.status} className="flex flex-col items-end">
            <div className="max-w-[80%] rounded-[14px] px-3 py-2 text-[14px] leading-relaxed" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
              {p.text}
            </div>
            {p.status === 'sending' ? (
              <span className="px-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Enviando…
              </span>
            ) : (
              <button type="button" data-chat-retry onClick={() => void deliver(p)} className="focus-ring rounded-[6px] px-1 text-[12px] font-semibold underline underline-offset-2" style={{ color: 'var(--text)' }}>
                Não enviada. Tentar de novo
              </button>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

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
          placeholder="Escreva uma mensagem"
          value={draft}
          maxLength={4096}
          rows={composerRows(draft)}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setTimeout(() => endRef.current?.scrollIntoView({ block: 'end' }), 150)}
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
          disabled={sending || draft.trim() === ''}
          className={`${INBOX_BTN_PRIMARY} h-10 shrink-0 rounded-[12px] disabled:opacity-50 lg:rounded-[10px]`}
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          Enviar
        </button>
      </form>
    </article>
  );
}
