import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface NotificationRow {
  id: number;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  course_id: number | null;
  dedupe_key: string;
  created_at: number;
  read_at: number | null;
  whatsapp_sent_at: number | null;
}

export type NewNotification = Omit<NotificationRow, 'id' | 'read_at' | 'whatsapp_sent_at'>;

/** `INSERT … ON CONFLICT(dedupe_key) DO NOTHING`. Devolve `true` se a notificação foi criada. */
export async function insertNotification(db: Exec, n: NewNotification): Promise<boolean> {
  const r = await db.run(
    `INSERT INTO notifications (kind, title, body, url, course_id, dedupe_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING`,
    [n.kind, n.title, n.body, n.url, n.course_id, n.dedupe_key, n.created_at],
  );
  return r.changes > 0;
}

export function listNotifications(db: Exec, opts: { unreadOnly?: boolean; limit: number }): Promise<NotificationRow[]> {
  return db.all<NotificationRow>(
    `SELECT * FROM notifications ${opts.unreadOnly ? 'WHERE read_at IS NULL' : ''}
     ORDER BY created_at DESC, id DESC LIMIT ?`,
    [opts.limit],
  );
}

export async function countNotifications(db: Exec): Promise<number> {
  return (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notifications'))?.n ?? 0;
}

export async function markNotificationsRead(db: Exec, ids: number[] | 'all', at: number): Promise<void> {
  if (ids === 'all') {
    await db.run('UPDATE notifications SET read_at = ? WHERE read_at IS NULL', [at]);
    return;
  }
  for (const id of ids) await db.run('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL', [at, id]);
}
