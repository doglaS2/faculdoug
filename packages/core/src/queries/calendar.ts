import { TZDate } from '@date-fns/tz';
import { addDays, endOfMonth } from 'date-fns';
import type { CalendarResponse, Deadline, Note } from '../api-types';
import { listNotesByDueDate } from '../db/repositories/notes';
import { formatTz, TZ } from '../domain/time';
import { DEADLINE_SELECT, toDeadline, type DeadlineJoinRow, type Reader } from './common';
import { toNote } from './notes';

/** `GET /api/calendar?month=YYYY-MM`: um item por dia do mês, no fuso de São Paulo. */
export async function calendarQuery(db: Reader, month: string): Promise<CalendarResponse | null> {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return null;
  const first = new TZDate(Number(m[1]), Number(m[2]) - 1, 1, TZ);
  const last = endOfMonth(first);
  const from = Math.floor(first.getTime() / 1000);
  const to = Math.floor(addDays(last, 0).getTime() / 1000);
  const rows = await db.all<DeadlineJoinRow>(`${DEADLINE_SELECT} WHERE d.due_at >= ? AND d.due_at <= ? ORDER BY d.due_at, d.event_id`, [
    from,
    to,
  ]);
  const byDate = new Map<string, Deadline[]>();
  for (const r of rows) {
    const date = formatTz(r.due_at * 1000, 'yyyy-MM-dd');
    byDate.set(date, [...(byDate.get(date) ?? []), toDeadline(r)]);
  }
  // A data da nota é um dia do calendário, sem fuso: compara como texto YYYY-MM-DD.
  const notesByDate = new Map<string, Note[]>();
  for (const n of await listNotesByDueDate(db, `${month}-01`, `${month}-31`)) {
    notesByDate.set(n.due_date!, [...(notesByDate.get(n.due_date!) ?? []), toNote(n)]);
  }
  const days: CalendarResponse['days'] = [];
  for (let d = first; d.getTime() <= last.getTime(); d = addDays(d, 1)) {
    const date = formatTz(d, 'yyyy-MM-dd');
    days.push({ date, deadlines: byDate.get(date) ?? [], notes: notesByDate.get(date) ?? [] });
  }
  return { days };
}
