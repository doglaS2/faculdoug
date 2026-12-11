import type { DbAdapter, DbTx } from '@faculdoug/core';

type Db = DbAdapter | DbTx;

/** `INSERT OR IGNORE` pela chave de deduplicação. */
export async function insertServerAlert(db: Db, a: { dedupeKey: string; title: string; body: string; createdAt: number }): Promise<void> {
  await db.run('INSERT OR IGNORE INTO server_alerts (dedupe_key, title, body, created_at) VALUES (?, ?, ?, ?)', [a.dedupeKey, a.title, a.body, a.createdAt]);
}

export async function listServerAlerts(db: Db, limit: number): Promise<{ title: string; body: string; createdAt: number }[]> {
  const rows = await db.all<{ title: string; body: string; created_at: number }>(
    'SELECT title, body, created_at FROM server_alerts ORDER BY created_at DESC LIMIT ?',
    [limit],
  );
  return rows.map((r) => ({ title: r.title, body: r.body, createdAt: r.created_at }));
}

export async function deleteOldServerAlerts(db: Db, before: number): Promise<void> {
  await db.run('DELETE FROM server_alerts WHERE created_at < ?', [before]);
}
