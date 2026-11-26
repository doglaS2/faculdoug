import type { Deadline, Notification, Term } from '../api-types';
import type { AttendanceSummary, Note } from '../api-types';
import { getMeta } from '../db/repositories/meta';
import { DEADLINE_SELECT, loadCurrentTerm, toApiTerm, toDeadline, type DeadlineJoinRow, type Reader } from './common';
import { notificationsQuery } from './notifications';

const FOURTEEN_DAYS = 14 * 86400;

export interface DashboardResponse {
  firstName: string | null;
  term: Term;
  nextDeadline: Deadline | null;
  upcoming: Deadline[];
  attendance: AttendanceSummary[];
  recent: Notification[];
  pinnedNotes: Note[];
}

/** Prazos com `due_at` entre agora e agora + 14 dias, em ordem crescente. */
export async function upcomingDeadlines(db: Reader, now: number): Promise<Deadline[]> {
  const rows = await db.all<DeadlineJoinRow>(`${DEADLINE_SELECT} WHERE d.due_at >= ? AND d.due_at <= ? ORDER BY d.due_at, d.event_id`, [
    now,
    now + FOURTEEN_DAYS,
  ]);
  return rows.map(toDeadline);
}

export async function dashboardQuery(db: Reader, now: number): Promise<DashboardResponse> {
  const upcoming = await upcomingDeadlines(db, now);
  return {
    firstName: await getMeta(db, 'first_name'),
    term: toApiTerm(await loadCurrentTerm(db, now))!,
    nextDeadline: upcoming.find((d) => d.submitted !== true) ?? null,
    upcoming,
    attendance: [],
    recent: await notificationsQuery(db, { unreadOnly: false, limit: 10 }),
    pinnedNotes: [],
  };
}
