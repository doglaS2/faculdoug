import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type ChatSpaceType = 'DIRECT_MESSAGE' | 'GROUP_CHAT' | 'SPACE';

/** Linha de `chat_spaces` (design §6.3). */
export interface ChatSpaceRow {
  /** `spaces/<id>` */
  name: string;
  space_type: ChatSpaceType;
  display_name: string;
  /** `lastActiveTime` do espaço na última busca de mensagens, em segundos Unix. */
  last_active_at: number | null;
  /** `createTime` RFC 3339 mais novo já lido; `null` = a próxima busca é a primeira. */
  last_synced_create_time: string | null;
  seen_at: number | null;
  first_synced_at: number;
}

export function listChatSpaceRows(db: Exec): Promise<ChatSpaceRow[]> {
  return db.all<ChatSpaceRow>('SELECT * FROM chat_spaces');
}

export function getChatSpace(db: Exec, name: string): Promise<ChatSpaceRow | undefined> {
  return db.get<ChatSpaceRow>('SELECT * FROM chat_spaces WHERE name = ?', [name]);
}

/**
 * Passo 1 de design §7.4, na transação do chamador: upsert dos espaços listados (sem mexer nos cursores nem em
 * `seen_at`) e remoção dos que sumiram, com as mensagens indo junto por cascata. `displayName` vazio fica com o
 * nome guardado (DM e grupo sem nome são nomeados pelas mensagens).
 */
export async function upsertChatSpaces(db: Exec, spaces: readonly { name: string; type: ChatSpaceType; displayName: string }[], now: number): Promise<void> {
  const keep = new Set(spaces.map((s) => s.name));
  for (const s of spaces) {
    await db.run(
      `INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET space_type = excluded.space_type,
         display_name = CASE WHEN ? <> '' THEN excluded.display_name ELSE chat_spaces.display_name END`,
      [s.name, s.type, s.displayName !== '' ? s.displayName : 'Conversa', now, s.displayName],
    );
  }
  for (const { name } of await db.all<{ name: string }>('SELECT name FROM chat_spaces')) {
    if (!keep.has(name)) await db.run('DELETE FROM chat_spaces WHERE name = ?', [name]);
  }
}

export async function setChatSpaceCursor(db: Exec, name: string, cursor: { lastSyncedCreateTime: string | null; lastActiveAt: number | null }): Promise<void> {
  await db.run('UPDATE chat_spaces SET last_synced_create_time = COALESCE(?, last_synced_create_time), last_active_at = COALESCE(?, last_active_at) WHERE name = ?', [
    cursor.lastSyncedCreateTime,
    cursor.lastActiveAt,
    name,
  ]);
}

export async function setChatSpaceName(db: Exec, name: string, displayName: string): Promise<void> {
  await db.run('UPDATE chat_spaces SET display_name = ? WHERE name = ?', [displayName, name]);
}

export async function markChatSpaceSeen(db: Exec, name: string, now: number): Promise<void> {
  await db.run('UPDATE chat_spaces SET seen_at = ? WHERE name = ?', [now, name]);
}
