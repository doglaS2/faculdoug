import { TZDate } from '@date-fns/tz';
import { addDays, addMonths } from 'date-fns';
import type { CalendarResponse, Deadline, GoogleEvent, Note, RuMeal } from '../api-types';
import { listGoogleEventsBetween, type GoogleEventRow } from '../db/repositories/google-events';
import { listNotesByDueDate } from '../db/repositories/notes';
import { listRuMealsBetween } from '../db/repositories/ru-meals';
import { formatTz, TZ, unixToIso } from '../domain/time';
import { DEADLINE_SELECT, toDeadline, type DeadlineJoinRow, type Reader } from './common';
import { toNote } from './notes';

/** Linha de `google_events` para a API (design §10: `invite` só quando outra pessoa organizou). */
export function toGoogleEvent(r: GoogleEventRow): GoogleEvent {
  const invite =
    r.organizer_self === 1
      ? null
      : r.response_status === 'needsAction'
        ? 'pending'
        : r.response_status === 'tentative' || r.response_status === 'accepted'
          ? r.response_status
          : null;
  return {
    id: r.id,
    calendarName: r.calendar_name,
    calendarColor: r.calendar_color,
    title: r.title,
    allDay: r.all_day === 1,
    startAt: r.start_at === null ? null : unixToIso(r.start_at),
    endAt: r.end_at === null ? null : unixToIso(r.end_at),
    startDate: r.start_date,
    endDate: r.end_date,
    location: r.location,
    htmlLink: r.html_link,
    meetUrl: r.meet_url,
    invite,
    organizerName: r.organizer_name,
  };
}

/**
 * Distribui os eventos pelos dias (design §12.3): dia inteiro de `start_date` até `end_date − 1`;
 * com hora, em cada dia local (America/Sao_Paulo) que intercepta `[start_at, end_at)`.
 * As linhas já vêm ordenadas: dia inteiro primeiro, depois por início.
 */
export function eventsByDay(rows: GoogleEventRow[], days: { date: string; from: number; to: number }[]): Map<string, GoogleEvent[]> {
  const out = new Map<string, GoogleEvent[]>();
  for (const r of rows) {
    const ev = toGoogleEvent(r);
    for (const d of days) {
      const hit =
        r.all_day === 1
          ? r.start_date! <= d.date && d.date < r.end_date!
          : r.start_at! < d.to && Math.max(r.end_at ?? r.start_at!, r.start_at! + 1) > d.from;
      if (hit) out.set(d.date, [...(out.get(d.date) ?? []), ev]);
    }
  }
  return out;
}

/** `GET /api/calendar?month=YYYY-MM`: um item por dia do mês, no fuso de São Paulo. */
export async function calendarQuery(db: Reader, month: string): Promise<CalendarResponse | null> {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return null;
  const first = new TZDate(Number(m[1]), Number(m[2]) - 1, 1, TZ);
  const next = addMonths(first, 1);
  const days: { date: string; from: number; to: number }[] = [];
  for (let d = first; d.getTime() < next.getTime(); d = addDays(d, 1)) {
    days.push({ date: formatTz(d, 'yyyy-MM-dd'), from: Math.floor(d.getTime() / 1000), to: Math.floor(addDays(d, 1).getTime() / 1000) });
  }
  const from = days[0]!.from;
  const to = days.at(-1)!.to;
  const rows = await db.all<DeadlineJoinRow>(`${DEADLINE_SELECT} WHERE d.due_at >= ? AND d.due_at < ? ORDER BY d.due_at, d.event_id`, [from, to]);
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
  const google = eventsByDay(
    await listGoogleEventsBetween(db, { fromUnix: from, toUnix: to, fromDate: days[0]!.date, toDate: formatTz(next, 'yyyy-MM-dd') }),
    days,
  );
  const mealsByDate = new Map<string, RuMeal[]>();
  for (const r of await listRuMealsBetween(db, days[0]!.date, days.at(-1)!.date)) {
    const item: RuMeal = {
      meal: r.meal,
      main: r.main,
      sides: r.sides,
      garnish: r.garnish,
      vegetarian: r.vegetarian,
      salad: r.salad,
      dessert: r.dessert,
      juice: r.juice,
    };
    mealsByDate.set(r.date, [...(mealsByDate.get(r.date) ?? []), item]);
  }
  return {
    days: days.map(({ date }) => ({
      date,
      deadlines: byDate.get(date) ?? [],
      notes: notesByDate.get(date) ?? [],
      events: google.get(date) ?? [],
      meals: mealsByDate.get(date) ?? [],
    })),
  };
}
