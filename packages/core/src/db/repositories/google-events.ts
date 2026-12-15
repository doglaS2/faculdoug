import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type GoogleResponseStatus = 'needsAction' | 'declined' | 'tentative' | 'accepted';

/** Linha de `google_events` (design §6.1). Datas de evento com hora em segundos Unix UTC. */
export interface GoogleEventRow {
  /** `<calendarId>|<eventId>` */
  id: string;
  calendar_id: string;
  calendar_name: string;
  calendar_color: string | null;
  title: string;
  all_day: number;
  start_at: number | null;
  end_at: number | null;
  /** `YYYY-MM-DD`; `end_date` é exclusivo, como no Google. */
  start_date: string | null;
  end_date: string | null;
  location: string | null;
  html_link: string | null;
  meet_url: string | null;
  organizer_self: number;
  organizer_name: string | null;
  series_key: string;
  response_status: GoogleResponseStatus | null;
  first_seen_at: number;
}

/** Evento do retrato, antes de gravar: `first_seen_at` vem do banco ou do instante da gravação. */
export type GoogleEventInput = Omit<GoogleEventRow, 'first_seen_at'>;

/** Séries já guardadas, como `<calendar_id>|<series_key>` (convite novo, design §7.1 passo 7). */
export async function listGoogleSeriesKeys(db: Exec): Promise<Set<string>> {
  const rows = await db.all<{ calendar_id: string; series_key: string }>('SELECT DISTINCT calendar_id, series_key FROM google_events');
  return new Set(rows.map((r) => `${r.calendar_id}|${r.series_key}`));
}

/**
 * Substitui o retrato (design §7.1 passo 6): upsert de cada evento, preservando `first_seen_at`,
 * e `DELETE` dos ids que não estão no retrato. Roda dentro da transação do chamador.
 */
export async function replaceGoogleEvents(db: Exec, events: GoogleEventInput[], now: number): Promise<void> {
  const keep = new Set(events.map((e) => e.id));
  for (const e of events) {
    await db.run(
      `INSERT INTO google_events (id, calendar_id, calendar_name, calendar_color, title, all_day, start_at, end_at, start_date, end_date,
         location, html_link, meet_url, organizer_self, organizer_name, series_key, response_status, first_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET calendar_id = excluded.calendar_id, calendar_name = excluded.calendar_name,
         calendar_color = excluded.calendar_color, title = excluded.title, all_day = excluded.all_day, start_at = excluded.start_at,
         end_at = excluded.end_at, start_date = excluded.start_date, end_date = excluded.end_date, location = excluded.location,
         html_link = excluded.html_link, meet_url = excluded.meet_url, organizer_self = excluded.organizer_self,
         organizer_name = excluded.organizer_name, series_key = excluded.series_key, response_status = excluded.response_status`,
      [
        e.id,
        e.calendar_id,
        e.calendar_name,
        e.calendar_color,
        e.title,
        e.all_day,
        e.start_at,
        e.end_at,
        e.start_date,
        e.end_date,
        e.location,
        e.html_link,
        e.meet_url,
        e.organizer_self,
        e.organizer_name,
        e.series_key,
        e.response_status,
        now,
      ],
    );
  }
  for (const { id } of await db.all<{ id: string }>('SELECT id FROM google_events')) {
    if (!keep.has(id)) await db.run('DELETE FROM google_events WHERE id = ?', [id]);
  }
}

/**
 * Eventos que interceptam o intervalo: com hora, `[start_at, end_at)` cruza `[fromUnix, toUnix)`;
 * dia inteiro, `[start_date, end_date)` cruza `[fromDate, toDate)` (texto `YYYY-MM-DD`).
 */
export function listGoogleEventsBetween(
  db: Exec,
  range: { fromUnix: number; toUnix: number; fromDate: string; toDate: string },
): Promise<GoogleEventRow[]> {
  return db.all<GoogleEventRow>(
    `SELECT * FROM google_events
     WHERE (all_day = 0 AND start_at < ? AND MAX(COALESCE(end_at, start_at), start_at + 1) > ?)
        OR (all_day = 1 AND start_date < ? AND end_date > ?)
     ORDER BY all_day DESC, COALESCE(start_at, 0), start_date, title, id`,
    [range.toUnix, range.fromUnix, range.toDate, range.fromDate],
  );
}

/**
 * Apaga os dados Google guardados e as chaves `meta.google_*` (design §5.5 passo 4), dentro da
 * transação do chamador. As preferências do aluno (`mail_rules`) ficam.
 */
export async function deleteGoogleData(db: Exec): Promise<void> {
  await db.run('DELETE FROM google_events');
  await db.run('DELETE FROM mail_messages');
  await db.run('DELETE FROM chat_messages');
  // chat_space_members vai junto com chat_spaces, por cascata (improve-chat-people §3)
  await db.run('DELETE FROM chat_spaces');
  await db.run('DELETE FROM google_people');
  await db.run('DELETE FROM google_directory_emails');
  await db.run("DELETE FROM meta WHERE substr(key, 1, 7) = 'google_' OR key = 'last_google_sync_at'");
}
