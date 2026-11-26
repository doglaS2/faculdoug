import type { Notification } from '../api-types';
import { listNotifications, type NotificationRow } from '../db/repositories/notifications';
import { unixToIso } from '../domain/time';
import type { Reader } from './common';

export const toNotification = (n: NotificationRow): Notification => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  url: n.url,
  courseId: n.course_id,
  createdAt: unixToIso(n.created_at),
  readAt: n.read_at === null ? null : unixToIso(n.read_at),
});

/** `GET /api/notifications`: no máximo 200, mais novas primeiro. */
export async function notificationsQuery(db: Reader, opts: { unreadOnly: boolean; limit?: number }): Promise<Notification[]> {
  const rows = await listNotifications(db, {
    unreadOnly: opts.unreadOnly,
    limit: opts.limit ?? 200,
  });
  return rows.map(toNotification);
}
