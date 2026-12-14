import { createHash, randomBytes } from 'node:crypto';
import type { DbAdapter, DbTx } from '@faculdoug/core';

type Db = DbAdapter | DbTx;

/** No banco vai só o SHA-256 do token (design §5.3). */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Cria a sessão do app de um aluno ou de um admin e devolve o token. */
export async function createAppSession(db: Db, owner: { userId: string } | { adminId: string }, now: number, ttlSeconds: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const userId = 'userId' in owner ? owner.userId : null;
  const adminId = 'adminId' in owner ? owner.adminId : null;
  await db.run(
    'INSERT INTO app_sessions (token_hash, user_id, admin_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [hashToken(token), userId, adminId, now, now, now + ttlSeconds],
  );
  return token;
}

/** Só sessões com `expires_at > now`. */
export async function findAppSession(
  db: Db,
  token: string,
  now: number,
): Promise<{ tokenHash: string; userId: string | null; adminId: string | null; createdAt: number; lastUsedAt: number } | null> {
  const r = await db.get<{ token_hash: string; user_id: string | null; admin_id: string | null; created_at: number; last_used_at: number }>(
    'SELECT token_hash, user_id, admin_id, created_at, last_used_at FROM app_sessions WHERE token_hash = ? AND expires_at > ?',
    [hashToken(token), now],
  );
  return r ? { tokenHash: r.token_hash, userId: r.user_id, adminId: r.admin_id, createdAt: r.created_at, lastUsedAt: r.last_used_at } : null;
}

/** Renova a sessão com o mesmo token até `expiresAt`, já limitado pela vida máxima (design §3.3 da change harden-pentest-findings). */
export async function renewAppSession(db: Db, tokenHash: string, now: number, expiresAt: number): Promise<void> {
  await db.run('UPDATE app_sessions SET last_used_at = ?, expires_at = ? WHERE token_hash = ?', [now, expiresAt, tokenHash]);
}

/** Apaga a sessão pelo hash do token (sessão que passou da vida máxima, design §3.2). */
export async function deleteAppSessionByHash(db: Db, tokenHash: string): Promise<void> {
  await db.run('DELETE FROM app_sessions WHERE token_hash = ?', [tokenHash]);
}

export async function deleteAppSession(db: Db, token: string): Promise<void> {
  await db.run('DELETE FROM app_sessions WHERE token_hash = ?', [hashToken(token)]);
}

/** Apaga todas as sessões do app de um aluno, de todos os aparelhos (design §3.1 da change harden-pentest-findings). */
export async function deleteUserAppSessions(db: Db, userId: string): Promise<void> {
  await db.run('DELETE FROM app_sessions WHERE user_id = ?', [userId]);
}

export async function deleteExpiredAppSessions(db: Db, now: number): Promise<void> {
  await db.run('DELETE FROM app_sessions WHERE expires_at <= ?', [now]);
}
