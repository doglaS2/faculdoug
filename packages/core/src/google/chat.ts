// Google Chat (design D10 e §7.4 da change add-google-workspace-integration): espaços, mensagens só dos espaços
// com atividade nova (primeira vez: 50 dos últimos 30 dias; depois, incremental por `createTime`), no máximo 500
// por espaço, nome de DM pelos remetentes e uma notificação por conversa e por execução.
import type { ChatMessage, ChatSpace } from '../api-types';
import { createLock, type DbAdapter, type DbTx } from '../db/adapter';
import { listChatSenders, trimChatMessages, upsertChatMessages, type ChatMessageInput, type ChatMessageRow } from '../db/repositories/chat-messages';
import { getChatSpace, setChatSpaceCursor, setChatSpaceName, upsertChatSpaces, type ChatSpaceType } from '../db/repositories/chat-spaces';
import { getMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { chatMessageNotification } from '../domain/notification-rules';
import { unixToIso } from '../domain/time';
import type { GoogleClient } from './client';
import { GoogleParseError } from './errors';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** Janela da primeira busca de um espaço (design §7.4 passo 3). */
export const FIRST_FETCH_DAYS = 30;
export const UNKNOWN_SENDER = 'Alguém';
const SPACE_TYPES = new Set<ChatSpaceType>(['DIRECT_MESSAGE', 'GROUP_CHAT', 'SPACE']);

interface ApiSpace {
  name?: unknown;
  spaceType?: unknown;
  displayName?: unknown;
  lastActiveTime?: unknown;
}

interface ApiMessage {
  name?: unknown;
  sender?: { name?: unknown; displayName?: unknown };
  text?: unknown;
  attachment?: unknown;
  createTime?: unknown;
  thread?: { name?: unknown };
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Mensagem da API para a linha de `chat_messages`; formato inesperado vira `GoogleParseError('chat')`. */
export function toChatMessageInput(spaceName: string, m: ApiMessage): ChatMessageInput & { createTimeRaw: string } {
  const ms = typeof m.createTime === 'string' ? Date.parse(m.createTime) : NaN;
  if (!nonEmpty(m.name) || !nonEmpty(m.sender?.name) || Number.isNaN(ms)) throw new GoogleParseError('chat');
  const text = typeof m.text === 'string' && m.text !== '' ? m.text : Array.isArray(m.attachment) && m.attachment.length > 0 ? '[anexo]' : '';
  return {
    name: m.name,
    space_name: spaceName,
    sender_id: m.sender.name,
    sender_name: nonEmpty(m.sender.displayName) ? m.sender.displayName : UNKNOWN_SENDER,
    text,
    create_time: Math.floor(ms / 1000),
    thread_name: nonEmpty(m.thread?.name) ? m.thread.name : null,
    createTimeRaw: m.createTime as string,
  };
}

/**
 * Nome exibido (design §7.4 passo 2): `SPACE` e `GROUP_CHAT` com nome usam o `displayName`; DM e grupo sem nome
 * usam os nomes distintos dos outros remetentes, sem "Alguém", unidos por ", "; sem nenhum, "Conversa".
 */
export function conversationName(type: ChatSpaceType, displayName: string, senders: readonly { sender_id: string; sender_name: string }[], selfId: string): string {
  if (type !== 'DIRECT_MESSAGE' && displayName.trim() !== '') return displayName;
  const names: string[] = [];
  for (const s of senders) if (s.sender_id !== selfId && s.sender_name !== UNKNOWN_SENDER && !names.includes(s.sender_name)) names.push(s.sender_name);
  return names.length > 0 ? names.join(', ') : 'Conversa';
}

const q = (params: [string, string][]) => params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

/** `GET spaces?pageSize=1000` com paginação. */
export async function listChatSpaces(client: GoogleClient, signal?: AbortSignal): Promise<{ name: string; type: ChatSpaceType; displayName: string; lastActiveAt: number | null }[]> {
  const out: { name: string; type: ChatSpaceType; displayName: string; lastActiveAt: number | null }[] = [];
  let pageToken: string | null = null;
  do {
    const params: [string, string][] = [['pageSize', '1000']];
    if (pageToken) params.push(['pageToken', pageToken]);
    const res: { spaces?: unknown; nextPageToken?: unknown } = await client.getJson('chat', `${client.endpoints.chat}/spaces?${q(params)}`, signal);
    if (res.spaces !== undefined && !Array.isArray(res.spaces)) throw new GoogleParseError('chat');
    for (const s of (res.spaces ?? []) as ApiSpace[]) {
      if (!nonEmpty(s.name) || typeof s.spaceType !== 'string' || !SPACE_TYPES.has(s.spaceType as ChatSpaceType)) throw new GoogleParseError('chat');
      const active = typeof s.lastActiveTime === 'string' ? Date.parse(s.lastActiveTime) : NaN;
      out.push({ name: s.name, type: s.spaceType as ChatSpaceType, displayName: typeof s.displayName === 'string' ? s.displayName : '', lastActiveAt: Number.isNaN(active) ? null : Math.floor(active / 1000) });
    }
    pageToken = nonEmpty(res.nextPageToken) ? res.nextPageToken : null;
  } while (pageToken);
  return out;
}

/** Mensagens novas de um espaço (passo 3): primeira vez uma página; depois, incremental até esgotar. Só rede. */
async function fetchNewMessages(client: GoogleClient, spaceName: string, cursor: string | null, now: number, signal?: AbortSignal) {
  const first = cursor === null;
  const base: [string, string][] = first
    ? [
        ['pageSize', '50'],
        ['orderBy', 'createTime desc'],
        ['filter', `createTime > "${new Date((now - FIRST_FETCH_DAYS * 86400) * 1000).toISOString()}"`],
      ]
    : [
        ['pageSize', '200'],
        ['orderBy', 'createTime asc'],
        ['filter', `createTime > "${cursor}"`],
      ];
  const messages: (ChatMessageInput & { createTimeRaw: string })[] = [];
  let pageToken: string | null = null;
  do {
    const params = pageToken ? [...base, ['pageToken', pageToken] as [string, string]] : base;
    const res: { messages?: unknown; nextPageToken?: unknown } = await client.getJson('chat', `${client.endpoints.chat}/${spaceName}/messages?${q(params)}`, signal);
    if (res.messages !== undefined && !Array.isArray(res.messages)) throw new GoogleParseError('chat');
    for (const m of (res.messages ?? []) as ApiMessage[]) messages.push(toChatMessageInput(spaceName, m));
    pageToken = !first && nonEmpty(res.nextPageToken) ? res.nextPageToken : null;
  } while (pageToken);
  // cursor = o createTime mais novo lido nesta busca (comparado como instante, guardado como veio)
  let newest: string | null = null;
  for (const m of messages) if (newest === null || Date.parse(m.createTimeRaw) > Date.parse(newest)) newest = m.createTimeRaw;
  return { first, messages, newest };
}

/** Mutex por espaço (design §7.4 passo 7): a sincronização e o `refresh=1` da conversa aberta não correm juntos. */
const spaceLocks = new Map<string, <T>(fn: () => Promise<T>) => Promise<T>>();
function withSpaceLock<T>(spaceName: string, fn: () => Promise<T>): Promise<T> {
  let lock = spaceLocks.get(spaceName);
  if (!lock) {
    lock = createLock();
    spaceLocks.set(spaceName, lock);
  }
  return lock(fn);
}

const selfIdOf = async (db: Exec) => `users/${(await getMeta(db, 'google_sub')) ?? ''}`;

/**
 * Recalcula o nome de DM e grupo sem nome a partir das mensagens guardadas. `apiDisplayName` `null` (o `refresh=1`,
 * que não lê a lista de espaços) só recalcula a DM: grupo e espaço ficam com o nome guardado até a próxima
 * sincronização, que sabe se o Google deu nome a eles (achado da auditoria G4).
 */
async function refreshName(tx: Exec, spaceName: string, selfId: string, apiDisplayName: string | null): Promise<string> {
  const row = (await getChatSpace(tx, spaceName))!;
  const keep = row.space_type !== 'DIRECT_MESSAGE' && (apiDisplayName === null || apiDisplayName !== '');
  const name = keep ? row.display_name : conversationName(row.space_type, '', await listChatSenders(tx, spaceName), selfId);
  if (name !== row.display_name) await setChatSpaceName(tx, spaceName, name);
  return name;
}

/**
 * Passo 3 para um espaço, sob o mutex: busca pela rede e grava numa transação (upsert, cursores, limite de 500,
 * nome). `lastActiveAt` só vem da sincronização (a lista de espaços); o `refresh=1` passa `null` e não o move.
 * Devolve as mensagens novas de outras pessoas e se foi a primeira busca.
 */
async function fetchSpace(
  db: DbAdapter,
  client: GoogleClient,
  space: { name: string; displayName: string | null; lastActiveAt: number | null },
  now: number,
  signal?: AbortSignal,
): Promise<{ first: boolean; fresh: ChatMessageInput[]; displayName: string; type: ChatSpaceType } | null> {
  return withSpaceLock(space.name, async () => {
    const row = await getChatSpace(db, space.name);
    if (!row) return null;
    const fetched = await fetchNewMessages(client, space.name, row.last_synced_create_time, now, signal);
    return db.transaction(async (tx) => {
      const selfId = await selfIdOf(tx);
      const inserted = await upsertChatMessages(tx, fetched.messages);
      await setChatSpaceCursor(tx, space.name, { lastSyncedCreateTime: fetched.newest, lastActiveAt: space.lastActiveAt });
      await trimChatMessages(tx, space.name);
      const displayName = await refreshName(tx, space.name, selfId, space.displayName);
      const fresh = fetched.messages.filter((m) => inserted.has(m.name) && m.sender_id !== selfId);
      return { first: fetched.first, fresh, displayName, type: row.space_type };
    });
  });
}

/**
 * Sincronização do Chat (passos 1 a 5). Devolve quantas notificações `chat_message` foram criadas.
 */
export async function syncChat(db: DbAdapter, client: GoogleClient, now: number, signal?: AbortSignal): Promise<number> {
  const spaces = await listChatSpaces(client, signal);
  const before = new Map((await db.all<{ name: string; last_active_at: number | null }>('SELECT name, last_active_at FROM chat_spaces')).map((r) => [r.name, r.last_active_at]));
  await db.transaction((tx) => upsertChatSpaces(tx, spaces, now));
  let created = 0;
  for (const s of spaces) {
    const known = before.has(s.name);
    const stored = before.get(s.name) ?? null;
    if (known && !(s.lastActiveAt !== null && (stored === null || s.lastActiveAt > stored))) continue;
    const r = await fetchSpace(db, client, { name: s.name, displayName: s.displayName, lastActiveAt: s.lastActiveAt }, now, signal);
    if (!r || r.first || r.fresh.length === 0 || r.type === 'SPACE') continue;
    const last = r.fresh.reduce((a, b) => (b.create_time > a.create_time || (b.create_time === a.create_time && b.name > a.name) ? b : a));
    if (await insertNotification(db, chatMessageNotification({ last, count: r.fresh.length, displayName: r.displayName, spaceId: s.name.slice('spaces/'.length) }, now))) created++;
  }
  return created;
}

/** `refresh=1` da conversa aberta (passo 6): só o passo 3 daquele espaço, sem notificação. */
export async function refreshChatSpace(db: DbAdapter, client: GoogleClient, spaceName: string, now: number, signal?: AbortSignal): Promise<boolean> {
  return (await fetchSpace(db, client, { name: spaceName, displayName: null, lastActiveAt: null }, now, signal)) !== null;
}

// ---------- leitura para a API (design §10) ----------

/** `GET /api/chat/spaces`: por `lastActiveAt` decrescente, com a última mensagem e as não vistas. */
export async function chatSpacesQuery(db: Exec, googleSub: string): Promise<ChatSpace[]> {
  const selfId = `users/${googleSub}`;
  const rows = await db.all<{
    name: string;
    space_type: ChatSpaceType;
    display_name: string;
    last_active_at: number | null;
    unseen: number;
    last_sender: string | null;
    last_text: string | null;
    last_time: number | null;
  }>(
    `SELECT s.name, s.space_type, s.display_name, s.last_active_at,
       (SELECT COUNT(*) FROM chat_messages m WHERE m.space_name = s.name AND m.sender_id <> ? AND m.create_time > COALESCE(s.seen_at, s.first_synced_at)) AS unseen,
       l.sender_name AS last_sender, l.text AS last_text, l.create_time AS last_time
     FROM chat_spaces s
     LEFT JOIN chat_messages l ON l.name = (SELECT name FROM chat_messages WHERE space_name = s.name ORDER BY create_time DESC, name DESC LIMIT 1)
     ORDER BY COALESCE(s.last_active_at, 0) DESC, s.name`,
    [selfId],
  );
  return rows.map((r) => ({
    id: r.name.slice('spaces/'.length),
    type: r.space_type,
    displayName: r.display_name,
    lastActiveAt: r.last_active_at === null ? null : unixToIso(r.last_active_at),
    lastMessage: r.last_time === null ? null : { senderName: r.last_sender ?? UNKNOWN_SENDER, text: r.last_text ?? '', createdAt: unixToIso(r.last_time) },
    unseenCount: r.unseen,
  }));
}

export function toChatMessage(r: Pick<ChatMessageRow, 'name' | 'sender_id' | 'sender_name' | 'text' | 'create_time' | 'thread_name'>, googleSub: string): ChatMessage {
  return { name: r.name, senderName: r.sender_name, mine: r.sender_id === `users/${googleSub}`, text: r.text, createdAt: unixToIso(r.create_time), threadName: r.thread_name };
}

/** `GET /api/chat/spaces/:id/messages`: as últimas 200, em ordem crescente. */
export async function chatMessagesQuery(db: Exec, spaceName: string, googleSub: string): Promise<ChatMessage[]> {
  const rows = await db.all<ChatMessageRow>(
    `SELECT * FROM (SELECT * FROM chat_messages WHERE space_name = ? ORDER BY create_time DESC, name DESC LIMIT 200) ORDER BY create_time, name`,
    [spaceName],
  );
  return rows.map((r) => toChatMessage(r, googleSub));
}

/** Mensagem enviada pelo app (passo 8): upsert por `name` com `client_id`, sem mover os cursores. */
export async function saveSentChatMessage(db: DbAdapter, spaceName: string, m: ApiMessage, clientId: string): Promise<ChatMessageRow> {
  const input = toChatMessageInput(spaceName, m);
  const { createTimeRaw: _raw, ...row } = input;
  void _raw;
  await db.transaction(async (tx) => {
    await upsertChatMessages(tx, [row], clientId);
    await trimChatMessages(tx, spaceName);
  });
  return { ...row, client_id: clientId };
}

/** `messages.create` com `requestId = clientId` (idempotente no Google). */
export async function createChatMessage(client: GoogleClient, spaceName: string, text: string, requestId: string, signal?: AbortSignal): Promise<ApiMessage> {
  return client.postJson<ApiMessage>('chat', `${client.endpoints.chat}/${spaceName}/messages?requestId=${encodeURIComponent(requestId)}`, { text }, signal);
}
