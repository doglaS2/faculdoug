// Regras de tela da aba Chat (design §12.5 da change add-google-workspace-integration), puras para teste.
import { formatTz, nowInTz, type ChatMessage, type ChatPerson, type ChatSpace } from '@faculdoug/core';
import { dateKey } from './format';

/** Rótulo do dia: "Hoje", "Ontem" ou `dd/mm` (fuso de São Paulo). */
export function chatDayLabel(iso: string, now: Date = new Date()): string {
  const key = dateKey(new Date(iso));
  if (key === dateKey(now)) return 'Hoje';
  const yesterday = nowInTz(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === dateKey(yesterday)) return 'Ontem';
  return formatTz(new Date(iso), 'dd/MM');
}

/** Hora curta da lista e dos balões: `HH:mm`. */
export const chatTime = (iso: string): string => formatTz(new Date(iso), 'HH:mm');

export interface ChatDay {
  label: string;
  items: { message: ChatMessage; showSender: boolean }[];
}

/**
 * Agrupa por dia, em ordem crescente, e marca o primeiro balão de cada sequência do mesmo remetente (o nome vai
 * acima dele). Sequências do próprio aluno não mostram nome.
 */
export function groupChatByDay(messages: ChatMessage[], now: Date = new Date()): ChatDay[] {
  const days: ChatDay[] = [];
  let prevSender: string | null = null;
  for (const m of messages) {
    const label = chatDayLabel(m.createdAt, now);
    let day = days.at(-1);
    if (!day || day.label !== label) {
      day = { label, items: [] };
      days.push(day);
      prevSender = null;
    }
    const sender = m.mine ? '\u0000self' : m.senderName;
    day.items.push({ message: m, showSender: !m.mine && sender !== prevSender });
    prevSender = sender;
  }
  return days;
}

export type ChatTextPart = { kind: 'text'; text: string } | { kind: 'link'; href: string };

/** Texto puro com os links `http(s)://` separados, para virarem `<a>` em nova aba (nunca HTML). */
export function linkifyChat(text: string): ChatTextPart[] {
  const parts: ChatTextPart[] = [];
  const re = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    // pontuação no fim fica fora do link
    const href = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (m.index > last) parts.push({ kind: 'text', text: text.slice(last, m.index) });
    parts.push({ kind: 'link', href });
    last = m.index + href.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/** Linhas do compositor: 1 a 6, pelo texto digitado. */
export const composerRows = (text: string): number => Math.min(6, Math.max(1, text.split('\n').length));

/** Inicial do avatar sem foto: primeira letra do nome, em maiúscula (pt-BR); `?` sem nome. */
export const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase('pt-BR');

// ---------- Busca de conversas e pessoas (change add-chat-search, design §5.2) ----------

export const CHAT_SEARCH_DEBOUNCE_MS = 300;
export const CHAT_PEOPLE_MIN_QUERY = 3;

/** Sem acento, minúsculo (pt-BR), espaços colapsados. */
export const normalizeSearch = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();

/** Conversas cujo nome contém a busca; busca vazia devolve todas, na mesma ordem. */
export function filterChatSpaces(spaces: readonly ChatSpace[], query: string): ChatSpace[] {
  const q = normalizeSearch(query);
  if (q === '') return [...spaces];
  return spaces.filter((s) => normalizeSearch(s.displayName).includes(q));
}

/** Pessoas sem DM entre as conversas mostradas. */
export function visiblePeople(people: readonly ChatPerson[], shownSpaceIds: ReadonlySet<string>): ChatPerson[] {
  return people.filter((p) => p.spaceId === null || !shownSpaceIds.has(p.spaceId));
}

/** Estado da seção "Pessoas da Unipampa" (§5.4). */
export function peopleSectionState(input: {
  /** busca com trim */
  query: string;
  /** `useDebounced(query, 300)` */
  debounced: string;
  peopleAllowed: boolean;
  isPending: boolean;
  isError: boolean;
  visibleCount: number;
}): 'none' | 'scope' | 'hint' | 'loading' | 'error' | 'empty' | 'list' {
  if (input.query === '') return 'none';
  if (!input.peopleAllowed) return 'scope';
  if (input.query.length < CHAT_PEOPLE_MIN_QUERY) return 'hint';
  if (input.debounced !== input.query || input.isPending) return 'loading';
  if (input.isError) return 'error';
  if (input.visibleCount === 0) return 'empty';
  return 'list';
}

/** Desfecho de uma falha do envio do rascunho (§5.5), pelo `ApiError.code`. */
export function draftFailure(code: string | null): 'refused' | 'expired' | 'scope' | 'failed' {
  if (code === 'dm_refused') return 'refused';
  if (code === 'not_found') return 'expired';
  if (code === 'feature_unavailable') return 'scope';
  return 'failed';
}
