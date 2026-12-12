import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** Linha de `chat_messages` (design §6.3). `create_time` em segundos Unix. */
export interface ChatMessageRow {
  name: string;
  space_name: string;
  sender_id: string;
  sender_name: string;
  text: string;
  create_time: number;
  thread_name: string | null;
  client_id: string | null;
  /** JSON de `StoredChatAttachment[]` (add-chat-mail-attachments §5.1). */
  attachments_json: string;
}

export type ChatMessageInput = Omit<ChatMessageRow, 'client_id'>;

/** Máximo de mensagens guardadas por espaço (design §7.4 passo 4). */
export const MAX_CHAT_MESSAGES = 500;

/** Upsert por `name`; devolve os nomes que ainda não existiam. Roda na transação do chamador. */
export async function upsertChatMessages(db: Exec, messages: readonly ChatMessageInput[], clientId: string | null = null): Promise<Set<string>> {
  const inserted = new Set<string>();
  // só os nomes do lote, em blocos de 200 (limite de parâmetros do SQLite folgado)
  const existing = new Set<string>();
  const names = [...new Set(messages.map((m) => m.name))];
  for (let i = 0; i < names.length; i += 200) {
    const chunk = names.slice(i, i + 200);
    for (const r of await db.all<{ name: string }>(`SELECT name FROM chat_messages WHERE name IN (${chunk.map(() => '?').join(',')})`, chunk)) existing.add(r.name);
  }
  for (const m of messages) {
    const existed = existing.has(m.name);
    await db.run(
      `INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time, thread_name, client_id, attachments_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET sender_id = excluded.sender_id, sender_name = excluded.sender_name, text = excluded.text,
         create_time = excluded.create_time, thread_name = excluded.thread_name, client_id = COALESCE(chat_messages.client_id, excluded.client_id),
         attachments_json = excluded.attachments_json`,
      [m.name, m.space_name, m.sender_id, m.sender_name, m.text, m.create_time, m.thread_name, clientId, m.attachments_json],
    );
    if (!existed) inserted.add(m.name);
  }
  return inserted;
}

/** Mantém as `MAX_CHAT_MESSAGES` mais novas do espaço. */
export async function trimChatMessages(db: Exec, spaceName: string): Promise<void> {
  await db.run(
    `DELETE FROM chat_messages WHERE space_name = ? AND name NOT IN (
       SELECT name FROM chat_messages WHERE space_name = ? ORDER BY create_time DESC, name DESC LIMIT ?)`,
    [spaceName, spaceName, MAX_CHAT_MESSAGES],
  );
}

/** Remetentes do espaço na ordem em que apareceram. */
export function listChatSenders(db: Exec, spaceName: string): Promise<{ sender_id: string; sender_name: string }[]> {
  return db.all('SELECT sender_id, sender_name FROM chat_messages WHERE space_name = ? ORDER BY create_time, name', [spaceName]);
}

/** Mensagem pelo `name` completo (`spaces/<id>/messages/<id>`), na base do aluno (add-chat-mail-attachments §7.5). */
export function getChatMessage(db: Exec, name: string): Promise<ChatMessageRow | undefined> {
  return db.get<ChatMessageRow>('SELECT * FROM chat_messages WHERE name = ?', [name]);
}

export function getChatMessageByClientId(db: Exec, clientId: string): Promise<ChatMessageRow | undefined> {
  return db.get<ChatMessageRow>('SELECT * FROM chat_messages WHERE client_id = ?', [clientId]);
}
