import type { ChatAttachmentRef, ChatMessage, ChatPerson, ChatSpace, DirectMessageSent } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Hash, Loader2, Mic, Paperclip, Send, User, Users, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError, fetchChatAttachment, lookupDirectMessage, markChatSeen, sendChatMessage, uploadChatAttachment } from '@/lib/api';
import { CHAT_TRANSFER_BUSY_TEXT, chatFileProblem, previewKind } from '@/lib/attachments';
import { formatSize } from '@/lib/mail';
import { canRecord, useAudioRecorder } from '@/lib/recorder';
import { AttachmentCard, isCompactChatMedia } from './AttachmentCard';
import { RecorderBar } from './RecorderBar';
import {
  CHAT_PEOPLE_MIN_QUERY,
  CHAT_SEARCH_DEBOUNCE_MS,
  chatTime,
  composerRows,
  filterChatSpaces,
  groupChatByDay,
  initialOf,
  linkifyChat,
  peopleSectionState,
  visiblePeople,
} from '@/lib/chat';
import { featureScopeWarning } from '@/lib/google';
import { queryKeys, useChatMessages, useChatPeople, useChatSpaces, useGoogleStatus } from '@/lib/queries';
import { useDebounced } from '@/lib/use-debounced';
import { ChatDraft } from './ChatDraft';
import { ChatPeople, ChatSearchField } from './ChatSearch';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Aba Chat (design §12.5 da change add-google-workspace-integration): lista de conversas (360 px) e a conversa ao
// lado; abaixo de 1024 px a conversa abre por cima, com "Voltar". Texto sempre como texto, links em nova aba.

const TYPE_ICON = { DIRECT_MESSAGE: User, GROUP_CHAT: Users, SPACE: Hash } as const;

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

/**
 * Acompanha `visualViewport` no mobile (<1024px) para manter a conversa encaixada acima do teclado virtual.
 *
 * Enquanto a conversa está aberta, a página de fundo (a lista de conversas) fica travada com o body em
 * `position: fixed`: sem documento rolável, o iOS não rola o layout viewport ao abrir o teclado nem deixa o
 * toque arrastar o fundo, e a camada fixa só precisa seguir o `offsetTop`/`height` do visual viewport.
 * `overflow: hidden` no body não basta no iOS. Ao fechar, a posição de rolagem da lista volta como estava.
 */
function useMobileViewport(active: boolean): { height: number; offsetTop: number } | null {
  const [vv, setVv] = useState<{ height: number; offsetTop: number } | null>(null);
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setVv(null);
      return;
    }
    const mq = window.matchMedia('(max-width: 1023px)');
    const viewport = window.visualViewport;
    const body = document.body.style;
    let saved: { y: number; position: string; top: string; left: string; right: string; width: string } | null = null;
    const lock = () => {
      if (saved) return;
      saved = { y: window.scrollY, position: body.position, top: body.top, left: body.left, right: body.right, width: body.width };
      body.position = 'fixed';
      body.top = `-${saved.y}px`;
      body.left = '0';
      body.right = '0';
      body.width = '100%';
    };
    const unlock = () => {
      if (!saved) return;
      const { y, position, top, left, right, width } = saved;
      saved = null;
      Object.assign(body, { position, top, left, right, width });
      window.scrollTo({ top: y, behavior: 'instant' });
    };
    const sync = () => {
      if (!mq.matches) {
        unlock();
        setVv(null);
        return;
      }
      lock();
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
      unlock();
    };
  }, [active]);
  return vv;
}

export default function ChatTab() {
  const { data: status } = useGoogleStatus();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const selected = params.get('space');
  // rascunho de conversa nova (add-chat-search §5.3): `?pessoa=<userId>`
  const pessoa = params.get('pessoa');
  const threadOpen = selected !== null || pessoa !== null;
  const mobileVv = useMobileViewport(threadOpen);
  const allowed = status?.connected === true && status.grantedFeatures.includes('chat');
  const peopleAllowed = status?.grantedFeatures.includes('pessoas') === true;
  const scopeWarning = featureScopeWarning(status, 'chat');
  const { data: spaces, isPending, isError } = useChatSpaces(allowed);
  const [search, setSearch] = useState('');
  const query = search.trim();
  const debounced = useDebounced(query, CHAT_SEARCH_DEBOUNCE_MS);
  const people = useChatPeople(debounced, allowed && peopleAllowed && debounced.length >= CHAT_PEOPLE_MIN_QUERY);
  const [draftPerson, setDraftPerson] = useState<ChatPerson | null>(null);
  // `pessoa` lido no momento da resposta do envio (§5.3 onSent passo 4)
  const pessoaRef = useRef(pessoa);
  pessoaRef.current = pessoa;
  // segundo clique numa pessoa enquanto a consulta roda é ignorado
  const picking = useRef(false);

  const open = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete('pessoa');
      if (id) next.set('space', id);
      else next.delete('space');
      return next;
    });
  const openDraft = (person: ChatPerson) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete('space');
      next.set('pessoa', person.userId);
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
  const filtered = spaces ? filterChatSpaces(spaces, query) : [];
  const shownSpaceIds = new Set(filtered.map((s) => s.id));
  const shownPeople = visiblePeople(people.data ?? [], shownSpaceIds);
  const peopleState = peopleSectionState({
    query,
    debounced,
    peopleAllowed,
    isPending: people.isPending,
    isError: people.isError,
    visibleCount: shownPeople.length,
  });

  const pickPerson = async (person: ChatPerson) => {
    if (person.spaceId) {
      open(person.spaceId);
      return;
    }
    if (picking.current) return;
    picking.current = true;
    try {
      const { spaceId } = await lookupDirectMessage(person.userId);
      if (spaceId) {
        await queryClient.refetchQueries({ queryKey: queryKeys.chatSpaces });
        // a pessoa agora tem DM e sai da seção
        void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] });
        open(spaceId);
      } else {
        setDraftPerson(person);
        openDraft(person);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'not_found') {
        void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] });
        toast('A busca dessa pessoa expirou. Procure de novo.');
      } else {
        toast('Não consegui abrir a conversa. Tente de novo em instantes.');
      }
    } finally {
      picking.current = false;
    }
  };

  const onSent = async ({ spaceId, message }: DirectMessageSent) => {
    const sentTo = draftPerson?.userId ?? null;
    queryClient.setQueryData(queryKeys.chatMessages(spaceId), [message]);
    await queryClient.refetchQueries({ queryKey: queryKeys.chatSpaces });
    void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] });
    // A2: só o rascunho da pessoa do envio é limpo; o rascunho de outra pessoa, aberto durante o envio, fica intacto
    setDraftPerson((d) => (d?.userId === sentTo ? null : d));
    // se o aluno saiu do rascunho durante o envio, a conversa só aparece na lista
    if (sentTo !== null && pessoaRef.current === sentTo) open(spaceId);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <section aria-label="Conversas" data-chat-list className="glass-surface overflow-hidden rounded-[16px] lg:rounded-[14px]">
        <ChatSearchField value={search} onChange={setSearch} />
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
        ) : filtered.length === 0 ? (
          <p data-chat-filter-empty className="p-5 text-[14px]" style={{ color: 'var(--text-muted)' }}>
            Nenhuma conversa com esse nome.
          </p>
        ) : (
          <ul className={query === '' ? 'lg:max-h-[calc(100vh-260px)] lg:min-h-[240px] lg:overflow-y-auto' : 'lg:max-h-[calc(100vh-260px)] lg:overflow-y-auto'}>
            {filtered.map((s) => (
              <li key={s.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                <SpaceItem s={s} selected={s.id === selected} onOpen={() => open(s.id)} />
              </li>
            ))}
          </ul>
        )}
        {query !== '' && peopleState !== 'none' ? (
          <ChatPeople state={peopleState} people={shownPeople} selectedId={pessoa} onPick={(p) => void pickPerson(p)} />
        ) : null}
      </section>

      {/* no celular, o after: pinta o fundo abaixo da conversa: nenhum quadro do teclado abrindo mostra a lista */}
      <section
        aria-label="Conversa"
        className={
          threadOpen
            ? 'fixed inset-x-0 top-0 z-40 flex h-[100dvh] flex-col bg-bg after:absolute after:inset-x-0 after:top-full after:h-[100lvh] after:bg-bg lg:static lg:z-auto lg:block lg:h-auto lg:bg-transparent lg:after:hidden'
            : 'hidden lg:block'
        }
        style={threadOpen && mobileVv ? { height: `${mobileVv.height}px`, top: `${mobileVv.offsetTop}px` } : undefined}
      >
        {selected && space ? (
          <Thread key={space.id} space={space} onBack={() => open(null)} />
        ) : pessoa !== null && draftPerson?.userId === pessoa ? (
          <ChatDraft
            key={pessoa}
            person={draftPerson}
            canCreate={status?.grantedFeatures.includes('conversas') === true}
            onBack={() => {
              setDraftPerson(null);
              open(null);
            }}
            onSent={(sent) => void onSent(sent)}
          />
        ) : (
          <div className="glass-surface flex h-full min-h-[240px] flex-col rounded-none lg:rounded-[14px]">
            {threadOpen ? (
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
              {(selected && spaces) || pessoa !== null ? 'Conversa não encontrada.' : 'Escolha uma conversa.'}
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
  /** Anexo escolhido ou gravado (add-chat-mail-attachments §8.5); `ref` é o do upload já feito, reaproveitado. */
  file: File | null;
  ref: ChatAttachmentRef | null;
  /** Progresso do upload, de 0 a 1. */
  progress: number;
  /** Por que falhou: o Google recusou o arquivo, outra transferência ocupa a vez, ou o resto. */
  failure: 'rejected' | 'busy' | null;
}

/** Botões de anexar e gravar do compositor do Chat (§8.8). */
const COMPOSER_ICON_BTN = `${INBOX_BTN} h-10 shrink-0 rounded-[12px] lg:rounded-[10px]`;
const COMPOSER_ICON_STYLE = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' } as const;

/** Mensagem só com uma imagem, áudio ou vídeo: a bolha perde o padding e a mídia fica quase colada na borda. */
function mediaOnly(m: ChatMessage): boolean {
  const [a] = m.attachments;
  return m.text === '' && m.attachments.length === 1 && a !== undefined && isCompactChatMedia(a.mimeType, a.driveUrl, a.kind === 'unavailable');
}

/**
 * Bolha de uma mensagem do Chat (variante C do player): só áudio vira a própria cápsula, sem moldura (o player pinta
 * a pílula); só foto ou vídeo ganha 280 px e 4 px de borda; o resto segue a bolha de texto.
 */
function bubbleLayout(m: ChatMessage): { className: string; colored: boolean } {
  if (!mediaOnly(m)) return { className: 'max-w-[80%] rounded-[14px] px-3 py-2', colored: true };
  const kind = previewKind(m.attachments[0]?.mimeType ?? '');
  if (kind === 'audio') return { className: 'w-[300px] max-w-[80%]', colored: false };
  return { className: 'w-[280px] max-w-[80%] rounded-[14px] p-1', colored: true };
}

function MessageText({ text }: { text: string }) {
  return (
    <>
      {linkifyChat(text).map((p, i) =>
        p.kind === 'text' ? (
          <Fragment key={i}>{p.text}</Fragment>
        ) : (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
            style={{ overflowWrap: 'anywhere' }}
          >
            {p.text}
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
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inFlight = useRef(new Set<string>());

  /** Arquivo escolhido ou gravado: recusado vira toast; senão substitui o chip (um só por mensagem). */
  const choose = (f: File | null | undefined) => {
    if (!f) return;
    const problem = chatFileProblem(f);
    if (problem !== null) {
      toast(problem);
      return;
    }
    setFile(f);
  };
  const recorder = useAudioRecorder(choose);
  const recordable = canRecord();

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
    const update = (patch: Partial<Pending>) => setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, ...patch } : x)));
    update({ status: 'sending', failure: null, progress: 0 });
    let ref = p.ref;
    try {
      if (p.file && ref === null) {
        // a nova tentativa reaproveita o ref já obtido; só sobe de novo se ele expirou (§14.3)
        // só re-renderiza quando o percentual inteiro muda
        let shown = -1;
        const onProgress = (fraction: number) => {
          const percent = Math.round(fraction * 100);
          if (percent === shown) return;
          shown = percent;
          update({ progress: fraction });
        };
        ref = (await uploadChatAttachment(space.id, p.file, p.file.name, onProgress)).ref;
        update({ ref });
      }
      const sent = await sendChatMessage(space.id, { text: p.text, clientId: p.clientId, attachment: ref });
      queryClient.setQueryData<ChatMessage[]>(queryKeys.chatMessages(space.id), (old) => (old && !old.some((m) => m.name === sent.name) ? [...old, sent] : old));
      setPending((list) => list.filter((x) => x.clientId !== p.clientId));
      void queryClient.invalidateQueries({ queryKey: queryKeys.chatSpaces });
    } catch (err) {
      // nunca reenvia sozinho: o balão mostra "Não enviada. Tentar de novo"
      const code = err instanceof ApiError ? err.code : null;
      if (code === 'attachment_expired') update({ status: 'failed', ref: null });
      else if (code === 'blocked_file_type' || code === 'attachment_rejected') update({ status: 'failed', failure: 'rejected' });
      else if (code === 'chat_transfer_busy') update({ status: 'failed', failure: 'busy' });
      else update({ status: 'failed' });
    } finally {
      inFlight.current.delete(p.clientId);
    }
  };

  const sending = pending.some((p) => p.status === 'sending');
  const canSubmit = !sending && recorder.status === 'idle' && (draft.trim() !== '' || file !== null);
  const submit = () => {
    if (!canSubmit || draft.length > 4096) return;
    const p: Pending = { clientId: crypto.randomUUID(), text: draft, status: 'sending', file, ref: null, progress: 0, failure: null };
    setPending((list) => [...list, p]);
    setDraft('');
    setFile(null);
    void deliver(p);
  };
  const stopRecording = async () => {
    const recorded = await recorder.stop();
    if (recorded) choose(recorded);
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
                    className={`${bubbleLayout(m).className} text-[14px] leading-relaxed`}
                    style={{
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      ...(m.mine ? { color: 'var(--primary-fg)' } : { color: 'var(--text)' }),
                      ...(bubbleLayout(m).colored ? { backgroundColor: m.mine ? 'var(--primary)' : 'var(--surface-2)' } : {}),
                    }}
                  >
                    {m.text !== '' ? <MessageText text={m.text} /> : null}
                    {m.attachments.length > 0 ? (
                      <div className={mediaOnly(m) ? 'space-y-1.5' : 'my-1 space-y-1.5'} style={{ whiteSpace: 'normal' }}>
                        {m.attachments.map((a) => (
                          <AttachmentCard
                            key={a.index}
                            name={a.name}
                            mimeType={a.mimeType}
                            size={null}
                            load={() => fetchChatAttachment(space.id, m.name, a.index, a.mimeType)}
                            autoLoad={previewKind(a.mimeType) === 'image'}
                            errorText="Não consegui abrir o anexo."
                            driveUrl={a.driveUrl}
                            unavailable={a.kind === 'unavailable'}
                            variant="chat"
                            mine={m.mine}
                            time={mediaOnly(m) ? chatTime(m.createdAt) : undefined}
                          />
                        ))}
                      </div>
                    ) : null}
                    {mediaOnly(m) ? null : (
                      <span className={m.attachments.length > 0 ? 'mt-0.5 block px-1.5 text-right text-[11px]' : 'ml-2 align-bottom text-[11px]'}>
                        {chatTime(m.createdAt)}
                      </span>
                    )}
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
              {p.file ? (
                <span data-chat-pending-file className="flex items-center gap-1.5 text-[13px]">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {p.file.name}
                </span>
              ) : null}
            </div>
            {p.status === 'sending' ? (
              <span className="px-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {p.file && p.ref === null ? `Enviando anexo… ${Math.round(p.progress * 100)}%` : 'Enviando…'}
              </span>
            ) : p.failure === 'rejected' ? (
              <span className="flex items-center gap-2 px-1 text-[12px]" style={{ color: 'var(--text)' }}>
                O Google recusou este arquivo.
                <button
                  type="button"
                  data-chat-discard
                  onClick={() => setPending((list) => list.filter((x) => x.clientId !== p.clientId))}
                  className="focus-ring rounded-[6px] px-1 font-semibold underline underline-offset-2"
                >
                  Descartar
                </button>
              </span>
            ) : (
              <button type="button" data-chat-retry onClick={() => void deliver(p)} className="focus-ring rounded-[6px] px-1 text-[12px] font-semibold underline underline-offset-2" style={{ color: 'var(--text)' }}>
                {p.failure === 'busy' ? CHAT_TRANSFER_BUSY_TEXT : 'Não enviada. Tentar de novo'}
              </button>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {file ? (
        <ul data-chat-attachment-chip className="mx-3 mb-1 space-y-1.5 rounded-[12px] p-3 lg:mx-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          <li className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
            <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
            <span className="truncate font-medium">{file.name}</span>
            <span style={{ color: 'var(--text-muted)' }}>{formatSize(file.size)}</span>
            <button
              type="button"
              aria-label="Remover anexo"
              onClick={() => setFile(null)}
              className="focus-ring ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </li>
        </ul>
      ) : null}
      <form
        className="flex shrink-0 items-end gap-2 border-t px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:px-4 lg:py-3"
        style={{ borderColor: 'var(--border)' }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <button type="button" data-chat-attach aria-label="Anexar arquivo" onClick={() => fileRef.current?.click()} className={COMPOSER_ICON_BTN} style={COMPOSER_ICON_STYLE}>
          <Paperclip className="h-4 w-4" aria-hidden />
        </button>
        <input
          ref={fileRef}
          type="file"
          className="sr-only"
          aria-label="Arquivo do anexo"
          data-chat-file
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {recordable && recorder.status === 'idle' ? (
          <button type="button" data-chat-record aria-label="Gravar áudio" onClick={() => void recorder.start()} className={COMPOSER_ICON_BTN} style={COMPOSER_ICON_STYLE}>
            <Mic className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
        {recorder.status === 'recording' ? (
          <RecorderBar seconds={recorder.seconds} onCancel={() => recorder.cancel()} onStop={() => void stopRecording()} />
        ) : (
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
        )}
        <button
          type="submit"
          data-chat-send
          disabled={!canSubmit}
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
