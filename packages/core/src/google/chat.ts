// Google Chat (design D10 e §7.4 da change add-google-workspace-integration, com §4 e §5 de improve-chat-people):
// espaços, mensagens dos espaços com atividade nova ou ainda sem cursor (primeira vez: as 50 mais novas, sem
// janela de data; depois, incremental por `createTime`), no máximo 500 por espaço, nome de DM pelos participantes
// (ou pelos remetentes) e uma notificação por conversa e por execução.
import type { ChatAttachment, ChatMessage, ChatSpace } from '../api-types';
import { createLock, type DbAdapter, type DbTx } from '../db/adapter';
import { AttachmentLengthMismatch } from '../errors';
import { listChatSenders, trimChatMessages, upsertChatMessages, type ChatMessageInput, type ChatMessageRow } from '../db/repositories/chat-messages';
import { listChatSpaceMembers } from '../db/repositories/chat-people';
import { getChatSpace, setChatSpaceCursor, setChatSpaceName, upsertChatSpaces, type ChatSpaceType } from '../db/repositories/chat-spaces';
import { getMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { getPushActive, insertPushEvent } from '../db/repositories/push';
import { chatMessageNotification } from '../domain/notification-rules';
import { unixToIso } from '../domain/time';
import { CHAT_CHUNK_BYTES, cleanFilename, cleanMimeType } from './attachments';
import type { GoogleClient } from './client';
import { applySpaceReadTime, fetchSpaceReadTime } from './chat-read-state';
import { GoogleApiError, GoogleAuthError, GoogleParseError } from './errors';
import { SyncAborted } from '../sync/moodle-sync';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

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

/** Anexo guardado em `chat_messages.attachments_json` (add-chat-mail-attachments §5.1). */
export interface StoredChatAttachment {
  contentName: string; // cleanFilename(contentName) ou 'anexo'
  contentType: string; // cleanMimeType(contentType)
  source: 'uploaded' | 'drive' | 'other';
  resourceName: string | null; // attachmentDataRef.resourceName, só quando source = 'uploaded'
  driveFileId: string | null; // driveDataRef.driveFileId, só quando source = 'drive'
}

/** `attachment` da API para a lista guardada: não array vira `[]`; item que não é objeto é ignorado. */
export function parseChatAttachments(value: unknown): StoredChatAttachment[] {
  if (!Array.isArray(value)) return [];
  const out: StoredChatAttachment[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const a = item as { contentName?: unknown; contentType?: unknown; source?: unknown; attachmentDataRef?: { resourceName?: unknown }; driveDataRef?: { driveFileId?: unknown } };
    const base = { contentName: cleanFilename(typeof a.contentName === 'string' ? a.contentName : ''), contentType: cleanMimeType(typeof a.contentType === 'string' ? a.contentType : null) };
    const driveFileId = a.driveDataRef?.driveFileId;
    const resourceName = a.attachmentDataRef?.resourceName;
    if (a.source === 'DRIVE_FILE' && nonEmpty(driveFileId)) out.push({ ...base, source: 'drive', resourceName: null, driveFileId });
    else if ((a.source === 'UPLOADED_CONTENT' || a.source === undefined) && nonEmpty(resourceName)) out.push({ ...base, source: 'uploaded', resourceName, driveFileId: null });
    else out.push({ ...base, source: 'other', resourceName: null, driveFileId: null });
  }
  return out;
}

/**
 * Lista guardada de uma linha (`attachments_json`), na posição original: o índice do array é o índice do
 * anexo (design §5.2), então um item que não é objeto vira `null` em vez de sair e deslocar os seguintes.
 * Coluna nula ou JSON inválido vira lista vazia.
 */
export function storedChatAttachments(json: string | null): (StoredChatAttachment | null)[] {
  if (json === null) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? (v as unknown[]).map((a) => (typeof a === 'object' && a !== null ? (a as StoredChatAttachment) : null)) : [];
  } catch {
    return [];
  }
}

/**
 * Texto da prévia e da notificação (add-chat-mail-attachments §5.3): o texto, ou `Anexo: <nome>` (com
 * ` e mais <n>`) quando a mensagem só tem anexo, ou `''`.
 */
export function chatPreviewText(text: string, attachmentsJson: string): string {
  if (text.trim() !== '') return text;
  const list = storedChatAttachments(attachmentsJson).filter((a) => a !== null);
  if (list.length === 0) return '';
  return `Anexo: ${list[0]!.contentName}${list.length > 1 ? ` e mais ${list.length - 1}` : ''}`;
}

/** Mensagem da API para a linha de `chat_messages`; formato inesperado vira `GoogleParseError('chat')`. */
export function toChatMessageInput(spaceName: string, m: ApiMessage): ChatMessageInput & { createTimeRaw: string } {
  const ms = typeof m.createTime === 'string' ? Date.parse(m.createTime) : NaN;
  if (!nonEmpty(m.name) || !nonEmpty(m.sender?.name) || Number.isNaN(ms)) throw new GoogleParseError('chat');
  const text = typeof m.text === 'string' ? m.text : '';
  return {
    name: m.name,
    space_name: spaceName,
    sender_id: m.sender.name,
    sender_name: nonEmpty(m.sender.displayName) ? m.sender.displayName : UNKNOWN_SENDER,
    text,
    create_time: Math.floor(ms / 1000),
    thread_name: nonEmpty(m.thread?.name) ? m.thread.name : null,
    attachments_json: JSON.stringify(parseChatAttachments(m.attachment)),
    createTimeRaw: m.createTime as string,
  };
}

/**
 * Nome exibido (improve-chat-people §5), em ordem:
 * 1. `SPACE` e `GROUP_CHAT` com `apiDisplayName` não vazio (depois de `trim`) usam esse valor;
 * 2. nomes distintos dos participantes guardados, exceto `selfId`, em ordem `pt-BR`, unidos por ", ";
 * 3. sem participantes guardados, os remetentes distintos exceto `selfId`, sem o nome de reserva "Alguém";
 * 4. sem nenhum, "Conversa".
 */
export function conversationName(
  type: ChatSpaceType,
  apiDisplayName: string,
  members: readonly { user_id: string; display_name: string }[],
  senders: readonly { sender_id: string; sender_name: string }[],
  selfId: string,
): string {
  if (type !== 'DIRECT_MESSAGE' && apiDisplayName.trim() !== '') return apiDisplayName;
  const fromMembers = [...new Set(members.filter((m) => m.user_id !== selfId).map((m) => m.display_name))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (fromMembers.length > 0) return fromMembers.join(', ');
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

/**
 * Mensagens novas de um espaço (passo 3): primeira vez uma página das 50 mais novas, sem `filter`
 * (improve-chat-people §4); depois, incremental até esgotar. Só rede.
 */
async function fetchNewMessages(client: GoogleClient, spaceName: string, cursor: string | null, signal?: AbortSignal) {
  const first = cursor === null;
  const base: [string, string][] = first
    ? [
        ['pageSize', '50'],
        ['orderBy', 'createTime desc'],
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
 * Recalcula o nome da conversa (improve-chat-people §5) com o `api_display_name` e os participantes guardados no
 * banco. Serve à sincronização, ao `refresh=1` (que não lê a lista de espaços, mas o `api_display_name` diz se o
 * grupo tem nome) e à leitura de participantes (§6.1 passo 7), na transação do chamador.
 */
export async function refreshChatSpaceName(tx: Exec, spaceName: string, selfId: string): Promise<string> {
  const row = (await getChatSpace(tx, spaceName))!;
  const name = conversationName(row.space_type, row.api_display_name, await listChatSpaceMembers(tx, spaceName), await listChatSenders(tx, spaceName), selfId);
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
  space: { name: string; lastActiveAt: number | null },
  signal?: AbortSignal,
): Promise<{ first: boolean; fresh: ChatMessageInput[]; displayName: string; type: ChatSpaceType } | null> {
  return withSpaceLock(space.name, async () => {
    const row = await getChatSpace(db, space.name);
    if (!row) return null;
    const fetched = await fetchNewMessages(client, space.name, row.last_synced_create_time, signal);
    return db.transaction(async (tx) => {
      const selfId = await selfIdOf(tx);
      const inserted = await upsertChatMessages(tx, fetched.messages);
      await setChatSpaceCursor(tx, space.name, { lastSyncedCreateTime: fetched.newest, lastActiveAt: space.lastActiveAt });
      await trimChatMessages(tx, space.name);
      const displayName = await refreshChatSpaceName(tx, space.name, selfId);
      const fresh = fetched.messages.filter((m) => inserted.has(m.name) && m.sender_id !== selfId);
      return { first: fetched.first, fresh, displayName, type: row.space_type };
    });
  });
}

/**
 * Sincronização do Chat (passos 1 a 5). Busca os espaços novos, os com `lastActiveTime` maior que o guardado e os
 * já conhecidos ainda sem cursor (improve-chat-people §4). Devolve quantas notificações `chat_message` foram criadas.
 */
export async function syncChat(db: DbAdapter, client: GoogleClient, now: number, signal?: AbortSignal, opts: { readState?: boolean } = {}): Promise<number> {
  const spaces = await listChatSpaces(client, signal);
  const before = new Map(
    (await db.all<{ name: string; last_active_at: number | null; last_synced_create_time: string | null }>('SELECT name, last_active_at, last_synced_create_time FROM chat_spaces')).map(
      (r) => [r.name, r],
    ),
  );
  await db.transaction((tx) => upsertChatSpaces(tx, spaces, now));
  const pushActive = await getPushActive(db);
  let created = 0;
  for (const s of spaces) {
    const stored = before.get(s.name);
    const activeAgain = stored !== undefined && s.lastActiveAt !== null && (stored.last_active_at === null || s.lastActiveAt > stored.last_active_at);
    if (stored !== undefined && stored.last_synced_create_time !== null && !activeAgain) continue;
    const r = await fetchSpace(db, client, { name: s.name, lastActiveAt: s.lastActiveAt }, signal);
    if (!r) continue;
    // Estado de leitura do Google (add-chat-read-sync §4.4): só com mensagem nova de outra pessoa, fora da primeira busca.
    let readAt: number | null = null;
    if (opts.readState && !r.first && r.fresh.length > 0) readAt = await readSpaceState(db, client, s.name, signal);
    const unread = readAt === null ? r.fresh : r.fresh.filter((m) => m.create_time > readAt);
    if (r.first || unread.length === 0 || r.type === 'SPACE') continue;
    const last = unread.reduce((a, b) => (b.create_time > a.create_time || (b.create_time === a.create_time && b.name > a.name) ? b : a));
    const spaceId = s.name.slice('spaces/'.length);
    const preview = { ...last, text: chatPreviewText(last.text, last.attachments_json) };
    if (await insertNotification(db, chatMessageNotification({ last: preview, count: unread.length, displayName: r.displayName, spaceId }, now))) created++;
    // Push de mensagem direta (add-push-notifications §6.4), logo depois da transação que guardou as mensagens.
    // O texto não entra no evento: o trecho, quando ligado, é lido de chat_messages na hora do envio.
    if (pushActive && r.type === 'DIRECT_MESSAGE') {
      await insertPushEvent(db, {
        kind: 'chat_dm',
        dedupe_key: `dm:${last.name}`,
        data_json: JSON.stringify({ space: spaceId, sender: last.sender_name, count: unread.length, lastCreateTime: last.create_time, lastMessage: last.name }),
        created_at: now,
      });
    }
  }
  return created;
}

/**
 * GET do estado de leitura de um espaço e o horário levado ao banco (add-chat-read-sync §4.4). Best effort: só
 * `SyncAborted` e `GoogleAuthError` sobem; qualquer outro erro devolve `null` e o espaço segue como hoje.
 */
async function readSpaceState(db: DbAdapter, client: GoogleClient, spaceName: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const readAt = await fetchSpaceReadTime(client, spaceName, signal);
    if (readAt !== null) await applySpaceReadTime(db, spaceName, readAt);
    return readAt;
  } catch (err) {
    if (err instanceof SyncAborted || err instanceof GoogleAuthError || signal?.aborted) throw err;
    return null;
  }
}

/** `refresh=1` da conversa aberta (passo 6): só o passo 3 daquele espaço, sem notificação. */
export async function refreshChatSpace(db: DbAdapter, client: GoogleClient, spaceName: string, now: number, signal?: AbortSignal): Promise<boolean> {
  void now;
  return (await fetchSpace(db, client, { name: spaceName, lastActiveAt: null }, signal)) !== null;
}

// ---------- leitura para a API (design §10) ----------

/**
 * `GET /api/chat/spaces`: por `lastActiveAt` decrescente, com a última mensagem, as não vistas e o avatar da DM.
 * `lastActiveAt` é o maior entre o `last_active_at` do sync e a mensagem mais nova guardada: a mensagem enviada
 * pelo app sobe a conversa na hora, sem mover o `last_active_at`, que segue sendo o cursor do sync (design §7 item 8).
 */
export async function chatSpacesQuery(db: Exec, googleSub: string): Promise<ChatSpace[]> {
  const selfId = `users/${googleSub}`;
  const rows = await db.all<{
    name: string;
    space_type: ChatSpaceType;
    display_name: string;
    active_at: number;
    unseen: number;
    last_sender_id: string | null;
    last_sender: string | null;
    last_text: string | null;
    last_attachments: string | null;
    last_time: number | null;
    avatar: string | null;
  }>(
    `SELECT s.name, s.space_type, s.display_name, MAX(COALESCE(s.last_active_at, 0), COALESCE(l.create_time, 0)) AS active_at,
       (SELECT COUNT(*) FROM chat_messages m WHERE m.space_name = s.name AND m.sender_id <> ? AND m.create_time > COALESCE(s.seen_at, s.first_synced_at)) AS unseen,
       l.sender_id AS last_sender_id, l.sender_name AS last_sender, l.text AS last_text, l.attachments_json AS last_attachments, l.create_time AS last_time,
       p.photo_data_url AS avatar
     FROM chat_spaces s
     LEFT JOIN chat_messages l ON l.name = (SELECT name FROM chat_messages WHERE space_name = s.name ORDER BY create_time DESC, name DESC LIMIT 1)
     LEFT JOIN (SELECT space_name, MIN(user_id) AS other, COUNT(*) AS n FROM chat_space_members WHERE user_id <> ? GROUP BY space_name) o
       ON o.space_name = s.name AND s.space_type = 'DIRECT_MESSAGE' AND o.n = 1
     LEFT JOIN google_people p ON p.user_id = o.other AND p.photo_status = 'photo'
     ORDER BY active_at DESC, s.name`,
    [selfId, selfId],
  );
  return rows.map((r) => ({
    id: r.name.slice('spaces/'.length),
    type: r.space_type,
    displayName: r.display_name,
    lastActiveAt: r.active_at === 0 ? null : unixToIso(r.active_at),
    lastMessage: r.last_time === null ? null : { senderName: r.last_sender ?? UNKNOWN_SENDER, mine: r.last_sender_id === selfId, text: chatPreviewText(r.last_text ?? '', r.last_attachments ?? '[]'), createdAt: unixToIso(r.last_time) },
    unseenCount: r.unseen,
    avatar: r.avatar ?? null,
  }));
}

/** Anexos da API a partir da coluna: `other` vira `unavailable`; o `resourceName` não sai. */
function toChatAttachments(json: string): ChatAttachment[] {
  return storedChatAttachments(json).flatMap((a, index) =>
    a === null
      ? []
      : [
          {
            index,
            name: a.contentName,
            mimeType: a.contentType,
            kind: a.source === 'other' ? 'unavailable' : a.source,
            driveUrl: a.source === 'drive' && a.driveFileId ? `https://drive.google.com/file/d/${encodeURIComponent(a.driveFileId)}/view` : null,
          },
        ],
  );
}

export function toChatMessage(r: Pick<ChatMessageRow, 'name' | 'sender_id' | 'sender_name' | 'text' | 'create_time' | 'thread_name' | 'attachments_json'>, googleSub: string): ChatMessage {
  return {
    name: r.name,
    senderName: r.sender_name,
    mine: r.sender_id === `users/${googleSub}`,
    text: r.text,
    createdAt: unixToIso(r.create_time),
    threadName: r.thread_name,
    attachments: toChatAttachments(r.attachments_json),
  };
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

/** Referência de um upload do Chat (`attachmentDataRef` da resposta do `media.upload`). */
export interface ChatAttachmentRef {
  resourceName?: string;
  attachmentUploadToken?: string;
}

/**
 * `messages.create` com `requestId = clientId` (idempotente no Google). Com anexo, o corpo leva
 * `attachment: [{ attachmentDataRef }]`, e o `text` sai quando está vazio (add-chat-mail-attachments §5.5).
 */
export async function createChatMessage(
  client: GoogleClient,
  spaceName: string,
  input: { text: string; attachment: ChatAttachmentRef | null },
  requestId: string,
  signal?: AbortSignal,
): Promise<ApiMessage> {
  const hasText = input.text.trim() !== '';
  const body = input.attachment === null ? { text: input.text } : { ...(hasText ? { text: input.text } : {}), attachment: [{ attachmentDataRef: input.attachment }] };
  return client.postJson<ApiMessage>('chat', `${client.endpoints.chat}/${spaceName}/messages?requestId=${encodeURIComponent(requestId)}`, body, signal);
}

/**
 * Upload em blocos de CHAT_CHUNK_BYTES (add-chat-mail-attachments §5.4): inicia a sessão retomável com metadata
 * `{ filename }`, lê `source` acumulando blocos exatos de CHAT_CHUNK_BYTES (o último com o resto) e envia cada um
 * com `uploadChunk`. Só um bloco fica em memória. Mais ou menos bytes que `file.length`: AttachmentLengthMismatch,
 * antes de enviar o último bloco. Erro da leitura de `source` é relançado como veio. Devolve `attachmentDataRef`.
 */
export async function uploadChatAttachment(
  client: GoogleClient,
  spaceName: string,
  file: { filename: string; contentType: string; length: number; source: ReadableStream<Uint8Array> },
  signal?: AbortSignal,
): Promise<ChatAttachmentRef> {
  const total = file.length;
  const sessionUrl = await client.startResumableUpload(
    'chat',
    `${client.endpoints.chatUpload}/${spaceName}/attachments:upload?uploadType=resumable`,
    { filename: file.filename },
    { contentType: file.contentType, length: total },
    signal,
  );
  const reader = file.source.getReader();
  /** Próximo pedaço não vazio, ou `null` no fim do stream. */
  const nextPiece = async (): Promise<Uint8Array | null> => {
    for (;;) {
      const r = await reader.read();
      if (r.done) return null;
      if (r.value.length > 0) return r.value;
    }
  };
  try {
    let rest: Uint8Array | null = null; // parte do pedaço que atravessou o fim do bloco anterior
    for (let start = 0; start < total; ) {
      const size = Math.min(CHAT_CHUNK_BYTES, total - start);
      const block = new Uint8Array(size);
      let filled = 0;
      while (filled < size) {
        const piece: Uint8Array | null = rest ?? (await nextPiece());
        rest = null;
        if (piece === null) throw new AttachmentLengthMismatch();
        const take = Math.min(piece.length, size - filled);
        block.set(piece.subarray(0, take), filled);
        filled += take;
        if (take < piece.length) rest = piece.subarray(take);
      }
      const last = start + size === total;
      // bytes além do declarado: aborta antes de mandar o último bloco
      if (last && (rest !== null || (await nextPiece()) !== null)) throw new AttachmentLengthMismatch();
      const res = await client.uploadChunk<{ attachmentDataRef?: unknown }>('chat', sessionUrl, block, start, total, signal);
      if (res.done !== last) throw new GoogleApiError('unexpected_status', 200);
      start += size;
      if (res.done) {
        const ref = res.json.attachmentDataRef as { resourceName?: unknown; attachmentUploadToken?: unknown } | null | undefined;
        if (typeof ref !== 'object' || ref === null) throw new GoogleParseError('chat');
        const out: ChatAttachmentRef = {};
        if (typeof ref.resourceName === 'string') out.resourceName = ref.resourceName;
        if (typeof ref.attachmentUploadToken === 'string') out.attachmentUploadToken = ref.attachmentUploadToken;
        if (out.resourceName === undefined && out.attachmentUploadToken === undefined) throw new GoogleParseError('chat');
        return out;
      }
    }
    throw new AttachmentLengthMismatch();
  } catch (err) {
    // o resto do corpo não é lido: cancela a origem; o erro sobe como veio
    void reader.cancel().catch(() => undefined);
    throw err;
  }
}

/**
 * Stream do conteúdo de um anexo enviado ao Chat, em faixas de CHAT_CHUNK_BYTES (add-chat-mail-attachments §5.6).
 * A primeira faixa é pedida antes de devolver (descobre `total`); as seguintes, no `pull`. Resposta 200 na
 * primeira faixa: o stream entrega esses bytes e fecha. Faixa fora do esperado falha o stream com GoogleApiError.
 * O `cancel` e o `signal` impedem só as faixas seguintes.
 */
export async function openChatMedia(client: GoogleClient, resourceName: string, signal?: AbortSignal): Promise<{ total: number; stream: ReadableStream<Uint8Array> }> {
  const url = `${client.endpoints.chat}/media/${resourceName.split('/').map(encodeURIComponent).join('/')}?alt=media`;
  const first = await client.getRange('chat', url, 0, CHAT_CHUNK_BYTES - 1, signal);
  const total = first.total;
  if (first.status === 206 && first.bytes.length !== Math.min(CHAT_CHUNK_BYTES - 1, total - 1) + 1) throw new GoogleApiError('unexpected_status', 206);
  let next = first.bytes.length;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (first.bytes.length > 0) controller.enqueue(first.bytes);
      if (first.status === 200 || next >= total) controller.close();
    },
    async pull(controller) {
      const start = next;
      const end = Math.min(start + CHAT_CHUNK_BYTES, total) - 1;
      const r = await client.getRange('chat', url, start, end, signal);
      if (r.status !== 206 || r.total !== total) throw new GoogleApiError('unexpected_status', r.status);
      if (r.bytes.length !== end - start + 1) throw new GoogleApiError('unexpected_status', 206);
      if (cancelled) return;
      controller.enqueue(r.bytes);
      next = end + 1;
      if (next >= total) controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return { total, stream };
}
