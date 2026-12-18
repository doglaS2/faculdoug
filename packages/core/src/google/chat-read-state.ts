// Estado de leitura do próprio usuário no Google Chat (change add-chat-read-sync, design §4.2 e §4.3):
// `users.spaces.getSpaceReadState`, `users.spaces.updateSpaceReadState` e a chave "Marcar como lida no Google".
// Nunca loga nome de espaço nem horário.
import type { DbTx } from '../db/adapter';
import { getMeta, setMeta } from '../db/repositories/meta';
import type { GoogleClient } from './client';
import { GoogleParseError } from './errors';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

const CHAT_MARK_READ_KEY = 'chat_mark_read_google';

const SPACE_NAME = /^spaces\/[A-Za-z0-9_-]{1,128}$/;

/** `spaceName` = `spaces/<id>`; o usuário é sempre o `me` do token. Nome fora do formato não vira caminho. */
function readStateUrl(client: GoogleClient, spaceName: string): string {
  if (!SPACE_NAME.test(spaceName)) throw new GoogleParseError('chat');
  return `${client.endpoints.chat}/users/me/${spaceName}/spaceReadState`;
}

/** `lastReadTime` do Google em segundos Unix (truncados), ou `null` quando ele não vem. */
export async function fetchSpaceReadTime(client: GoogleClient, spaceName: string, signal?: AbortSignal): Promise<number | null> {
  const res = await client.getJson<{ lastReadTime?: unknown }>('chat', readStateUrl(client, spaceName), signal);
  const raw = res?.lastReadTime;
  if (raw === undefined || raw === null || raw === '') return null;
  const ms = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
  if (Number.isNaN(ms)) throw new GoogleParseError('chat');
  return Math.floor(ms / 1000);
}

/**
 * Leva o horário lido no Google ao banco: `seen_at` só sobe e nunca fica abaixo de `first_synced_at` (a contagem
 * de não vistas usa `COALESCE(seen_at, first_synced_at)`); `google_read_at` só sobe.
 */
export async function applySpaceReadTime(db: Exec, spaceName: string, readAt: number): Promise<void> {
  await db.run('UPDATE chat_spaces SET seen_at = ? WHERE name = ? AND ? > COALESCE(seen_at, first_synced_at)', [readAt, spaceName, readAt]);
  await raiseGoogleReadAt(db, spaceName, readAt);
}

async function raiseGoogleReadAt(db: Exec, spaceName: string, readAt: number): Promise<void> {
  await db.run('UPDATE chat_spaces SET google_read_at = ? WHERE name = ? AND (google_read_at IS NULL OR google_read_at < ?)', [readAt, spaceName, readAt]);
}

/**
 * Marca a conversa como lida no Google até a mensagem mais nova guardada. O `create_time` guardado é truncado
 * em segundos, então o alvo é `newest + 1`; o Google ajusta um valor posterior para o `createTime` da última
 * mensagem. Não chama o Google sem mensagem ou quando o alvo não passou do `google_read_at`. Erro sobe.
 */
export async function pushSpaceReadState(db: Exec, client: GoogleClient, spaceName: string, signal?: AbortSignal): Promise<'sent' | 'skipped'> {
  const newest = (await db.get<{ newest: number | null }>('SELECT MAX(create_time) AS newest FROM chat_messages WHERE space_name = ?', [spaceName]))?.newest ?? null;
  if (newest === null) return 'skipped';
  const target = newest + 1;
  const known = (await db.get<{ google_read_at: number | null }>('SELECT google_read_at FROM chat_spaces WHERE name = ?', [spaceName]))?.google_read_at ?? null;
  if (known !== null && known >= target) return 'skipped';
  await client.patchJson('chat', `${readStateUrl(client, spaceName)}?updateMask=lastReadTime`, { lastReadTime: new Date(target * 1000).toISOString() }, signal);
  await raiseGoogleReadAt(db, spaceName, target);
  return 'sent';
}

/** Chave "Marcar como lida no Google ao abrir a conversa": ligada salvo quando gravada como `'0'`. */
export async function getChatMarkRead(db: Exec): Promise<boolean> {
  return (await getMeta(db, CHAT_MARK_READ_KEY)) !== '0';
}

export async function setChatMarkRead(db: Exec, enabled: boolean): Promise<void> {
  await setMeta(db, CHAT_MARK_READ_KEY, enabled ? '1' : '0');
}
