import type { DbAdapter } from '../db/adapter';
import type { ActivityRow } from '../db/repositories/contents';

const WEEK = 7 * 86400;

export interface ActivityWithNew extends ActivityRow {
  isNew: boolean;
}

/**
 * Atividades da cadeira com `isNew` (design.md §7.4): vistas nos últimos 7 dias **e** depois da
 * primeira sincronização da cadeira. As importadas na primeira sincronização nunca são novas.
 */
export async function activitiesWithIsNew(db: Pick<DbAdapter, 'all'>, courseId: number, now: number): Promise<ActivityWithNew[]> {
  const rows = await db.all<ActivityRow & { is_new: number }>(
    `SELECT a.*, (a.first_seen_at >= ? AND a.first_seen_at > (SELECT MIN(first_seen_at) FROM activities WHERE course_id = ?)) AS is_new
     FROM activities a WHERE a.course_id = ? ORDER BY a.cmid`,
    [now - WEEK, courseId, courseId],
  );
  return rows.map(({ is_new, ...a }) => ({ ...a, isNew: is_new === 1 }));
}
