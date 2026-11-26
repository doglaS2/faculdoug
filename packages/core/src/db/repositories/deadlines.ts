import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'run'>;

export interface DeadlineRow {
  event_id: number;
  course_id: number;
  cmid: number | null;
  instance: number | null;
  name: string;
  modname: string;
  event_type: string;
  due_at: number;
  overdue: number;
  action_name: string | null;
  actionable: number;
  url: string;
  synced_at: number;
}

export function listDeadlines(db: Exec): Promise<DeadlineRow[]> {
  return db.all<DeadlineRow>('SELECT * FROM deadlines ORDER BY due_at, event_id');
}

/** Substitui o retrato inteiro de prazos (chamar dentro de uma transação). */
export async function replaceDeadlines(db: Exec, rows: DeadlineRow[]): Promise<void> {
  await db.run('DELETE FROM deadlines');
  for (const d of rows) {
    await db.run(
      `INSERT INTO deadlines (event_id, course_id, cmid, instance, name, modname, event_type, due_at, overdue,
         action_name, actionable, url, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        d.event_id,
        d.course_id,
        d.cmid,
        d.instance,
        d.name,
        d.modname,
        d.event_type,
        d.due_at,
        d.overdue,
        d.action_name,
        d.actionable,
        d.url,
        d.synced_at,
      ],
    );
  }
}
