// Regras de tela da aba Chat (design §12.5 da change add-google-workspace-integration), puras para teste.
import { formatTz, nowInTz, type ChatMessage, type ChatPerson, type ChatSpace } from '@faculdoug/core';
import { dateKey } from './format';
import { safeHttpUrl } from './url';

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

/**
 * Linha de prévia da lista de conversas: `Você: <texto>` quando a última mensagem é do próprio aluno (pelo id do
 * remetente, vindo do servidor como `mine`), senão `<remetente>: <texto>`. Sem corte por caracteres: o CSS trunca
 * com reticências na largura que sobrar.
 */
export function chatPreviewLine(last: ChatSpace['lastMessage']): string {
  if (!last) return '';
  return `${last.mine ? 'Você' : last.senderName}: ${last.text}`;
}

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

export type ChatTextPart = { kind: 'text'; text: string } | { kind: 'link'; href: string; text: string };

/**
 * Domínios de topo aceitos num link sem esquema (`meet.google.com/abc`). A lista fechada evita que `arquivo.pdf`,
 * `Node.js` ou `v1.2` virem link; com `http(s)://` ou `www.` qualquer domínio vale.
 */
const BARE_TLDS = new Set(
  [
    'com',
    'net',
    'org',
    'edu',
    'gov',
    'mil',
    'br',
    'io',
    'dev',
    'app',
    'me',
    'co',
    'info',
    'biz',
    'ai',
    'tv',
    'gle',
    'gl',
  ].concat([
    'ly',
    'us',
    'uk',
    'pt',
    'es',
    'de',
    'fr',
    'it',
    'nl',
    'eu',
    'xyz',
    'site',
    'online',
    'tech',
    'page',
    'link',
  ]),
);

// Um link com esquema http(s), ou um domínio com ao menos um ponto seguido de porta e caminho opcionais. O lookbehind
// impede começar no meio de uma palavra (inclusive acentuada), de um e-mail (`@`) ou de um caminho.
const LINK_RE =
  /(?<![\p{L}\p{N}_@.\/-])(?:https?:\/\/[^\s<>"']+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{2,5})?(?:[/?#][^\s<>"']*)?)/giu;

/** Tira do fim a pontuação da frase (`.,;:!?` e aspas) e o `)`/`]` sem par aberto dentro do link. */
function trimTrailing(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s.at(-1);
    if (last === undefined) return s;
    if ('.,;:!?\'"'.includes(last)) s = s.slice(0, -1);
    else if (last === ')' && s.split('(').length < s.split(')').length) s = s.slice(0, -1);
    else if (last === ']' && s.split('[').length < s.split(']').length) s = s.slice(0, -1);
    else return s;
  }
}

/** `href` seguro do trecho achado, ou `null` quando não é link (domínio de topo desconhecido, esquema inválido). */
function linkHref(found: string): string | null {
  if (/^https?:\/\//i.test(found)) return safeHttpUrl(found);
  const host = found.split(/[:/?#]/, 1)[0] ?? '';
  const tld = host.split('.').at(-1)?.toLowerCase() ?? '';
  if (!/^www\./i.test(host) && !BARE_TLDS.has(tld)) return null;
  return safeHttpUrl(`https://${found}`);
}

/**
 * Texto puro com os links separados, para virarem `<a>` em nova aba (nunca HTML). Aceita `http(s)://` e domínio sem
 * esquema (`meet.google.com/abc`, `www.x.com`), que abre com `https://`. Qualquer outro esquema continua texto.
 */
export function linkifyChat(text: string): ChatTextPart[] {
  const parts: ChatTextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const found = trimTrailing(m[0]);
    // parte local de um e-mail (`fulano.com@x.br`) não é link
    if (text[m.index + m[0].length] === '@') continue;
    const href = found === '' ? null : linkHref(found);
    if (href === null) continue;
    if (m.index > last) parts.push({ kind: 'text', text: text.slice(last, m.index) });
    parts.push({ kind: 'link', href, text: found });
    last = m.index + found.length;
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
  s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();

/** Conversas cujo nome contém a busca; busca vazia devolve todas, na mesma ordem. */
export function filterChatSpaces(spaces: readonly ChatSpace[], query: string): ChatSpace[] {
  const q = normalizeSearch(query);
  if (q === '') return [...spaces];
  return spaces.filter((s) => normalizeSearch(s.displayName).includes(q));
}

/** Pessoas sem DM entre as conversas mostradas. */
export function visiblePeople(
  people: readonly ChatPerson[],
  shownSpaceIds: ReadonlySet<string>,
): ChatPerson[] {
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
