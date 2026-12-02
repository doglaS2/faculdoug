import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { connectMockGoogle, GROUP_CALENDAR, PRIMARY_CALENDAR, type MockEvent } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import type { GoogleEventRow } from '../db/repositories/google-events';
import { getMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import { agendaWindow, EVENT_FIELDS, fetchAgendaSnapshot, httpsOrNull, saveAgendaSnapshot, toEventRow } from './calendar';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleParseError } from './errors';
import { googleEndpoints } from './oauth';

let mock: RunningMock;
let db: NodeDb;
let client: GoogleClient;
const control = createFetchHttpClient({ userAgent: 'test' });
const NOW = Math.floor(Date.now() / 1000);

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
  db = openNodeDb(':memory:');
  await runMigrations(db);
  const { refreshToken } = await connectMockGoogle(mock.url);
  client = new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    endpoints: googleEndpoints(`${mock.url}/google`),
    sleep: () => Promise.resolve(),
  });
});

const scenario = (name: string) =>
  control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

const rows = () => db.all<GoogleEventRow>('SELECT * FROM google_events ORDER BY id');
const byTitle = async (title: string) => (await rows()).find((r) => r.title === title);
const sync = async (now = NOW) => saveAgendaSnapshot(db, await fetchAgendaSnapshot(client, now), now);

describe('fetchAgendaSnapshot', () => {
  it('pede calendarList e events com a query exata de design §7.1 (eventTypes=default e fields)', async () => {
    await fetchAgendaSnapshot(client, NOW);
    const reqs = mock.state.google.requests;
    expect(reqs[0]).toBe('/google/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=250');
    const { timeMin, timeMax } = agendaWindow(NOW);
    const expected = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', eventTypes: 'default', timeMin, timeMax, maxResults: '2500', fields: EVENT_FIELDS });
    expect(reqs.slice(1)).toEqual([
      `/google/calendar/v3/calendars/${encodeURIComponent(PRIMARY_CALENDAR)}/events?${expected.toString()}`,
      `/google/calendar/v3/calendars/${encodeURIComponent(GROUP_CALENDAR)}/events?${expected.toString()}`,
    ]);
    expect(new URL(`http://x${reqs[1]!}`).searchParams.get('fields')).toBe(
      'items(id,status,summary,start,end,location,htmlLink,hangoutLink,conferenceData/entryPoints,organizer(self,displayName,email),attendees(self,responseStatus),recurringEventId),nextPageToken',
    );
  });

  it('janela: hoje − 31 dias 00:00 até hoje + 180 dias 00:00 em São Paulo', () => {
    // 2026-12-01 02:00 UTC = 2026-11-30 23:00 em São Paulo
    const w = agendaWindow(Date.parse('2026-12-01T02:00:00Z') / 1000);
    expect(w).toEqual({ timeMin: '2026-10-30T03:00:00.000Z', timeMax: '2027-05-29T03:00:00.000Z' });
  });

  it('só agendas selecionadas; cancelado, recusado, local de trabalho e agenda não selecionada ficam de fora', async () => {
    const snap = await fetchAgendaSnapshot(client, NOW);
    expect(snap.map((r) => r.title).sort()).toEqual(['Call do TCC', 'Prova de Cálculo', 'Reunião do PET', 'Revisão em grupo']);
  });

  it('pagina por nextPageToken', async () => {
    for (let i = 0; i < 2600; i++) {
      mock.state.google.extraEvents.push({
        calendarId: GROUP_CALENDAR,
        event: { id: `extra-${i}`, status: 'confirmed', summary: `E${i}`, start: { dateTime: new Date((NOW + 3600 + i) * 1000).toISOString() }, end: { dateTime: new Date((NOW + 7200 + i) * 1000).toISOString() } },
      });
    }
    const snap = await fetchAgendaSnapshot(client, NOW);
    expect(snap.filter((r) => r.calendar_id === GROUP_CALENDAR)).toHaveLength(2601);
    expect(mock.state.google.requests.filter((r) => r.includes('pageToken=2500'))).toHaveLength(1);
  });
});

describe('toEventRow', () => {
  const cal = { id: 'c1', name: 'Agenda', color: '#123456' };

  it('evento com hora, call do conferenceData, convite pendente e organizador por e-mail', () => {
    const r = toEventRow(cal, {
      id: 'e1',
      status: 'confirmed',
      summary: 'Aula',
      start: { dateTime: '2026-12-02T19:00:00-03:00' },
      end: { dateTime: '2026-12-02T20:00:00-03:00' },
      conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:1' }, { entryPointType: 'video', uri: 'https://meet.google.com/x' }] },
      organizer: { email: 'org@exemplo.org' },
      attendees: [{ self: true, responseStatus: 'needsAction' }],
    });
    expect(r).toMatchObject({
      id: 'c1|e1',
      all_day: 0,
      start_at: Date.parse('2026-12-02T22:00:00Z') / 1000,
      end_at: Date.parse('2026-12-02T23:00:00Z') / 1000,
      start_date: null,
      meet_url: 'https://meet.google.com/x',
      organizer_self: 0,
      organizer_name: 'org@exemplo.org',
      series_key: 'e1',
      response_status: 'needsAction',
      calendar_color: '#123456',
    });
  });

  it('dia inteiro guarda as datas com fim exclusivo; título vazio vira "(sem título)"; recorrente usa recurringEventId', () => {
    const r = toEventRow(cal, { id: 'r_20261203', status: 'confirmed', summary: '  ', start: { date: '2026-12-03' }, end: { date: '2026-12-05' }, recurringEventId: 'r', organizer: { self: true } });
    expect(r).toMatchObject({ all_day: 1, start_at: null, end_at: null, start_date: '2026-12-03', end_date: '2026-12-05', title: '(sem título)', series_key: 'r', organizer_self: 1, response_status: null });
  });

  it('descarta cancelado e recusado; links que não são https viram NULL', () => {
    const base = { id: 'x', start: { dateTime: '2026-12-02T19:00:00Z' }, end: { dateTime: '2026-12-02T20:00:00Z' } };
    expect(toEventRow(cal, { ...base, status: 'cancelled' })).toBeNull();
    expect(toEventRow(cal, { ...base, attendees: [{ self: true, responseStatus: 'declined' }] })).toBeNull();
    const r = toEventRow(cal, { ...base, hangoutLink: 'javascript:alert(1)', htmlLink: 'http://exemplo.org' });
    expect(r).toMatchObject({ meet_url: null, html_link: null });
    expect(httpsOrNull('não é url')).toBeNull();
    expect(httpsOrNull(42)).toBeNull();
    expect(httpsOrNull('https://exemplo.org/a')).toBe('https://exemplo.org/a');
  });

  it('formato inesperado lança GoogleParseError', () => {
    for (const bad of [{}, { id: 'x' }, { id: 'x', start: { date: '03/12' }, end: { date: '2026-12-04' } }, { id: 'x', start: { dateTime: 'ontem' }, end: { dateTime: 'hoje' } }, { id: 'x', start: { dateTime: '2026-12-02T19:00:00Z' }, end: {} }]) {
      expect(() => toEventRow(cal, bad as never)).toThrow(GoogleParseError);
    }
  });
});

describe('saveAgendaSnapshot', () => {
  it('primeira sincronização grava o retrato, marca google_agenda_synced e não notifica o convite pendente', async () => {
    expect(await sync()).toBe(0);
    expect(await getMeta(db, 'google_agenda_synced')).toBe('1');
    const tcc = await byTitle('Call do TCC');
    expect(tcc).toMatchObject({ response_status: 'needsAction', organizer_self: 0, organizer_name: 'Prof. Ana Exemplo', meet_url: 'https://meet.google.com/tcc-mock-xyz', first_seen_at: NOW });
    expect(await byTitle('Reunião do PET')).toMatchObject({ meet_url: 'https://meet.google.com/pet-mock-abc', calendar_name: 'Aluno Teste', calendar_color: '#7986cb' });
    expect(await db.all('SELECT * FROM notifications')).toEqual([]);
  });

  it('preserva first_seen_at e apaga o evento que sumiu do Google', async () => {
    const extra = { calendarId: GROUP_CALENDAR, event: { id: 'some', status: 'confirmed', summary: 'Vai sumir', start: { dateTime: new Date((NOW + 3600) * 1000).toISOString() }, end: { dateTime: new Date((NOW + 7200) * 1000).toISOString() } } as MockEvent };
    mock.state.google.extraEvents.push(extra);
    await sync(NOW);
    expect(await byTitle('Vai sumir')).toBeDefined();
    mock.state.google.extraEvents.length = 0;
    await sync(NOW + 600);
    expect(await byTitle('Vai sumir')).toBeUndefined();
    expect((await byTitle('Reunião do PET'))!.first_seen_at).toBe(NOW);
  });

  it('google-bad-link: hangoutLink javascript: vira meet_url NULL', async () => {
    await scenario('google-bad-link');
    await sync();
    expect((await byTitle('Reunião do PET'))!.meet_url).toBeNull();
  });

  it('convite novo notifica só a partir da segunda sincronização, uma vez (dedupe)', async () => {
    await sync();
    await scenario('google-new-invite');
    expect(await sync(NOW + 60)).toBe(1);
    expect(await sync(NOW + 120)).toBe(0);
    const n = await db.all<{ kind: string; title: string; body: string; url: string; dedupe_key: string }>('SELECT kind, title, body, url, dedupe_key FROM notifications');
    expect(n).toEqual([
      {
        kind: 'calendar_invite',
        title: 'Convite: Seminário de Pesquisa',
        body: expect.stringMatching(/^\d{2}\/\d{2} 10:00 · de Prof\. Bruno Exemplo$/) as unknown,
        url: 'https://www.google.com/calendar/event?eid=seminario-pesquisa',
        dedupe_key: `inv:${PRIMARY_CALENDAR}|seminario-pesquisa`,
      },
    ]);
  });

  it('convite recorrente notifica uma vez, também com o relógio do mock 7 dias à frente', async () => {
    await sync();
    await scenario('google-recurring-invite');
    expect(await sync(NOW + 60)).toBe(1);
    await control.send({ method: 'POST', url: `${mock.url}/__clock`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ now: (NOW + 7 * 86400) * 1000 }) });
    expect(await sync(NOW + 7 * 86400)).toBe(0);
    const n = await db.all<{ title: string; dedupe_key: string }>("SELECT title, dedupe_key FROM notifications WHERE kind = 'calendar_invite'");
    expect(n.map((x) => x.title)).toEqual(['Convite: Monitoria semanal']);
    // a instância mais próxima (amanhã) dá título e corpo
    expect(n[0]!.dedupe_key).toMatch(/monitoria-semanal_\d{8}$/);
  });

  it('convite de dia inteiro sem link usa o corpo "dia inteiro" e a url do Calendário', async () => {
    await sync();
    const day = (n: number) => new Date((NOW - 3 * 3600 + n * 86400) * 1000).toISOString().slice(0, 10);
    mock.state.google.extraEvents.push({
      calendarId: GROUP_CALENDAR,
      event: { id: 'conv-dia', status: 'confirmed', summary: 'Mutirão', start: { date: day(10) }, end: { date: day(11) }, organizer: { self: false }, attendees: [{ self: true, responseStatus: 'needsAction' }] },
    });
    await sync(NOW + 60);
    const n = await db.all<{ title: string; body: string; url: string }>("SELECT title, body, url FROM notifications WHERE title = 'Convite: Mutirão'");
    expect(n).toEqual([{ title: 'Convite: Mutirão', body: `${day(10).slice(8, 10)}/${day(10).slice(5, 7)} · dia inteiro · de alguém`, url: '/app/calendario' }]);
  });
});
