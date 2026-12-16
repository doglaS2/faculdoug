// Participantes dos espaços do Chat e cache de fotos (change improve-chat-people, design §3 e §6).
import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface ChatSpaceMemberRow {
  user_id: string;
  display_name: string;
}

export type PhotoStatus = 'photo' | 'default' | 'none' | 'not_found';

export interface GooglePersonRow {
  user_id: string;
  photo_status: PhotoStatus;
  photo_data_url: string | null;
  fetched_at: number;
}

/**
 * Espaços que precisam ler participantes (§6.1): DMs e grupos sem nome na API, nunca lidos ou com
 * `last_active_at` maior que o `members_synced_at` guardado.
 */
export async function spacesNeedingMembers(db: Exec): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    `SELECT name FROM chat_spaces
     WHERE (space_type = 'DIRECT_MESSAGE' OR (space_type = 'GROUP_CHAT' AND api_display_name = ''))
       AND (members_synced_at IS NULL OR (last_active_at IS NOT NULL AND last_active_at > members_synced_at))
     ORDER BY name`,
  );
  return rows.map((r) => r.name);
}

/** Passo 6 de §6.1, na transação do chamador: troca os participantes e grava `members_synced_at`. */
export async function replaceChatSpaceMembers(db: Exec, spaceName: string, members: readonly ChatSpaceMemberRow[]): Promise<void> {
  await db.run('DELETE FROM chat_space_members WHERE space_name = ?', [spaceName]);
  for (const m of members) {
    await db.run('INSERT OR REPLACE INTO chat_space_members (space_name, user_id, display_name) VALUES (?, ?, ?)', [spaceName, m.user_id, m.display_name]);
  }
  await db.run('UPDATE chat_spaces SET members_synced_at = COALESCE(last_active_at, 0) WHERE name = ?', [spaceName]);
}

export function listChatSpaceMembers(db: Exec, spaceName: string): Promise<ChatSpaceMemberRow[]> {
  return db.all<ChatSpaceMemberRow>('SELECT user_id, display_name FROM chat_space_members WHERE space_name = ? ORDER BY user_id', [spaceName]);
}

/**
 * Passo 1 de §6.2: `user_id` distintos dos participantes, exceto `selfId`, sem linha em `google_people` ou com
 * `fetched_at < now − 7 dias`, pelo maior `last_active_at` dos espaços da pessoa, no máximo `limit`.
 */
export async function photoCandidates(db: Exec, selfId: string, now: number, limit: number): Promise<string[]> {
  const rows = await db.all<{ user_id: string }>(
    `SELECT m.user_id AS user_id, MAX(COALESCE(s.last_active_at, 0)) AS last_active
     FROM chat_space_members m
     JOIN chat_spaces s ON s.name = m.space_name
     LEFT JOIN google_people p ON p.user_id = m.user_id
     WHERE m.user_id <> ? AND (p.user_id IS NULL OR p.fetched_at < ?)
     GROUP BY m.user_id
     ORDER BY last_active DESC, m.user_id
     LIMIT ?`,
    [selfId, now - 7 * 86400, limit],
  );
  return rows.map((r) => r.user_id);
}

/** Passo 5 de §6.2: grava o desfecho; `photo_data_url` só fica com `photo`. */
export async function upsertGooglePerson(db: Exec, p: { userId: string; status: PhotoStatus; dataUrl: string | null; fetchedAt: number }): Promise<void> {
  await db.run(
    `INSERT INTO google_people (user_id, photo_status, photo_data_url, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET photo_status = excluded.photo_status, photo_data_url = excluded.photo_data_url, fetched_at = excluded.fetched_at`,
    [p.userId, p.status, p.status === 'photo' ? p.dataUrl : null, p.fetchedAt],
  );
}

export function googlePerson(db: Exec, userId: string): Promise<GooglePersonRow | undefined> {
  return db.get<GooglePersonRow>('SELECT * FROM google_people WHERE user_id = ?', [userId]);
}

/**
 * DM guardada cujo único participante além de `selfId` é `userId` (`users/<id>`), add-chat-search §3.2. Com mais
 * de uma, a de menor `name`.
 */
export async function findLocalDirectMessage(db: Exec, userId: string, selfId: string): Promise<string | null> {
  const row = await db.get<{ name: string }>(
    `SELECT s.name FROM chat_spaces s
     WHERE s.space_type = 'DIRECT_MESSAGE'
       AND EXISTS (SELECT 1 FROM chat_space_members m WHERE m.space_name = s.name AND m.user_id = ?)
       AND (SELECT COUNT(*) FROM chat_space_members o WHERE o.space_name = s.name AND o.user_id <> ?) = 1
     ORDER BY s.name LIMIT 1`,
    [userId, selfId],
  );
  return row?.name ?? null;
}

/** Foto guardada de cada `user_id` pedido, só com `photo_status = 'photo'` (add-chat-search §3.2). */
export async function cachedPhotos(db: Exec, userIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (userIds.length === 0) return out;
  const rows = await db.all<{ user_id: string; photo_data_url: string | null }>(
    `SELECT user_id, photo_data_url FROM google_people WHERE photo_status = 'photo' AND user_id IN (${userIds.map(() => '?').join(', ')})`,
    [...userIds],
  );
  for (const r of rows) if (r.photo_data_url !== null) out.set(r.user_id, r.photo_data_url);
  return out;
}
