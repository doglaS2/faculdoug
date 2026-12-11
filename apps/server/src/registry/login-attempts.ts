import type { DbAdapter, DbTx } from '@faculdoug/core';

type Db = DbAdapter | DbTx;

export type AttemptKind = 'matricula' | 'ip' | 'admin';

/** Janela do limite de tentativas, em segundos (design §8.4). */
export const ATTEMPT_WINDOW_SECONDS = 900;

/**
 * Reserva uma tentativa por chave numa transação (design §5.3). Se alguma chave passar do seu limite na janela, apaga
 * as linhas recém-inseridas e devolve `null`; senão devolve os ids reservados, na ordem das chaves.
 */
export async function reserveAttempts(db: DbAdapter, keys: { kind: AttemptKind; key: string; limit: number }[], now: number): Promise<number[] | null> {
  return db.transaction(async (tx) => {
    const ids: number[] = [];
    for (const k of keys) {
      const r = await tx.run('INSERT INTO login_attempts (kind, key, at) VALUES (?, ?, ?)', [k.kind, k.key, now]);
      ids.push(r.lastInsertRowid);
    }
    for (const k of keys) {
      const row = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM login_attempts WHERE kind = ? AND key = ? AND at > ?', [
        k.kind,
        k.key,
        now - ATTEMPT_WINDOW_SECONDS,
      ]);
      if ((row?.n ?? 0) > k.limit) {
        await releaseAttempts(tx, ids);
        return null;
      }
    }
    return ids;
  });
}

export async function releaseAttempts(db: Db, ids: number[]): Promise<void> {
  for (const id of ids) await db.run('DELETE FROM login_attempts WHERE id = ?', [id]);
}

export async function clearAttempts(db: Db, kind: AttemptKind, key: string): Promise<void> {
  await db.run('DELETE FROM login_attempts WHERE kind = ? AND key = ?', [kind, key]);
}

export async function deleteOldAttempts(db: Db, before: number): Promise<void> {
  await db.run('DELETE FROM login_attempts WHERE at < ?', [before]);
}
