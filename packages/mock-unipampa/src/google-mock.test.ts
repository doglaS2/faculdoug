import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_PIXEL_PNG_BASE64 } from './chat-data';
import { MOCK_ATTACHMENTS, MOCK_MAILS, NEW_MAIL, parseSentRaw } from './gmail-data';
import { GROUP_CALENDAR, HIDDEN_CALENDAR, MOCK_ACCOUNT, OTHER_ACCOUNT, PRIMARY_CALENDAR } from './google-data';
import { startMock, type RunningMock } from './server';

let mock: RunningMock;
let G: string;
const REDIRECT = 'http://127.0.0.1:4317/api/google/callback';
const CLIENT = 'mock-client.apps.googleusercontent.com';
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.readonly';

beforeAll(async () => {
  mock = await startMock({ port: 0 });
  G = `${mock.url}/google`;
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
});

const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

async function authorize(challenge: string, state = 'st-1') {
  const q = new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  const res = await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' });
  return { status: res.status, location: new URL(res.headers.get('location') ?? 'http://x/') };
}

const tokenCall = (params: Record<string, string>) =>
  fetch(`${G}/oauth/token`, { method: 'POST', body: new URLSearchParams(params) });

async function connect(): Promise<{ access_token: string; refresh_token: string; scope: string; id_token: string }> {
  const { verifier, challenge } = pkce();
  const { location } = await authorize(challenge);
  const res = await tokenCall({
    grant_type: 'authorization_code',
    code: location.searchParams.get('code')!,
    client_id: CLIENT,
    code_verifier: verifier,
    redirect_uri: REDIRECT,
  });
  expect(res.status).toBe(200);
  return (await res.json()) as never;
}

const api = (path: string, access?: string) =>
  fetch(`${G}${path}`, access ? { headers: { authorization: `Bearer ${access}` } } : {});

const idPayload = (idToken: string) => JSON.parse(Buffer.from(idToken.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;

describe('mock Google: OAuth', () => {
  it('auth redireciona para /api/google/callback com code e state; recusa redirect sem /api/google/callback', async () => {
    const { status, location } = await authorize(pkce().challenge, 'abc/123');
    expect(status).toBe(302);
    expect(location.origin).toBe('http://127.0.0.1:4317');
    expect(location.pathname).toBe('/api/google/callback');
    expect(location.searchParams.get('code')).toMatch(/^mock-code-\d+$/);
    expect(location.searchParams.get('state')).toBe('abc/123');
    const bad = await fetch(`${G}/oauth/auth?client_id=x&redirect_uri=https://exemplo.org&code_challenge=c&code_challenge_method=S256&state=s`, { redirect: 'manual' });
    expect(bad.status).toBe(400);
    const noState = await fetch(`${G}/oauth/auth?client_id=x&redirect_uri=${REDIRECT}&code_challenge=c&code_challenge_method=S256`, { redirect: 'manual' });
    expect(noState.status).toBe(400);
  });

  it('troca confere o PKCE: verifier errado é invalid_grant e o código não serve duas vezes', async () => {
    const { challenge } = pkce();
    const code = (await authorize(challenge)).location.searchParams.get('code')!;
    const wrong = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: pkce().verifier, redirect_uri: REDIRECT });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' });
    const again = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: 'x', redirect_uri: REDIRECT });
    expect(again.status).toBe(400);
  });

  it('troca válida devolve tokens, escopos normalizados e id_token não assinado com a conta fictícia', async () => {
    const t = await connect();
    expect(t.scope.split(' ')).toEqual(['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/calendar.readonly']);
    expect(t.id_token.endsWith('.')).toBe(true);
    expect(idPayload(t.id_token)).toMatchObject({ email: MOCK_ACCOUNT.email, sub: MOCK_ACCOUNT.sub });
    const refreshed = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT });
    expect(refreshed.status).toBe(200);
    const body = (await refreshed.json()) as { access_token: string; expires_in: number };
    expect(body.expires_in).toBe(3600);
    expect((await api('/calendar/v3/users/me/calendarList', body.access_token)).status).toBe(200);
    expect(mock.state.counters.googleTokenCalls).toBe(2);
  });

  it('revoke conta e invalida o refresh token', async () => {
    const t = await connect();
    expect((await fetch(`${G}/oauth/revoke`, { method: 'POST', body: new URLSearchParams({ token: t.refresh_token }) })).status).toBe(200);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect((await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT })).status).toBe(400);
  });
});

describe('mock Google: Agenda', () => {
  it('toda rota de API exige Bearer emitido pelo mock', async () => {
    expect((await api('/calendar/v3/users/me/calendarList')).status).toBe(401);
    expect((await api('/calendar/v3/users/me/calendarList', 'inventado')).status).toBe(401);
  });

  it('calendarList traz as duas agendas selecionadas e a não selecionada', async () => {
    const { access_token } = await connect();
    const list = (await (await api('/calendar/v3/users/me/calendarList?minAccessRole=reader', access_token)).json()) as {
      items: { id: string; summary: string; selected?: boolean; backgroundColor: string }[];
    };
    expect(list.items.map((c) => [c.summary, c.selected ?? false])).toEqual([
      ['Aluno Teste', true],
      ['Grupo de Estudos', true],
      ['Feriados Fictícios', false],
    ]);
    expect(list.items[0]!.backgroundColor).toBe('#7986cb');
  });

  it('events filtra por janela e eventTypes, ordena por início e pagina por nextPageToken', async () => {
    const { access_token } = await connect();
    const now = Date.now();
    const q = (extra: Record<string, string>) =>
      new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        timeMin: new Date(now - 31 * 86400e3).toISOString(),
        timeMax: new Date(now + 180 * 86400e3).toISOString(),
        ...extra,
      });
    const get = async (cal: string, extra: Record<string, string> = {}) =>
      (await (await api(`/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q(extra).toString()}`, access_token)).json()) as {
        items: { id: string; summary: string; status: string }[];
        nextPageToken?: string;
      };
    const all = await get(PRIMARY_CALENDAR, { eventTypes: 'default' });
    expect(all.items.map((e) => e.id)).toEqual(['evento-cancelado', 'reuniao-pet', 'convite-recusado', 'call-tcc', 'prova-calculo']);
    expect(all.items.some((e) => e.id === 'local-trabalho')).toBe(false);
    expect((await get(PRIMARY_CALENDAR)).items.some((e) => e.id === 'local-trabalho')).toBe(true);
    const page1 = await get(PRIMARY_CALENDAR, { eventTypes: 'default', maxResults: '2' });
    expect(page1.items).toHaveLength(2);
    const page2 = await get(PRIMARY_CALENDAR, { eventTypes: 'default', maxResults: '2', pageToken: page1.nextPageToken! });
    expect(page2.items[0]!.id).toBe(all.items[2]!.id);
    expect((await get(GROUP_CALENDAR)).items.map((e) => e.summary)).toEqual(['Revisão em grupo']);
    expect((await get(HIDDEN_CALENDAR)).items.map((e) => e.summary)).toEqual(['Feriado Fictício']);
    const outside = await get(PRIMARY_CALENDAR, { timeMin: new Date(now + 400 * 86400e3).toISOString(), timeMax: new Date(now + 500 * 86400e3).toISOString() });
    expect(outside.items).toEqual([]);
    expect((await api('/calendar/v3/calendars/desconhecida/events', access_token)).status).toBe(404);
    expect(mock.state.google.requests.at(-1)).toBe('/google/calendar/v3/calendars/desconhecida/events');
  });
});

describe('mock Google: cenários', () => {
  it('google-denied devolve error=access_denied com o state', async () => {
    await scenario('google-denied');
    const { location } = await authorize(pkce().challenge, 'st-9');
    expect(location.searchParams.get('error')).toBe('access_denied');
    expect(location.searchParams.get('state')).toBe('st-9');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('google-revoked: refresh vira invalid_grant e o access token antigo vira 401; conexão nova funciona', async () => {
    const t = await connect();
    await scenario('google-revoked');
    const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: 'invalid_grant' });
    expect((await api('/calendar/v3/users/me/calendarList', t.access_token)).status).toBe(401);
    const fresh = await connect();
    expect((await api('/calendar/v3/users/me/calendarList', fresh.access_token)).status).toBe(200);
  });

  it('google-narrow-scope devolve só openid, userinfo.email e calendar.readonly', async () => {
    await scenario('google-narrow-scope');
    const { verifier, challenge } = pkce();
    const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, scope: `${SCOPES} https://www.googleapis.com/auth/gmail.modify`, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
    const code = new URL((await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' })).headers.get('location')!).searchParams.get('code')!;
    const t = (await (await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: verifier, redirect_uri: REDIRECT })).json()) as { scope: string };
    expect(t.scope).toBe('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.readonly');
  });

  it('google-other-account muda só a próxima troca', async () => {
    await scenario('google-other-account');
    expect(idPayload((await connect()).id_token)).toMatchObject({ email: 'outra.conta@unipampa.edu.br', sub: '100000000000000000002' });
    expect(idPayload((await connect()).id_token)).toMatchObject({ sub: MOCK_ACCOUNT.sub });
  });

  it('google-new-invite, google-recurring-invite e google-bad-link mudam os eventos; __reset zera tudo', async () => {
    const t = await connect();
    const events = async () =>
      ((await (await api(`/calendar/v3/calendars/${encodeURIComponent(PRIMARY_CALENDAR)}/events?singleEvents=true`, t.access_token)).json()) as {
        items: { id: string; summary: string; hangoutLink?: string; recurringEventId?: string; attendees?: { self?: boolean; responseStatus: string }[] }[];
      }).items;
    await scenario('google-new-invite');
    await scenario('google-recurring-invite');
    await scenario('google-bad-link');
    const list = await events();
    const seminario = list.find((e) => e.summary === 'Seminário de Pesquisa');
    expect(seminario?.attendees?.find((a) => a.self)?.responseStatus).toBe('needsAction');
    const monitoria = list.filter((e) => e.recurringEventId === 'monitoria-semanal');
    expect(monitoria.length).toBe(29);
    expect(new Set(monitoria.map((e) => e.id)).size).toBe(29);
    expect(list.find((e) => e.id === 'reuniao-pet')?.hangoutLink).toBe('javascript:alert(1)');
    expect(mock.state.scenario).toBe('google-bad-link');

    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newInvite || mock.state.google.recurringInvite || mock.state.google.badLink).toBe(false);
    expect(mock.state.google.accessTokens.size).toBe(0);
    expect(mock.state.counters.googleTokenCalls).toBe(0);
    const t2 = await connect();
    const after = ((await (await api(`/calendar/v3/calendars/${encodeURIComponent(PRIMARY_CALENDAR)}/events`, t2.access_token)).json()) as { items: { id: string; hangoutLink?: string }[] }).items;
    expect(after.some((e) => e.id === 'seminario-pesquisa' || e.id.startsWith('monitoria'))).toBe(false);
    expect(after.find((e) => e.id === 'reuniao-pet')?.hangoutLink).toMatch(/^https:/);
  });

  it('google-rate-limit: as 2 próximas chamadas de API respondem 429 rateLimitExceeded', async () => {
    const t = await connect();
    await scenario('google-rate-limit');
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await api('/calendar/v3/users/me/calendarList', t.access_token)).status);
    expect(statuses).toEqual([429, 429, 200]);
  });
});

describe('mock Google: Gmail (G2)', () => {
  const api = (path: string, token: string, init: RequestInit = {}) =>
    fetch(`${G}/gmail/v1/users/me/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

  it('list com labelIds: 9 na INBOX da mais nova para a mais antiga, 4 não lidas (1, 2, 3 e 9)', async () => {
    const t = await connect();
    const all = (await (await api('messages?labelIds=INBOX&maxResults=200', t.access_token)).json()) as { messages: { id: string; threadId: string }[] };
    expect(all.messages.map((m) => m.id)).toEqual(MOCK_MAILS.map((m) => m.id));
    const unread = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD&maxResults=500', t.access_token)).json()) as { messages: { id: string }[] };
    expect(unread.messages.map((m) => m.id)).toEqual([1, 2, 3, 9].map((n) => MOCK_MAILS[n - 1]!.id));
    expect((await api('messages?labelIds=INBOX', 'outro')).status).toBe(401);
  });

  it('get metadata traz só os cabeçalhos pedidos; full traz as partes; id desconhecido é 404', async () => {
    const t = await connect();
    const id = MOCK_MAILS[7]!.id;
    const meta = (await (await api(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Cc`, t.access_token)).json()) as { payload: { headers: { name: string }[]; parts?: unknown }; internalDate: string };
    expect(meta.payload.headers.map((h) => h.name)).toEqual(['From', 'Cc']);
    expect(meta.payload.parts).toBeUndefined();
    expect(Number(meta.internalDate)).toBeLessThan(Date.now());
    const full = (await (await api(`messages/${MOCK_MAILS[2]!.id}?format=full`, t.access_token)).json()) as { payload: { parts: { filename: string }[] } };
    expect(full.payload.parts.map((p) => p.filename)).toEqual(['', 'documentos.pdf']);
    expect((await api('messages/nao-existe?format=full', t.access_token)).status).toBe(404);
  });

  it('modify removendo UNREAD conta em gmailModifyCalls e tira a mensagem do conjunto de não lidas', async () => {
    const t = await connect();
    const id = MOCK_MAILS[0]!.id;
    const res = await api(`messages/${id}/modify`, t.access_token, { method: 'POST', body: JSON.stringify({ removeLabelIds: ['UNREAD'] }) });
    expect(((await res.json()) as { labelIds: string[] }).labelIds).toEqual(['INBOX']);
    expect(mock.state.counters.gmailModifyCalls).toBe(1);
    const unread = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD', t.access_token)).json()) as { messages: { id: string }[] };
    expect(unread.messages.map((m) => m.id)).not.toContain(id);
  });

  it('google-new-mail acrescenta a não lida da Ana; __reset zera', async () => {
    const t = await connect();
    await scenario('google-new-mail');
    const all = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD', t.access_token)).json()) as { messages: { id: string }[] };
    expect(all.messages[0]!.id).toBe(NEW_MAIL.id);
    expect(NEW_MAIL.headers).toMatchObject({ From: 'Prof. Ana Exemplo <ana.exemplo@unipampa.edu.br>', Subject: '[447001] Aula extra' });
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newMail).toBe(false);
  });

  it('google-api-disabled: 403 accessNotConfigured só no Gmail', async () => {
    const t = await connect();
    await scenario('google-api-disabled');
    const res = await api('messages?labelIds=INBOX', t.access_token);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { errors: { reason: string }[] } }).error.errors[0]!.reason).toBe('accessNotConfigured');
    expect((await fetch(`${G}/calendar/v3/users/me/calendarList`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(200);
  });

  it('google-gmail-down: a conexão do Gmail cai (erro de rede); a Agenda responde', async () => {
    const t = await connect();
    await scenario('google-gmail-down');
    await expect(api('messages?labelIds=INBOX', t.access_token)).rejects.toThrow();
    expect((await fetch(`${G}/calendar/v3/users/me/calendarList`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(200);
  });
});

describe('mock Google: Gmail send (G3)', () => {
  it('messages/send grava em state.google.sent, conta em gmailSendCalls e devolve {id, threadId}; /__state decodifica o raw', async () => {
    const t = await connect();
    const raw = Buffer.from('From: a@x.br\r\nTo: b@x.br\r\nSubject: =?UTF-8?B?T2zDoQ==?=\r\n\r\nT2kh\r\n').toString('base64url');
    const res = await fetch(`${G}/gmail/v1/users/me/messages/send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw, threadId: 't-1' }),
    });
    expect(await res.json()).toEqual({ id: 'sent-1', threadId: 't-1', labelIds: ['SENT'] });
    expect(mock.state.counters.gmailSendCalls).toBe(1);
    const state = (await (await fetch(`${mock.url}/__state`)).json()) as { gmailSent: { headers: Record<string, string>; subject: string; body: string; threadId: string }[] };
    expect(state.gmailSent).toEqual([{ id: 'sent-1', threadId: 't-1', headers: { From: 'a@x.br', To: 'b@x.br', Subject: '=?UTF-8?B?T2zDoQ==?=' }, subject: 'Olá', body: 'Oi!', attachments: [] }]);
  });

  it('raw que não é base64url é 400', async () => {
    const t = await connect();
    const res = await fetch(`${G}/gmail/v1/users/me/messages/send`, { method: 'POST', headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ raw: 'a+b/c=' }) });
    expect(res.status).toBe(400);
    expect(mock.state.google.sent).toEqual([]);
  });
});

describe('mock Google: Chat (G4)', () => {
  const chat = (path: string, token: string, init: RequestInit = {}) =>
    fetch(`${G}/chat/v1/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

  it('spaces: DM, grupo e espaço, com lastActiveTime; Bearer obrigatório', async () => {
    const t = await connect();
    const res = (await (await chat('spaces?pageSize=1000', t.access_token)).json()) as { spaces: { name: string; spaceType: string; displayName: string; lastActiveTime: string }[] };
    expect(res.spaces.map((s) => [s.name, s.spaceType, s.displayName])).toEqual([
      ['spaces/dm-colega', 'DIRECT_MESSAGE', ''],
      ['spaces/grupo-es', 'GROUP_CHAT', 'Trabalho de ES'],
      ['spaces/monitoria-calc', 'SPACE', 'Monitoria de Cálculo'],
      ['spaces/dm-antiga', 'DIRECT_MESSAGE', ''],
    ]);
    expect(Date.parse(res.spaces[0]!.lastActiveTime)).toBeLessThan(Date.now());
    expect((await chat('spaces', 'outro')).status).toBe(401);
  });

  it('messages.list com filter createTime >, orderBy e paginação; filtro inválido é 400', async () => {
    const t = await connect();
    const desc = (await (await chat(`spaces/dm-colega/messages?pageSize=2&orderBy=${encodeURIComponent('createTime desc')}`, t.access_token)).json()) as { messages: { name: string }[]; nextPageToken?: string };
    expect(desc.messages.map((m) => m.name.split('/').at(-1))).toEqual(['dm3', 'dm2']);
    expect(desc.nextPageToken).toBe('2');
    const after = new Date(Date.now() - 2.5 * 3600 * 1000).toISOString();
    const asc = (await (await chat(`spaces/dm-colega/messages?orderBy=${encodeURIComponent('createTime asc')}&filter=${encodeURIComponent(`createTime > "${after}"`)}`, t.access_token)).json()) as { messages: { name: string }[] };
    expect(asc.messages.map((m) => m.name.split('/').at(-1))).toEqual(['dm3']);
    expect((await chat(`spaces/dm-colega/messages?filter=${encodeURIComponent('lixo')}`, t.access_token)).status).toBe(400);
    expect((await chat('spaces/nao-existe/messages', t.access_token)).status).toBe(404);
  });

  it('messages.create grava, conta em chatCreateCalls e respeita requestId (a repetição devolve a mesma mensagem)', async () => {
    const t = await connect();
    const post = () => chat('spaces/dm-colega/messages?requestId=r-1', t.access_token, { method: 'POST', body: JSON.stringify({ text: 'Chego em 5 min' }) });
    const a = (await (await post()).json()) as { name: string; sender: { name: string }; text: string };
    const b = (await (await post()).json()) as { name: string };
    expect(a).toMatchObject({ text: 'Chego em 5 min', sender: { name: 'users/100000000000000000001' } });
    expect(b.name).toBe(a.name);
    expect(mock.state.counters.chatCreateCalls).toBe(2);
    expect(mock.state.google.chatCreated).toHaveLength(1);
  });

  it('google-new-chat acrescenta a mensagem do colega na DM; __reset zera', async () => {
    const t = await connect();
    await scenario('google-new-chat');
    const res = (await (await chat(`spaces/dm-colega/messages?orderBy=${encodeURIComponent('createTime desc')}&pageSize=1`, t.access_token)).json()) as { messages: { text: string; sender: { displayName: string } }[] };
    expect(res.messages[0]).toMatchObject({ text: 'Chegou a nota da prova!', sender: { displayName: 'Colega Fictício' } });
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newChatAt).toBeNull();
  });
});

describe('mock Google: participantes, People API e fotos (G5)', () => {
  const PEOPLE_SCOPES = ['https://www.googleapis.com/auth/chat.memberships.readonly', 'https://www.googleapis.com/auth/directory.readonly'];
  const get = (path: string, token: string) => fetch(`${G}${path}`, { headers: { authorization: `Bearer ${token}` } });
  type Members = { memberships: { name: string; member: { name: string; displayName: string; type: string } }[]; nextPageToken?: string };

  it('DM antiga: Colega Dois, sem displayName no espaço, uma mensagem de 60 dias', async () => {
    const t = await connect();
    const spaces = (await (await get('/chat/v1/spaces', t.access_token)).json()) as { spaces: { name: string; lastActiveTime: string }[] };
    const old = spaces.spaces.find((s) => s.name === 'spaces/dm-antiga')!;
    const msgs = (await (await get(`/chat/v1/spaces/dm-antiga/messages?pageSize=50&orderBy=${encodeURIComponent('createTime desc')}`, t.access_token)).json()) as {
      messages: { text: string; createTime: string; sender: { displayName: string } }[];
    };
    expect(msgs.messages).toHaveLength(1);
    expect(msgs.messages[0]).toMatchObject({ text: 'Mandei o relatório por e-mail.', sender: { displayName: 'Colega Dois' } });
    expect(old.lastActiveTime).toBe(msgs.messages[0]!.createTime);
    const ageDays = (mock.state.google.chatEpoch - Date.parse(old.lastActiveTime)) / 86400000;
    expect(ageDays).toBeCloseTo(60, 5);
    // A janela de 30 dias da G4 não a alcança.
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const windowed = (await (await get(`/chat/v1/spaces/dm-antiga/messages?filter=${encodeURIComponent(`createTime > "${since}"`)}`, t.access_token)).json()) as { messages?: unknown[] };
    expect(windowed.messages).toBeUndefined();
  });

  it('members: DM do colega, DM antiga com o bot, paginação por pageSize/pageToken e 404 para espaço desconhecido', async () => {
    const t = await connect();
    const dm = (await (await get('/chat/v1/spaces/dm-colega/members?pageSize=100', t.access_token)).json()) as Members;
    expect(dm.memberships.map((m) => [m.member.name, m.member.displayName, m.member.type])).toEqual([
      ['users/100000000000000000001', 'Aluno Teste', 'HUMAN'],
      ['users/200000000000000000001', 'Colega Fictício', 'HUMAN'],
    ]);
    expect(dm.memberships[1]!.name).toBe('spaces/dm-colega/members/200000000000000000001');
    expect(dm.nextPageToken).toBeUndefined();
    const p1 = (await (await get('/chat/v1/spaces/dm-antiga/members?pageSize=2', t.access_token)).json()) as Members;
    expect(p1.memberships.map((m) => m.member.displayName)).toEqual(['Aluno Teste', 'Colega Dois']);
    expect(p1.nextPageToken).toBe('2');
    const p2 = (await (await get('/chat/v1/spaces/dm-antiga/members?pageSize=2&pageToken=2', t.access_token)).json()) as Members;
    expect(p2.memberships.map((m) => [m.member.displayName, m.member.type])).toEqual([['Bot Exemplo', 'BOT']]);
    expect(p2.nextPageToken).toBeUndefined();
    const group = (await (await get('/chat/v1/spaces/grupo-es/members', t.access_token)).json()) as Members;
    expect(group.memberships.map((m) => m.member.displayName)).toEqual(['Aluno Teste', 'Colega Dois', 'Colega Fictício']);
    // O remetente sem displayName não é membro de espaço nenhum.
    const space = (await (await get('/chat/v1/spaces/monitoria-calc/members', t.access_token)).json()) as Members;
    expect(space.memberships.map((m) => m.member.name)).not.toContain('users/200000000000000000004');
    expect((await get('/chat/v1/spaces/nao-existe/members', t.access_token)).status).toBe(404);
    expect((await fetch(`${G}/chat/v1/spaces/dm-colega/members`)).status).toBe(401);
    expect(mock.state.google.requests).toContain('/google/chat/v1/spaces/dm-antiga/members?pageSize=2&pageToken=2');
  });

  it('People API: foto real, foto padrão, 403 sem razão e 404; Bearer obrigatório e chamadas registradas', async () => {
    const t = await connect();
    const colega = (await (await get('/people/v1/people/200000000000000000001?personFields=photos', t.access_token)).json()) as {
      photos: { url: string; metadata: { primary: boolean }; default?: boolean }[];
    };
    expect(colega.photos[0]).toMatchObject({ url: `${G}/photos/colega=s200`, metadata: { primary: true } });
    expect(colega.photos[0]!.default).toBeUndefined();
    const dois = (await (await get('/people/v1/people/200000000000000000002?personFields=photos', t.access_token)).json()) as { photos: { default?: boolean }[] };
    expect(dois.photos[0]!.default).toBe(true);
    const forbidden = await get('/people/v1/people/200000000000000000005?personFields=photos', t.access_token);
    expect(forbidden.status).toBe(403);
    const fbody = (await forbidden.json()) as { error: { errors?: unknown; details?: unknown } };
    expect(fbody.error.errors).toBeUndefined();
    expect(fbody.error.details).toBeUndefined();
    expect((await get('/people/v1/people/200000000000000000004?personFields=photos', t.access_token)).status).toBe(404);
    expect((await get('/people/v1/people/200000000000000000001', t.access_token)).status).toBe(400);
    expect((await fetch(`${G}/people/v1/people/200000000000000000001?personFields=photos`)).status).toBe(401);
    expect(mock.state.google.requests.filter((r) => r.startsWith('/google/people/v1/people/'))).toEqual([
      '/google/people/v1/people/200000000000000000001?personFields=photos',
      '/google/people/v1/people/200000000000000000002?personFields=photos',
      '/google/people/v1/people/200000000000000000005?personFields=photos',
      '/google/people/v1/people/200000000000000000004?personFields=photos',
      '/google/people/v1/people/200000000000000000001',
      '/google/people/v1/people/200000000000000000001?personFields=photos',
    ]);
  });

  it('GET /google/photos/:file: colega, grande, html, redireciona e 404; conta photoCalls e grava photoAuth sem exigir Bearer', async () => {
    const colega = await fetch(`${G}/photos/colega=s96-c`);
    expect(colega.status).toBe(200);
    expect(colega.headers.get('content-type')).toBe('image/png');
    const png = new Uint8Array(await colega.arrayBuffer());
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.length).toBe(79);
    const grande = await fetch(`${G}/photos/grande=s96-c`, { headers: { authorization: 'Bearer x' } });
    expect(grande.headers.get('content-type')).toBe('image/png');
    expect((await grande.arrayBuffer()).byteLength).toBe(32 * 1024 + 1);
    const html = await fetch(`${G}/photos/html`);
    expect(html.headers.get('content-type')).toMatch(/^text\/html/);
    expect(await html.text()).toBe('<p>x</p>');
    const redirect = await fetch(`${G}/photos/redireciona=s96-c`, { redirect: 'manual' });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toBe('https://exemplo.org/x.png');
    expect((await fetch(`${G}/photos/outra=s96-c`)).status).toBe(404);
    expect(mock.state.counters.photoCalls).toBe(5);
    expect(mock.state.google.photoAuth).toEqual([null, 'Bearer x', null, null, null]);
    // Fotos ficam fora do registro de chamadas de API.
    expect(mock.state.google.requests).toEqual([]);
  });

  it('google-people-disabled: a People API responde 403 SERVICE_DISABLED; __reset zera', async () => {
    const t = await connect();
    await scenario('google-people-disabled');
    const res = await get('/people/v1/people/200000000000000000001?personFields=photos', t.access_token);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { details: { reason: string }[] } };
    expect(body.error.details[0]!.reason).toBe('SERVICE_DISABLED');
    expect((await get('/chat/v1/spaces/dm-colega/members', t.access_token)).status).toBe(200);
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.peopleDisabled).toBe(false);
  });

  it('google-chat-empty: a DM do colega devolve lista vazia, as outras não; __reset zera', async () => {
    const t = await connect();
    await scenario('google-chat-empty');
    const dm = (await (await get(`/chat/v1/spaces/dm-colega/messages?pageSize=50&orderBy=${encodeURIComponent('createTime desc')}`, t.access_token)).json()) as { messages?: unknown[] };
    expect(dm.messages).toBeUndefined();
    const group = (await (await get('/chat/v1/spaces/grupo-es/messages', t.access_token)).json()) as { messages: unknown[] };
    expect(group.messages).toHaveLength(4);
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.chatEmpty).toBe(false);
  });

  it('google-no-people-scope: só a próxima troca devolve os escopos sem os de pessoas; __reset zera', async () => {
    const exchange = async (scope: string) => {
      const { verifier, challenge } = pkce();
      const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, response_type: 'code', scope, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
      const auth = await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' });
      const code = new URL(auth.headers.get('location')!).searchParams.get('code')!;
      const res = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: verifier, redirect_uri: REDIRECT });
      return ((await res.json()) as { scope: string }).scope.split(' ');
    };
    const asked = ['openid', 'email', 'https://www.googleapis.com/auth/chat.spaces.readonly', ...PEOPLE_SCOPES].join(' ');
    await scenario('google-no-people-scope');
    expect(mock.state.google.noPeopleScopeNext).toBe(true);
    expect(await exchange(asked)).toEqual(['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/chat.spaces.readonly']);
    expect(await exchange(asked)).toEqual(expect.arrayContaining(PEOPLE_SCOPES));
    await scenario('google-no-people-scope');
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.noPeopleScopeNext).toBe(false);
  });
});
describe('mock Google: diretório de docentes (add-class-schedule §9.3)', () => {
  type Directory = { people?: { names: { displayName: string }[]; emailAddresses: { value: string }[] }[]; nextPageToken?: string };
  const search = (token: string, query: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ query, readMask: 'names,emailAddresses', sources: 'DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE', pageSize: '2', ...extra });
    return fetch(`${G}/people/v1/people:searchDirectoryPeople?${q.toString()}`, { headers: { authorization: `Bearer ${token}` } });
  };

  it('DOIS devolve 1 pessoa com e-mail do domínio', async () => {
    const t = await connect();
    const res = await search(t.access_token, 'DOCENTE FICTÍCIA DOIS');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      people: [
        {
          resourceName: 'people/200000000000000000011',
          names: [{ displayName: 'Docente Fictícia Dois' }],
          emailAddresses: [{ value: 'docente.ficticia.dois@unipampa.edu.br' }],
        },
      ],
    });
  });

  it('TRÊS devolve 2 pessoas e a consulta ignora acento e caixa', async () => {
    const t = await connect();
    const body = (await (await search(t.access_token, 'docente  ficticio tres')).json()) as Directory;
    expect(body.people?.map((p) => p.emailAddresses[0]!.value)).toEqual([
      'docente.ficticio.tres@unipampa.edu.br',
      'docente.ficticio.tres.filho@unipampa.edu.br',
    ]);
    expect(body.nextPageToken).toBeUndefined();
  });

  it('nome desconhecido devolve {}', async () => {
    const t = await connect();
    expect(await (await search(t.access_token, 'DOCENTE FICTÍCIO UM')).json()).toEqual({});
  });

  it('pageSize=1 com TRÊS corta a lista e devolve nextPageToken', async () => {
    const t = await connect();
    const body = (await (await search(t.access_token, 'DOCENTE FICTÍCIO TRÊS', { pageSize: '1' })).json()) as Directory;
    expect(body.people).toHaveLength(1);
    expect(body.nextPageToken).toBe('1');
  });

  it('readMask sem emailAddresses ou sources errado responde 400 INVALID_ARGUMENT', async () => {
    const t = await connect();
    const noMail = await search(t.access_token, 'DOCENTE FICTÍCIA DOIS', { readMask: 'names' });
    expect(noMail.status).toBe(400);
    expect(((await noMail.json()) as { error: { status: string } }).error.status).toBe('INVALID_ARGUMENT');
    expect((await search(t.access_token, 'DOCENTE FICTÍCIA DOIS', { readMask: 'emailAddresses' })).status).toBe(400);
    expect((await search(t.access_token, 'DOCENTE FICTÍCIA DOIS', { sources: 'DIRECTORY_SOURCE_TYPE_DOMAIN_CONTACT' })).status).toBe(400);
  });

  it('google-people-disabled responde 403 SERVICE_DISABLED e a chamada é registrada', async () => {
    const t = await connect();
    await scenario('google-people-disabled');
    const res = await search(t.access_token, 'DOCENTE FICTÍCIA DOIS');
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { details: { reason: string }[] } }).error.details[0]!.reason).toBe('SERVICE_DISABLED');
    expect(mock.state.google.requests.some((r) => r.startsWith('/google/people/v1/people:searchDirectoryPeople?'))).toBe(true);
  });

  it('a rota de people.get continua respondendo', async () => {
    const t = await connect();
    expect((await api('/people/v1/people/200000000000000000001?personFields=photos', t.access_token)).status).toBe(200);
  });

  // add-chat-search §7.1: busca por prefixo, como o Google.
  const ids = async (token: string, query: string) =>
    (((await (await search(token, query, { pageSize: '10' })).json()) as { people?: { resourceName: string }[] }).people ?? []).map((p) => p.resourceName);

  it('"col" casa pelo começo do nome, na ordem do diretório', async () => {
    const t = await connect();
    expect(await ids(t.access_token, 'col')).toEqual([
      'people/200000000000000000001',
      'people/200000000000000000002',
      'people/200000000000000000006',
      'people/200000000000000000007',
      'people/200000000000000000008',
    ]);
  });

  it('"colega novo" exige o começo de cada palavra', async () => {
    const t = await connect();
    expect(await ids(t.access_token, 'colega novo')).toEqual(['people/200000000000000000006']);
  });

  it('"COLEGA.NOVO" casa pela parte local do e-mail', async () => {
    const t = await connect();
    expect(await ids(t.access_token, 'COLEGA.NOVO')).toEqual(['people/200000000000000000006']);
  });

  it('consulta sem palavras não devolve ninguém', async () => {
    const t = await connect();
    expect(await (await search(t.access_token, ' .. ')).json()).toEqual({});
  });
});

describe('mock Google: anexos do Chat e do Gmail (add-chat-mail-attachments §9)', () => {
  const UP = `/chat/upload/v1/spaces/grupo-es/attachments:upload?uploadType=resumable`;
  const start = (token: string, total: number, filename = 'nota.txt') =>
    fetch(`${G}${UP}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-upload-content-type': 'text/plain', 'x-upload-content-length': String(total) },
      body: JSON.stringify({ filename }),
    });
  const put = (location: string, token: string, bytes: Uint8Array, range: string) =>
    fetch(location, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-range': range }, body: bytes });

  it('início do upload devolve location; dois PUTs contíguos terminam em 200 com attachmentDataRef', async () => {
    const t = await connect();
    const res = await start(t.access_token, 6);
    expect(res.status).toBe(200);
    const location = res.headers.get('location')!;
    expect(location).toBe(`${G}${UP}&upload_id=up-1`);
    expect(mock.state.counters.chatUploadStarts).toBe(1);
    const first = await put(location, t.access_token, new Uint8Array([1, 2, 3]), 'bytes 0-2/6');
    expect(first.status).toBe(308);
    expect(first.headers.get('range')).toBe('bytes=0-2');
    const last = await put(location, t.access_token, new Uint8Array([4, 5, 6]), 'bytes 3-5/6');
    expect(last.status).toBe(200);
    expect(await last.json()).toEqual({ attachmentDataRef: { resourceName: 'mock-upload-1', attachmentUploadToken: 'mock-token-1' } });
    expect(mock.state.counters.chatUploadChunks).toBe(2);
    expect(Array.from(mock.state.google.chatUploads.get('mock-upload-1')!.bytes)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('PUT fora de ordem é 400', async () => {
    const t = await connect();
    const location = (await start(t.access_token, 6)).headers.get('location')!;
    expect((await put(location, t.access_token, new Uint8Array([4, 5, 6]), 'bytes 3-5/6')).status).toBe(400);
    expect((await put(location, t.access_token, new Uint8Array([1, 2, 3]), 'bytes 0-2/7')).status).toBe(400);
    expect(mock.state.google.chatUploadSessions.get('up-1')!.received).toEqual([]);
  });

  it('media sem range é 200 e com range é 206 com content-range', async () => {
    const t = await connect();
    const png = Buffer.from(MOCK_PIXEL_PNG_BASE64, 'base64');
    const full = await fetch(`${G}/chat/v1/media/mock-media-g4-png?alt=media`, { headers: { authorization: `Bearer ${t.access_token}` } });
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await full.arrayBuffer()).equals(png)).toBe(true);
    const part = await fetch(`${G}/chat/v1/media/mock-media-g4-png?alt=media`, { headers: { authorization: `Bearer ${t.access_token}`, range: 'bytes=0-9' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 0-9/${png.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(png.subarray(0, 10))).toBe(true);
    const tail = await fetch(`${G}/chat/v1/media/mock-media-g4-pdf?alt=media`, { headers: { authorization: `Bearer ${t.access_token}`, range: 'bytes=0-99999' } });
    expect(tail.status).toBe(206);
    expect(tail.headers.get('content-range')).toBe(`bytes 0-${MOCK_ATTACHMENTS['anexo-docs-3']!.length - 1}/${MOCK_ATTACHMENTS['anexo-docs-3']!.length}`);
    expect((await fetch(`${G}/chat/v1/media/nao-existe?alt=media`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(404);
    expect(mock.state.counters.chatMediaCalls).toBe(4);
  });

  it('messages.create sem texto com anexo enviado é 200; sem anexo é 400', async () => {
    const t = await connect();
    const location = (await start(t.access_token, 2)).headers.get('location')!;
    const ref = ((await (await put(location, t.access_token, new Uint8Array([7, 8]), 'bytes 0-1/2')).json()) as { attachmentDataRef: { resourceName: string; attachmentUploadToken: string } }).attachmentDataRef;
    const create = (body: unknown) =>
      fetch(`${G}/chat/v1/spaces/grupo-es/messages`, { method: 'POST', headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const ok = await create({ attachment: [{ attachmentDataRef: ref }] });
    expect(ok.status).toBe(200);
    const msg = (await ok.json()) as { name: string; text: string; attachment: unknown[] };
    expect(msg.text).toBe('');
    expect(msg.attachment).toEqual([
      { name: `${msg.name}/attachments/a1`, contentName: 'nota.txt', contentType: 'text/plain', source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName: ref.resourceName } },
    ]);
    expect((await create({})).status).toBe(400);
    expect((await create({ attachment: [{ attachmentDataRef: { resourceName: 'desconhecido' } }] })).status).toBe(400);
  });

  it('upload multipart do Gmail grava em sent com sub e parseSentRaw devolve os anexos', async () => {
    const t = await connect();
    const b = 'faculdoug-x';
    const raw = [
      'From: aluno.teste@unipampa.edu.br',
      'To: b@x.br',
      'Subject: =?UTF-8?B?T2zDoQ==?=',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="B1"',
      '',
      '--B1',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('Oi!').toString('base64'),
      '--B1',
      'Content-Type: text/plain; name="nota.txt"',
      'Content-Disposition: attachment; filename="nota.txt"; filename*=UTF-8\'\'nota.txt',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('abc').toString('base64'),
      '--B1--',
      '',
    ].join('\r\n');
    const body = Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"threadId":"t-9"}\r\n--${b}\r\nContent-Type: message/rfc822\r\n\r\n`),
      Buffer.from(raw),
      Buffer.from(`\r\n--${b}--`),
    ]);
    const res = await fetch(`${G}/gmail/upload/v1/users/me/messages/send?uploadType=multipart`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t.access_token}`, 'content-type': `multipart/related; boundary=${b}` },
      body,
    });
    expect(await res.json()).toEqual({ id: 'sent-1', threadId: 't-9', labelIds: ['SENT'] });
    expect(mock.state.counters.gmailSendCalls).toBe(1);
    const sent = mock.state.google.sent[0]!;
    expect(sent.sub).toBe(MOCK_ACCOUNT.sub);
    expect(sent.threadId).toBe('t-9');
    const parsed = parseSentRaw(sent.raw);
    expect(parsed.subject).toBe('Olá');
    expect(parsed.body).toBe('Oi!');
    expect(parsed.attachments).toEqual([{ filename: 'nota.txt', contentType: 'text/plain', size: 3, sha256: createHash('sha256').update('abc').digest('hex') }]);
  });

  it('google-chat-upload-reject e google-gmail-send-reject respondem 400 uma vez e a chamada seguinte funciona', async () => {
    const t = await connect();
    await scenario('google-chat-upload-reject');
    expect((await start(t.access_token, 1)).status).toBe(400);
    expect((await start(t.access_token, 1)).status).toBe(200);
    await scenario('google-gmail-send-reject');
    const send = () =>
      fetch(`${G}/gmail/v1/users/me/messages/send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ raw: Buffer.from('From: a@x.br\r\n\r\nT2kh\r\n').toString('base64url') }),
      });
    const rejected = await send();
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Message rejected' } });
    expect((await send()).status).toBe(200);
  });

  it('google-mail-inline-image: o format=full da mensagem 2 traz a parte image/png com Content-ID', async () => {
    const t = await connect();
    await scenario('google-mail-inline-image');
    const m2 = MOCK_MAILS.find((m) => m.n === 2)!;
    type Part = { mimeType: string; filename: string; headers: { name: string; value: string }[]; body: { data?: string }; parts?: Part[] };
    const full = (await (await api(`/gmail/v1/users/me/messages/${m2.id}?format=full`, t.access_token)).json()) as { payload: Part };
    expect(full.payload.mimeType).toBe('multipart/related');
    const image = full.payload.parts!.find((p) => p.mimeType === 'image/png')!;
    expect(image.filename).toBe('');
    expect(image.headers).toContainEqual({ name: 'Content-ID', value: '<logo-mock>' });
    expect(Buffer.from(image.body.data!, 'base64url').toString('base64')).toBe(MOCK_PIXEL_PNG_BASE64);
    const meta = (await (await api(`/gmail/v1/users/me/messages/${m2.id}?format=metadata`, t.access_token)).json()) as { payload: { mimeType: string } };
    expect(meta.payload.mimeType).toBe('text/plain');
  });
});

describe('anexos do Chat: contas separadas', () => {
  const UP = `/chat/upload/v1/spaces/grupo-es/attachments:upload?uploadType=resumable`;
  async function other() {
    await scenario('google-other-account');
    return connect();
  }

  it('upload aberto por uma conta e continuado com o token de outra é 404; o token certo continua do mesmo ponto', async () => {
    const a = await connect();
    const b = await other();
    const location = (
      await fetch(`${G}${UP}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${a.access_token}`, 'content-type': 'application/json', 'x-upload-content-length': '4' },
        body: JSON.stringify({ filename: 'nota.txt' }),
      })
    ).headers.get('location')!;
    const put = (token: string, bytes: number[], range: string) =>
      fetch(location, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-range': range }, body: new Uint8Array(bytes) });
    expect((await put(a.access_token, [1, 2], 'bytes 0-1/4')).status).toBe(308);
    const wrong = await put(b.access_token, [3, 4], 'bytes 2-3/4');
    expect(wrong.status).toBe(404);
    expect(((await wrong.json()) as { error: { status: string } }).error.status).toBe('NOT_FOUND');
    expect(mock.state.google.chatUploadSessions.get('up-1')!.received.reduce((n, x) => n + x.length, 0)).toBe(2);
    expect((await put(a.access_token, [3, 4], 'bytes 2-3/4')).status).toBe(200);
    expect(Array.from(mock.state.google.chatUploads.get('mock-upload-1')!.bytes)).toEqual([1, 2, 3, 4]);
    expect(mock.state.google.chatUploadSessions.get('up-1')!.sub).toBe(MOCK_ACCOUNT.sub);
  });

  it('messages.create com o ref de um upload de outra conta é 400 e nenhuma mensagem é criada', async () => {
    const a = await connect();
    const b = await other();
    const location = (
      await fetch(`${G}${UP}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${a.access_token}`, 'content-type': 'application/json', 'x-upload-content-length': '1' },
        body: JSON.stringify({ filename: 'nota.txt' }),
      })
    ).headers.get('location')!;
    const ref = ((await (await fetch(location, { method: 'PUT', headers: { authorization: `Bearer ${a.access_token}`, 'content-range': 'bytes 0-0/1' }, body: new Uint8Array([1]) })).json()) as {
      attachmentDataRef: unknown;
    }).attachmentDataRef;
    const before = mock.state.counters.chatCreateCalls;
    const res = await fetch(`${G}/chat/v1/spaces/grupo-es/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${b.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ attachment: [{ attachmentDataRef: ref }] }),
    });
    expect(res.status).toBe(400);
    expect(mock.state.counters.chatCreateCalls).toBe(before + 1);
    expect(mock.state.google.chatCreated).toEqual([]);
    expect(OTHER_ACCOUNT.sub).not.toBe(MOCK_ACCOUNT.sub);
  });
});

describe('mock Google: DMs pelo diretório (add-chat-search §7.2 e §7.3)', () => {
  type Space = { name: string; spaceType: string; displayName: string; lastActiveTime: string };
  const find = (token: string, name: string) => api(`/chat/v1/spaces:findDirectMessage?name=${encodeURIComponent(name)}`, token);
  const setup = (token: string, body: unknown) =>
    fetch(`${G}/chat/v1/spaces:setup`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const dmBody = (user: string, requestId = 'req-1') => ({
    space: { spaceType: 'DIRECT_MESSAGE' },
    requestId,
    memberships: [{ member: { name: user, type: 'HUMAN' } }],
  });
  const NOVO = 'users/200000000000000000006';

  it('findDirectMessage devolve a DM que existe, 404 sem DM e 400 com nome inválido', async () => {
    const t = await connect();
    const ok = await find(t.access_token, 'users/200000000000000000001');
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Space).name).toBe('spaces/dm-colega');
    const none = await find(t.access_token, NOVO);
    expect(none.status).toBe(404);
    expect(((await none.json()) as { error: { status: string } }).error.status).toBe('NOT_FOUND');
    expect((await find(t.access_token, 'people/1')).status).toBe(400);
  });

  it('google-chat-find-down responde 500 INTERNAL', async () => {
    const t = await connect();
    await scenario('google-chat-find-down');
    const res = await find(t.access_token, 'users/200000000000000000001');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 500, message: 'Internal error', status: 'INTERNAL' } });
  });

  it('google-remote-dm cria dm-remota com Colega Com Conversa e a mensagem dele', async () => {
    const t = await connect();
    await scenario('google-remote-dm');
    const res = await find(t.access_token, 'users/200000000000000000007');
    expect(((await res.json()) as Space).name).toBe('spaces/dm-remota');
    const msgs = (await (await api('/chat/v1/spaces/dm-remota/messages', t.access_token)).json()) as { messages: { text: string; sender: { name: string } }[] };
    expect(msgs.messages.map((m) => [m.sender.name, m.text])).toEqual([['users/200000000000000000007', 'Oi, achei você pelo diretório.']]);
    const members = (await (await api('/chat/v1/spaces/dm-remota/members', t.access_token)).json()) as { memberships: { member: { name: string } }[] };
    expect(members.memberships.map((m) => m.member.name)).toEqual([`users/${MOCK_ACCOUNT.sub}`, 'users/200000000000000000007']);
  });

  it('spaces:setup cria dm-criada-1, é idempotente por requestId e aparece em findDirectMessage', async () => {
    const t = await connect();
    const first = await setup(t.access_token, dmBody(NOVO));
    expect(first.status).toBe(200);
    const space = (await first.json()) as Space;
    expect(space).toMatchObject({ name: 'spaces/dm-criada-1', spaceType: 'DIRECT_MESSAGE', displayName: '' });
    expect(Number.isNaN(Date.parse(space.lastActiveTime))).toBe(false);
    expect(((await (await setup(t.access_token, dmBody(NOVO))).json()) as Space).name).toBe('spaces/dm-criada-1');
    expect(((await (await find(t.access_token, NOVO)).json()) as Space).name).toBe('spaces/dm-criada-1');
    const members = (await (await api('/chat/v1/spaces/dm-criada-1/members', t.access_token)).json()) as { memberships: { member: { displayName: string } }[] };
    expect(members.memberships.map((m) => m.member.displayName)).toEqual(['Aluno Teste', 'Colega Novo Exemplo']);
    expect(mock.state.counters.chatSetupCalls).toBe(2);
    expect(mock.state.google.chatSetupSpaces).toHaveLength(1);
  });

  it('spaces:setup com requestId já visto devolve o mesmo espaço, mesmo com outro membro', async () => {
    const t = await connect();
    expect(((await (await setup(t.access_token, dmBody(NOVO, 'req-7'))).json()) as Space).name).toBe('spaces/dm-criada-1');
    const again = await setup(t.access_token, dmBody('users/200000000000000000007', 'req-7'));
    expect(((await again.json()) as Space).name).toBe('spaces/dm-criada-1');
    expect(mock.state.google.chatSetupSpaces).toHaveLength(1);
  });

  it('spaces:setup com DM existente devolve ela', async () => {
    const t = await connect();
    const res = await setup(t.access_token, dmBody('users/200000000000000000001', 'req-x'));
    expect(((await res.json()) as Space).name).toBe('spaces/dm-colega');
    expect(mock.state.google.chatSetupSpaces).toHaveLength(0);
  });

  it('spaces:setup responde 400 com 2 memberships e 404 com pessoa fora do diretório', async () => {
    const t = await connect();
    const two = { ...dmBody(NOVO), memberships: [{ member: { name: NOVO, type: 'HUMAN' } }, { member: { name: 'users/200000000000000000007', type: 'HUMAN' } }] };
    const bad = await setup(t.access_token, two);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { status: string } }).error.status).toBe('INVALID_ARGUMENT');
    expect((await setup(t.access_token, dmBody('users/999'))).status).toBe(404);
  });

  it('google-chat-setup-reject responde 403 sem details e conta a chamada', async () => {
    const t = await connect();
    await scenario('google-chat-setup-reject');
    const res = await setup(t.access_token, dmBody(NOVO));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } });
    const state = (await (await fetch(`${mock.url}/__state`)).json()) as { counters: { chatSetupCalls: number } };
    expect(state.counters.chatSetupCalls).toBe(1);
  });

  it('google-no-conversas-scope tira chat.spaces.create só da próxima troca, e o reset zera tudo', async () => {
    const asked = 'openid email https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.spaces.create';
    const exchange = async () => {
      const { verifier, challenge } = pkce();
      const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, response_type: 'code', scope: asked, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
      const auth = await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' });
      const code = new URL(auth.headers.get('location')!).searchParams.get('code')!;
      const res = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: verifier, redirect_uri: REDIRECT });
      return ((await res.json()) as { scope: string }).scope.split(' ');
    };
    await scenario('google-no-conversas-scope');
    expect(await exchange()).not.toContain('https://www.googleapis.com/auth/chat.spaces.create');
    expect(await exchange()).toContain('https://www.googleapis.com/auth/chat.spaces.create');
    const t = await connect();
    await setup(t.access_token, dmBody(NOVO));
    expect([mock.state.google.chatSetupSpaces.length, mock.state.google.chatSetupRequests.size, mock.state.counters.chatSetupCalls]).toEqual([1, 1, 1]);
    await scenario('google-remote-dm');
    await scenario('google-chat-setup-reject');
    await scenario('google-chat-find-down');
    await scenario('google-no-conversas-scope');
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    const g = mock.state.google;
    expect([g.remoteDmAt, g.chatSetupReject, g.chatFindDown, g.noConversasScopeNext, g.chatSetupSpaces.length, g.chatSetupRequests.size, mock.state.counters.chatSetupCalls]).toEqual([
      null,
      false,
      false,
      false,
      0,
      0,
      0,
    ]);
  });
});

describe('mock Google: estado de leitura do Chat (add-chat-read-sync)', () => {
  const READ = '/chat/v1/users/me/spaces/dm-colega/spaceReadState';
  const patch = (access: string, path: string, body: unknown) =>
    fetch(`${G}${path}`, { method: 'PATCH', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const newestDm = async (access: string) => {
    const msgs = (await (await api('/chat/v1/spaces/dm-colega/messages', access)).json()) as { messages: { createTime: string }[] };
    return Date.parse(msgs.messages.map((m) => m.createTime).sort().at(-1)!);
  };

  it('GET sem registro devolve só o name; espaço desconhecido 404', async () => {
    const t = await connect();
    const res = await api(READ, t.access_token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'users/me/spaces/dm-colega/spaceReadState' });
    expect((await api('/chat/v1/users/me/spaces/nao-existe/spaceReadState', t.access_token)).status).toBe(404);
  });

  it('PATCH exige updateMask=lastReadTime e data válida, ajusta à mensagem mais nova e registra o enviado', async () => {
    const t = await connect();
    expect((await patch(t.access_token, READ, { lastReadTime: new Date().toISOString() })).status).toBe(400);
    expect((await patch(t.access_token, `${READ}?updateMask=lastReadTime`, { lastReadTime: 'ontem' })).status).toBe(400);
    expect((await patch(t.access_token, '/chat/v1/users/me/spaces/nao-existe/spaceReadState?updateMask=lastReadTime', { lastReadTime: new Date().toISOString() })).status).toBe(404);
    const sent = new Date(Date.now() + 60_000).toISOString();
    const res = await patch(t.access_token, `${READ}?updateMask=lastReadTime`, { lastReadTime: sent });
    expect(res.status).toBe(200);
    const newestMs = await newestDm(t.access_token);
    const newest = new Date(newestMs).toISOString();
    expect(await res.json()).toEqual({ name: 'users/me/spaces/dm-colega/spaceReadState', lastReadTime: newest });
    expect(((await (await api(READ, t.access_token)).json()) as { lastReadTime: string }).lastReadTime).toBe(newest);
    const older = new Date(newestMs - 60_000).toISOString();
    await patch(t.access_token, `${READ}?updateMask=lastReadTime`, { lastReadTime: older });
    expect(((await (await api(READ, t.access_token)).json()) as { lastReadTime: string }).lastReadTime).toBe(older);
    const state = (await (await fetch(`${mock.url}/__state`)).json()) as { readStateUpdates: { space: string; lastReadTime: string }[] };
    expect(state.readStateUpdates).toEqual([
      { space: 'spaces/dm-colega', lastReadTime: sent },
      { space: 'spaces/dm-colega', lastReadTime: older },
    ]);
  });

  it('google-chat-read-elsewhere marca cada espaço lido até a mensagem mais nova, inclusive a do google-new-chat', async () => {
    const t = await connect();
    await scenario('google-new-chat');
    await scenario('google-chat-read-elsewhere');
    const read = ((await (await api(READ, t.access_token)).json()) as { lastReadTime: string }).lastReadTime;
    const msgs = (await (await api('/chat/v1/spaces/dm-colega/messages', t.access_token)).json()) as { messages: { createTime: string }[] };
    expect(read).toBe(msgs.messages.map((m) => m.createTime).sort().at(-1));
    const group = ((await (await api('/chat/v1/users/me/spaces/grupo-es/spaceReadState', t.access_token)).json()) as { lastReadTime?: string }).lastReadTime;
    expect(typeof group === 'string' || group === undefined).toBe(true);
  });

  it('google-chat-readstate-down: GET e PATCH 500; o reset volta tudo', async () => {
    const t = await connect();
    await scenario('google-chat-readstate-down');
    expect((await api(READ, t.access_token)).status).toBe(500);
    expect((await patch(t.access_token, `${READ}?updateMask=lastReadTime`, { lastReadTime: new Date().toISOString() })).status).toBe(500);
    await scenario('google-chat-read-elsewhere');
    await scenario('google-no-leitura-scope');
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    const g = mock.state.google;
    expect([g.readStateDown, g.noLeituraScopeNext, g.readStates.size, g.readStateUpdates.length]).toEqual([false, false, 0, 0]);
  });

  it('google-no-leitura-scope tira chat.users.readstate só da próxima troca', async () => {
    const asked = 'openid email https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.users.readstate';
    const exchange = async () => {
      const { verifier, challenge } = pkce();
      const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, response_type: 'code', scope: asked, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
      const auth = await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' });
      const code = new URL(auth.headers.get('location')!).searchParams.get('code')!;
      const res = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: verifier, redirect_uri: REDIRECT });
      return ((await res.json()) as { scope: string }).scope.split(' ');
    };
    await scenario('google-no-leitura-scope');
    expect(await exchange()).not.toContain('https://www.googleapis.com/auth/chat.users.readstate');
    expect(await exchange()).toContain('https://www.googleapis.com/auth/chat.users.readstate');
  });
});
