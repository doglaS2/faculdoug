// Dados fictícios do Google (design §9): agendas e eventos relativos ao relógio do mock.
// Só nomes e endereços inventados ("Aluno Teste", "Prof. Ana Exemplo"); nenhum dado real.
import type { MockState } from './scenarios';

export const MOCK_ACCOUNT = { email: 'aluno.teste@unipampa.edu.br', sub: '100000000000000000001' } as const;
export const OTHER_ACCOUNT = { email: 'outra.conta@unipampa.edu.br', sub: '100000000000000000002' } as const;

export const NARROW_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/calendar.readonly',
] as const;

/** Como o Google devolve os escopos base na troca: `email` vira a URL de userinfo. */
export function normalizeScope(scope: string): string {
  return scope === 'email' ? 'https://www.googleapis.com/auth/userinfo.email' : scope;
}

export const PRIMARY_CALENDAR = MOCK_ACCOUNT.email;
export const GROUP_CALENDAR = 'grupo-estudos@group.calendar.google.com';
export const HIDDEN_CALENDAR = 'feriados-ficticios@group.v.calendar.google.com';

export interface MockCalendar {
  id: string;
  summary: string;
  backgroundColor: string;
  selected?: boolean;
  hidden?: boolean;
  primary?: boolean;
  accessRole: 'owner' | 'reader';
}

export const CALENDARS: MockCalendar[] = [
  { id: PRIMARY_CALENDAR, summary: 'Aluno Teste', backgroundColor: '#7986cb', selected: true, primary: true, accessRole: 'owner' },
  { id: GROUP_CALENDAR, summary: 'Grupo de Estudos', backgroundColor: '#33b679', selected: true, accessRole: 'reader' },
  { id: HIDDEN_CALENDAR, summary: 'Feriados Fictícios', backgroundColor: '#e67c73', accessRole: 'reader' },
];

/** Evento no formato da API do Google Agenda (só os campos que o app lê, mais `eventType`). */
export interface MockEvent {
  id: string;
  status: 'confirmed' | 'tentative' | 'cancelled';
  eventType?: 'default' | 'workingLocation' | 'outOfOffice' | 'focusTime';
  summary?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints: { entryPointType: string; uri: string }[] };
  organizer?: { self?: boolean; displayName?: string; email?: string };
  attendees?: { self?: boolean; email?: string; responseStatus: string }[];
  recurringEventId?: string;
}

/** Evento acrescentado por teste de integração direto em `state.google.extraEvents`. */
export interface MockCalendarEvent {
  calendarId: string;
  event: MockEvent;
}

// São Paulo não tem horário de verão desde 2019: UTC−3 fixo.
const SP_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 86400 * 1000;

/** `YYYY-MM-DD` do dia em São Paulo deslocado `days` dias do relógio do mock. */
export function spDate(state: MockState, days: number): string {
  const now = state.clockNow ?? Date.now();
  return new Date(now - SP_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DDTHH:mm:00-03:00` em São Paulo. */
export function spDateTime(state: MockState, days: number, hhmm: string): string {
  return `${spDate(state, days)}T${hhmm}:00-03:00`;
}

const link = (id: string) => `https://www.google.com/calendar/event?eid=${id}`;

const ANA = { displayName: 'Prof. Ana Exemplo', email: 'ana.exemplo@unipampa.edu.br' };
const BRUNO = { displayName: 'Prof. Bruno Exemplo', email: 'bruno.exemplo@unipampa.edu.br' };
const CARLA = { displayName: 'Prof. Carla Exemplo', email: 'carla.exemplo@unipampa.edu.br' };

function invite(organizer: { displayName: string; email: string }, responseStatus: string): Pick<MockEvent, 'organizer' | 'attendees'> {
  return {
    organizer: { ...organizer, self: false },
    attendees: [
      { email: MOCK_ACCOUNT.email, self: true, responseStatus },
      { email: organizer.email, responseStatus: 'accepted' },
    ],
  };
}

const self = { organizer: { self: true, email: MOCK_ACCOUNT.email } };

function primaryEvents(state: MockState): MockEvent[] {
  const events: MockEvent[] = [
    {
      id: 'reuniao-pet',
      status: 'confirmed',
      summary: 'Reunião do PET',
      start: { dateTime: spDateTime(state, 1, '14:00') },
      end: { dateTime: spDateTime(state, 1, '15:00') },
      htmlLink: link('reuniao-pet'),
      hangoutLink: state.google.badLink ? 'javascript:alert(1)' : 'https://meet.google.com/pet-mock-abc',
      ...self,
    },
    {
      id: 'prova-calculo',
      status: 'confirmed',
      summary: 'Prova de Cálculo',
      start: { date: spDate(state, 3) },
      end: { date: spDate(state, 4) },
      location: 'Sala 101',
      htmlLink: link('prova-calculo'),
      ...self,
    },
    {
      id: 'call-tcc',
      status: 'confirmed',
      summary: 'Call do TCC',
      start: { dateTime: spDateTime(state, 2, '19:00') },
      end: { dateTime: spDateTime(state, 2, '20:00') },
      htmlLink: link('call-tcc'),
      conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:+55-11-0000-0000' }, { entryPointType: 'video', uri: 'https://meet.google.com/tcc-mock-xyz' }] },
      ...invite(ANA, 'needsAction'),
    },
    {
      id: 'evento-cancelado',
      status: 'cancelled',
      summary: 'Evento Cancelado',
      start: { dateTime: spDateTime(state, 1, '09:00') },
      end: { dateTime: spDateTime(state, 1, '10:00') },
      ...self,
    },
    {
      id: 'convite-recusado',
      status: 'confirmed',
      summary: 'Convite Recusado',
      start: { dateTime: spDateTime(state, 2, '08:00') },
      end: { dateTime: spDateTime(state, 2, '09:00') },
      htmlLink: link('convite-recusado'),
      ...invite(BRUNO, 'declined'),
    },
    {
      id: 'local-trabalho',
      status: 'confirmed',
      eventType: 'workingLocation',
      summary: 'Campus Alegrete',
      start: { date: spDate(state, 1) },
      end: { date: spDate(state, 2) },
      ...self,
    },
  ];
  if (state.google.newInvite) {
    events.push({
      id: 'seminario-pesquisa',
      status: 'confirmed',
      summary: 'Seminário de Pesquisa',
      start: { dateTime: spDateTime(state, 5, '10:00') },
      end: { dateTime: spDateTime(state, 5, '11:00') },
      htmlLink: link('seminario-pesquisa'),
      ...invite(BRUNO, 'needsAction'),
    });
  }
  if (state.google.recurringInvite) {
    // Instâncias semanais (singleEvents=true) de +1 até +200 dias.
    for (let d = 1; d <= 200; d += 7) {
      const date = spDate(state, d);
      events.push({
        id: `monitoria-semanal_${date.replaceAll('-', '')}`,
        recurringEventId: 'monitoria-semanal',
        status: 'confirmed',
        summary: 'Monitoria semanal',
        start: { dateTime: spDateTime(state, d, '17:00') },
        end: { dateTime: spDateTime(state, d, '18:00') },
        htmlLink: link(`monitoria-semanal_${date}`),
        ...invite(CARLA, 'needsAction'),
      });
    }
  }
  return events;
}

export function calendarEvents(state: MockState, calendarId: string): MockEvent[] | null {
  let base: MockEvent[];
  if (calendarId === PRIMARY_CALENDAR) base = primaryEvents(state);
  else if (calendarId === GROUP_CALENDAR) {
    base = [
      {
        id: 'revisao-grupo',
        status: 'confirmed',
        summary: 'Revisão em grupo',
        start: { dateTime: spDateTime(state, 4, '16:00') },
        end: { dateTime: spDateTime(state, 4, '17:30') },
        location: 'Biblioteca',
        htmlLink: link('revisao-grupo'),
        organizer: { displayName: 'Grupo de Estudos', email: GROUP_CALENDAR, self: false },
      },
    ];
  } else if (calendarId === HIDDEN_CALENDAR) {
    base = [{ id: 'feriado-ficticio', status: 'confirmed', summary: 'Feriado Fictício', start: { date: spDate(state, 1) }, end: { date: spDate(state, 2) } }];
  } else return null;
  const extra = state.google.extraEvents.filter((e) => e.calendarId === calendarId).map((e) => e.event);
  return [...base, ...extra];
}

/** Início e fim (ms) de um evento; dia inteiro começa às 00:00 de São Paulo. */
function bounds(e: MockEvent): [number, number] {
  const at = (t: { date?: string; dateTime?: string }) => Date.parse(t.dateTime ?? `${t.date}T00:00:00-03:00`);
  return [at(e.start), at(e.end)];
}

/** `events.list` com `timeMin`/`timeMax`, `eventTypes`, `orderBy=startTime` e paginação por offset. */
export function listEvents(
  events: MockEvent[],
  q: { timeMin?: string; timeMax?: string; eventTypes?: string[]; maxResults?: number; pageToken?: string },
): { items: MockEvent[]; nextPageToken?: string } {
  const min = q.timeMin ? Date.parse(q.timeMin) : -Infinity;
  const max = q.timeMax ? Date.parse(q.timeMax) : Infinity;
  const types = q.eventTypes && q.eventTypes.length > 0 ? q.eventTypes : null;
  const filtered = events
    .filter((e) => {
      const [s, end] = bounds(e);
      return s < max && end > min && (!types || types.includes(e.eventType ?? 'default'));
    })
    .sort((a, b) => bounds(a)[0] - bounds(b)[0]);
  const offset = Number(q.pageToken ?? '0') || 0;
  const size = Math.min(Math.max(q.maxResults ?? 250, 1), 2500);
  const items = filtered.slice(offset, offset + size);
  return offset + size < filtered.length ? { items, nextPageToken: String(offset + size) } : { items };
}

/** `id_token` sem assinatura (`alg: none`), como o mock devolve na troca do código. */
export function unsignedIdToken(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.`;
}

/**
 * Conecta uma conta fictícia direto no mock (auth + troca com PKCE), para testes de integração que
 * precisam de um refresh token válido sem passar pelo listener do servidor.
 */
export async function connectMockGoogle(
  mockUrl: string,
  opts: { clientId?: string; scopes?: string[]; redirectUri?: string } = {},
): Promise<{ refreshToken: string; accessToken: string; scopes: string[]; idToken: string }> {
  const { createHash, randomBytes } = await import('node:crypto');
  const clientId = opts.clientId ?? 'mock-client.apps.googleusercontent.com';
  const redirectUri = opts.redirectUri ?? 'http://127.0.0.1:51990';
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (opts.scopes ?? ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly']).join(' '),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'test',
  });
  const auth = await fetch(`${mockUrl}/google/oauth/auth?${q.toString()}`, { redirect: 'manual' });
  const code = new URL(auth.headers.get('location') ?? '').searchParams.get('code') ?? '';
  const res = await fetch(`${mockUrl}/google/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, code_verifier: verifier, redirect_uri: redirectUri }),
  });
  const t = (await res.json()) as { refresh_token: string; access_token: string; scope: string; id_token: string };
  return { refreshToken: t.refresh_token, accessToken: t.access_token, scopes: t.scope.split(' '), idToken: t.id_token };
}
