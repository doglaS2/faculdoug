// Agenda do Google por retrato de janela fixa (design D4 e §7.1 da change add-google-workspace-integration).
import { addDays } from 'date-fns';
import type { DbAdapter } from '../db/adapter';
import { listGoogleSeriesKeys, replaceGoogleEvents, type GoogleEventInput, type GoogleResponseStatus } from '../db/repositories/google-events';
import { getMeta, setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { calendarInviteNotification } from '../domain/notification-rules';
import { startOfDayTz } from '../domain/time';
import type { GoogleClient } from './client';
import { GoogleParseError } from './errors';

export const AGENDA_SYNCED_KEY = 'google_agenda_synced';

/** Campos pedidos em `events.list` (design §7.1 passo 2), exatamente nesta forma. */
export const EVENT_FIELDS =
  'items(id,status,summary,start,end,location,htmlLink,hangoutLink,conferenceData/entryPoints,organizer(self,displayName,email),attendees(self,responseStatus),recurringEventId),nextPageToken';

interface ApiCalendar {
  id?: unknown;
  summary?: unknown;
  summaryOverride?: unknown;
  backgroundColor?: unknown;
  selected?: unknown;
  hidden?: unknown;
}

interface ApiTime {
  date?: string;
  dateTime?: string;
}

interface ApiEvent {
  id?: unknown;
  status?: unknown;
  summary?: unknown;
  start?: ApiTime;
  end?: ApiTime;
  location?: unknown;
  htmlLink?: unknown;
  hangoutLink?: unknown;
  conferenceData?: { entryPoints?: { entryPointType?: unknown; uri?: unknown }[] };
  organizer?: { self?: unknown; displayName?: unknown; email?: unknown };
  attendees?: { self?: unknown; responseStatus?: unknown }[];
  recurringEventId?: unknown;
}

const RESPONSES = new Set<GoogleResponseStatus>(['needsAction', 'declined', 'tentative', 'accepted']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Só links `https:` são gravados; qualquer outro valor (ex.: `javascript:`) vira NULL (design §7.1 passo 5). */
export function httpsOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    return new URL(v).protocol === 'https:' ? v : null;
  } catch {
    return null;
  }
}

/** Janela do retrato: hoje − 31 dias 00:00 até hoje + 180 dias 00:00, em America/Sao_Paulo. */
export function agendaWindow(now: number): { timeMin: string; timeMax: string } {
  const today = startOfDayTz(now * 1000);
  const iso = (d: Date) => new Date(d.getTime()).toISOString();
  return { timeMin: iso(addDays(today, -31)), timeMax: iso(addDays(today, 180)) };
}

const selfStatus = (e: ApiEvent): GoogleResponseStatus | null => {
  const s = e.attendees?.find((a) => a.self === true)?.responseStatus;
  return typeof s === 'string' && RESPONSES.has(s as GoogleResponseStatus) ? (s as GoogleResponseStatus) : null;
};

const toUnix = (dateTime: string): number => {
  const ms = Date.parse(dateTime);
  if (Number.isNaN(ms)) throw new GoogleParseError('agenda');
  return Math.floor(ms / 1000);
};

/** Converte um evento da API na linha de `google_events`; `null` = descartado (cancelado ou recusado). */
export function toEventRow(cal: { id: string; name: string; color: string | null }, e: ApiEvent): GoogleEventInput | null {
  const eventId = str(e.id);
  if (!eventId || !e.start) throw new GoogleParseError('agenda');
  if (e.status === 'cancelled') return null;
  const response = selfStatus(e);
  if (response === 'declined') return null;
  const end = e.end ?? e.start;
  const allDay = typeof e.start.date === 'string';
  if (allDay && (!DATE_RE.test(e.start.date!) || typeof end.date !== 'string' || !DATE_RE.test(end.date))) throw new GoogleParseError('agenda');
  if (!allDay && (typeof e.start.dateTime !== 'string' || typeof end.dateTime !== 'string')) throw new GoogleParseError('agenda');
  const video = e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri;
  return {
    id: `${cal.id}|${eventId}`,
    calendar_id: cal.id,
    calendar_name: cal.name,
    calendar_color: cal.color,
    title: typeof e.summary === 'string' && e.summary.trim() !== '' ? e.summary : '(sem título)',
    all_day: allDay ? 1 : 0,
    start_at: allDay ? null : toUnix(e.start.dateTime!),
    end_at: allDay ? null : toUnix(end.dateTime!),
    start_date: allDay ? e.start.date! : null,
    end_date: allDay ? end.date! : null,
    location: str(e.location),
    html_link: httpsOrNull(e.htmlLink),
    meet_url: httpsOrNull(str(e.hangoutLink) ?? video),
    organizer_self: e.organizer?.self === true ? 1 : 0,
    organizer_name: str(e.organizer?.displayName) ?? str(e.organizer?.email),
    series_key: str(e.recurringEventId) ?? eventId,
    response_status: response,
  };
}

/** Lê o retrato inteiro (passos 1 a 5 de design §7.1). Só rede; não toca no banco. */
export async function fetchAgendaSnapshot(client: GoogleClient, now: number, signal?: AbortSignal): Promise<GoogleEventInput[]> {
  const base = client.endpoints.calendar;
  const list = await client.getJson<{ items?: ApiCalendar[] }>('calendar', `${base}/users/me/calendarList?minAccessRole=reader&maxResults=250`, signal);
  if (!Array.isArray(list.items)) throw new GoogleParseError('agenda');
  const { timeMin, timeMax } = agendaWindow(now);
  const rows: GoogleEventInput[] = [];
  for (const c of list.items) {
    if (c.selected !== true || c.hidden === true) continue;
    const id = str(c.id);
    if (!id) throw new GoogleParseError('agenda');
    const cal = { id, name: str(c.summaryOverride) ?? str(c.summary) ?? id, color: str(c.backgroundColor) };
    let pageToken: string | null = null;
    do {
      const q = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        eventTypes: 'default',
        timeMin,
        timeMax,
        maxResults: '2500',
        fields: EVENT_FIELDS,
      });
      if (pageToken) q.set('pageToken', pageToken);
      const page: { items?: ApiEvent[]; nextPageToken?: unknown } = await client.getJson('calendar', `${base}/calendars/${encodeURIComponent(id)}/events?${q.toString()}`, signal);
      if (!Array.isArray(page.items)) throw new GoogleParseError('agenda');
      for (const e of page.items) {
        const row = toEventRow(cal, e);
        if (row) rows.push(row);
      }
      pageToken = str(page.nextPageToken);
    } while (pageToken);
  }
  return rows;
}

/**
 * Grava o retrato numa transação sem rede (passos 6 a 8): upsert, remoção do que sumiu e
 * `calendar_invite` para série pendente nova (uma por série, com a instância mais próxima).
 * Devolve quantas notificações foram criadas.
 */
export async function saveAgendaSnapshot(db: DbAdapter, rows: GoogleEventInput[], now: number): Promise<number> {
  return db.transaction(async (tx) => {
    const baseline = (await getMeta(tx, AGENDA_SYNCED_KEY)) === '1';
    const known = await listGoogleSeriesKeys(tx);
    await replaceGoogleEvents(tx, rows, now);
    let created = 0;
    if (baseline) {
      const nearest = new Map<string, GoogleEventInput>();
      const startOf = (r: GoogleEventInput) => r.start_at ?? Math.floor(Date.parse(`${r.start_date}T00:00:00-03:00`) / 1000);
      // Instância mais próxima de agora, antes ou depois.
      const rank = (r: GoogleEventInput) => Math.abs(startOf(r) - now);
      for (const r of rows) {
        if (r.response_status !== 'needsAction' || r.organizer_self !== 0) continue;
        const key = `${r.calendar_id}|${r.series_key}`;
        if (known.has(key)) continue;
        const cur = nearest.get(key);
        if (!cur || rank(r) < rank(cur)) nearest.set(key, r);
      }
      for (const r of nearest.values()) if (await insertNotification(tx, calendarInviteNotification(r, now))) created++;
    }
    await setMeta(tx, AGENDA_SYNCED_KEY, '1');
    return created;
  });
}
