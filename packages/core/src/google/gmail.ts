// Gmail (design D5, D6 e §7.2 da change add-google-workspace-integration): retrato da caixa de entrada
// (200 ids mais novos da INBOX mais o conjunto de não lidos), metadata só de ids novos, leitura `format=full`
// na hora de abrir e `messages.modify` para marcar como lido.
import type { DbAdapter } from '../db/adapter';
import { applyMailSnapshot, type MailMessageInput } from '../db/repositories/mail-messages';
import { getMeta, setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { mailNewNotification } from '../domain/notification-rules';
import { GMAIL_MAX_DOWNLOAD_BYTES } from './attachments';
import { loadClassifier } from './classify';
import type { GoogleClient } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { base64UrlDecode } from './oauth';
import { decodeMimeHeader, parseAddressList, parseFrom, rawToBase64Url, type GmailPart } from './mime';

export const MAIL_SYNCED_KEY = 'google_mail_synced';
/** Tamanho da janela da caixa de entrada (design D5). */
export const INBOX_WINDOW = 200;
/** Máximo de `mail_new` por execução (design §7.2 passo 6). */
export const MAX_MAIL_NOTIFICATIONS = 5;

export const METADATA_HEADERS = ['From', 'To', 'Cc', 'Subject', 'Message-ID', 'References'] as const;
/** Query do `messages.get` de metadata (design §7.2 passo 3), exatamente nesta forma. */
export const METADATA_QUERY = `format=metadata&${METADATA_HEADERS.map((h) => `metadataHeaders=${h}`).join('&')}`;

/** Metadados de uma mensagem, já decodificados. `internalDate` em segundos Unix. */
export interface MailMetadata {
  id: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  to: string[];
  cc: string[];
  subject: string;
  snippet: string;
  messageIdHeader: string | null;
  referencesHeader: string | null;
  internalDate: number;
}

export interface MailSnapshot {
  windowIds: Set<string>;
  unreadIds: Set<string>;
  /** Metadados das mensagens da janela que ainda não estavam guardadas. */
  metas: MailMetadata[];
}

interface ApiMessage {
  id?: unknown;
  threadId?: unknown;
  snippet?: unknown;
  internalDate?: unknown;
  payload?: { headers?: unknown };
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Entidades básicas de HTML (o snippet do Gmail vem escapado). */
export function decodeBasicEntities(s: string): string {
  return s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]!);
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** `messages.get` (metadata) para a linha guardada. Formato inesperado: `GoogleParseError('email')`. */
export function toMailMetadata(m: ApiMessage): MailMetadata {
  const ms = typeof m.internalDate === 'string' ? Number(m.internalDate) : NaN;
  const headers = m.payload?.headers ?? [];
  if (!nonEmpty(m.id) || !nonEmpty(m.threadId) || !Number.isFinite(ms) || !Array.isArray(headers)) throw new GoogleParseError('email');
  const header = (name: string): string | null => {
    const h = (headers as { name?: unknown; value?: unknown }[]).find((x) => typeof x.name === 'string' && x.name.toLowerCase() === name.toLowerCase());
    return typeof h?.value === 'string' ? h.value : null;
  };
  const from = parseFrom(header('From') ?? '');
  return {
    id: m.id,
    threadId: m.threadId,
    fromName: from.name,
    fromEmail: from.email,
    to: parseAddressList(header('To') ?? ''),
    cc: parseAddressList(header('Cc') ?? ''),
    subject: decodeMimeHeader(header('Subject') ?? '').trim(),
    snippet: decodeBasicEntities(typeof m.snippet === 'string' ? m.snippet : ''),
    messageIdHeader: header('Message-ID')?.trim() || null,
    referencesHeader: header('References')?.trim() || null,
    internalDate: Math.floor(ms / 1000),
  };
}

async function listIds(client: GoogleClient, query: string, signal?: AbortSignal): Promise<string[]> {
  const res = await client.getJson<{ messages?: unknown }>('gmail', `${client.endpoints.gmail}/users/me/messages?${query}`, signal);
  if (res.messages === undefined) return [];
  if (!Array.isArray(res.messages)) throw new GoogleParseError('email');
  return res.messages.map((m: { id?: unknown }) => {
    if (!nonEmpty(m?.id)) throw new GoogleParseError('email');
    return m.id;
  });
}

/** Passos 1 a 3 de design §7.2. Só rede; não toca no banco. */
export async function fetchMailSnapshot(client: GoogleClient, known: ReadonlySet<string>, signal?: AbortSignal): Promise<MailSnapshot> {
  const window = await listIds(client, `labelIds=INBOX&maxResults=${INBOX_WINDOW}`, signal);
  const unread = await listIds(client, 'labelIds=INBOX&labelIds=UNREAD&maxResults=500', signal);
  const metas: MailMetadata[] = [];
  const windowIds = new Set(window);
  for (const id of window) {
    if (known.has(id)) continue;
    let m: ApiMessage;
    try {
      m = await client.getJson<ApiMessage>('gmail', `${client.endpoints.gmail}/users/me/messages/${encodeURIComponent(id)}?${METADATA_QUERY}`, signal);
    } catch (err) {
      // Apagada ou movida entre a listagem e o get: fica para a próxima execução, sem derrubar as outras.
      if (err instanceof GoogleApiError && err.status === 404) {
        windowIds.delete(id);
        continue;
      }
      throw err;
    }
    metas.push(toMailMetadata(m));
  }
  return { windowIds, unreadIds: new Set(unread), metas };
}

/**
 * Passos 4 a 6 numa transação sem rede: classifica as novas, grava o retrato e cria `mail_new` para as
 * novas não lidas de Professores ou Coordenação (no máximo 5, as mais novas), exceto na primeira vez.
 * Devolve quantas notificações foram criadas.
 */
export async function saveMailSnapshot(db: DbAdapter, snap: MailSnapshot, now: number): Promise<number> {
  return db.transaction(async (tx) => {
    const baseline = (await getMeta(tx, MAIL_SYNCED_KEY)) === '1';
    const classify = await loadClassifier(tx, now);
    const inserts: MailMessageInput[] = snap.metas.map((m) => {
      const c = classify({ from_name: m.fromName, from_email: m.fromEmail, subject: m.subject });
      return {
        id: m.id,
        thread_id: m.threadId,
        from_name: m.fromName,
        from_email: m.fromEmail,
        to_json: JSON.stringify(m.to),
        cc_json: JSON.stringify(m.cc),
        subject: m.subject,
        snippet: m.snippet,
        message_id_header: m.messageIdHeader,
        references_header: m.referencesHeader,
        internal_date: m.internalDate,
        unread: snap.unreadIds.has(m.id) ? 1 : 0,
        category: c.category,
        course_id: c.course_id,
      };
    });
    await applyMailSnapshot(tx, { inserts, windowIds: snap.windowIds, unreadIds: snap.unreadIds, now });
    let created = 0;
    if (baseline) {
      const notify = inserts
        .filter((m) => m.unread === 1 && (m.category === 'professores' || m.category === 'coordenacao'))
        .sort((a, b) => b.internal_date - a.internal_date)
        .slice(0, MAX_MAIL_NOTIFICATIONS);
      for (const m of notify) if (await insertNotification(tx, mailNewNotification(m, now))) created++;
    }
    await setMeta(tx, MAIL_SYNCED_KEY, '1');
    return created;
  });
}

export interface GmailFullMessage {
  id: string;
  threadId: string;
  payload: GmailPart;
}

/** `messages.get` com `format=full` (design §7.2.1): o corpo é lido na hora e nunca gravado. */
export async function fetchMailFull(client: GoogleClient, id: string, signal?: AbortSignal): Promise<GmailFullMessage> {
  const m = await client.getJson<{ id?: unknown; threadId?: unknown; payload?: unknown }>('gmail', `${client.endpoints.gmail}/users/me/messages/${encodeURIComponent(id)}?format=full`, signal);
  if (!nonEmpty(m.id) || !nonEmpty(m.threadId) || m.payload === null || typeof m.payload !== 'object') throw new GoogleParseError('email');
  return { id: m.id, threadId: m.threadId, payload: m.payload };
}

/** `messages.modify` removendo `UNREAD`. */
export async function markMailReadRemote(client: GoogleClient, id: string, signal?: AbortSignal): Promise<void> {
  await client.postJson('gmail', `${client.endpoints.gmail}/users/me/messages/${encodeURIComponent(id)}/modify`, { removeLabelIds: ['UNREAD'] }, signal);
}

/** `messages.send` com o `raw` em base64url; `threadId` só em resposta (design §11). Nunca é repetido sozinho. */
export async function sendMail(client: GoogleClient, raw: string, threadId: string | null, signal?: AbortSignal): Promise<{ id: string; threadId: string }> {
  const res = await client.postJson<{ id?: unknown; threadId?: unknown }>(
    'gmail',
    `${client.endpoints.gmail}/users/me/messages/send`,
    threadId ? { raw: rawToBase64Url(raw), threadId } : { raw: rawToBase64Url(raw) },
    signal,
  );
  if (!nonEmpty(res.id) || !nonEmpty(res.threadId)) throw new GoogleParseError('email');
  return { id: res.id, threadId: res.threadId };
}

/**
 * `messages.send` pelo upload `multipart` (add-chat-mail-attachments §6.2): o `raw` vai como `message/rfc822`,
 * sem base64url, e cabe até o limite do upload. Usado só quando há anexo.
 */
export async function sendMailWithAttachments(client: GoogleClient, raw: string, threadId: string | null, signal?: AbortSignal): Promise<{ id: string; threadId: string }> {
  const res = await client.postMultipartRelated<{ id?: unknown; threadId?: unknown }>(
    'gmail',
    `${client.endpoints.gmailUpload}/users/me/messages/send?uploadType=multipart`,
    threadId ? { threadId } : {},
    'message/rfc822',
    new TextEncoder().encode(raw),
    signal,
  );
  if (!nonEmpty(res.id) || !nonEmpty(res.threadId)) throw new GoogleParseError('email');
  return { id: res.id, threadId: res.threadId };
}

/**
 * Bytes de um anexo (download, emenda da auditoria G2–G4): `body.data` quando o Gmail já o mandou na parte, senão
 * `messages.attachments.get`. Passou de `GMAIL_MAX_DOWNLOAD_BYTES`: `GoogleParseError('email')`. Nunca grava nada.
 */
export async function fetchAttachmentBytes(client: GoogleClient, messageId: string, part: GmailPart, signal?: AbortSignal): Promise<Uint8Array> {
  if (typeof part.body?.size === 'number' && part.body.size > GMAIL_MAX_DOWNLOAD_BYTES) throw new GoogleParseError('email');
  let data = part.body?.data;
  if (!data) {
    const id = part.body?.attachmentId;
    if (!nonEmpty(id)) throw new GoogleParseError('email');
    const res = await client.getJson<{ data?: unknown }>(
      'gmail',
      `${client.endpoints.gmail}/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(id)}`,
      signal,
    );
    if (!nonEmpty(res.data)) throw new GoogleParseError('email');
    data = res.data;
  }
  let bytes: Uint8Array;
  try {
    bytes = base64UrlDecode(data);
  } catch {
    throw new GoogleParseError('email');
  }
  if (bytes.length > GMAIL_MAX_DOWNLOAD_BYTES) throw new GoogleParseError('email');
  return bytes;
}
